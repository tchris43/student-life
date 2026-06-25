# Plan: Probe on Project Material (the HOW)

- **Status:** drafted 2026-06-25 — awaiting Taylor sign-off on the 3 flagged HOW decisions
- **Spec:** `summit/v1/notes/specs/probe_on_project_spec.md` (LOCKED)
- **Layer:** PLAN. Code follows at batch boundaries once the flagged decisions are ruled.
- **Collision flag:** `AGENT-FLAG: probe-on-project-active` (gameplan) — backend-only; opt-in toggle UI deferred until `student-ux-rehaul-active` clears.

All schema/seam facts below verified against the live tree 2026-06-25.

---

## 0. Three flagged HOW decisions (need Taylor's ruling — everything else maps to an existing tested seam)

**D1 — Decompose trigger point.** Source files upload via a *separate* endpoint (`POST /api/projects/:id/source`, server.js:4623) *after* `POST /api/projects` (server.js:4466). So "decompose at creation" cannot live inside project-create — there's no material yet. → **Rec: a new explicit endpoint `POST /api/projects/:id/probe`** the creator hits once material is uploaded and they've opted in. It reads the project's source files, mints the probe, and fires the decompose. "At creation" = at the end of the setup flow, explicitly triggered — not inside the create call. (The toggle that calls it is the deferred dashboard UI.)

**D2 — three-way classifier, keyed on `course_id` (LOCKED — Option A, Taylor 2026-06-25).** "Course = professor-controlled, personal = learner." `item_type='standalone'` is a professor scope-label (single-session item), NOT a learner signal — so the classifier is `course_id` + `is_template`, three cases:

```
classifyProjectProbe(proj):
  if proj.course_id == null      → 'learner'             // decompose own → AUTO-PUBLISH, no review
  if proj.is_template            → 'professor_template'  // decompose own → REVIEW + publish
  else /* course_id set, copy */ → 'student_copy'        // INHERIT template's published probe, no decompose
```

**D3 — student copies are IN scope (instantiation is LIVE, verified 2026-06-25).** Students get a real copy via `POST /api/courses/:id/items/:itemId/start` → `getOrCreateStudentCopy` (db.js:2647). So a course probe is taken on a copy, and the copy must point at the **professor's authoritative published probe**, never decompose its own (else anti-gaming breaks + auto-publishes a no-review answer key). → **`getOrCreateStudentCopy` carries `template.probe_material_id` + `probe_opt_in` into the copy.** Copy-before-publish edge: the copy inherits a not-yet-published `material_id` and stays gated (§2.4) until the professor publishes.

**Plus — resolved open spec item 6 (report_mode for learner-created):** there is no professor audience for a learner project, so `report_mode = 'none'` (no prof reports) and the learner always sees their own `probe_student_report` (full gaps). The earlier "named_gaps" lean was about *prof* disclosure — irrelevant with no prof. Confirm this reading.

---

## 1. Data model (migration 038_probe_on_project.sql)

Verified current shapes: `probe_materials` (migrations 028+030) has `material_id, owner_user_id, course_id (text stub), title, probe_payload (jsonb, server-only), payload_status ('decomposing'|'ready'|'published'), published_at, report_mode ('none'|'completion'|'aggregate_gaps'|'named_gaps')`. `projects` (migrations 012+016+031) has `id, user_id, name, scope_description, master_gameplan, course_id, is_template, template_project_id, unlock_at, item_type, stage ('first_session'|'normal')`.

```sql
-- Link a probe material to a project (NULL for course-wide / standalone professor materials)
ALTER TABLE public.probe_materials
  ADD COLUMN project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE;
CREATE INDEX idx_probe_materials_project_id
  ON public.probe_materials (project_id) WHERE project_id IS NOT NULL;

-- Project's probe opt-in + link to its minted material
ALTER TABLE public.projects
  ADD COLUMN probe_opt_in boolean NOT NULL DEFAULT false;
ALTER TABLE public.projects
  ADD COLUMN probe_material_id uuid REFERENCES public.probe_materials(material_id) ON DELETE SET NULL;

-- GRANTs (per project_supabase_data_api_grant_change — new columns inherit, but re-grant defensively)
GRANT SELECT, INSERT, UPDATE ON public.probe_materials TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.projects TO service_role;
```

