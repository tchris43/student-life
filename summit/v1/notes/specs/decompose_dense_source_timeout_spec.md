# SPEC — Decompose survives dense sources (shared-todo #361)

Status: Decision 1 RULED AND BUILT (Taylor, 2026-09-11). Decisions 2 and 6 await Scott.
Decisions 3, 4, 5 not built — see "What was actually built" below, which corrects two
claims in the decision list. Scott-originated todo; drafted per CLAUDE.md
§ "Scott-originated todos — draft the spec, tag every gap".

Source row: shared_todos #361, filed 2026-09-11 by Scott (via Claude).
Reality-check: run 2026-09-11, repo main @ c0a73d9 + live DB.

---

## The diagnosis Scott did not have

Scott's row proposes two fixes: a larger per-decompose timeout budget, and/or
automatic input chunking. **The evidence supports neither as stated.**

What the live `projects.decompose_diag` rows show, across all five failed
projects (Isaiah 53, 19 attempts, 2026-09-11):

| project | reason | model_ms | heartbeats | chunk |
|---|---|---|---|---|
| 69298385 | model_timeout | 311,903 | 11 | 0 of 1 |
| 32423447 | model_timeout | 315,651 | 11 | 0 of 1 |
| ee7a1110 | model_timeout | 304,797 | 11 | 0 of 1 |
| 3635c086 | model_timeout | 301,299 | 10 | 0 of 1 |
| 0fa07d78 | model_failed  | 975     | 2  | 0 of 1 |

Compare a SUCCESS on 2026-09-10 (project 2767e9e2): `model_ms = 343,811`.

Three facts follow:

1. **There is no call ceiling being hit.** A 344s call succeeded; 301–316s calls
   failed. The only timer on this path is
   `MODEL_STREAM_IDLE_TIMEOUT_MS = 90 * 1000` (decompose-runner.js:190, passed as
   `idleTimeoutMs` at :1087) — an **idle** timer that aborts after 90s of total
   SSE silence. The SDK's own 600s request timeout is cleared once headers
   arrive, and the runner is fired detached from any HTTP request
   (server.js:8808), so no Render request timeout applies at all.
   → The failures are **stream stalls**: ~210s of streaming, then 90s of silence,
     then abort at ~300s. "Raise the budget" is the wrong shape of fix; the
     question is how long a silent Opus deserves before we give up.

2. **Chunking is inert at these sizes and always was.** `CHUNK_TARGET = 75000`,
   `CHUNK_MIN = 40000`, `CHUNK_MAX = 85000` (source-truncate.js:244-246);
   `planChunks` returns a single chunk at or under CHUNK_MAX (:288). Isaiah 53 at
   17.5K / 11.9K chars is ~5x below the trigger — hence `chunk: {index:0,total:1}`
   on every row. The map-reduce + reconcile stitch is fully built and live
   (decompose-runner.js:760-821); it has simply never fired for anything Scott
   uploaded. The thresholds are hardcoded: `planChunks` accepts overrides
   (:292-296) but production passes none (:760).

3. **The `model_failed` row is a different bug wearing the same label.** It died
   after 975ms of model time — an API error, not a stall. Both reasons are set in
   one catch block discriminated by constructor name (:1104-1114), and both feed
   the same retry ladder. Ruling #33 (2026-09-08) says retry count is keyed on
   what the failure says about the next attempt's odds — so these should not share
   a cap.

**Scott's ask (c) — "must fail CLEANLY, never write a partial
master_decomposition" — is ALREADY TRUE and needs no build.** The write is one
atomic UPDATE of prose + decomposition + links (`db.js:2976-3000`,
`setProjectDecomposeOutput`), reached only at decompose-runner.js:851 after the
empty-payload check (:1130), the fail-closed validator-unwired check (:1161-1165)
and the #258 payload validator (:1166-1187). A truncated response lands as a
MISSING tool block, never a partial one (:566-574). No code path writes
`master_decomposition` outside that one function. Tell Scott this on the row.

---

## WHAT

A dense source that the model streams slowly — with long silent stretches while
it reasons — must be able to decompose, instead of being killed mid-generation by
a stall watchdog tuned for a dead connection. When it genuinely cannot finish, it
must still fail cleanly (already true) and must not burn a fresh full-price carve
on material it has already failed on identically.

## WHY

Until this is fixed the densest back-half chapters cannot be authored into Summit
at all. Scott's own framing: "the Suffering Servant is the hardest of the set."
Every retry runs Opus to an abort and pays for the tokens — ~19 attempts on this
one chapter. Reynolds' fall pilot runs on the current probe path, so this is not
pilot-blocking today, but it blocks Scott authoring the material the pilot needs.
[SCOTT] to confirm product priority — his row says "[Scott to confirm product
priority]" and he has not.

## Acceptance criteria (Given / When / Then)

- **AC1.** Given a source that streams with silent stretches longer than the
  current 90s, when it is decomposed, then the carve completes and
  `decompose_status = 'ready'` — rather than aborting with `model_timeout`.
