# Probe v2 walkthrough — findings & change backlog (2026-06-17)

Source: live browser-smoke of the prof-create + student-join probe loop against
the Render prod deploy (`summit-d3mf.onrender.com`) with Taylor's `probe2`
account. This is the gameplan's remaining item #4 ("Taylor browser-smoke the
real loop"). Each item below is a deferred change — **do not act until Taylor
says so.** Status legend: 🔴 not started · 🟡 in progress · ✅ done.

---

## DONE

- ✅ **Backlog #1a, #1b, #2, #3 — shipped 2026-06-18** (commit `c1ace3a` on `main`,
  gate-green 355 tests, pushed → Render auto-deploy). Triggered by the
  `AGENT-FLAG: month-course-done` agent flag. Applied autonomously per Taylor's
  delegated loop — **#2 is Watch-tier (load-bearing) and landed without Taylor's
  in-flight review; recommend a cold-read of `enterResumedSession` + `pollResult`
  in probe.html when back.** ⚠ Migration 034 is committed but NOT yet applied to
  prod (idempotent no-op baseline — optional, apply for fresh-rebuild completeness).
- ✅ **Migration 033 — widen `messages_agent_check`.** Root-cause fix for the
  standalone-probe scoring outage (see #1 below). Applied to prod via dashboard
  (verified live: all 8 agent labels accepted) + committed `bb214bc` on `main`.
  Files: `migrations/033_messages_agent_check_widen.sql`,
  `tests/live_messages_agent_constraint.js`, `DEBUGGING.md`,
  `notes/feedback_registry.md`.
  - **PENDING:** commit is local — **not pushed** (push = deploy). Decide when to
    push. The DB fix is already live regardless of the push (schema applied
    manually); pushing just lands the test + docs + migration file in the repo.

---

## CHANGES TO MAKE (priority order)

### 1. 🔴 Standalone probes can never score — CONSTRAINT (root cause: FIXED in prod, code untouched)
- **Status:** the *prod schema* is fixed (migration 033). No further CODE change
  required for the immediate bug. Listed here for the record + the follow-ups:
  - **1a. ✅ DONE (c1ace3a).** `persistProbeExchange` → `recordChatExchange` is fire-and-forget, so
    the `messages` INSERT failure was *silent* for weeks. Consider surfacing
    persist failures (e.g. a counter/log alert) so a future schema↔code drift
    doesn't silently break a flow again. `lib/probe-chat.js:127`, `db.js:147`.
  - **1b. ✅ DONE (migration 034, c1ace3a — file added; apply-to-prod optional, idempotent).** The ORIGINAL `messages_agent_check` lives only in the Supabase
    dashboard — it's **not in `migrations/`** (predates the numbered migrations).
    Schema-in-repo gap: the repo can't reproduce prod's `messages` table from
    migrations alone. Consider a baseline-schema migration capturing the
    pre-001 tables/constraints.

### 2. ✅ DONE (c1ace3a) — Result poll dead-ends + no re-view path for a completed probe — `public/probe.html`
- **Symptom:** after Finish, if the Scorer runs longer than ~100s the learner
  loses their report with no recovery.
- **Where:**
  - `pollResult()` gives up at `tries > 40` (40 × 2500ms = 100s) with a one-shot
    "taking longer than expected" message, **no auto-retry** — `probe.html:199`.
  - A *completed* probe (`phase=probe_v2_report` or `probe_v2_incomplete`) has
    **no re-view path**: reopening `probe.html?sessionId=…` calls `resume()`
    which kicks the Prober via `/api/chat`, and the Prober 409s on a non-active
    phase. So a learner who closes/refreshes after scoring can never see their
    report again. `probe.html:234` (`resume`).
- **Fix shape:** (a) longer/backoff poll or keep polling until ready; (b) a
  result re-entry — on load, if the session phase is `probe_v2_report`/
  `incomplete`, go straight to the result screen + `pollResult` instead of
  `resume()`. Needs the phase available client-side (carry it in the
  start/resume payload or a lightweight status read).
- **Tier:** Watch (real learner-data-loss path, not cosmetic).

### 3. ✅ DONE (c1ace3a) — No visible loading affordance on Finish — `public/probe.html`
- **Symptom:** Finish shows only the faint text `"Reading your responses…"` —
  reads as "nothing happened." `toScoring()` at `probe.html:187-191`.
- **Fix shape:** real spinner/progress indicator on the result screen while
  `pollResult` runs (+ a "this can take up to a minute" sub-line). Pairs with #2.
- **Tier:** Review.

### 4. 🔴 Pedagogy — placeholder Scorer's STUDENT report reveals correct answers (SCOTT'S LANE)
- **Symptom:** the learner-facing report stated the answer outright — e.g.
  *"The correct floor is ½ cloth per wheat."* This contradicts the Probe's
  diagnostic-only hard rule ("never give the correct answer; report the gap
  without revealing it").
- **Cause:** `prompts/agent_scorer.md` is a **placeholder** — Scott writes the
  real report pedagogy. Expected, but log it so it's on Scott's radar.
- **Action:** add to `scott_pedagogy_queue.md` + `scott_prompt_audit_queue.md`
  (the gameplan already flags `agent_scorer.md` + `agent_prober.md` as needing
  audit-queue entries). Owner: Scott designs; Taylor wires nothing here.

### 5. 🔴 First-session-probe scores the INTAKE turns too — `server.js:5139-5151` (already AUDIT-flagged)
- **Symptom:** for a project's first session (intake → convert → probe in the
  SAME session), `getTranscript` returns the whole session incl. pre-probe
  intake turns, so the Scorer grades intake too.
- **Status:** already has a LOUD in-code AUDIT + a `notes/test_debt.md` deferral.
  Fix options noted there: add a "PROBE BEGINS" boundary marker, or a real
  probe-boundary so only post-conversion turns are scored. Surfaces at scale.
- **Tier:** Watch (scoring-correctness; deferred, not blocking).

### 6. 🔴 Testing — the deploy gate can't catch schema↔code drift
- The gate (`tests/run-gate.js`) mocks the DB, so the constraint bug was
  invisible to 262 green tests. `tests/live_messages_agent_constraint.js` now
  exists (live DB tier, `ALLOW_LIVE_TESTS=1`, NOT in the gate) but nothing runs
  it automatically. **Decide:** a pre-deploy live-DB smoke step, or a periodic
  manual run after any `messages`/`sessions` schema change.

### 7. 🔴 Housekeeping — `summit/v1/_inspect.js`
- TEMP read-only DB inspection helper (extended this session with `session` +
  `user` modes). Currently untracked. **Decide:** keep + track it as a dev tool,
  or delete after the walkthrough. Genuinely useful for probe debugging.

### 9. 🔴 Finish "freezes" — scoring is awaited BEFORE the "scoring started" signal reaches the browser (logged 2026-06-18)
- **Symptom:** after a probe ends, the screen looks frozen with nothing happening;
  results only appear after a manual refresh. Taylor hit this on the **project
  first-session probe**, 2026-06-18. **This is why #3's spinner didn't fix the
  perceived problem** — the spinner is real + animates, but `toScoring()` only fires
  AFTER the freeze is over.
- **Root cause (code-confirmed, BOTH end paths):** scoring runs synchronously and
  the "scoring started" signal is sent only AFTER it completes (~20-40s).
  - **Prober `end_probe` path** — `lib/probe-v2.js:469-474`: `await trigger(...)`
    (full Scorer) runs, THEN `_writeSse({type:'phase_transition', to:'scoring'})`,
    THEN `done`. The SSE stream sits open + silent for the whole Scorer call.
    Frontend `streamTurn` doesn't call `toScoring()` until the stream closes
    (`probe.html:186-187`) → chat screen freezes on the Prober's last message.
  - **Finish-button path** — `lib/probe-v2.js:326-327`: `/finish` does
    `await trigger(...)` then returns; `finishProbe()` awaits that full response
    before `toScoring()` (`probe.html:201`). Same freeze.
  - **Why refresh "works":** `enterResumedSession()` reads `/result` directly; by
    then scoring has usually finished server-side (phase=`probe_v2_report`) → `ready`
    → report renders. The refresh reads a result that was silently completing.
  - The poll design (`pollResult` + `results_delayed`) was built for ASYNC scoring,
    but scoring is synchronous-blocking, so the poll only ever runs after scoring
    is already done.
- **Fix shape — Approach A (recommended): decouple "scoring started" from "finished".**
  Emit `phase_transition: scoring` (Prober path) / return `{ok:true, status:'scoring'}`
  (Finish path) FIRST, then run `trigger()` fire-and-forget (`.catch` for errors).
  The existing poll then covers the wait (`results_delayed` → `ready`). Scoring
  errors degrade to the existing 6-min manual-retry path.
  - **Tradeoff:** scoring runs after `res.end()` — safe on Render (persistent Node,
    event loop stays alive); NOT safe on serverless. Note this in-code if it lands.
  - Frontend-only (show scoring screen on Finish click) is a PARTIAL fix — can't fix
    the Prober-ended path, since the browser learns scoring is coming too late.
- **Tier:** Watch (load-bearing scoring orchestration + async/stream lifecycle).
  Claude writes, Taylor cold-reads. Regression test: assert the phase_transition/
  response fires WITHOUT the mocked `trigger` having resolved (deps are injectable).
- **Status:** 🔴 diagnosed, not started. Supersedes the "perceived" half of #3 (the
  affordance exists; this is why it wasn't seen). Cross-ref: `feedback_registry.md` § Scoring / Rubric.

### 8. 🔴 Probe doesn't render markdown — `public/probe.html` (logged 2026-06-18)
- **Symptom:** the Prober's `**bold**`, `# headers`, `- lists`, and ```` ``` ````
  code fences render as literal text in the probe chat + student report. The
  normal chat (`index.html`) renders them; probe never got that treatment. Same
  class of bug as the 2026-05-06 code-fence issue index.html had before marked
  landed 2026-05-07.
- **Root cause (confirmed):**
  - probe.html **never loads marked** — head (`probe.html:8-9`) loads only
    Supabase, no `/lib/marked.min.js`.
  - bot bubble + report use `textContent`, never `marked.parse`:
    `probe.html:171` (stream: `bot.textContent = full`), `probe.html:221`
    (report: `$('report').textContent = studentReport`).
  - **CSS gotcha:** `.msg` and `.report` bake `white-space: pre-wrap` into the
    BASE class (`probe.html:42,51`). index.html instead applies pre-wrap only via
    a `.streaming` modifier that `renderToBubble` REMOVES before injecting marked
    HTML (`index.html:1948-1965`, comment at `:918-920`). If marked is turned on
    without fixing the CSS, raw asterisks become double-spaced paragraphs. The fix
    has a CSS half, not just JS.
- **Fix shape (mirrors index.html's tested pattern):** (a) add the
  `/lib/marked.min.js` include; (b) add a `renderMarkdown()` helper = index.html's
  `renderToBubble` minus the why-summit strip (textContent fallback if marked
  missing/throws); (c) stream as plain text, swap to rendered markdown on
  stream-end + move pre-wrap to a `.streaming` modifier; (d) render the student
  report through markdown too; (e) mobile: wrap/scroll `<pre>` so echoed code
  blocks don't overflow narrow viewports.
- **Tier:** Review (frontend rendering plumbing, mirrors a shipped pattern). One
  trust-boundary note: switches probe output `textContent`→`marked.parse` innerHTML
  — SAME posture index.html already ships (marked escapes HTML by default).
- **Status:** 🔴 logged, not started. Cross-ref: `feedback_registry.md` § Rendering / UI.

---

## REMAINING VALIDATION STEPS (not changes — walkthrough continuation)

These were not reached; resume when ready:
- **Path B — first-session-probe bridge:** new project under the "AI coding"
  course → session 1 intake → auto-convert to probe → score → verify a
  `learner_memories` row is written ("Probe diagnostic findings:…") AND the
  project `stage` flips `first_session → normal`. Reuses the published
  "AI Sprints" material (`48b18903…`).
- **Why-summit:** now unlocked on `probe2` (it has a completed probe —
  `probe-v2-625ad729…`, `probe_completion=complete`). One free taste, ever, on
  this account. Verifies `getWhySummitEntitlement` → claim → variant pipeline →
  seed from the completed-probe student report → consume on `end_loop`.

---

## VALIDATED THIS SESSION (working — for the record)
- Prof create → async decompose (8 principles + 3 seeds, real answer key) →
  review → publish. State transitions clean.
- Standalone join: `/start` mints session, `disclosed_mode` locked at mint
  (privacy invariant holds — can't be retro-escalated).
- After migration 033: transcript persists, Finish → scoring →
  `probe_v2_report`, `probe_completion=complete`.
- **Firewall (A4/A5):** `probe_student_report` and `probe_prof_report` are two
  separate columns with different content/framing; `principle_gaps` structured
  for the class map. No answer-key leakage into the student column (the
  pedagogy issue in #4 is the Scorer revealing *derived* answers in prose, a
  prompt matter — the structural firewall itself is intact).
