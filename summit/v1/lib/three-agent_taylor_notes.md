# lib/three-agent.js — taylor-notes (light)

Cold-read 2026-05-12, fresh-watched calibration. Full narration skipped — Taylor Drove the design, watched implementation land, saw 14/14 tests green. This file captures the durable output: recognition triggers from the read.

For the full architecture + locked decisions, see `summit/v1/notes/Three_agent_design.md`.

## Recognition triggers (from this read + the diff cold-read on /api/chat)

- **One-line defaulter function** (`return x?.y ?? default`) → **"extract for testability + single source of truth" pattern.** The function body is trivial; the value is having a testable boundary. Used by `resolvePhase`.
- **`if (cheap_check) return false;` then an array scan** → **fast-out predicate pattern.** Avoid O(n) work when an O(1) check can rule out the case. Used by `hasEndIntakeToolUse` (stop_reason check before .some()).
- **`arr.some(x => x && x.prop)`** → **defending against null/undefined ELEMENTS** even when the array container is valid. Different protection from `Array.isArray(arr)`. Used in `hasEndIntakeToolUse`'s content-block scan.
- **Function wrapping a third-party lib, returns `{ok: bool, data?, errors?}`** → **normalized-result-wrapper pattern.** Hides quirky API (e.g. Ajv's side-effect `.errors` field), gives callers a stable contract. Avoids try/catch for expected failures. Used by `validateGameplan`.
- **`if (!x) { console.error(...); } const safe = x ?? default;`** → **log-and-degrade pattern.** Right in hot user-facing paths where invariant violations are unlikely-but-survivable. Wrong for security/correctness boundaries (those should throw). Used by `buildA3SystemPrompt`'s null-gameplan guard.
- **`async function fn({ ...deps })` where deps are functions/objects** → **dependency injection for testability.** Tests pass stubs, production passes real ones. Same function body. Used by `synthesizeAndStore` (callTool, db).
- **`let x = default; try { x = expensive(); } catch { /* keep default */ }`** → **fail-safe-default pattern.** Used when the operation is non-critical AND a sane fallback exists. Used by /api/chat's session-phase read (DB read failure → default to 'intake').
- **`_rowToWhatever()` in a Node DB layer** → **shape mapper** (snake_case DB → camelCase JS, plus optional filtering of fields). Used by `_sessionRowToMeta` in db.js.

## Patterns Anthropic-specific (gotchas captured in DEBUGGING.md)

- `input_schema` does not support top-level `allOf`/`oneOf`/`anyOf` — Anthropic rejects 400. Strip before sending. Nested oneOf inside properties IS fine. Used in `getGameplanTool`.
- Sonnet 4.6+ rejects conversations ending with an assistant message ("does not support assistant message prefill"). Any new Anthropic call site invoked post-assistant-turn must append a synthetic trailing `{role: 'user', content: '...'}` (content is plumbing — `tool_choice` forces the tool regardless). Used in /api/chat's synthesis path + summary/audit/continue-summary endpoints.

## Open question (deferred from §0 of design doc)

- `messages.intake_phase` column exists but writes are deferred. Populate IF/WHEN A1's prompt emits sub-phase tags (`priming` / `surfacing_domain` / `finding_ceiling` / `zero_knowledge_protocol`) — Scott's call.

## Diagnostic logging in synthesizeAndStore (added 2026-05-12 during debug)

When synthesis fails, stderr logs:
- "attempt N: A2 returned no produce_gameplan tool_use block. Content types: ..." — if Anthropic returned text instead of a tool call
- "attempt N: Ajv validation failed. Errors: [...] Gameplan A2 produced: {...}" — if validation rejected the candidate

Greppable as `[synthesizeAndStore]` in Render logs.
