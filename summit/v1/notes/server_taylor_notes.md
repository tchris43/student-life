# server.js — Taylor's Notes

## Coverage Map (last updated 2026-05-06)

Tracks which regions of server.js have been cold-read at what depth, so the full-file pass can resume from a known state. Line numbers reflect current file state (1635 lines).

**Depth icons:** ✅ Audit · 🔍 Recap · 📖 High-level (mentioned in early notes, not deep-read) · ⏳ Not yet reviewed

| Lines | Region | Depth | Read date |
|---|---|---|---|
| 1-75 | imports, app setup, CORS, cap config | 📖 | 2026-04-29 |
| 76-93 | AGENT_CONFIG | ✅ | 2026-05-05 |
| 94-153 | session logging helpers (appendMessageToLog, upsertMeta) | ⏳ | — |
| 154-187 | admin drafts Map + cookie helpers | 🔍 | 2026-05-08 |
| 189-246 | rate limiting + /api/prompt/draft-status mount | ⏳ | — |
| 247-302 | file upload setup (sessionFiles, multer, extractText) | ⏳ | — |
| 304-322 | API key check + Anthropic client init | ⏳ | — |
| 323-335 | loadSystemPrompt | ⏳ | — |
| 336-389 | callModel (parameterized) | ✅ | 2026-05-05 |
| 390-465 | getGameplanTool + callModelWithTool (incl. step 2 mock) | ✅ | 2026-05-05 |
| 466-498 | /api/session-files/:sessionId + /api/health | ⏳ | — |
| 500-522 | /api/setup-status | 📖 | 2026-04-29 |
| 524-626 | /api/upload (handleUpload + POST + DELETE) | ⏳ | — |
| 666-787 | /api/chat request prep (auth, validation, prompt load + draft, file append, char-cap, image attach, SSE headers, disconnect guard) — Skim cold-read | 🔍 | 2026-05-11 |
| 767-805 | /api/chat mock-mode short-circuit (deploy-gate canned response) | ⏳ | scoped 2026-05-06 but skipped — useful prep for Agent 2's mock |
| 807-832 | /api/chat stream open + token-capture state init (§1) | 🔍 | 2026-05-06 |
| 833-863 | /api/chat SSE consumption loop with event-type dispatch (§2) | 🔍 | 2026-05-06 |
| 865-878 | /api/chat done event + res.end (§4) | 🔍 | 2026-05-06 |
| 880-913 | /api/chat session log dispatch (DB/file branch) (§5) | 🔍 | 2026-05-06 |
| 915-933 | /api/chat token-usage write (§6) | 🔍 | 2026-05-06 |
| 935-961 | /api/chat error handler | ⏳ | — |
| 963-988 | checkAdminPassword (admin auth gate) | ✅ | 2026-05-08 |
| 990-999 | GET /api/prompt | 🔍 | 2026-05-08 |
| 1001-1020 | POST /api/prompt | 🔍 | 2026-05-08 |
| 1022-1029 | DELETE /api/prompt/draft | 🔍 | 2026-05-08 |
| 1031-1052 | GET /api/prompt/original | ⏳ | — |
| 1053-1126 | POST /api/prompt/publish (GitHub commit flow) | ⏳ | — |
| 1127-1162 | /api/admin/sessions list | ⏳ | — |
| 1164-1253 | /api/admin/sessions/download-all.csv | ⏳ | — |
| 1254-1287 | GET /api/admin/sessions/:id | ⏳ | — |
| 1288-1316 | DELETE /api/admin/sessions/:id | ⏳ | — |
| 1317-1357 | GET /api/admin/token-usage | ⏳ | — |
| 1359-1387 | session-end section start + loadPromptFile | ⏳ | — |
| 1388-1412 | /api/session/summary validation + setup + Anthropic call | ⏳ | — |
| 1413-1431 | /api/session/summary token-usage call site (§7) | ✅ | 2026-05-06 |
| 1433-1485 | /api/session/continue-summary validation + setup + call | ⏳ | — |
| 1486-1501 | /api/session/continue-summary token-usage call site (§8) | 🔍 | 2026-05-06 |
| 1502-1580 | /api/session/audit validation + setup + call + JSON parse + CSV write | ⏳ | — |
| 1581-1597 | /api/session/audit token-usage call site (§9) | 🔍 | 2026-05-06 |
| 1599-1635 | server start (require.main guard) + module.exports | ✅ | 2026-05-05 |

