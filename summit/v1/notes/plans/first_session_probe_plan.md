# PLAN — First-Session Probe Flow for Course Projects (+ upload-to-scorer)

**Status:** proposed (Taylor green-lit 2026-06-15, pending build)
**Spec:** modification-tier — contract inline below (no standalone SPEC file, per the modification calibration in CLAUDE.md)
**Validation goal:** Scott's dad runs a month-long course (a Project) as the real-world validation. Scott authors the course + its probe material.

**Deferred follow-up (Taylor 2026-06-16):** probe materials currently attach at the **course** level (one published material per course, applied to all first-session projects in it). This is correct for single-unit courses. For **multi-module** courses, attach the probe to the **course item (template project)** instead, so each module has its own probe and learner projects inherit their item's probe. Real change: `probe_materials` references a course item (not just a course) + fork resolves learner-project → source item → material (needs the project to track its source template) + per-item attach UI. Decide when courses are actually multi-module; course-level is fine until then.

**Deferred follow-up (Taylor 2026-06-17) — retire Probe V1 routing; freemium probing only inside courses.** Today a credit-less, non-bypass first turn is force-routed to **Probe V1** (`handleProbeChat`, where `creditBalance===0 && !isBypass`) *before* intake — so it never reaches this fork (root cause of the 2026-06-17 walkthrough miss). Decisions: (1) freemium probing exists ONLY inside courses (= this first-session fork); no standalone topic-agnostic freemium probe. (2) **Keep** the Probe V1 code (`lib/probe-chat.js`) dormant — may reuse later; just stop routing to it. ⚠️ **OPEN TENSION — resolve before building:** this fork CHARGES a credit, but a course *freemium* probe must be FREE — a credit-less course learner would fail the decrement and be blocked from the free probe. Resolve by either (a) the first-session probe is free (fork skips the charge), or (b) course enrollment grants credits/bypass. **Load-bearing paywall path → spec/pseudocode-first before wiring.**

**Deferred follow-up (Taylor 2026-06-17) — course-aware session-1 intake.** In session 1 of a course project, A1 runs **generic standalone intake** ("what do you want to learn?") because `buildA1ProjectContextBlock` returns empty until a `master_gameplan` exists (session 2+). For a course first-session the topic is already set by the course — A1 should *know* it and focus on learning about the **learner**, not ask the topic. Fix: inject the course scope into A1's session-1 context (populate `buildA1ProjectContextBlock` without a master) and/or a course-aware intake prompt (partly Scott's pedagogy). Does NOT block the fork — the fork acts at `end_intake` regardless of intake content. Surfaced during the 2026-06-17 prod walkthrough.

**🐞 Known bug (Taylor 2026-06-17, prod walkthrough) — first-session probe doesn't resume; progress lost on leave-and-return.** Starting session 1 and coming back later does not restore prior progress. This violates spec **F1** ("session 1 abandoned → resumes in whichever sub-phase was active"). Two suspected causes (UNVERIFIED — needs a code trace): (1) **Navigation resume:** re-entering the project (via dashboard/project page) likely starts a NEW session rather than routing back to the in-progress `probe_v2_active` session — and since `stage` is still `first_session`, that new session **re-forks into a fresh probe** (losing the prior one). (2) **UI/transcript resume:** even when landing on `probe.html?sessionId=…`, the `resume()` path sends a fresh hidden `"Begin."` with an EMPTY client `messages` array — it does not reload the persisted transcript into the UI, so the conversation appears blank and the Prober re-opens (server transcript persists, but the learner sees lost progress). Fix likely spans: project/dashboard → detect in-progress probe session → route to `probe.html?sessionId`; and `probe.html` resume → fetch + replay the prior transcript instead of re-`Begin.`-ing. Investigate when out of the concurrent-agent constraint.

