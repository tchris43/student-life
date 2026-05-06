# server.js — Taylor's Notes

## What it does
The server sits between the browser and Claude's API. It exists so the API key stays on the server and never goes to the browser (where someone could steal it and run up our bill).

## How a message flows
1. Browser sends the FULL conversation history (not just the new message) to `/api/chat`
2. Server reads the system prompt from `prompt.json` fresh on every request — so Scott can edit it without restarting
3. Server calls Claude's API with the system prompt + full history
4. Claude streams tokens back one at a time
5. Server forwards each token to the browser via SSE (Server-Sent Events)
6. Browser displays each token as it arrives

## Key endpoints
- `POST /api/chat` — the main one. Receives messages array, streams back the AI response
- `GET /api/setup-status` — checks if the API key is configured. Browser checks this on load
- `GET /api/prompt` — returns the current system prompt (for admin page)
- `POST /api/prompt` — saves a new system prompt (from admin page)

## Why SSE?
A normal HTTP request waits for the full response before returning anything. That means 10-30 seconds of blank screen. SSE keeps the connection open so the server can push tokens as they arrive — the response types out in real-time.

## What I need to remember
- The API key lives in `.env` — never in code, never in the browser
- `callModel()` is the ONE function to change if we switch API providers (Vertex AI, Bedrock, etc.)
- No caching yet — every call sends full history. Will matter at scale but fine for friends test. **When expanding:** look into Anthropic's prompt caching feature — it automatically caches repeated content (like the system prompt) across calls. Could save 18-44% on API costs. See `summit/api_cost_estimates.md`.
- No auth on any endpoint — anyone with the URL can use it. Must add before scaling
- System prompt on EVERY call = the key advantage over Claude Projects (prevents drift)

---

## Step 2 additions (2026-05-05) — tool-use wiring (diff-only Audit cold-read)

Cold-read of the step 2 diff: AGENT_CONFIG, parameterized callModel, getGameplanTool, callModelWithTool, require.main guard + module.exports, plus 2 new test files. Diff covered 5 logical sections; section 4 ran as Recap, rest as Audit. Section B+C of server.js (chat endpoint SSE consumption + post-stream housekeeping) deferred to a future read — see cold_read_debt.md.

### Top-level flow of the diff

AGENT_CONFIG declares per-agent settings (intake / synthesis / loop). callModel was parameterized to accept an `options` arg with `max_tokens` + `temperature` overrides — defaults preserve today's behavior. callModelWithTool was added as a sibling for Agent 2's structured-output call (mock-mode short-circuit + real-API branch with `tool_choice` forcing the model to use the named tool). The `require.main === module` guard around `app.listen` plus `module.exports` enables `require('./server.js')` from unit tests without booting an HTTP server. Two new tests verify: (a) `getGameplanTool` shape + schema-equivalence (drift catcher), (b) `callModelWithTool` mock-mode round-trip with manual field assertions.

### Section: AGENT_CONFIG (server.js:76-95)