**Resume strategy when picking up the full pass:**
1. Highest-priority unread regions for upcoming work: **/api/chat error handler (935-961)** and **mock-mode short-circuit (767-805)** — both load-bearing for Agent 3 routing + Agent 2 mock design.
2. Second-priority: **session-end endpoint full bodies (1388-1580 minus token-usage tails)** — these become the scoring engine v2 surface.
3. Lowest-priority: admin CRUD routes (1053-1357) — plumbing, Skim-tier when read.

---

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

---

## Step 3 prep cold-read (2026-05-06) — chat completion + token-usage call sites

Recap-mode read of the chat-endpoint completion path + non-streaming token-usage capture sites. Scope chosen because it's the pattern Agent 2's synthesis endpoint will mirror. Mid-read corrections happened on §1 (await semantics), §4 (conditional misread), §5 (try/catch reasoning), §7 (streaming-vs-non-streaming source of usage), §9 (caching mechanics) — flagged as `📚 summit:` for foundational JS async study. **Notes are Claude-drafted with corrections; verify before relying for debug-fluency.**

### Section: stream open + token-capture state init (server.js:807-832)

- **How it works:** `await callModel(...)` returns a Stream object (NOT the response body). Convert via `stream.toReadableStream() → .getReader()` because Node 24 + Express 5 has a known hang bug with the SDK's `for-await` iterator. Initialize four 0-defaulted token counters (input, output, cache_create, cache_read) plus a model identifier — these accumulate across SSE events. Then register `req.on('close')` *after* the stream is open (registering before causes the await to hang).
- **Why these decisions:** counters init to 0 because (a) data arrives in pieces across two events (message_start has input + cache_*; message_delta has output), (b) streams can error mid-flight leaving some counters unset, (c) failsafe against SDK shape changes — silent zero rows are better than crashes. Disconnect listener registered post-await as a workaround for the Node 24 hang.

### Section: SSE consumption loop (server.js:833-863)

- **How it works:** while-loop consuming chunks from the reader. Each chunk decoded bytes→string, JSON.parse'd into an event, dispatched on `event.type`: `content_block_delta` (with `delta.type === 'text_delta'`) appends to `fullResponse` AND forwards a `token` SSE event to the client; `message_start` captures input/cache_creation/cache_read/model from `event.message.usage`; `message_delta` updates output_tokens. Empty `catch {}` swallows non-JSON chunks (heartbeats, partial chunks).
- **`👃 smell` flagged:** the empty catch is too broad — silent swallows real parse failures (truncated JSON from network blip, malformed event from bad SDK version). Should distinguish empty chunks (silent) from non-empty parse errors (log).

### Section: done event + res.end (server.js:865-878)

- **How it works:** when the stream loop exits naturally (Anthropic finished, NOT clientDisconnected), emit a final `done` SSE event carrying `total_chars_used` (input + assembled response chars) + `server_side_context_chars` (system prompt size). Then `res.end()` closes the SSE connection.
- **Why these decisions:** the done event is a **client-server contract**. Client's `shouldAutoContinue()` predictive check in `public/auto-continue.js` uses these two numbers to estimate whether the next exchange will exceed the cap, so it can fire `/api/session/continue-summary` proactively before hitting a 400. Without these fields the client's estimate would drift. The `!clientDisconnected` guard prevents writing to an already-closed response (would error).
- **Two different "done"s:** Anthropic's stream-done is `{done: true}` from the Web Streams API reader (no more bytes). Our SSE done event is what we send TO the client. Different concerns, different directions — don't conflate.

### Section: session log dispatch — DB/file branch (server.js:880-913)

- **How it works:** consent + sessionId guard at top. If both pass, extract userContent defensively (ternary defaults to `''` if message shape is wrong). Branch on `db.isEnabled()`: DB path is fire-and-forget single call to `db.recordChatExchange(...)`; file path is sync `appendMessageToLog` for both messages + `upsertMeta`. Inner try/catch swallows + console.errors any failure.
- **Why no await on DB call:** response already ended at `res.end()` above. Awaiting only delays the next operation (token-usage write below) — adds latency to invisible work. Fire-and-forget is correct after the chat response is closed.
- **Why try/catch is needed even though DB path handles its own errors:** the **file path** (`fs.appendFileSync`, `upsertMeta`) can throw synchronously on disk errors. Without the inner catch, a sync throw bubbles to the outer chat-endpoint catch (which handles "Claude API errors" — wrong diagnostic) AND skips the token-usage write below. The try/catch is a **fault-isolation boundary** protecting the next operation.

