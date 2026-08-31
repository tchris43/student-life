# Technical Work Summary — Taylor Christensen (as of 2026-08-17)

Source of truth: the `student-life` repo. Numbers below are counted from the codebase, not estimated. Two shipped products (Summit, Momentum/upShift) plus supporting infrastructure.

---

## 1. Summit — AI tutoring platform (primary system)

**Stack:** Node.js / Express 5, vanilla-JS SPA frontend, Supabase (Postgres + Auth), Anthropic Claude API, Stripe, deployed on Render with auto-deploy from `main`.

**Scale:** ~61,000 lines of JavaScript. `server.js` ~9,700 lines, `db.js` ~5,500 lines, 40+ extracted domain modules under `lib/`. **90 HTTP endpoints. 84 SQL migrations. 129 test files. 639 commits.**

### 1.1 Multi-agent LLM orchestration

Summit is not a single chat wrapper — it is a pipeline of **25+ distinct prompted agents** (`prompts/*.md`), each with its own role, tools, and output contract: intake agent, teaching-loop agent, gap-finder, scorer, decomposer, curriculum architect, prober, fluency drill, lecture outliner, transfer-close agent, and more.

- **Phase-aware routing.** A single `/api/chat` endpoint resolves which agent prompt to load from persisted session phase (`lib/three-agent.js`), so one streaming handler serves multiple agents without branching at the transport layer.
- **Tool-use as a state signal.** Agents signal phase transitions by emitting an Anthropic `tool_use` block (e.g. `end_intake`); the server detects `stop_reason === 'tool_use'` plus a named tool block and advances session state. Defensive against malformed/partial messages.
- **Structured-output validation.** LLM JSON is validated with **Ajv against compiled JSON Schemas** (`schemas/gameplan.json`) before it is trusted, persisted, or rendered. Schema compilation happens at require-time so a bad schema fails loudly at boot rather than silently at runtime.
- **Graceful degradation over hard failure.** The scoring agent emits a `_degraded` marker rather than throwing when model output drifts, making a prompt regression queryable after the fact instead of taking down sessions.

### 1.2 Streaming / SSE

Three independent **Server-Sent Events** endpoints stream model output token-by-token to the browser. Standardized the streaming contract across five call sites as "an object exposing `toReadableStream()` whose chunks are JSON-serialized Anthropic event objects" — which is what made the provider abstraction below possible without touching any consumer.

### 1.3 Provider abstraction — Anthropic ⇄ local Ollama

`lib/llm-provider.js` (~320 lines): a shim that translates an already-constructed Anthropic request body into Ollama's `/api/chat` shape and translates the response back into Anthropic's event shape, so **no call site knows which provider is live.** Activated only by `LLM_PROVIDER=ollama`, so production is untouched by construction. Provider-specific fields (`cache_control`, `thinking`, `output_config`) are explicitly dropped rather than mistranslated. Purpose: run the whole system locally at zero API cost for plumbing tests.

### 1.4 Cost and performance instrumentation

- Per-call **token-usage telemetry** (`token-usage.js`): input/output/cache-read/cache-write tokens, latency, **time-to-first-token**, reasoning-effort tier, and model — written fire-and-forget so telemetry never blocks a user response. Falls back to CSV when the DB is disabled.
- **Cost computed at read time, not write time**, against a versioned `model-prices.json`. Historical rows re-price automatically when vendor pricing changes instead of being pinned to the price at logging time.
- **Anthropic prompt caching** wired at 11 call sites in `server.js` plus the probe and replay paths, cutting repeated-context cost on long sessions.

### 1.5 Prompt-engineering replay harness

An offline **replay harness** (`lib/replay-worker.js`, `replay-agents.js`, `replay-decompose-diff.js`) re-runs candidate prompt variants against recorded real transcripts, calling the API directly without creating sessions or writing to production tables. Enables A/B measuring a prompt edit against a live baseline for cents before it ships — treating prompts as a testable artifact rather than a subjective rewrite.

Paired with `agent_feedback` / `agent_fix_attempts` tables that require a `prompt_hash` and a non-empty `verification_method` before a fix can be marked as working — evidence-gated, not claim-gated.

### 1.6 Long-document processing — map-reduce decomposition

Uploaded course material (PDF / DOCX / PPTX via `pdf-parse`, `mammoth`, `officeparser`) is decomposed into a structured learning graph. Because sources exceed a single context window, this runs as a **map-reduce**: split → per-chunk decompose → merge, with `lib/source-truncate.js` handling budgeting and `scripts/measure_chunk_output_headroom.js` empirically measuring output headroom per chunk rather than guessing. Includes a retry path with a **per-learner spend ceiling** and a source-content hash so identical re-uploads don't re-bill.

### 1.7 Classifiers and evaluation

- `lib/close-detector.js` — a classifier detecting whether a teaching loop actually closed a knowledge gap. Shipped **dark behind a flag** and gated on a **precision backtest against real historical transcripts** (`tests/backtest_close_detector.js`), on the principle that unit tests prove wiring while only an eval proves judgment.
- `tests/eval_fluency_card_judge.js` — same pattern applied to the flashcard judge.

### 1.8 Auth, payments, and access control