**🎨 UI/polish punch list (2026-06-17 prod walkthrough) — fix in a clean pass once the why-summit agent is clear of the repo (do NOT edit code now — concurrent uncommitted why-summit changes in db.js/server.js):**
- **Disclosure "[placeholder]" tag** — `DISCLOSURE_NOTICES` in `lib/probe-v2.js` (completion / aggregate_gaps / named_gaps) prefix the learner notice with literal `[placeholder] `. Remove the prefix so it doesn't show to students (the wording underneath is still placeholder copy Taylor will finalize — just drop the bracket tag). Trivial.
- **Probe chat doesn't auto-scroll** — `probe.html` calls `scrollTop = scrollHeight` on `#messages` (a `.chat-scroll` with `overflow-y:auto; flex:1`), but `body` is `min-height:100vh` (not `height`), so the flex height chain isn't viewport-bounded → the PAGE grows instead of the chat scrolling internally; learner must scroll manually. Fix: bound the chain (e.g. `body { height:100dvh; overflow:hidden }`) and VERIFY the start/result screens + mobile keyboard still lay out (CLAUDE.md mobile rule).
- **Result screen is a dead-end** — after the probe summary renders (`probe.html` result screen), there are NO buttons/navigation: the learner can't proceed to session 2, return to the project, or reach the dashboard. For the first-session-probe flow this is load-bearing UX — the diagnostic is supposed to *lead into* the actual learning. Add nav: a primary "Continue to your first session" CTA → the project / session 2, plus a dashboard link. (Standalone `/start` probes may want different nav — branch on whether the session has a `project_id`.)
- **Nav dead-ends cluster (no back/Dashboard link)** — same gap on multiple pages found 2026-06-17: the probe **result screen** (above), and the **class report** `class-gap-map.html` (prof-facing — no way back to `/professor.html` or the dashboard). Fix as a set: add a consistent back/Dashboard link to these probe-flow pages, mirroring the header Dashboard button already on `professor.html`. Audit the other probe-v2 pages (`decomposition-view.html`, etc.) for the same gap while in there.

---

## 1. What & Why (the contract)

When a learner starts a **Project whose course has a published probe material**, the first session diagnoses
them with the Probe instead of jumping into normal teaching, so session 2 onward starts *at their level*.
The Probe's findings carry forward as learner memory; the master curriculum stays Scott's.

