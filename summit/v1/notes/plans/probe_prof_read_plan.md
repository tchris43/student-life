# Plan — Probe v2 Professor-Facing Reports

Implements `notes/specs/probe_prof_read_spec.md`. Status: DRAFT for Taylor review.
One open decision flagged inline (§Open decisions). Branch: `feat/probe-v2-scoring`.

---

## 0. Open decisions (need Taylor)

> **SUPERSEDED IN PART, 2026-08-27.** Decision 1 below is now moot: the professor no
> longer picks a `report_mode` at all. Every professor-created material is pinned to the
> TOP of the ladder (`PROF_MATERIAL_REPORT_MODE`) and `/configure` ignores any level a
> client sends, because a professor setting a sharing level on students' behalf is
> trigger (d) in `notes/legal/reviewed/08_Reynolds_Pilot_Understanding_draft.md` §2. The
> column, the `min()` ceiling and everything else in this plan are UNCHANGED and still
> describe the shipped code — only the input moved. Left as written below because it is
> the record of why the default was `none`, which still governs the learner's own project
> probe. See `pilot_hub.md` and `detailedREADME.md` for the current design.


1. **`report_mode` default = `none` (RESOLVED 2026-06-12).** Disabling is the
   *privacy-safe* default, and an absent field = no collection (never accidental
   over-collection). So configure's `reportMode` is **optional**; absent → `none`.
   `none` is also one of the four explicit choices — *disabling = picking it*. The
   frontend surfaces a "you haven't enabled reports — continue?" confirm so off isn't
   accidental; the backend just defaults safely. (Supersedes the earlier "400 if
   missing" idea, which wrongly conflated an omitted field with a deliberate disable.)
2. (FYI, not a blocker) **`principle_gaps` status set** = `solid | gap | not_probed`.
   This is the contract the Scorer must emit; the *pedagogy* of assigning it is
   Scott's lane (agent_scorer.md is placeholder). Flag if you want different buckets.

---

## 1. The HOW (mechanisms + seams)

Core insight: the report's correctness lives in **one pure function**, not the
endpoint. The endpoint is thin plumbing (auth + fetch + JSON); the ladder/firewall/
aggregate logic is a pure `shapeProfReport(...)` that takes plain data and returns the
response object — so the load-bearing logic is unit-testable with no DB or server.

**The disclosure ladder as an ordinal** (single source of truth):
`none=0, completion=1, aggregate_gaps=2, named_gaps=3`.
For each session, the prof may see it only at `effective = min(material.report_mode,
session.disclosed_mode)` — material mode is the current view; disclosed_mode is what
that student was promised (A6). Then:
- material mode `none` (0) → whole report is `reportsDisabled` (F3).
- session in **roster** iff `effective ≥ 1` (a `disclosed='none'` session is invisible).
- session in **gap aggregate** iff `effective ≥ 2` **and** completion = complete.
- session in **named gaps** iff `effective ≥ 3`.

`shapeProfReport({ reportMode, sessions, principleLabels })` → response object. Sessions
carry `{ sessionId, name, completion, phase, disclosedMode, principleGaps, profReport }`.
`principleLabels` maps `principle_id → label` (from the decomposition, for the map).

**Disclosure locking** (A2/A6/A7/F5/F6): `disclosed_mode` is written **once**, at probe
start (`mintProbeV2Session`), from the material's `report_mode` at that instant, and
**never updated**. Resume/mid-change safety is structural — nothing rewrites it.

**Gap data** (A8): the Scorer's `emit_reports` gains `principle_gaps` (per-concept
status keyed to decomposition ids) → stored in `sessions.probe_principle_gaps` (feeds
the map). The free-text `prof_report` (already stored) feeds the named drill-down.

**Touch-points** (`file:line` approximate):
- `lib/probe-v2.js`: `EMIT_REPORTS_TOOL` (+`principle_gaps`), `runScorer` (return it),
  `runScoringTrigger.persistReports` call (pass it), NEW `shapeProfReport`, NEW
  `handleProbeV2Reports` / `handleProbeV2ReportMode` / review+publish handlers.
- `db.js`: `persistProbeReports` (+principle_gaps), `mintProbeV2Session` (read+lock
  report_mode → disclosed_mode), NEW `getProbeMaterialConfig` (owner-scoped: payload +
  status + report_mode for review), `setProbeReportMode`, `getProbeReportsForMaterial`
  (owner-scoped join: sessions for a material the requester owns).
- `server.js`: `validateEmitReportsFn` recompiles; mock `emit_reports`/`decompose`
  branches; `/configure` stops at `ready` (no auto-publish) + takes `reportMode`; NEW
  routes (§2); the `/start` response gains a `disclosure` slot.