- **Supabase JWT auth middleware**: reads `Authorization: Bearer <jwt>`, validates via `supabase.auth.getUser()`, attaches `req.user_id`. Designed to degrade cleanly on absent / expired / **corrupted** sessions — a corrupted stored token previously trapped users in an unescapable login loop, fixed by purging local auth state *before* redirecting and pinning the auth SDK version.
- **Stripe** checkout + webhook handling, a credit/entitlement model, and a paywall-bypass grant implemented as a SQL function with a matching revoke.
- **Four separately-tuned rate limiters** (general API, demo, course-join, admin) rather than one global limit.
- **Consent-filtered Postgres views** behind a dedicated restricted `scott_research` role, so a research collaborator can query learner data only where consent was granted — enforcement at the database role level, not in application code.

### 1.9 Testing and deploy gating

- Custom **deploy-gate runner** (`tests/run-gate.js`) wired to `npm test` and a `pre-push` git hook. It owns the mock-server lifecycle itself so the gate can't fail for setup reasons and tempt someone into disabling it. Handles Windows process-tree teardown (`taskkill /T /F`, since `SIGTERM` is silently ignored by Node children on Windows) and cleans up on `exit`/`SIGINT`/`SIGTERM` so a zombie process can't hold the port.
- **Tiered test strategy**: unit tests, server-tier integration tests against a mocked Anthropic, Playwright browser tests, and a separate **live-API tier** gated behind an explicit env-var opt-in and excluded from the deploy gate.
- ESLint (flat config) + `tsc --noEmit` typechecking over JS.
- Documented testing discipline: tests must fail first for the right reason; retroactive characterization tests require a written counter-example (the exact change that would break them) or they get deleted as theater.

### 1.10 Engineering process (self-designed)

Authored a written engineering protocol governing how AI-written code enters the codebase: spec → surfaced-decision plan → implementation → automated intent-check review → blast-radius pass over every consumer of a changed shared surface → contract test pinning the invariant. Codified a Drive/Watch/Review tiering that decides per-change whether the human writes it, watches it, or cold-reads it after. Includes an explicit "honest floor" section naming what the process does *not* catch.

---

## 2. Momentum (upShift) — shipped Chrome extension

**Manifest V3 Chrome extension**, published, at v0.1.1.

- **Reads Canvas and BYU Learning Suite** assignment data via their APIs (`canvas_api.js`, `ls_api.js`) using cookie-scoped host permissions.
- **LLM workload estimator** (`estimator.js`): batches assignments (12 per prompt), runs up to 6 concurrent requests, and constrains the model with a declared JSON response schema.
- **Deterministic preprocessor** (`preprocessor.js`) that strips structural noise and profiles courses *before* the LLM call — a deliberate migration of work out of the prompt and into code, which shrank the prompt and eliminated two LLM calls (documented as prompt version v2.0).
- **Cloudflare Worker proxy** (`worker/`, Wrangler-deployed) so the Gemini API key lives as a Worker secret instead of shipping inside the extension.
- **Scheduler** that lays estimated work across a week.

### Eval infrastructure for the estimator

A real regression pipeline, not spot-checking: a **golden dataset** (`golden_dataset.json`), `run_regression.js`, `compare_runs.js` for run-over-run diffing, `run_full_pipeline.js`, a browser-based `pipeline_viewer.html` for inspecting runs, and `ingest_feedback.js`, which converts real user feedback exports into new regression fixtures — closing the loop from production complaint to permanent test case.

---

## 3. Cross-cutting infrastructure

- **Shared LLM knowledge wiki** on Supabase (`wiki_sources` / `wiki_pages` / `wiki_changelog`) with Postgres **full-text search** (`websearch_to_tsquery`), read and written by two collaborators' AI agents over MCP. Immutable sources, recompiled pages, append-only changelog.
- **MCP (Model Context Protocol) server integration** for Supabase, driving a shared task/coordination database between collaborators with no application code.
- **Custom Claude Code harness**: authored agent definitions (`intent-check`), skills (cold-read, prediction-drill, trace, debug), and `PreToolUse` hooks — including an auth-boundary hook that automatically surfaces a security checklist when an edit touches session/token/redirect code.
- Structured **symptom → cause debugging documentation** (`DEBUGGING.md` per product), maintained as the first-read artifact during incidents.

---

## Resume-ready one-liners

- Architected and shipped a 61k-LOC multi-agent LLM tutoring platform (Node/Express, Supabase, Anthropic API) with 90 endpoints, 84 schema migrations, and a 129-file test suite behind a mandatory pre-push deploy gate.
- Designed a provider-abstraction layer letting the entire system run against a local model instead of a paid API with a single env var and zero call-site changes.
- Built an offline prompt-replay harness that A/B tests prompt changes against recorded production transcripts, turning prompt engineering into a measured process with a real baseline.
- Instrumented per-call LLM cost/latency/TTFT telemetry with read-time cost computation, so historical spend re-prices automatically against vendor pricing changes.
- Shipped ML-judgment features dark behind flags gated on precision backtests over real historical data — unit tests prove wiring, evals prove judgment.
- Implemented DB-role-level consent enforcement (restricted Postgres role + consent-filtered views) so research access to learner data is enforced by the database rather than by application code.
- Published a Manifest V3 Chrome extension integrating Canvas + Learning Suite APIs with an LLM estimator behind a Cloudflare Worker key proxy, plus a golden-dataset regression pipeline that converts user feedback into permanent test fixtures.

---

## One flag before this goes anywhere public

`upShift/v1_dev/extension/estimator.js:20` has a hardcoded 64-char client token committed in plaintext. It's already annotated in-code as "scrapable by anyone determined — only filters casual bots," and the real Gemini key is safely a Worker secret, so severity is low. But if this repo ever goes public or gets linked from a resume, rotate it and inject it at build time first.