Separately: when the end-of-session application problem asks the learner to **produce a file** (e.g. "build a
pivot table"), Summit lets them **upload that file and/or type a response**, and the Scorer grades the file's
contents against the `application_problem`.

### Acceptance criteria
- **AC1** — Given a project whose `course_id` has a published probe material AND `projects.stage = 'first_session'`,
  When the learner finishes intake (A1 `end_intake`), Then the session transitions to the Probe (`phase = 'probe_v2_active'`) and **A2 does not run**.
- **AC2** — Given the Probe ends (scored OR thin), When reports persist, Then the `student_report` is written as a project-scoped learner memory and `projects.stage` flips to `'normal'`.
- **AC3** — Given `projects.stage = 'normal'`, When the learner starts session 2+, Then it runs as a normal Summit session and A2 reads the probe memory (via existing `listProjectMemories`) so it starts at the learner's level.
- **AC4** — Given session 2 produced no usable gaps (thin probe), When session 2 starts, Then it runs a normal session against the current gameplan slice (no special-casing).
- **AC5** — Given a session in `awaiting_close_response`, When the learner uploads a file and/or types a reply, Then `applicationResponse` = (file text + typed text combined) and A4 scores it against `application_problem`.
- **AC6** — Given the learner re-uploads a different file, When they submit, Then the Scorer re-grades against the same `application_problem`.

### Failure / edge criteria
- **F1** — Given session 1 is abandoned mid-flow, When the learner returns, Then they resume in whichever sub-phase was active (intake or probe) — reuses existing resume.
- **F2** — Given a thin probe (≤5 exchanges, `incomplete`, no reports), When it ends, Then `projects.stage` **still** flips to `'normal'` (advances; no memory written).
- **F3** — Probe has **no time cap**.
- **F4** — Given an uploaded file that fails to parse (blank/password PDF, `.exe` renamed), When submitted, Then it never reaches `applicationResponse` (parse throws at upload time); the Scorer grades the typed text alone and the learner is told the file couldn't be read.

---

## 2. The HOW (mechanisms)

Three changes. Two are *wiring around* already-tested engines (probe pipeline, A4 close-scorer); one is a new
state-transition fork. **Design-soundness verdict: LOW–MEDIUM** — the only novel decision is mechanism A.

### Mechanism A — the `end_intake` fork (intake → probe instead of intake → A2)

**Touch-point:** `server.js` ~2299, the `phase==='intake' && endIntakeDetected && streamStopReason==='tool_use'` block (the existing A2-synthesis trigger). Add a fork **before** the A2 block:

```
// inside the end_intake block, BEFORE the A2 synthesis path
// 1. Cheap gate first — avoid a DB round-trip on every non-probe intake.
isFirstSessionProbe = false
material = null
if existingSessionMeta.projectId AND existingSessionMeta.projectStage === 'first_session':
    project = await db.getProject(userId, projectId)        // already selected; add course_id+stage to select
    if project.courseId:
        material = await db.getPublishedProbeMaterialByCourse(project.courseId)  // NEW helper
        isFirstSessionProbe = (material != null)

// 2. Fork
if isFirstSessionProbe:
    // AUDIT: NO credit decrement here — probe is free (matches existing probe freemium).
    //        The normal A2 path decrements; we skip that whole block.
    await db.convertSessionToProbeV2({ sessionId, materialId: material.materialId })  // NEW: UPDATE phase+material_id
    res.write SSE { type: 'probe_start' }      // client swaps to probe UI (frontend touch-point)
    res.write SSE { type: 'done' }
    res.end()
    return
else:
    ...UNCHANGED existing A2 synthesis → phase='loop'...
```

- **Testability seam:** extract the decision as a pure fn `shouldRouteToProbe({ stage, courseId, material }) → bool` so it unit-tests without a server (no env-var sprawl). The DB reads are injected/mocked.
- **Why standalone probes are unaffected:** they are minted straight to `probe_v2_active` by `/api/probe/v2/start` and are never in `phase='intake'`, so this fork is unreachable for them.
- **TODO(build):** add `course_id` + `stage` to the `getProject` select (`db.js` ~1404) and expose `projectStage` on `getSessionMeta` OR read via `getProject` in the gate (pick one in build; lean `getProject` to avoid widening the hot `getSessionMeta` path).

### Mechanism B — probe-end hook (gaps → memory, flip stage)

**Touch-point:** the handler that calls `runScoringTrigger` (probe-v2 chat handler in `server.js`, the `end_probe` / finish path), **after** it returns. **NOT inside `runScoringTrigger`** — see Safety §3.

```
result = await runScoringTrigger(deps, { sessionId, userId, endId })   // UNCHANGED tested core

// GUARD: project-probe only. Standalone probe (projectId=null) → skip entirely.
if session.projectId AND project.stage === 'first_session':
    if result.scored AND result.studentReport:
        memText = ('Probe diagnostic findings:\n' + result.studentReport).slice(0, 3990)  // 4000 cap (db.js:1774)
        await db.recordMemory({ userId, projectId, sessionId, memoryText: memText, scope: 'project' })
        // FIREWALL: prof_report is NEVER written as a learner memory.
    // F2: thin/incomplete probe → no studentReport → no memory, but STILL flip:
    await db.setProjectStage(projectId, 'normal')      // NEW helper
```

- **Testability seam:** the hook is a function `onProbeEndForProject({ session, result }, deps)` with `recordMemory`/`setProjectStage` injected → unit-testable; mirrors how probe-v2 already injects deps.
- **Decision to confirm (Taylor):** write the *whole* `student_report` as one memory (chosen — simple, fine for validation) vs. parse prose into discrete gap memories (deferred). Flagged, not silently decided.

### Mechanism C — upload → A4 close-scorer

**Touch-point:** `server.js:1621`, the `awaiting_close_response` branch where `applicationResponse` is built.

```
textResponse = lastUserMessage.content
fileBlock = sessionFiles.get(sessionId)?.texts?.map(t => t.content).join('\n\n') || ''  // existing extract path
applicationResponse = [fileBlock, textResponse].filter(Boolean).join('\n\n')             // combined (Taylor's call)
// then UNCHANGED: scoreSession({ ..., applicationProblem: pendingClose.application_problem, applicationResponse })
```

- **No new endpoint** — uploads already flow through the existing `/api/upload` → `sessionFiles` map → `extractText`.
- **F4 is automatic:** a parse failure throws at upload time, so the file never lands in `sessionFiles`; `fileBlock` is empty → text-only scoring, and the existing upload error tells the learner.
- **Backward-compatible:** no file uploaded → `fileBlock=''` → `applicationResponse` identical to today.

### Frontend touch-points (Review-tier plumbing — `public/index.html`)
- Handle the new `probe_start` SSE event → switch from intake UI into the existing probe chat UI (instead of waiting for `synthesizing`/gameplan).
- After probe ends in session 1, the existing probe-report screen + return-to-project flow apply (no change).

---

## 3. Safety analysis (existing probe paths must not change)

| Existing path | Verdict | Why |
|---|---|---|
| **Prof config** `/api/probe/v2/configure` | ✅ untouched | Only a new *reader* (`getPublishedProbeMaterialByCourse`) is added. |
| **Standalone student probe** `/api/probe/v2/start` → score | ✅ untouched **with guards** | Fork (A) unreachable (never `phase='intake'`); hook (B) guarded on `projectId && stage='first_session'`; `runScoringTrigger` core unmodified. |
| **Normal session close** | ✅ untouched | No file → `applicationResponse` identical to today. |

**Guard 1 (correctness requirement):** Mechanism B lives **outside** `runScoringTrigger`. The tested scoring core stays byte-for-byte unchanged; the project-specific gap/stage logic only runs when `session.projectId` is set.

**Guard 2 (correctness requirement):** Migration 031 **backfills** existing/progressed projects to `'normal'` so the new default doesn't retroactively divert in-flight projects into the probe.

**Guard 3 (perf):** the `getPublishedProbeMaterialByCourse` lookup is gated behind cheap `stage==='first_session' && projectId && courseId` checks, so it adds no DB round-trip to ordinary intakes.

---

## 4. API contracts

No new HTTP endpoints. Changes are internal to `/api/chat`'s `end_intake` and `awaiting_close_response` branches.

**New SSE event on `/api/chat`** (first-session-probe only):
- `{ type: 'probe_start' }` — emitted in place of `synthesizing`/gameplan when the fork fires. Client routes to probe UI.

**New `db.js` helpers** (all `service_role`, mirror existing patterns):
- `getPublishedProbeMaterialByCourse(courseId) → { materialId, reportMode } | null` — most-recent `payload_status='published'` material for the course. NOTE: `'published'` (prof-approved), NOT `'ready'` (decomposed-only) — same gate as `/api/probe/v2/start` (server.js:5042). *(Micro-decision locked: most-recent published.)*
- `convertSessionToProbeV2({ sessionId, materialId }) → void` — `UPDATE sessions SET material_id=$1, phase='probe_v2_active' WHERE session_id=$2 AND phase='intake'` (phase guard = idempotent / can't clobber a non-intake session).
- `setProjectStage(projectId, stage) → void` — `UPDATE projects SET stage=$1 WHERE id=$2`.
- (Build) extend `getProject` select with `course_id, stage`.

---

## 5. Data model — Migration 031

```sql
-- Migration 031 — projects.stage (first-session probe gating)
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'first_session'
    CHECK (stage IN ('first_session', 'normal'));

-- Guard 2: do NOT retroactively re-probe existing/progressed projects.
UPDATE public.projects p
  SET stage = 'normal'
  WHERE p.master_gameplan IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.sessions s WHERE s.project_id = p.id);

-- No new GRANT: table-level grant to service_role (migration 012) covers new columns.
```
- `stage` is project-level (per Taylor); `'first_session' → 'normal'` flips once at probe end (Mechanism B).
- Standalone / no-probe-material projects keep `stage='first_session'` harmlessly — the fork's has-material gate never fires for them.

---

## 6. Error handling (each failure case → implementation)

| Case | Handling |
|---|---|
| **F1** abandoned mid-flow | Resume reads `sessions.phase`; `intake` → A1, `probe_v2_active` → `handleProbeV2Chat` (both existing). No change. |
| **F2** thin probe | `runScoringTrigger` returns `{scored:false, reason:'incomplete'}`; hook writes no memory but `setProjectStage('normal')` still runs. |
| **F4** upload parse fail | Throws at `/api/upload`; file absent from `sessionFiles`; `fileBlock=''`; learner already told by upload error. |
| Material lookup fails / null mid-fork | `material=null` → `isFirstSessionProbe=false` → falls through to normal A2 path (safe degrade; project simply doesn't probe). Log it. |
| `convertSessionToProbeV2` 0-rows (phase race) | Phase guard matched nothing → session already moved; surface SSE error, leave phase as-is (no clobber). |
| `recordMemory` >4000 chars | Pre-truncated to 3990 in the hook before the call. |

---

## 7. Test strategy (each test → acceptance criterion)

- **Unit — `shouldRouteToProbe` pure fn** (AC1): table of `{stage, courseId, material}` → `bool`; includes the negative (`stage='normal'` → false, no material → false).
- **Unit — `convertSessionToProbeV2`** (AC1): asserts the UPDATE sets `phase='probe_v2_active'` + `material_id`, and the `phase='intake'` WHERE guard (0-rows on non-intake).
- **Unit — `onProbeEndForProject` hook** (AC2/F2): scored → `recordMemory` called with truncated student_report + `setProjectStage('normal')`; thin → no `recordMemory`, still `setProjectStage`; standalone (`projectId=null`) → neither called (Guard 1 regression).
- **Unit — combined applicationResponse** (AC5/AC6): file + text → concatenated; file-only; text-only; counter-example: a change that drops `fileBlock` fails it.
- **Migration check** (Guard 2): after 031, a project with a session or master is `'normal'`; a fresh project is `'first_session'`.
- **Existing probe suites** (`probe-v2-*.test.js`) must stay green — proves `runScoringTrigger` untouched.

---

## 8. Spec ↔ plan trace

| Criterion | Mechanism |
|---|---|
| AC1 | A (fork) + `convertSessionToProbeV2` + `getPublishedProbeMaterialByCourse` |
| AC2 | B (hook) — `recordMemory` + `setProjectStage` |
| AC3 | existing `buildA2ProjectContextBlock` / `listProjectMemories` read (no change) |
| AC4 | existing normal flow (no special-case) |
| AC5 | C (combined `applicationResponse`) |
| AC6 | C — re-score uses current `pendingClose.application_problem` |
| F1  | existing phase-based resume routing |
| F2  | B — flip stage regardless of `scored` |
| F3  | no-op (no cap added) |
| F4  | upstream upload parse throw + text-only degrade |

---

## Open items for Taylor before build
1. ✅ RESOLVED (Taylor 2026-06-15) — whole `student_report` as one project-scoped memory (parsed-gaps deferred). (§2 Mechanism B)
2. ✅ RESOLVED (Taylor 2026-06-15) — read `stage` via `getProject` in the gate; `getSessionMeta` not widened. (§2 Mechanism A)

## Build progress
- ✅ **Batch 1** (2026-06-15): migration 031 + `getPublishedProbeMaterialByCourse` / `convertSessionToProbeV2` / `setProjectStage` + `getProject` stage read + 10 unit tests (48/48 green in `probe-v2-db.test.js`). Migration written, **NOT yet applied to Supabase**.
- ✅ **Batch 2** (2026-06-15): `lib/first-session-probe.js` (`shouldRouteToProbe` + `buildProbeMemoryText`, 9 unit tests) + Mechanism A fork in the `end_intake` block (wraps A2 in `else`, falls through to persist) + Mechanism B via injected `onScored` dep (server.js `buildProbeScoringDeps`) + 1 optional hook line in `runScoringTrigger`. Gate green 296/296; probe-v2 core unchanged (existing scoring tests pass). **Decision (Taylor 2026-06-15):** Mechanism B attaches via DI `onScored`, NOT strictly-outside-the-core — one optional, error-isolated call; standalone probes pass no `onScored`.
- ✅ **Batch 3** (2026-06-16): Mechanism C — `buildApplicationResponse` (5 tests) wired into `awaiting_close_response` (file + typed reply combined, no-upload byte-identical). Frontend — index.html redirects to `probe.html?sessionId=` on `probe_start` (after stream close, so intake persists); probe.html `resume()` path skips `/start` and opens the Prober with hidden `Begin.`; disclosure notice carried via `sessionStorage`. Inline JS `node --check`'d; unit suite 301/301 vs mock.
- **Known limitation logged** (test_debt + loud AUDIT at `getTranscript`): the Scorer grades intake turns too (intake→probe share one session). Accepted for validation; thin-probe count inflation also accepted.
- **Not yet done:** full `npm test` gate (needs :3000 free) + a manual end-to-end walkthrough of the live flow (the real validation for the frontend redirect/resume — automated tests don't cover it).