### Section: chat token-usage write (server.js:915-933)

- **How it works:** wrapped in try/catch (belt-and-suspenders even though `recordTokenUsage` handles its own errors internally). Records sessionId (nulled if invalid shape), endpoint label `'chat'`, model, all four token counters from the §1 accumulators.
- **Why no consent gate (asymmetry vs §5):** session log = research artifact about the *learner* → consent required. Token usage = operating cost record about *us* (what Anthropic charged) → no consent gate; we always need cost data. sessionId-validity check is a privacy belt-and-suspenders so malformed/spoofed IDs (potentially containing PII) never land in the cost table.

### Section: /api/session/summary token-usage call site (server.js:1413-1431)

- **How it works:** non-streaming variant. After `await anthropicClient.messages.create(...)` returns the awaited response, read `response.usage` directly — entire usage object available at once. No accumulation needed, no streaming machinery.
- **Why simpler than §6:** streaming hands you data in pieces (split across events); non-streaming hands you the entire response object as ONE thing including a single populated `response.usage` field. The 0-init counters in §1 + the event-dispatch in §2 exist *only because* streaming gives data in pieces.
- **This is the pattern Agent 2's synthesis endpoint will copy** — non-streaming, tool-use, single `response.usage`.

### Section: /api/session/continue-summary token-usage call site (server.js:1486-1501)

- **How it works:** identical to summary's pattern. Only meaningful differences: `endpoint: 'continue-summary'` label (drives per-endpoint cost breakdown in `/api/admin/token-usage`) and the error log label.

### Section: /api/session/audit token-usage call site (server.js:1581-1597)

- **How it works:** same non-streaming `response.usage` pattern.
- **Caching update 2026-05-06:** the audit endpoint's prompt was previously passed as a bare string for `system` (no caching). Today changed to `system: [{ type: 'text', text: auditPrompt, cache_control: { type: 'ephemeral' } }]` matching summary's shape. Cache_create will be non-zero on first session-end after a 5-min idle, cache_read on subsequent ones within TTL. Pays off when sessions cluster (e.g. BYU pilot class period).

## Patterns added 2026-05-06

- **Stream-with-side-channel-state** — appears in §1. Generic shape: consume a stream while accumulating metadata that arrives interleaved with the main payload. Counters init at top, fill in as events arrive.
- **Event-type dispatcher inside a stream-consumer loop** — appears in §2. Generic shape: read chunk → parse → switch on `event.type` → handle each shape. Unhandled types fall through silently (forward-compat with sender adding new event types).
- **Stream-completion handshake** — appears in §4. Generic shape: server emits a sentinel "done" event with closing metadata, client uses it to update its own state before the connection closes. Different from the underlying stream's bytes-finished signal.
- **Fault-isolation boundary** (try/catch with `console.error` + no rethrow) — appears in §5 and §6. Generic shape: wrap a persistence operation that *can* throw, swallow + log the error, allow the *next* operation to run. Protects downstream code from contamination, not the user response.
- **Data-classification asymmetry** — appears in §5/§6 contrast. Generic shape: two writes back-to-back, one consent-gated (research artifact about user) and one not (operating cost record about us). Each goes to a different table with different governance.
- **Non-streaming response.usage** — appears in §7-§9. Generic shape: when Anthropic call is non-streaming, await returns whole response object; `response.usage` is single source for all token counters. No streaming machinery needed.
- **Caching strategy decision (frequency × size)** — appears in §9. Generic shape: caching pays off when `(call frequency × content size) > cache-creation penalty`. 5-min TTL means break-even is ~2 calls within 5 min. Inconsistent caching across sibling endpoints is a smell — worth checking whether the inconsistency is intentional or oversight.

## Recognition triggers added 2026-05-06

