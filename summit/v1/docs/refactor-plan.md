# Pilot-slice refactor plan (Design B)

For Claude sessions running the build. Taylor's rulings are in the `rulings` ledger (shared-todos) — ids cited below. Every step is a PURE MOVE unless a rule below says behavior changes: pin with contract tests first, the pilot code tier must keep its exact green/red set, the full gate must pass.

Process per batch: build steps back to back (each branch cut from the previous step's branch) → Taylor's /trace across the batch → one /teach-cto question → /note → land the batch (merge to main = staging). Ruling #115 (lean loop), #121 (two batches).

| Step | Module(s) | Status | Rules that must hold |
|---|---|---|---|
| 1 | AI gateway, prompt registry | landed 2bb4c57 | opt-in-only drafts (X6); no new raw-SDK callers (L19) |
| 2 | Probe engine + Gap-Finder mode | landed 722d4ff | Taylor's 8 rules (link returns to own probe; owner preview fresh; agreements gate at every door; locked disclosed_mode; answer firewall; score exactly once + recovery; class report people-not-sessions, gap chart at 5; engine never decides pedagogy) — #84–#87, #94, #103–#108, #111 |
| 3 | Vendor adapters (behind the gateway) | landed 722d4ff (flag SCHOOL_AI_SETTINGS_ENABLED off; apply migrations 109 then 110 to staging + prod before configuring any school) | #117: Summit's AI by default; a school may plug in its own vendor (Anthropic or OpenAI first) with its own API key, then pays subscription only (no usage billing); own-vendor outage → "try again shortly", never a silent fallback to Summit's vendor; one shared prompt Scott edits, adapters add vendor phrasing; no new data promises. Also closes the 6 legacyRawClient() sites and /api/chat's raw stream. |
| 4 | Material authoring (carve job out of server.js) | NEXT — deferred 2026-10-06 until the pilot reds are fixed | #118: a student keeps the questions they started with even if the probe is rebuilt (pin the payload at start); only the owner publishes/deletes. |
| 5 | Learner record | queued, batch 2 | #119: consent always from the account (#101); withdrawing research consent hides past sessions from research views too. One writer per piece of session data where possible. |
| 6 | Schools & access | queued, batch 2 | #120: a school license unlocks full Summit for its students; probes always free; membership via the school's access code (email domain later). |
| 7 | Courses & class reports | queued, batch 2 | #121: independent course items, no required order; only the professor sees class reports. |

Behavior changes inside a refactor step (#117 vendor choice, #118 payload pinning, #119 retroactive consent hiding, #120 license unlock) are built as SEPARATE commits from the move, each with a failing-first verify test, so the move commits stay provably behavior-neutral.

Follow-ups logged from reviews (not part of the pure moves):
- OPEN RULING for Taylor: when a school uses its own AI, does the PROFESSOR's work (probe-carve.js, concept-tagger.js, probe-design-chat.js, decompose) also run on it? Claude recommends yes (#117 'subscription only' + material stays off other vendors). Today it stays on Summit's AI.
- Batch 1 landed without its /teach-cto question and /note — do them when convenient.
- A school outage still uses up a parked re-carve request's own retries (recarve-drain).
- Step 2 intent-check: if the material's settings read fails, the browser-sent mode picks the variant for that turn (pre-existing on main). Before a second mode ships: lock the mode on the session at creation (like disclosed_mode) and fall back to the base Prober on a failed read.
- Other open worktrees (`pilot-money`, `pilot-board-truth`, `carve-cache`) are 3 weeks stale and none of their commits touch lib/probe-v2.js (checked 2026-10-06), so they won't conflict with the engine move; rebase onto main before any of them lands.

Architecture guide: keep a "to change X, start here" table updated as each step lands (docs/architecture-guide.md).