- **How it works:** plain object literal keyed by agent name (`intake` / `synthesis` / `loop`), each value a `{max_tokens, temperature}` settings object. Centralizes per-agent generation parameters in one place.
- **Why these decisions:** centralization is the surface reason; the deeper one is **separation of concerns** — the function (callModel / callModelWithTool) doesn't need to know which agent is calling it. The config bag knows what each agent needs; the function knows how to make the API call. Forward-compatibility falls out: adding a 4th agent is a one-line config entry, no function changes.
- **Synthesis values are tight on purpose:** `max_tokens: 2048` (smaller bound than chat's 4096) + `temperature: 0.1` (low for reproducibility on snapshot tests + schema-drift resistance). Will need observation in production to catch truncation if a course-mode Gameplan with a long principle_hierarchy hits 2048.
- **Gaps closed:** the deeper why beyond "centralized" was separation of concerns + forward-compat.

### Section: Parameterized callModel (server.js:355-389)

- **How it works:** added `options = {}` arg. `max_tokens` defaults to 4096, override-able. `temperature` is **only** included in the request body when the caller explicitly passes a value — built via conditional inclusion (`if (options.temperature !== undefined) requestBody.temperature = options.temperature`). All existing call sites work unchanged because `options` defaults to `{}`.
- **Why these decisions:** `max_tokens` always needs a value (Anthropic requires it); `temperature` has an SDK default that suits chat. Conditional inclusion lets the SDK default win when caller doesn't have an opinion AND lets callers override when they do. If Anthropic ever changes their default temperature in a future SDK version, our code picks up the new default for free instead of being pinned to a hardcoded value.
- **`??` (nullish coalescing) vs `||` matters:** `options.max_tokens ?? 4096` falls back only on `null`/`undefined`. `||` would also fall back on `0`, `''`, `false`. Using `??` means an invalid `max_tokens: 0` reaches the API and fails loud at the boundary, instead of being silently overridden — same fail-loud-at-boundary discipline as `minLength: 1` in the schema.
- **Gaps closed:** the `??` vs `||` distinction.

### Section: getGameplanTool + callModelWithTool (server.js:391-462)

- **getGameplanTool — how it works:** reads `summit/v1/schemas/gameplan.json` from disk on every call (hot-reload, matches `prompt.json` pattern), wraps the schema in Anthropic's tool-definition shape (`name`, `description`, `input_schema`). `name = 'produce_gameplan'` is what Agent 2's prompt references — renaming would break it.
- **callModelWithTool — how it works:** sibling of callModel. Mock-mode short-circuit on `process.env.TEST_MOCK_ANTHROPIC === '1'` returns a canned Anthropic-shaped tool_use response with a valid Gameplan (standalone mode + null course_id satisfies the schema's allOf if/then). Real-API branch hits Anthropic with `tools: [tool]` AND `tool_choice: { type: 'tool', name: tool.name }` — defaults `max_tokens` and `temperature` from `AGENT_CONFIG.synthesis`, options can override.
- **Why `tool_choice: { type: 'tool', name: ... }`:** without it, Anthropic's tool-use defaults to `auto` mode — model decides whether to use the tool or respond with plain text. For Agent 2, plain text is never valid output (Gameplan IS the contract). `tool_choice` with the named tool **forces** the model to emit a tool_use block matching the tool. Modes available: `auto` (default, model chooses), `any` (must use SOME tool), `tool: { name: 'X' }` (must use named tool — what we use), `none` (text only).
- **Why the mock returns a full Anthropic-shaped response (id, type, role, content, stop_reason, usage), not just `{ content: [...] }`:** **shape parity.** Mock matches real API's exact response shape so consumers use ONE code path regardless of mock-vs-production. If the mock omitted fields, consumers would either branch on "am I in test mode?" (leaky) or defensive-check every field they read.
- **Gaps closed:** purpose of `tool_choice`; mock-mode shape parity reasoning.

### Section: require.main guard + module.exports (server.js:1607-1636)

- **How it works:** `if (require.main === module) { app.listen(...) }` only starts the HTTP server when server.js was invoked as the entry point (`node server.js`). When required from a test (`require('./server.js')`), require.main !== module, so listen doesn't fire. `module.exports = { ... }` exposes the new functions for direct unit testing.
- **Why structural (require.main) instead of an env var (e.g. NODE_ENV):** require.main is a structural signal (HOW Node loaded the file). Env vars are semantic (WHAT the user wants). A test might want `TEST_MOCK_ANTHROPIC=0` (real API live-tier test) but **still** not want server.js to boot a listener. Env-var-based guarding would conflate "want mock" with "want library" — different concerns. require.main is set automatically by Node and can't be forgotten.
- **The integration test is unaffected:** `token-usage.test.js` spawns server.js as a child process (`spawn('node', ['server.js'])`). In the child, require.main === module is true, so the listen branch fires normally. The guard only affects same-process `require('./server.js')` calls.
- **When library mode is wanted:** unit tests requiring server.js directly; future in-process integration tests; future Node scripts using server.js helpers (CLI, migrations). All three need the exports + the guard to coexist with run mode.

### Section: Test files (tests/unit/gameplan-tool.test.js + call-model-with-tool.test.js)

- **gameplan-tool.test.js (2 tests):** Test 1 asserts shape (`name`, `description`, `input_schema` all present; `name === 'produce_gameplan'`). Test 2 asserts the input_schema deep-equals gameplan.json on disk — the **drift catcher**: if anyone hardcodes the schema inline instead of reading from disk, this test fails.
- **call-model-with-tool.test.js (1 smoke test):** asserts mock mode returns Anthropic-shaped response with all 12 required Gameplan fields. Manual field checks (no ajv, deferred per "minimum dependencies" rule). Pins `schema_version === '1.0.0'`, mode in enum, `principle_hierarchy` non-empty array.
- **Why one big smoke test with many assertions vs many small tests:** for a *smoke test*, the whole "mock-mode produces a valid response" is **one contract**. Many small tests would imply "missing posture is OK as long as topic is there" — false. Smoke tests test contracts atomically; unit tests test edge cases granularly. Different code, different test shape — both right. Example: `should-auto-continue.test.js` has 11 small tests for cap math (each is a specific boundary worth isolating); `call-model-with-tool.test.js` has 1 big test because mock-mode is one yes/no contract.
- **Tier classification per CLAUDE.md:** these tests run in `npm run test:unit` which is invoked by `npm test` (the deploy gate). They DON'T hit the live API — mock-mode short-circuit fires before any network call. Live-API tests are a separate tier — manual / opt-in / excluded from deploy gate. We don't have those yet for callModelWithTool; logged on test debt.

## Patterns

- **Named-configuration constant** — appears in section 1 (AGENT_CONFIG). Generic shape: plain object literal keyed by domain identifier, each value a settings object. Centralizes per-domain config; consumers read by key.
- **Backwards-compatible refactor via optional options bag** — appears in section 2 (parameterized callModel). Generic shape: add new param at end with default value; defaults preserve prior hardcoded behavior; conditional inclusion lets caller's omitted value defer to underlying SDK/API default.
- **Hot-reload via fresh disk read** — appears in section 3 (getGameplanTool). Generic shape: read source-of-truth file from disk on every call rather than caching at startup. Iteration without restart; cost is ~1ms per call.
- **Mock-mode short-circuit via env-var gate** — appears in section 3 (callModelWithTool). Generic shape: check env var at top of function; if set, return canned response matching real API's exact shape; otherwise hit real API. Same gate name across sibling functions for consistency.
- **Forced tool selection** — appears in section 3 (callModelWithTool). Generic shape: when calling an LLM with tool-use, pair `tools: [tool]` with `tool_choice: { type: 'tool', name: tool.name }` to force the model to use that specific tool instead of choosing freely.
- **Library + executable in one file** — appears in section 4 (require.main guard + module.exports). Generic shape: `if (require.main === module) { side-effects }` plus `module.exports = { ... }`. Side-effectful startup is gated; testable internals are exported.
- **Counter-example-driven characterization** — appears in section 5 (test files). Generic shape: every test header documents the specific code change that would make the test fail. If the counter-example is vague, the test pins nothing — sharpen or drop.
- **Shape parity between mock and real** — appears in section 3 (mock-mode response in callModelWithTool). Generic shape: fakes match real API's exact response shape so consumers use one code path. Schema-equivalence test (drift catcher) keeps mock and real aligned over time.

## Recognition triggers

- When you see a const object keyed by domain name (`{ intake, synthesis, loop }`) → think *"named-configuration constant — config lives here, function logic lives elsewhere."*
- When you see `function f(args, options = {}) { const x = options.x ?? default; }` → think *"backwards-compatible optional override. New callers can override; old callers don't change."*
- When you see `??` in JS → think *"nullish coalescing — falls back on null/undefined only. Different from `||`, which also falls back on `0` / `''` / `false`."*
- When you see `if (options.x !== undefined) requestBody.x = options.x` → think *"conditional inclusion — leave the field absent unless caller explicitly set it. Lets the SDK's default win."*
- When you see `process.env.X === '1'` checked at the top of a function → think *"env-var gate — test/dev short-circuit before the expensive path."*
- When you see `JSON.parse(fs.readFileSync(...))` inside a function (not at module load) → think *"hot-reload pattern — fresh read per call, no restart needed."*
- When you see `tool_choice: { type: 'tool', name: ... }` in an Anthropic call → think *"forced tool selection — model can't fall back to text. Used when the function has only one valid output shape."*
- When you see `if (require.main === module) { ... } module.exports = { ... }` → think *"library + executable in one file. Side-effectful startup gated; testable internals exported."*
- When you see a test where the mock response includes `id`, `type`, `role`, `usage`, `stop_reason` (not just the data) → think *"shape parity — fake matches real so consumers use one code path."*

## Pattern quiz result

- **Quiz:** Implement `chargeCard(amount, customerId)` that calls Stripe — test suite must run without real API calls.
- **Result:** PASS with refinement on pitfalls.
- **What landed:** one function with branching (correct), env-var gate (correct), mock returns same shape as real (correct).
- **Refinement to lock in:** the pitfalls answer named *failure modes* (real API gets called, mock fires when it shouldn't) but not *implementation causes* (mock-shape drift, lax env-var matching like `'TRUE'` vs `'1'`, mock-leaking-into-production via misconfigured env vars). Next time you quiz on a pattern, push past failure modes to ask: *"what's the implementation mistake that causes that?"* That's the layer where design judgment lives.

## Open questions / gaps

(None unresolved at end of read.)

## Follow-up agenda (from inline flags)

- 🧪 **Test gap (Tier 1, write in step 3):** verify AGENT_CONFIG.synthesis values flow through to actual API request body. Today's mock test asserts shape, not what got sent. If someone refactors and pins `max_tokens` to a literal, mock test still passes but production uses wrong value. Needs SDK call-spy infrastructure (~2-3 hours to build, useful for the synthesis endpoint too).
- 🧪 **Test gap (Tier 1, write in step 3):** verify `tool_choice` is set correctly in real-API request. Sneaky failure mode: drop `tool_choice`, model occasionally returns text instead of tool_use, downstream code breaks unpredictably. Mock test doesn't catch this. Same SDK-spy dependency.
- 🧪 **Test gap (Tier 1, write in step 3):** verify the override path — when `callModelWithTool(prompt, msgs, tool, { max_tokens: 999 })` is called, does 999 actually flow through to the request? Same SDK-spy dependency.
- 🧪 **Test gap (Tier 2, write in step 5+):** real-API integration test for callModelWithTool. Live-API tier — manual / opt-in / excluded from deploy gate. Right time is when Agent 2's actual prompt is real and snapshot tests against pilot transcripts (Ethan, Tanner, James, Isaiah) become meaningful.
- 🧪 **Test gap (Tier 2):** snapshot tests for Agent 2's Gameplan output on real intake transcripts (already in architecture notes).
- 🧪 **Test gap (Tier 2):** counter-example tests per CLAUDE.md characterization rule — ceiling stated explicitly in transcript MUST appear in Gameplan.ceiling; ditto analogical_domain.

## Failure modes worth knowing

- `process.env.TEST_MOCK_ANTHROPIC` strict equality (`=== '1'`). If anything sets it to `'true'` / `' 1 '` (whitespace) / `1` (number), mock fires inconsistently. Matches the chat endpoint's pattern — consistent.
- Hot-reload reads `gameplan.json` fresh every call with no try/catch around `JSON.parse`. If the file is corrupted/deleted between calls, throws synchronously. Failure-loud is correct here — silent fallback to a stale schema would be worse.
- Synthesis `max_tokens: 2048` may be tight for a course-mode Gameplan with a long principle_hierarchy (10+ items × ~30 tokens each). Watch for `stop_reason: 'max_tokens'` in production responses; bump to 4096 if seen.