- `migrations/030_probe_prof_reports.sql`.

**Testability seam pass:** (a) `shapeProfReport` is pure → unit-tested directly. (b)
handlers take injected deps (mirror `handleProbeV2Result`) → in-process route tests.
(c) db helpers use the existing `__setMockClient` fake. (d) the Scorer mock already
short-circuits — extend its `emit_reports` payload with `principle_gaps`. No new seams
needed beyond what probe-v2 already has.

---

## 2. API contracts

All owner-scoped; all 401 if unauthenticated; non-owner → 404 (no leak). `:materialId`
is a uuid (unknown/garbage → owner check fails → 404).

**`POST /api/probe/v2/configure`** (modified) — body `{ sourceMaterial, reportMode?,
title?, courseId? }`. `reportMode` ∈ the 4 values; **optional, absent → `none`** (§0.1).
Returns **202** `{ materialId, status:'decomposing' }`. Background job now stops at
`ready` (NO auto-publish). 400 on missing source or invalid `reportMode`; 401.

**`PUT /api/probe/v2/material/:materialId/report-mode`** — body `{ reportMode }`.
Owner-scoped. 200 `{ ok, reportMode }`. 400 invalid mode; 404 non-owner/unknown; 401.

**`GET /api/probe/v2/material/:materialId/payload`** (review) — owner-scoped. 200
`{ payload, status, reportMode }` — **owner-only; this returns the answer key, never
learner-reachable.** 404 non-owner/unknown; 401.

**`POST /api/probe/v2/material/:materialId/publish`** — owner-scoped, status-guarded.
200 `{ ok, status:'published' }`. 409 `{ error:'not_ready', status }` if not `ready`.
404 non-owner; 401.

**`GET /api/probe/v2/material/:materialId/reports`** — owner-scoped. Response shaped by
`shapeProfReport`:
- `none`     → 200 `{ mode:'none', reportsDisabled:true }`
- `completion` → 200 `{ mode, roster:[{ sessionId, name, status }] }`
- `aggregate_gaps` → 200 `{ mode, roster, aggregate:[{ principleId, label, gapPct, n }] }`
- `named_gaps` → 200 `{ mode, roster, aggregate, students:[{ sessionId, name, status,
  gaps, principleGaps:[{ principleId, status }] }] }`
404 non-owner/unknown; 401. `status` ∈ `completed | incomplete | pending`.

**`POST /api/probe/v2/start`** (modified) — response gains `disclosure:{ mode, notice }`
(notice copy is a per-mode slot — Taylor writes; placeholder for the stub). `none` →
no `disclosure` key.

---

## 3. Data model (migration 030, verified against 028/029 + live reads)

```sql
-- probe_materials: the prof's chosen report level.
ALTER TABLE public.probe_materials
  ADD COLUMN IF NOT EXISTS report_mode text NOT NULL DEFAULT 'none'
    CHECK (report_mode IN ('none','completion','aggregate_gaps','named_gaps'));
-- DEFAULT 'none' is the intentional privacy-safe default (§0.1): an absent
--  reportMode at configure = no reports, never accidental over-collection.

-- sessions: the disclosure LOCKED at probe start + the structured gap result.
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS disclosed_mode       text,   -- locked at mint; NULL = non-probe-v2
  ADD COLUMN IF NOT EXISTS probe_principle_gaps jsonb;  -- [{principle_id, status}] from the Scorer
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_disclosed_mode_check;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_disclosed_mode_check
  CHECK (disclosed_mode IS NULL OR disclosed_mode IN ('none','completion','aggregate_gaps','named_gaps'));
```
Existing columns relied on (no change): `probe_materials(material_id, owner_user_id,
probe_payload, payload_status)`; `sessions(session_id, user_id, tester_name, phase,
material_id, probe_completion, probe_prof_report)`. **Display name = `tester_name`**
(learner-entered; nullable) — no `profiles.name` exists; fallback `"Anonymous"`.
GRANTs: existing `service_role` grants cover the new columns (no new GRANT needed).

**`emit_reports` schema extension** (the Scorer contract):
```
principle_gaps: array of { principle_id: string (\S), status: enum[solid|gap|not_probed] }
  required; additionalProperties:false; keyed to decomposition principle_hierarchy ids.
```
Plus: `agent_scorer.md` (placeholder note), the `emit_reports` mock branch, and
`validateEmitReportsFn` recompiles automatically.

---

## 4. Error handling (each spec failure → mechanism)