- `probe_materials.project_id` NULL = existing course/standalone professor material (untouched). Non-NULL = project-owned.
- `projects.probe_opt_in` records the creator's choice (spec AC1/AC2); `probe_material_id` is the link (NULL = no probe / opted out / failed-and-abandoned).
- ON DELETE CASCADE (material← project): deleting a project drops its probe material. ON DELETE SET NULL (project→ material): a dropped material nulls the link, not the project.
- **No migration of old projects** (spec failure 12): they default `probe_opt_in=false`, `probe_material_id=NULL` → they fall through to the legacy courseId fork.

---

## 2. The HOW — mechanisms + seams (pseudocode pass)

### 2.1 New endpoint: `POST /api/projects/:id/probe` (D1)

Reuses `createProbeMaterial` (db.js:3202) + `runDecomposeJob` (server.js:5681) + a new `setProjectProbe` link helper.

Called by **learner personal** + **professor template** projects. Student copies never hit this (they inherit at copy-time, §2.6).

```
POST /api/projects/:id/probe   [requireProjectOwnership]   // ownership middleware already exists (server.js:4690)
1. proj = getProjectMeta(:id)                      // course_id, is_template, probe_material_id, user_id
2. kind = classifyProjectProbe(proj)               // 'learner' | 'professor_template' | 'student_copy' (D2)
3. if kind == 'student_copy' → 409 copy_inherits_probe   // copies inherit, never self-decompose
4. if proj.probe_material_id != null → 409 probe_already_exists   // idempotency / no double-mint
5. sourceText = db.getProjectSourceText(:id)       // concatenates project_source_files.parsed_text (db.js:1585)
6. if !sourceText.trim() → 400 no_source_material   // spec failure 9 (MVP: project stays, no probe)
7. reportMode = 'none'                              // learner: no prof audience (open item 6).
   // professor_template: also 'none' at mint; professor sets it later via existing PUT /report-mode
8. materialId = db.createProbeMaterial({ ownerUserId: req.user_id, projectId: :id,
                                         title: proj.name, reportMode })   // status='decomposing'
9. db.setProjectProbe(:id, { probeOptIn: true, probeMaterialId: materialId })   // NEW helper
10. autoPublish = (kind == 'learner')              // D2: learner auto-publishes; professor_template stops at 'ready' for review
11. runDecomposeJob(materialId, req.user_id, sourceText, { autoPublish })   // fire-and-forget (202)
12. return 202 { materialId, status: 'decomposing' }
```

- **`createProbeMaterial` gains `projectId`** (additive param → sets `project_id`).
- **`runDecomposeJob` gains `{ autoPublish }`** (server.js:5681): on success it already calls `setProbePayload`→`ready`; if `autoPublish`, it then calls the existing publish helper (`markProbePublished` / whatever `POST …/publish` uses, db.js — confirm name) → `published` + `published_at`. Template path leaves it at `ready` for review.
- **`setProjectProbe(projectId, {...})`** — NEW, mirrors `createProject`/whitelist-update pattern (db.js:1465). Owner-scoped UPDATE of `probe_opt_in` + `probe_material_id`.

### 2.2 Decompose reuse — unchanged brain

`runDecomposer` (lib/probe-v2.js:249) is pure (inject `systemPrompt`/`callModelWithTool`/`validatePayload`/`DECOMPOSE_TOOL`). The project path reuses the **same** decomposer prompt + tool + Sonnet model + retry + `decomposeProgress` map as the professor `/configure` path. No new model code. (Scott's decomposer prompt is the brain; we just feed it the project's source instead of an uploaded deck.)

### 2.3 A1 → probe fork (spec AC5) — reuse the existing post-A1 seam

The existing first-session-probe fork is at server.js:2573-2650 (runs after `end_intake`, before A2). Change the routing condition; keep the legacy course path as a fallback (spec failure 12).

```
// at server.js:2586 region, after end_intake, project session, proj.stage==='first_session':
NEW precedence:
  if proj.probe_opt_in && proj.probe_material_id:
     mat = getProbePayload(proj.probe_material_id)        // db.js:3043 — gated on payload_status='published'
     if mat && mat.status == 'published':
        convertSessionToProbeV2({ sessionId, materialId: proj.probe_material_id,
                                  disclosedMode: mat.reportMode })   // db.js:3117
        emit probe_start (+ disclosure notice if reportMode!='none')
        // fall through to normal persist; stage flips to 'normal' after probe (existing Mechanism B)
        return
FALLBACK (unchanged, legacy projects only):
  else if shouldRouteToProbe({ stage, courseId: proj.courseId, material: getPublishedProbeMaterialByCourse(...) }):
     ...existing course-material path...
```