- **AC2.** Given a decompose that genuinely cannot finish, when it aborts, then
  `master_decomposition` is still null and `decompose_status = 'failed'` with a
  reason. (Already true — this AC is a REGRESSION GUARD, not new work.)
- **AC3.** Given a `model_failed` that died in under ~2s, when the retry ladder
  runs, then it does not consume the timeout-specific attempt cap.
  [TAYLOR] — see Decision 3.
- **AC4.** Given a byte-identical re-upload of a source that already has a stored
  carve, when it is re-submitted, then no new model call is made.
  [TAYLOR] — see Decision 5.
- **AC5.** Given the idle timeout is changed, when an operator needs to tune it
  without a deploy, then it is readable from the environment.

## Failure cases

- **Stream never resumes.** Raising the idle timeout converts a fast failure into
  a slow one and multiplies the token burn per attempt. Bounded by the existing
  attempt ceilings (below) but the per-attempt cost rises.
- **Empty / first-use.** No behavior change; the empty-payload check at :1130
  already returns `empty_decompose` without storing.
- **Concurrent.** `scheduleProjectDecompose` unconditionally clears the stored
  carve before re-running (:1340-1347) — interacts with Decision 5.
- **Partial failure.** Covered by AC2, already guaranteed.
- **Abandoned/resumed.** The reaper synthesizes `process_lost` (:536-559).

---

## What already exists (do not rebuild)

| Thing | State | Evidence |
|---|---|---|
| Clean-fail / no partial write | SHIPPED | db.js:2976-3000; decompose-runner.js:851, :1130, :1161-1187 |
| Map-reduce chunking + reconcile | SHIPPED but inert below 85K chars | decompose-runner.js:760-821; source-truncate.js:244-246 |
| Retry ceiling | SHIPPED, tighter than Scott expects | MAX_AUTO_ATTEMPTS=3 (:220); **MAX_TIMEOUT_ATTEMPTS=2** (:248, commit 207160f); MAX_TOTAL_ATTEMPTS=9 lifetime (:275) |
| Budget reset on new source hash | SHIPPED | :1315-1330, migration 079 |
| Upload blocks session on failure | SHIPPED | server.js:3140 (409 decompose_pending), :8121-8135; public/onboarding/project.html:624-665 |
| decompose_reason taxonomy | SHIPPED | decompose-runner.js:80-134 |
| Opus 5 @ effort medium, streaming | SHIPPED | decompose-runner.js:1071-1072, commit ecd5dc0 |
| Source-hash CACHE (skip the carve) | **NOT BUILT** — the hash column only gates the attempt budget | db.js:2587, :3076; decompose-runner.js:1316-1329 |

---

## PLAN — decision list

### Decision 1 — What replaces the 90s idle timeout? [TAYLOR]

The watchdog is killing live generations. Options:
- (a) Raise `MODEL_STREAM_IDLE_TIMEOUT_MS` to 180s and add an env override.
- (b) Add an absolute wall-clock cap alongside the idle timer.
- (c) Leave it and chunk instead (Decision 2).

**Recommendation → (a), 180s + `DECOMPOSE_IDLE_TIMEOUT_MS` env override.**
Cheapest thing that could work, one constant, and the existing attempt ceilings
(2 timeout attempts, 9 lifetime) already bound the token burn. The diag rows will
then say whether stalls resume or run forever — which is the fact needed to rule
Decision 2. Shipping (a) first makes (b)/(c) an evidence-based call instead of a
guess.

**This is the only fork that blocks the build.**

### Decision 2 — Should dense sources chunk below 85K chars? [SCOTT]

Lowering `CHUNK_MAX` so a 17.5K source splits is a **carve-quality** question, not
a plumbing one: how small a chunk may get before the reconcile stitch degrades the
decomposition. Nothing in the code keys on density, only on char count.

**Recommendation → do NOT lower it yet.** Ship Decision 1, re-run Isaiah 53, and
only chunk if it still stalls. Chunking a chapter that fits in one pass risks
splitting a verse-by-verse argument across the stitch, which is exactly the
material whose cross-referencing Scott identifies as the hard part.

### Decision 3 — Split the `model_failed` bucket off the timeout ladder? [TAYLOR]

A 975ms API error and a 300s stall share one catch block (:1104-1114) and one
retry ladder. Ruling #33 says the cap is keyed on the failure's odds, not its
bucket.

**Recommendation → yes, give `model_failed` its own cap (3), leave `model_timeout`
at 2.** Small, and it stops a transient API blip from burning the timeout budget.
[ASSUMED] the two are genuinely distinguishable at :1104-1114 — the constructor
check already separates them.

### Decision 4 — Add an idle watchdog to the in-handler Architect carve? [TAYLOR]

`lib/curriculum-designer.js:1331` runs the same Opus-5 carve with **no
`idleTimeoutMs`** — unbounded the way the runner was before 2026-09-04.

**Recommendation → yes, same constant, same PR.** It is the identical stall
surface and will fail the identical way the first time someone uses that path on
dense material. [ASSUMED] plumbing, no pedagogy attached.