- When you see `await someAsyncFn({ stream: true })` → think *"await waits for the connection, not the body. Body arrives via the iterator/reader."*
- When you see `const { done, value } = await reader.read()` → think *"object destructuring on Web Streams API reader. `value` is a `Uint8Array` chunk; `done: true` signals stream finished."*
- When you see `new TextDecoder()` + `.decode(value, { stream: true })` → think *"bytes → string for streaming, with `{ stream: true }` for safe handling of split multi-byte chars at chunk boundaries."*
- When you see `if/else` chain on `event.type` inside a stream consumer → think *"SSE event-type dispatcher. Unhandled types fall through silently — forward-compat."*
- When you see `try { ... } catch (err) { console.error(...); }` with no rethrow → think *"fault-isolation boundary. Look downstream — what's it protecting?"*
- When you see `response.usage` on the awaited result (no streaming machinery) → think *"non-streaming Anthropic call. Whole response arrives at once."*
- When you see two near-identical Anthropic call sites differing only in whether `system` is a string vs `[{ ..., cache_control }]` array → think *"caching strategy decision. Frequency × size — does the create-penalty recoup?"*
- When you see two persistence writes back-to-back where one is consent-gated and the other isn't → think *"data-classification asymmetry. Different kinds of data → different governance."*

## What can throw (recognition list — added 2026-05-06)

Quick reference: when you see a `try { ... }` block, scan the body for any of these — those are the throw candidates.

| Category | Examples |
|---|---|
| Filesystem IO (sync) | `fs.readFileSync`, `fs.writeFileSync`, `fs.appendFileSync`, `fs.unlinkSync` |
| Parsing | `JSON.parse`, `new URL(...)`, `new Date(...)` |
| Property access on uncertain values | `obj.foo.bar` when `obj.foo` might be undefined |
| Function calls on uncertain references | `lib.maybeMissing()` when import is broken or typo'd |
| Explicit throws | `throw new Error(...)` — including from libraries you call |
| Awaited rejected promises | `await fetch(badUrl)` — promise rejection becomes a throw inside the await |

Things that DON'T throw (common confusion): `array[outOfBounds]` returns `undefined`, `obj.missing` returns `undefined` (only `obj.missing.x` throws), optional chaining short-circuits, `||` fallbacks swallow nullish.

## Follow-up agenda from 2026-05-06

`👃 smell:` flags (logged for code-smell pass):
- §2 empty `catch {}` is too broad — should distinguish empty-chunk silent-skip from non-empty-parse-error log

`🧪 test:` flags (queued in `summit/v1/notes/test_debt.md`):
- §2 mock-SSE coverage for the three event branches
- §2 empty/malformed chunk handling (after smell fix)
- §5 fault isolation — mock fs.appendFileSync throw, verify token-usage still fires
- §6 chat token-usage integration — spawn server in TEST_MOCK_ANTHROPIC=1 mode, verify both rows land
- Cross-file: chat → token-usage write → /api/admin/token-usage aggregation round-trip
- §9 audit caching now-active — verify cache_read non-zero on second within-5min call

`📚 summit:` flag (queued in `summit/v1/notes/summit_candidates.md`):
- JS async + promises + streaming + how `await` interacts with each. Surfaced 4× in this read.

---

## Step 3 prep cold-read (2026-05-08) — admin draft pattern (targeted)

Targeted cold-read of the per-admin-draft pattern before extending it in step 4 with new A1/A2 draft slots. Three sections: drafts Map + cookie helpers (§1, Recap), `checkAdminPassword` (§2, Audit upgrade — security boundary, untested), POST + DELETE /api/prompt (§3, Recap).

### Top-level lifecycle: how a draft prompt scoped to one admin's browser ends up driving /api/chat

```
1. Admin visits /admin.html (no cookie yet)
2. Admin enters ADMIN_PASSWORD in UI
3. Admin types prompt, clicks Save
4. JS: POST /api/prompt with X-Admin-Password header + body { prompt }
5. Server: checkAdminPassword passes → generate UUID → drafts.set(id, ...) → Set-Cookie header
6. Browser: stores cookie with Path=/
7. Admin visits /chat or anyone using same browser → /api/chat fires
8. Browser: attaches summit_draft_id cookie automatically (Path matches)
9. /api/chat: reads cookie → drafts.get(id) → uses draft as system prompt
10. Cleanup paths: 24h TTL / server restart / admin clicks "Clear Draft"
```

### Section: drafts Map + cookie helpers (server.js:154-187)