- New path takes precedence; legacy `courseId → getPublishedProbeMaterialByCourse` stays only for pre-change projects (which have `probe_material_id=NULL`).
- `shouldRouteToProbe` (lib/first-session-probe.js:19) stays for the fallback; the new precedence check is inline above it.
- **Uniform across all three kinds:** the fork keys on `proj.probe_material_id` + published status, which is set for learner projects (own), professor templates (own), and student copies (inherited) alike — one code path.

### 2.4 Gating the whole project until ready (spec failure 10, Taylor: gate the whole project)

Gate derived from the linked material's status — no new status column.

```
isProjectGated(proj):
  return proj.probe_opt_in
     && proj.probe_material_id != null
     && getProbePayload(proj.probe_material_id).status != 'published'
     && status != 'failed'        // failed → ungate into the spec-8 choice
```

Enforced at **two** seams (spec: gate the whole project):
- **Project open:** `GET /api/projects/:id` (server.js:4556) → include a `probe_gated` flag / 409-style state so the UI blocks entry.
- **Session start:** the project-session start path in `/api/chat` → refuse with `409 probe_preparing` while gated.

For a **template** (professor), "gated" persists until the professor reviews + publishes — the review UI (existing `GET …/payload` + `POST …/publish`) is the un-gate action. For a **learner** project, auto-publish clears the gate automatically when decompose finishes.

### 2.5 Leak guard for learner-created (spec failure 11) — LOAD-BEARING

`probe_payload` is server-only everywhere already (never selected into learner responses). The one exposure is the professor review endpoint `GET /api/probe/v2/material/:id/payload` (server.js:5878). Guard it:

```
GET /material/:id/payload:
  mat = getProbeMaterialMeta(:id)
  if mat.project_id != null AND project.is_template == false → 404   // learner material: payload never returned
  ...existing owner-scoped return for templates/standalone...
```

→ A learner (the test-taker) can never retrieve their own answer key. This is the no-review guarantee enforced server-side. **Gets a dedicated security test.**

### 2.6 Student copies (D3) — IN SCOPE

`getOrCreateStudentCopy` (db.js:2647) is the live copy-creation path (called by `POST /api/courses/:id/items/:itemId/start`, server.js:5141). It already copies `course_id`, `item_type`, and source files from template → copy. **Add: carry `template.probe_material_id` + `template.probe_opt_in` into the copy row.** The copy then reaches the professor's published material via the same `material_id` link the prober already uses — no decompose, no review, no own answer key. If the professor hasn't published yet when the copy is made, the copy inherits the not-yet-published `material_id` and stays gated (§2.4) until publish — no special-casing needed.

### Testability seam pass
- `POST /api/projects/:id/probe`, the fork, gating, leak-guard → all in-process testable via the existing `app` export + test-auth header + `db.__setMockClient` + the mock-anthropic short-circuit (per project_summit_per-agent + harness seams). No new plumbing needed.
- `runDecomposeJob({autoPublish})` → testable by mocking `runDecomposer` deps; assert `published` vs `ready` by `is_template`.
- Classifier (`is_template`) + `isProjectGated` → pure, unit-testable.

---

## 3. API contracts

| Method · Path | Auth | Request | Responses |
|---|---|---|---|
| **POST /api/projects/:id/probe** (NEW) | owner | `{}` (opt-in implied) | `202 {materialId, status:'decomposing'}` · `400 no_source_material` (failure 9) · `404` not-owner/not-found · `409 probe_already_exists` |
| **GET /api/probe/v2/material/:id/status** (reuse, server.js:5803) | owner | — | `200 {status, attempt}` poll |
| **GET /api/probe/v2/material/:id/payload** (MODIFIED, server.js:5878) | owner | — | `200 {payload}` for template/standalone · **`404` for learner project material (failure 11)** |
| **POST /api/probe/v2/material/:id/publish** (reuse, server.js:5891) | owner | — | `200` — professor publishes a template's probe (AC4) |
| **GET /api/projects/:id** (MODIFIED, server.js:4556) | owner | — | `200 {...project, probe_gated: bool}` (failure 10) |
| **/api/chat** project-session start (MODIFIED) | auth | existing | `409 probe_preparing` while gated (failure 10); else normal, with post-A1 fork → `probe_start` (AC5) |
| **POST /api/projects** (UNCHANGED) | auth | `{name, scope_description?}` | `200 {projectId, createdAt}` — opt-in NOT added here (D1) |

---

## 4. Error handling → spec failure mapping