### Decision 5 — Cache the carve on source hash? [TAYLOR]

`decompose_budget_source_hash` exists but does the opposite job — it decides
whether a re-upload earns a fresh attempt budget (:1322-1329). It never
short-circuits. Scott's row flags this: V2/v3 share hash d0362d0b, v4/v5 share
9180db00, and each re-ran the model from scratch.

**Recommendation → defer, and say so on the row.** Every repeat here was a repeat
of a FAILURE, and a failure cache would have blocked the retries Scott wanted. A
success cache is real value but is its own todo, and it collides with
`scheduleProjectDecompose` clearing the stored carve at :1340-1347.

### Decision 6 — Lower `effort` for dense sources? [SCOTT]

`output_config: { effort: 'medium' }` (decompose-runner.js:1071). Lower effort
would stall less and carve worse.

**Recommendation → no, and do not raise it either.** Out of scope for this fix;
raise only if Decisions 1+2 both fail. Carve quality is Scott's to judge.

---

## What was actually built (2026-09-11) — and two corrections

**Built: Decision 1 only**, plus one addition not in the original list.
- `MODEL_STREAM_IDLE_TIMEOUT_MS` 90s -> 180s, read from `DECOMPOSE_IDLE_TIMEOUT_MS`,
  clamped to 30s-600s. Out-of-band and unparseable values fall back to the default with
  a loud log — `DECOMPOSE_IDLE_TIMEOUT_MS=180` (the seconds-for-ms slip) would otherwise
  arm a 180ms watchdog and reproduce this exact bug.
- **ADDITION — `decompose_diag.stalls`**, an array of one sample per attempt carrying
  `streamed_ms`, `events`, `idle_ms`, `attempt`, `at`, fed by a new `onIdleAbort`
  callback on `callModelWithTool`. Not in the original decision list, added because
  without it the 180s change is UNTESTABLE: `timings_ms.model` is streamed-time plus the
  idle window, so it cannot tell a stream that died at 3s from one cut off at 210s, and
  the next failure would read exactly like the previous nineteen. An array rather than a
  slot because the diagnostic question is whether independent attempts stall at the SAME
  point — the clustering at 301-316s is what proved the watchdog was cutting off live
  generations.

**CORRECTION 1 — Decision 3 was already shipped.** The decision list said `model_failed`
and `model_timeout` "share the same retry ladder". They do not: `MAX_TIMEOUT_ATTEMPTS = 2`
(decompose-runner.js:248, commit 207160f) already separates them, and `model_failed`
already takes the general `MAX_AUTO_ATTEMPTS = 3`. Nothing to build. Scott's
6-attempt `model_failed` project is explained by learner retry presses against the
9-attempt lifetime cap, not by a shared ladder.

**CORRECTION 2 — Decision 4 was scoped wrong.** It claimed "same constant, same PR". It
is not: `lib/curriculum-designer.js:1331` consumes its stream through
`toReadableStream()` and a reader loop, not through `callModelWithTool`'s `streamEvent`
watchdog, so it needs its own idle timer around the read loop. That is a live SSE path
with a browser attached and different failure semantics. NOT built here; it needs its
own task.

**Consequence for the acceptance criteria:** AC1, AC2 and AC5 are met. **AC3 and AC4 are
DEFERRED** — AC3 because it was already true, AC4 (the source-hash cache) because
Decision 5 was deferred to its own row.

## While Scott is silent

Decision 1 is built. Decisions 2 and 6 WAIT: both change carve quality, which is Scott's
call. Decision 5 is deferred to its own row, and Decision 4 now needs one too.

## Two rulings still land AFTER the code

Front-loading is not the whole of the supervision:
- the **intent-check decision-list** on the diff — RAN 2026-09-11. It caught the missing
  env clamp, the single-slot stall shape, and a worst-case-wait number this document got
  wrong by ~2x (it counted the idle windows and forgot the ~210s of streaming in front of
  them: the real figures are ~10.5 min before and ~13.5 min after, per scheduled run, not
  "3 to 6"). All three fixed. It also surfaced that an aborted carve writes NO
  `token_usage` row — real tokens accrue outside the spend cap — which is pre-existing,
  paywall-adjacent, and left untouched pending Taylor's ruling.
- the **blast-radius list** — did NOT fire. `MODEL_STREAM_IDLE_TIMEOUT_MS` still has
  exactly one consumer (decompose-runner.js:1141 is the only call site in the repo that
  passes `idleTimeoutMs`), because Decision 4 was not built. The new `onIdleAbort` option
  is purely additive: every other `callModelWithTool` caller is byte-identical, and the
  event counters live inside the `if (idleMs)` branch no other caller enters.

## Honest floor

This catches decisions with a visible fork. It does not catch the one where the
obvious default is wrong only because of Scott's pedagogy. And whether 17.5K chars
of Isaiah is genuinely "too dense for one pass" is not settleable by reading code
— it needs a real run after Decision 1 ships.