| Spec | Mechanism |
|---|---|
| F1 non-owner | every handler: fetch material, `owner_user_id !== user_id` → 404 (no leak). Reports join is owner-scoped at the query. |
| F2 no completers | `shapeProfReport` returns empty `roster`/`aggregate`/`students` → 200, not error. |
| F3 reports disabled | material mode `none` → `{ reportsDisabled:true }`; the function never reads gap fields. |
| F4 pending | session phase `probe_v2_scoring` (or `results_delayed` lease) → `status:'pending'`. |
| F5/F6 locked disclosure | `disclosed_mode` written once at mint, never updated → resume/mid-change can't change it. |
| F7 publish unready | `publishProbeMaterial` already guards `payload_status='ready'`; 0 rows → 409 `not_ready`. |
| F8 small class | no threshold anywhere — shown as-is (Taylor's call; logged to pilot_risks). |
| F9 unknown concept | aggregate skips `principle_id` not in the decomposition's hierarchy + `console.warn`. |
| A11 owner's own session (2026-08-26) | `isNotOwnersOwnSession(ownerUserId)` in `db.js`, applied in **both** `getProbeReportsForMaterial` and `getProbeCompletionCounts`. Plain JS filter, not a PostgREST `.neq()` — `user_id <> owner` is NULL for a NULL `user_id`, which would drop unattributed sessions (F10). |
| F10 unattributed session still counts | the predicate keeps `user_id === null`; only a positive owner match is removed. |
| A12 class misconceptions (2026-08-26) | `_aggregateMisconceptions` in `lib/probe-v2.js`, called from the `mat >= 2` branch of `shapeProfReport` over the SAME `completers` cohort as the means. Source is `sessions.probe_cards` (`kind === 'misconception'`), now selected by `getProbeReportsForMaterial`. Rendered by `renderBeliefs` in `public/class-gap-map.html` as a sibling block under each concept row. |
| A12a label only | the entry is built field-by-field — `{principleId, label, studentCount, beliefs}` — never spread from the card. `quote` / `explanation` / `belief` / `quote_turn` are never read. |
| A12b floor of 2 | `MIN_MISCONCEPTION_COHORT`; a principle whose `students` set is smaller is dropped before the response is built, so the suppressed data never leaves the shaper. |
| A12c concept is the unit | grouped by `principle_id`; students counted by a `Set` of cohort INDEX (no identifier enters the function), beliefs collected in a `Set` of label strings. |
| A12d cohort gate (2026-08-26) | `MIN_MISCONCEPTION_CLASS_SIZE = 5` checked against `completerCount` (the eff>=2 completers, i.e. the OPTED-IN pool) BEFORE `_aggregateMisconceptions` is called — suppressed data never enters the response. Emits `misconceptionsWithheld {reason,need,have}`; `renderLive` turns that into a `.belief-withheld` line. `have` is not a new disclosure (`completerCount` already ships on every aggregate row). |
| F11 order | `[...beliefs].sort()` — a privacy control, not tidiness. |
| F12 empty concept | a principle with no non-empty label is dropped; the renderer also returns early on an empty `beliefs`. |
| F13 unknown concept | `!(pid in principleLabels)` → skipped, F9 parity. |
| **FLAG** | `PROF_MISCONCEPTIONS_ENABLED`, read in `server.js` and passed to the pure shaper as `includeMisconceptions`. OFF ⇒ the field is absent and the response is byte-identical to before. |

---

## 5. Test strategy (each criterion → level + the seam)

**Unit — `shapeProfReport` (pure, the load-bearing core):**
- A3/A4/A5: each mode yields the right shape (roster only / +aggregate / +students).
- A6: mixed `disclosed_mode` sessions under a higher material mode → each capped at
  `min` (e.g. a `completion`-disclosed session never appears in gaps even in `named_gaps`).
- F3: mode `none` → `reportsDisabled`. F2: empty sessions → empty. F4: scoring session → pending.
- F8: 2 completers in `named_gaps` → both shown (no suppression).
- F9: a gap with an unknown `principle_id` → excluded from the aggregate.
- A12/F11/F12/F13 (`tests/unit/probe-v2-prof-report.test.js`, 15 tests): the floor, the
  field firewall (a card carrying verbatim prose in every other field → assert the
  response JSON contains none of it), the belief sort, ladder + completion gating,
  card-kind filtering, dark-by-default, students-not-cards counting. Four
  counter-examples proven red 2026-08-26: floor→1, spread the whole card, count cards
  instead of students, drop the sort.
- A12a end-to-end (`tests/browser/class-misconceptions.spec.js`, 6 tests): the SAME
  firewall asserted against the RENDERED PAGE with a quote planted in the response, so
  a future frontend edit that reads a richer field cannot pass. Plus SHORT/PHONE
  reachability-by-wheel and horizontal overflow, per the layout rule. Counter-examples
  proven red 2026-08-26: append `m.quote` in `renderBeliefs`; `html,body{overflow:hidden}`.
- A12d (6 unit + 1 browser): withheld at 2, at need-1, released at need; the pool
  counts opted-in students only; the marker carries no suppressed text; scores and
  roster untouched (F8 parity); the page explains rather than going silent.
  Counter-examples proven red 2026-08-26: delete the gate; count `visible` instead
  of `completers`; delete the withheld branch in `renderLive`.
- A11/F10: a three-row fixture (owner / student / null user_id) through each db reader
  → owner dropped, other two kept. Contract tests, `tests/unit/probe-v2-db.test.js`;
  counter-example (deleting either `.filter(...)`) proven red 2026-08-26.
- Aggregate math: `gapPct` = gaps / completers-in-aggregate, per principle; labels joined.

**Unit — db helpers (`__setMockClient` fake):** `setProbeReportMode` (owner-scoped),
`getProbeMaterialConfig` (returns payload+status+mode; owner-scoped), `getProbeReports
ForMaterial` (owner-scoped join shape), `persistProbeReports` (+`probe_principle_gaps`),
`mintProbeV2Session` (locks `disclosed_mode` from the material's mode).

**Unit — Scorer:** `runScorer` returns `principle_gaps`; `EMIT_REPORTS_TOOL` has the new
required field; `validateEmitReportsFn` accepts valid / rejects missing.

**In-process route tests (mock db, `app.listen(0)`):** F1 (non-owner 404) on all four
new endpoints; A1/§0.1 (configure requires reportMode); A9/F7 (publish ready→published /
unready→409); A3/A4/A5 mode-shaped GET reports; F3 disabled; A2 (`/start` returns the
per-mode disclosure + locks disclosed_mode).

**Deploy-gate impact:** all above run in the gate (mock-anthropic). The configure-flow
change (no auto-publish) updates the existing async-configure route test (now asserts
it stops at `ready`, and a separate publish call flips to `published`).

---

## 6. Risks + mitigation

1. **Retroactive-disclosure leak (privacy, highest).** A level bump could expose
   undisclosed gaps. → `disclosed_mode` locked at mint + `min(material,disclosed)` rule;
   covered by the A6 mixed-mode unit test. The rule is the load-bearing invariant.
2. **Anonymous-map firewall.** Anonymous mode must read `principle_gaps` only, never
   `prof_report`. → separate columns; `shapeProfReport` includes `prof_report`/named data
   only when `effective ≥ 3`. Asserted in the A4 test (no student attached to any gap).
3. **Scorer contract change touches built scoring.** `principle_gaps` is additive +
   Ajv-validated + retried; F9 tolerates id drift; existing scoring tests must stay green.
4. **Small-class de-anonymization (accepted).** Taylor's explicit no-suppress call →
   log to `project_summit_pilot_risks.md` (privacy), not mitigated in code.
5. **`tester_name` is unverified + nullable.** Display only; fallback `"Anonymous"`. Real
   identity arrives with enrollment; note in-code so it isn't mistaken for verified.
6. **No prof-role auth (stub).** Owner-scoped only — any signed-in user configures+views
   *their own* material. Real faculty gate is the pre-pilot entry-gate slice.
7. **Permissive `report_mode` default** could over-collect → §0.1 (require explicit pick).

---

## 7. Spec ↔ plan trace

| Spec | Plan |
|---|---|
| A1 set level | configure `reportMode` + `PUT …/report-mode`; `report_mode` column |
| A2 disclosure + lock | `/start` `disclosure` slot; `mintProbeV2Session` writes `disclosed_mode` |
| A3/A4/A5 mode shapes | `shapeProfReport` ladder; `GET …/reports` response shapes |
| A6 honor locked level | `effective = min(material, disclosed)`; A6 unit test |
| A7 future-only | `disclosed_mode` written once at mint |
| A8 two gap forms | `principle_gaps` (map) + `prof_report` (named) |
| A9 review→publish | `GET …/payload` + `POST …/publish`; configure stops at `ready` |
| A10 no reports | mode `none`; `/start` omits disclosure; reports `reportsDisabled` |
| F1–F9 | §4 table |

---

## 8. Pseudocode-first pass (review triage)

**Verdict: MEDIUM.** Most is mechanism mirroring built patterns (db helpers, owner-scoped
handlers, mock branches → LOW). The load-bearing novelty is **`shapeProfReport`** — the
privacy ladder + firewall + aggregate — which is exactly where intent-vs-design matters.
That function gets a full pseudocode pass + the A6/A4/F9 tests before anything else.
Order: (1) migration 030, (2) `emit_reports` + Scorer `principle_gaps`, (3) `shapeProfReport`
+ its unit tests, (4) db helpers, (5) endpoints + route tests, (6) configure-flow change
+ disclosure slot. Batch review at each boundary; `shapeProfReport` is the one to watch.