- **How it works:** in-memory `drafts` Map keyed by random UUID. setInterval at 1-hour cadence sweeps entries older than 24h. Three helpers: `getDraftIdFromCookie` parses the cookie via regex; `setDraftCookie` writes `Set-Cookie: summit_draft_id=...; Max-Age=24h; Path=/; HttpOnly; SameSite=Lax`; `clearDraftCookie` writes the same with `Max-Age=0` to delete.
- **Why these decisions:** the system has **no user identity** — admin is a single shared password (`ADMIN_PASSWORD`), not a per-user login. Per-browser-UUID is the *substitute* for user identity. The design AVOIDS user accounts entirely. Cheap, no auth backend, no users table, and enough for two admins (Taylor + Scott) to have separate drafts.
- **Two TTLs (kept aligned at 24h):** `DRAFT_TTL_MS` is server-side (Map cleanup); `Max-Age` on the cookie is client-side (browser expiry). They're conceptually distinct — server restart wipes the Map but the cookie survives, producing orphan IDs which §3 handles.
- **Path=/ is load-bearing:** without it the browser wouldn't attach the cookie on /api/chat requests, breaking the whole pattern. Tighter Path scopes the cookie narrower.

### Section: checkAdminPassword (server.js:970-988)

- **How it works:** two stacked guards. (1) If `ADMIN_PASSWORD` env not set → 503 + return false (fail-closed). (2) If `X-Admin-Password` header doesn't match → log to stderr + 401 + return false. All-clear → return true. Caller pattern is `if (!checkAdminPassword(req, res)) return;`.
- **Why these decisions:** function-call (not Express middleware) because (a) admin endpoints live at TWO URL prefixes (`/api/prompt/*` AND `/api/admin/*`) — middleware would need duplicate `app.use()` calls or fragile path matching, (b) explicit at the route definition — reading the route shows the auth check on the next line. Inconsistent with `adminLimiter` which IS mounted as middleware (line 1135) — the codebase mixes both.
- **IP fallback chain `req.ip || req.headers['x-forwarded-for'] || 'unknown'`:** `req.ip` is reliable only if `app.set('trust proxy', 1)` is configured. Behind Render's load balancer without trust-proxy, `req.ip` would be the LB's IP, so `x-forwarded-for` (which the LB adds with the real client IP) is the real source. `'unknown'` keeps the log line printable if both are missing.
- **Open question / verify:** `app.set('trust proxy', 1)` not seen in the read regions. Need to confirm it's set elsewhere or IP-logging is wrong on Render.

### Section: POST + DELETE /api/prompt (server.js:990-1029)

- **How it works:** GET reads the live prompt (after auth). POST validates `prompt` is a non-empty string, gets the draft ID from the cookie (regenerates fresh UUID if cookie missing OR ID is orphan), writes to Map with `createdAt: Date.now()`, sets cookie. DELETE pulls the cookie ID, deletes from Map (if present), clears the cookie.
- **Why these decisions:** the **regenerate-on-orphan** branch (`if (!draftId || !drafts.has(draftId))`) handles the post-server-restart case smoothly — admin's stale cookie doesn't error; it just gets a fresh ID. UX: admins don't have to manually clear cookies after every deploy. Idempotency: POST always succeeds in establishing a draft, regardless of prior state.
- **Cookie set in ALL three POST cases:** (1) no prior cookie → first-time set, (2) orphan cookie → overwrite stale ID, (3) live cookie → re-set same value to **refresh Max-Age**. Case 3 looks redundant but is the "TTL refresh on activity" pattern — keeps actively-edited drafts alive past the original 24h window.

## Patterns

- **Per-client scope without user accounts** — appears in §1 + §3 (`server.js:154-187`, `1006-1020`). Generic shape: server generates opaque UUID → client stores as cookie → server keeps state in Map/DB keyed by UUID. Trades user-identity for opaque-token-per-browser. Same shape as anonymous shopping carts, A/B test bucketing, guest-mode UX.
- **Guard clause auth check** — appears in §2 + every admin route (`server.js:970-988`, called from `992`, `1007`, `1024`, etc.). Generic shape: `if (!check(req, res)) return;` at the top of route handler; check function writes the error response and returns boolean. Trades middleware's centralization for explicitness at the route definition.
- **Fail-closed config gate** — appears in §2 (`server.js:972-975`). Generic shape: missing required config → return error rather than skipping the check or defaulting to "feature disabled." Treats missing config as "feature unavailable," not "feature passes through."
- **TTL refresh on activity** — appears in §3 (`server.js:1017`). Generic shape: re-call `setCookie(name, sameValue, freshMaxAge)` on every write so active use bumps the expiry forward. Without it, an actively-edited draft would expire mid-session at the original Max-Age.
- **Regenerate-on-orphan** — appears in §3 (`server.js:1012-1015`). Generic shape: `if (cookie missing OR cookie.id not in store) { generate new id }`. Handles server-restart / TTL-eviction smoothly without forcing the user to manually clear state.
- **In-memory Map with TTL cleanup** — appears in §1 (`server.js:160-168`). Generic shape: setInterval sweeps stale entries on a cadence shorter than the TTL itself. Map dies on process restart — orphans handled at read-time by the regenerate-on-orphan partner pattern.