| Spec failure | Mechanism |
|---|---|
| **8 transient decompose fail** | `runDecomposeJob` already retries `DECOMPOSER_MAX_ATTEMPTS`; on exhaust → `markProbeMaterialFailed` → `status='failed'`. Creator polls status, sees `failed`; UI offers **try again later** (re-POST `/probe` — re-mint) or **submit without probe** (`setProjectProbe` → `probe_opt_in=false, probe_material_id=null`, ungates). *Transient only — unusable material routes to 9.* |
| **9 empty/unparseable** | `POST /probe` step 4: empty concatenated source → `400 no_source_material`; project stays, no probe (MVP). Post-MVP auto-generate deferred. |
| **10 still running** | `isProjectGated` → `GET /api/projects/:id` `probe_gated:true` + session-start `409 probe_preparing` (§2.4). |
| **11 learner leak** | `GET …/payload` returns `404` for `is_template=false` project material (§2.5). |
| **12 old projects** | Legacy courseId fork kept as fallback; no backfill (§2.3, §1). |
| **13 mid-probe material change** | `probe_payload` snapshotted at decompose; prober reads via `material_id`; later `project_source_files` edits don't touch it (true by design — characterization test). |

---

## 5. Test strategy (each mapped to an acceptance criterion)

| Test | Level | Covers |
|---|---|---|
| learner opt-in → mint → mock-decompose → **auto-published**; gated then ungated | integration (mock-anthropic) | AC1, failure 10 |
| opt-out → no probe row; normal A1→A2→A3 | integration | AC2 |
| template opt-in → status stops at **`ready`** (not published); owner can GET payload | integration | AC3 |
| template publish → available; student copy points at same `material_id` | integration | AC4, D3 |
| project session: end_intake → fork → `convertSessionToProbeV2` with project's `material_id` | integration (reuse probe-v2 funnel harness) | AC5 |
| probe completes → learner sees `probe_student_report` full gaps; `report_mode='none'` | integration | AC6, open-item-6 |
| existing standalone probe start/chat/score funnel still green | regression | AC7, failure 12 |
| **`GET …/payload` 404 for learner material** (answer key never exposed) | unit/integration — **security** | failure 11 |
| transient fail → `failed` status → both recovery choices | integration | failure 8 |
| empty source → `400 no_source_material`, project intact | integration | failure 9 |
| `isProjectGated` truth table | unit | failure 10 |
| material edit after decompose doesn't change `probe_payload` | characterization (counter-example: re-decompose-on-read) | failure 13 |
| student copy inherits template's `probe_material_id` (no own decompose, no own answer key) | integration | D3 |
| copy made before professor publishes → copy gated until publish, then ungates | integration | D3 edge |
| `classifyProjectProbe` truth table (learner / template / copy) | unit | D2 |

---

## 6. Spec ↔ plan trace

- AC1 → §2.1 (POST /probe, auto-publish), §2.4 gate · AC2 → §2.1 (no call) · AC3 → §2.1 step 8 (`!is_template`→`ready`) · AC4 → existing publish + §2.6 · AC5 → §2.3 fork · AC6 → §2.1 step 5 (`report_mode='none'`) + student_report · AC7 → unchanged standalone path
- Failure 8 → §4 / runDecomposeJob retry+failed · 9 → §2.1 step 4 · 10 → §2.4 · 11 → §2.5 · 12 → §2.3 fallback · 13 → snapshot-by-design

---

## 6a. Known limitations (deferred — Taylor 2026-06-25)

- **Double-submit race on `POST /probe`.** The `probe_already_exists` guard is check-then-act (TOCTOU): two concurrent POSTs can mint two materials + run two decomposes, last-write-wins the link → one orphan material + a wasted decompose. Low severity (server-only, cascades on delete, project stays consistent). Deferred: UI debounce for MVP; harden with a conditional claim (`link WHERE probe_material_id IS NULL`, loser deletes its material) if it recurs. AUDIT-tagged at the call site.

## 7. Build batch order (proposed)

1. **Migration 038** + `createProbeMaterial(projectId)` + `setProjectProbe` + `runDecomposeJob({autoPublish})` (additive; mirrors tested helpers).
2. **`POST /api/projects/:id/probe`** + status reuse + `no_source_material` guard.
3. **Leak guard** on `GET …/payload` (security) + its test.
4. **Fork rewire** (§2.3) + **gating** (§2.4) — the load-bearing path; pseudocode-review at this batch.
5. **Student-copy carry** (D3, §2.6) — modify `getOrCreateStudentCopy` (db.js:2647) to carry `probe_material_id` + `probe_opt_in`. In scope (Option A).
6. Tests per §5 alongside each batch.

Frontend opt-in toggle (dashboard.html) — **deferred** until `student-ux-rehaul-active` clears (collision).
