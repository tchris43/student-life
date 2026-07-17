# Curriculum Designer — PLAN (Master Builder Phase 1)

**Spec:** `notes/specs/curriculum_designer_spec.md` (locked 2026-07-03).
**Slice-1 dependency (shipped):** `schemas/master_gameplan.json` + `lib/master-gameplan-schema.js` (`validateMaster`).
**Rollout:** ships DARK behind env flag **`CURRICULUM_DESIGNER_ENABLED`** (todo #92 to flip). OFF = today's A1→A2 silent master build unchanged.

---

## The HOW

The design session is modeled exactly like Probe Mode: a `sessions` row carrying a dedicated **`phase='design'`**, driven turn-by-turn through the existing `/api/chat` handler, dispatched to a new **`lib/curriculum-designer.js`** handler. This reuses all session infrastructure (mint, phase updates, transcript, gameplan storage) — **no new `db.js` code**, only a migration widening the phase CHECK.

### Lifecycle
```
open new project, master_gameplan == null, flag ON
  → first /api/chat turn: mint sessions row {project_id, phase:'design'}
  → route to curriculumDesigner.handleDesignChat
      · converses (Intake): goal / standard of mastery / #sessions / depth   [Scott prompt]
      · when ready, model calls propose_curriculum tool (master_gameplan shape)
      · validateMaster(draft):
          invalid → retry the model up to N times (F1); still invalid → error, no persist (F1/F2)
          valid   → store draft on sessions.gameplan via db.updateSession; mark ready_for_approval
      · re-proposes on learner feedback (AC5), re-stores draft
  → POST /api/projects/:id/curriculum/approve
      · re-validateMaster the stored draft (defensive)
      · db.setProjectMasterGameplan(project, draft)      ← promote (AC6)
      · db.updateSessionPhase(designSession, 'design_closed')  ← distinct terminal phase; NOT 'closed' so countClosedSessions excludes it (AC6/AC6a)
      · respond { started: true } → client starts session 1 (the first arc rung, session_index 1)
  → subsequent opens: master_gameplan != null → normal returning flow (AC3), designer never re-runs
```

### Routing change (server.js, session-start region — my Phase-0 area, disjoint from hot hunks)
- In `/api/chat` first-turn: when `projectIdFromBody` && `CURRICULUM_DESIGNER_ENABLED` && master is null && not `bypassCurriculum` → mint `phase:'design'` and dispatch to the designer instead of falling through to A1.
- Phase-dispatch (top of `/api/chat`, alongside the probe branches): `existingSessionMeta.phase === 'design'` → `curriculumDesigner.handleDesignChat`.
- Flag OFF → none of this fires; null-master projects hit the current path untouched.

### pseudocode — lib/curriculum-designer.js (mirrors lib/probe-chat.js)
```
handleDesignChat(req, res, deps):
  meta = deps.db.getSessionMeta(sessionId)          // phase 'design'
  systemPrompt = load agent_master_architect (+ intake framing)   // placeholder now, Scott #89 later
  append PROJECT scope + source (if any) + prior draft (from meta.gameplan)
  msg = deps.callModel(systemPrompt, messages, { tool: PROPOSE_CURRICULUM_TOOL })
  if msg has propose_curriculum tool_use:
     draft = toolUse.input
     v = validateMaster(draft)
     if !v.valid:
        attempts++; if attempts < MAX: re-ask model with v.errors; else stream F2 error message
     else:
        deps.db.updateSession({ sessionId, gameplan: draft })   // persist draft (AC8)
        stream the proposed arc + "approve or refine?" (AC4)
  else: stream the assistant text (still eliciting) (F4: ask for more)
```

## API contracts

| Method | Path | Auth | Request | Responses |
|---|---|---|---|---|
| POST | `/api/chat` | first-turn gate (existing) | `{messages, sessionId, projectId}` | streams design turn (phase='design'); unchanged for other phases |
| POST | `/api/projects/:id/curriculum/approve` | `requireProjectOwnership` | `{sessionId}` (the design session) | `200 {started:true, sessionId}`; `409 {error:'curriculum_invalid', errors}` (F1/F3); `409 {error:'no_draft'}`; `404` not owned |
| PUT | `/api/projects/:id/curriculum` | `requireProjectOwnership` | `{gameplan}` (edited master) | `200 {updated:true, projectComplete, curriculumRungs}` (AC12/AC13); `409 {error:'curriculum_invalid', errors}` (AC11/F3); `404` |
| GET | `/api/projects/:id` | `requireProjectOwnership` | — | already returns `master_gameplan`, `projectComplete`, `curriculumRungs` (Phase 0) — the roadmap (AC7) renders from `master_gameplan.curriculum` |

`PATCH /api/projects/:id` continues to refuse `master_gameplan` (name/scope only) — `PUT …/curriculum` is the sanctioned master-edit path.

## Data model (verified against real schema)
- **No new columns / tables.** `sessions.phase` gains `'design'` via **migration `042_sessions_phase_check_design.sql`** (drop+recreate `sessions_phase_check`, same idiom as 024/028).
- **`sessions.phase` gains `'design_closed'`** (the terminal phase for an approved design session) via **migration `044_sessions_phase_check_design_closed.sql`** (mirror 042/043 — preserve all phases, add one). Rationale: the design session taught no curriculum rung, so it must NOT be counted by `countClosedSessions` (which filters `phase='closed'`). A distinct terminal phase is the marker; no new column needed.
- Draft curriculum → **`sessions.gameplan`** (jsonb, existing) on the design-session row via `db.updateSession`.
- Promoted curriculum → **`projects.master_gameplan`** via `db.setProjectMasterGameplan`.
- Reads: `db.getProjectMasterGameplan` (AC3, roadmap), `db.getSessionMeta`, `db.getProject` (sessions list → client resume of the design session, AC9).

## Error handling (spec failure → mechanism)
- **F1** invalid draft on approve → `validateMaster` in the approve handler → `409 curriculum_invalid` + `errors[]`; designer retry loop caps model attempts.
- **F2** repeated failure → handler streams a "couldn't build, retry" message; phase stays `design` (no promote).
- **F3** invalid edit → `PUT …/curriculum` runs `validateMaster` before `setProjectMasterGameplan`; on fail returns `409 curriculum_invalid` + which unit, prior master untouched.
- **F4** source-less underspecified → model keeps eliciting (no `propose_curriculum` emitted) → normal assistant turn.
- **F5** abandon → design session row persists with phase `design`, master null → AC10 blocks teaching; resume via AC9.
- **AC6/AC6a** session accounting → `countClosedSessions` counts only closed **teaching rungs**: (1) the design session closes to `'design_closed'` so the `phase='closed'` filter skips it; (2) `countClosedSessions` adds a `bypass_project_curriculum = false` filter so standalone-in-project (off-curriculum) sessions are excluded too. This corrects session_index (first teaching session = 1), the past-last-rung completion gate, and agent1-vs-returning selection in one place.
- **AC13** recompute → `PUT …/curriculum` response returns freshly-computed `projectComplete`/`curriculumRungs` (reuses `isProjectPastLastRung` + `countClosedSessions`, now rung-accurate per AC6a); the Phase-0 gate already recomputes per session-start.

## Test strategy
- **Unit (`lib/master-gameplan-schema.js`)** — done (16 cases).
- **Unit — `PROPOSE_CURRICULUM_TOOL` shape** + designer draft-validate-retry logic (mock `callModel`, mirrors `three-agent`/probe tests): valid draft persists; invalid draft retries then errors; feedback re-proposes.
- **In-process endpoint tests** (mock db + test-auth, mirrors `chat-project-ownership.test.js`): approve promotes + starts (AC6); **approve closes the design session to `'design_closed'`, NOT `'closed'` (AC6/AC6a regression — the session-1-skip fix, pins the write seam)**; approve on invalid draft → 409 (F1); approve with no draft → 409; `PUT …/curriculum` valid → updates + recompute (AC12/13); invalid edit → 409 + prior master intact (F3); ownership 404s.
- **`countClosedSessions` rung-count (AC6a)** — the phase + bypass exclusion at the query level needs the live DB (the JS mocks return a fixed count); logged to `test_debt.md` rather than faked in-process.
- **Flag-off regression:** null-master project first turn with flag OFF still routes to A1 (no behavior change).
- **Manual E2E (pre-flip):** the full loop with Scott's real prompts.

## Spec ↔ plan trace
AC1/AC2 → routing mint `phase:'design'` (AC2: source optional in the appended context). AC3 → master-null check in routing. AC4/AC5 → `handleDesignChat` propose loop. AC6 → approve endpoint (promote + close design session to `'design_closed'`). AC6a → `countClosedSessions` phase(`'closed'`-only) + `bypass_project_curriculum=false` filters → design + standalone sessions excluded from the rung count. AC7 → GET project `master_gameplan.curriculum` → project.html roadmap. AC8 → `db.updateSession` draft persist. AC9 → client finds `phase:'design'` session in project.sessions. AC10 → routing requires approved master before A1/teaching. AC11/F3 → `PUT …/curriculum` validate. AC12 → `setProjectMasterGameplan` + fresh reads. AC13 → recompute in PUT + Phase-0 gate. F1/F2 → designer retry + approve re-validate. F4 → no-tool elicit turn. F5 → phase stays design.

## Build order (batches)
1. **Backend core** (this batch): migration 042 → `lib/curriculum-designer.js` + `PROPOSE_CURRICULUM_TOOL` → server routing/dispatch + approve/edit endpoints → placeholder prompts `agent_master_architect.md` (+ `agent_master_intake.md`) → unit + endpoint tests. All behind the flag.
2. **Frontend**: project.html design-session entry + approved-arc roadmap (AC7) + edit-curriculum UI (AC11) + approve button.
3. **Scott swap + E2E + flip** (#92).

## Deliberate Phase-1 shortcuts (don't let these ossify)
- **One design handler** runs both the Intake elicitation and the Architect `propose_curriculum` emission against a single placeholder prompt. Scott's #89 may split into two prompts/model calls — the handler is structured so the prompt swap is where that split lands.
- Placeholder prompts are wiring-only; diagnostic/design quality is not real until Scott's land.