## Recognition triggers

- When you see `crypto.randomUUID()` + cookie + Map → think "per-client scope without user accounts." Trades user-identity for opaque-token-per-browser.
- When you see `Path=...` on a `Set-Cookie` header → that's the BROWSER's filter for which requests include the cookie. Tighter Path = narrower scope. `Path=/` = everywhere on this domain.
- When you see `if (!check(req, res)) return;` at the top of a route handler → that's the **guard clause** pattern. Same role as middleware (gate the route) but explicit per-route.
- When you see `setCookie(...)` called unconditionally on a write operation → it's a **TTL refresh** pattern. Re-setting bumps Max-Age forward. Common for "active-use extends session" UX.
- When you see `req.ip || req.headers['x-forwarded-for']` in Express → that's the "real client IP behind a proxy" pattern. The fallback exists because `req.ip` is only trustworthy when `trust proxy` is configured.
- When asking "where do I store this client-side?" → if the SERVER needs it, use a cookie (auto-attached). If only the CLIENT needs it, use localStorage (no HTTP overhead, no auto-attach).

## Open questions / gaps

- **Trust-proxy verification:** `app.set('trust proxy', 1)` not seen in the read regions. Confirm it's set elsewhere in server.js or that Render's IP-handling makes the fallback chain do the right thing.

## Follow-up agenda from 2026-05-08

`🧪 test:` flags (queue in `summit/v1/notes/test_debt.md`):

- §1 TTL cleanup — verify expired entries get deleted by the setInterval sweep. Counter-example: someone changes `>` to `<` in `now - d.createdAt > DRAFT_TTL_MS`, entries stop expiring, Map grows forever.
- §1 Cookie-name regex anchor `(?:^|;\s*)` — verify it prevents `not_summit_draft_id=` matching. Counter-example: someone simplifies to `/summit_draft_id=([^;]+)/`, cookies like `not_summit_draft_id=evil; summit_draft_id=real` return `evil`.
- §2 Missing `ADMIN_PASSWORD` → 503. Counter-example: `if (!adminPassword)` flipped to `if (adminPassword)` — admin endpoints become wide open when env unset.
- §2 Wrong password → 401. Counter-example: `provided !== adminPassword` flipped to `==` (or `===`) — auth becomes inverted.
- §2 IP-fallback / trust-proxy on Render — verify the IP logged in the console.warn is the real client IP, not the load balancer's.
- §3 POST with non-string prompt → 400. Counter-example: `typeof prompt !== 'string'` changed to `!prompt`, objects/arrays slip through.
- §3 Orphan-cookie regeneration — POST a draft, simulate server restart (clear Map manually), POST again → expect a NEW draftId in the response cookie, not the original. Counter-example: someone removes the `!drafts.has(draftId)` half of the regen condition; orphan IDs get reused silently.

`👃 smell:` flags (logged for later code-smell pass):

- §2 non-constant-time password comparison (`provided !== adminPassword`). Practical risk near-zero (rate limiter caps at 10 fails / 15 min, password is short). DEFER. Swap to `crypto.timingSafeEqual()` if Summit ever switches to per-user tokens.

`⚠ bug:` flags:

- §1/§3 (low severity, future-relevant) `res.setHeader('Set-Cookie', ...)` overwrites any prior `Set-Cookie` header on the same response. Fine today (only one cookie per response). When step 4 adds a second cookie (e.g. separate Agent 1/Agent 2 draft cookie if that path is taken), switch to `res.append('Set-Cookie', ...)` to avoid silent overwrite.

`⚠ ops:` flags:

- §2 verify `app.set('trust proxy', 1)` is set somewhere in server.js (not seen in the read regions). If not set on Render, IP-logging on auth failures is wrong (logs the LB's IP, not the attacker's).

