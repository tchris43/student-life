# Probe Mode — MASTER PLAN (the HOW)

- **Status:** DRAFT 2026-06-25 — reverse-engineered from the current code + the build-state delta, then reconciled against the ratified master spec.
- **Spec:** `summit/v1/notes/specs/probe_master_spec.md` (intent contract). This plan maps each spec acceptance criterion to its current mechanism and flags the rework where code ≠ intent.
- **Layer:** PLAN. Reverse-engineered, so most of the HOW already exists; the load-bearing rework (answer-seal AC2, numeric scoring AC7) gets a pseudocode-review pass at its build batch before any edit.
- **Schema/seam facts below verified against the live tree 2026-06-25** (all 12 load-bearing seam claims confirmed against code — line refs exact).

---

## 1. Build-state delta (spec AC → current mechanism → state → rework)

| Spec | Current mechanism (file:line) | State | Rework needed |
|---|---|---|---|
| **AC1** decompose-once + cohort cache | `runDecomposer` probe-v2.js:249; cached in `probe_materials.probe_payload`; `/configure` server.js:~5789 | **BUILT** | none |
| **AC2** answer-seal (Prober payload excludes answers) | `sealProberPayload` strips seed/extension answers at the `buildProberMessages` chokepoint (probe-v2.js); Scorer keeps full payload | **✅ BUILT 2026-06-29** (batch 1) | done — security test in probe-v2-prober.test.js; 146/146 green |
| **AC3** A1 bypass → straight to Prober | first-session fork server.js:~2603-2669; `convertSessionToProbeV2` db.js:~3191 | **BUILT** | none |
| **AC4** Prober neutral, fires end-signal | `END_PROBE_TOOL` probe-v2.js:~371; detected in `handleProbeV2Chat` → `runScoringTrigger` | **BUILT** (behavior owned by Prober prompt) | wire Scott's new prompt (see §3) |
| **AC5** pause/resume same session | session messages re-fetched by id (resume within a session) | **PARTIAL** | confirm a stepped-away learner resumes same session, not fresh; no cross-session persistence yet |
| **AC6** end-signal triggers Scorer w/ transcript | `runScoringTrigger` probe-v2.js:35 (idempotent, owner-scoped, lease-recoverable) | **BUILT** | none |
| **AC7** numeric 0–100 per principle + Scorer lecture_score | `emit_reports.principle_gaps` now `{principle_id, score 0-100}`; `lecture_score` added (OPTIONAL, flip-marker); migration 042; Scott's real Scorer wired | **✅ BUILT 2026-07-01** (batch 3) | `lecture_score` flips to required when Scott emits it (todo #51); migration 042 must be applied |
| **AC8** student endpoint returns only student_report | `persistReports` separate fields probe-v2.js:87; `getProbeResult` selects student only db.js:~3213 | **BUILT** | none (re-verify after AC7 schema change) |
| **AC9** expert-tier (no-rubric) judged on merits | Scorer prompt instruction | **BUILT** (prompt) | wire new scorer prompt |
| **AC10** anonymous cohort gap map | `shapeProfReport` now aggregates **per-principle MEAN score** (transition-safe); `class-gap-map.html` renders mean scores | **✅ BUILT 2026-07-01** (batch 3) | prof-read spec updated to mean score; UI copy embraces scores |
| **Inv: report firewall (student)** | persistReports + getProbeResult | **BUILT** | none |
| **Inv: commerce firewall** | agents have no payment-state access; credit decrement isolated in server.js pre-fork | **BUILT** | none |
| **Inv: text-authoritative** | Decomposer prompt | **BUILT** (prompt) | wire new decomposer prompt |
| **Edge 11** seed-mismatch omit | Scorer prompt | **PARTIAL** | upstream seed QC absent (resp. #15) |
| **Edge 12** below-threshold incomplete | `MIN_EXCHANGES_TO_SCORE=5` probe-v2.js:16; `setIncomplete` | **BUILT** | confirm threshold policy w/ Scott |
| **Edge 13** transcript-as-data | Scorer prompt + userContent labeling probe-v2.js:155 | **BUILT** | none |
| **Edge 14** cohort access gate | `probe_enrollments` table exists (migration 028), **unused**; TODO server.js:5580 (in `/api/probe/v2/start`, mints without checking) | **STUB** | wire the enrollment gate |

**Absent entirely (responsibilities backlog, not yet specced as ACs):** validation correlation (#6b), conversion CTA placement (#8), Prober dev/live tag-strip (#10), cross-session persistence (#11), seed quality control (#15), real-time laundering decision (#16), naming rename (#18).

---

## 2. The two load-bearing reworks (pseudocode pass — review before build)

### 2.1 Answer-seal split (AC2) — modification to an existing load-bearing path

**Intent:** the Prober's context must never contain seed/extension answers; enforced by absence. The Scorer keeps the full payload unchanged.

**Seam:** one payload object is fetched (`getPayload`) and fed to both `buildProberMessages` (Prober) and `runScorer` (Scorer). Introduce a pure projection applied only on the Prober path.

```
// NEW pure helper, probe-v2.js (next to _formatProberPayload)
sealProberPayload(payload):                    // returns a deep copy, answers removed
  return {
    principle_hierarchy: payload.principle_hierarchy,      // unchanged
    seeds: payload.seeds.map(s => ({
      problem: s.problem,
      rubric:  s.rubric,                                   // rubric stays — steers pressure-testing
      // answer: DROPPED
      extensions: s.extensions.map(e => ({ condition: e.condition, rubric: e.rubric })),  // answer DROPPED
    })),
    depth_target: payload.depth_target,
  }

// buildProberMessages(payload, clientMessages):
//   CHANGE: feed sealProberPayload(payload), not payload.
//   _formatProberPayload's header text drops "correct answers" from its description.
```

- **AUDIT — load-bearing correctness boundary.** The seal must be applied at assembly, not relied on via prompt. Gets a dedicated test: assert the JSON string fed to the Prober contains no seed/extension `answer` value. Counter-example: a test that fails if `buildProberMessages` is reverted to pass the raw payload.
- **AUDIT — cache key.** `_formatProberPayload` is cache-broken by this change (different prefix). Fine — cost only, one-time.
- **Scorer path unchanged** — `runScorer` keeps the full payload (probe-v2.js:153). Verify the seal helper is NOT in the Scorer path.
- **Intent-vs-design check for Taylor:** dropping `answer` from extensions but **keeping `rubric`** — confirm the rubric alone never reconstructs the answer for the Prober. (Scott's prompt treats the rubric as steering-only; the risk is a rubric that states the answer verbatim. Possible upstream Decomposer guard — flag, don't block.)

### 2.2 Numeric scoring (AC7) — replace categorical gaps with 0–100 + lecture_score

**Intent:** each probed principle scored 0–100; Scorer emits an explicit `lecture_score` rollup; unprobed principles omitted.

**Three coupled changes (one batch):**

```
// (a) EMIT_REPORTS_TOOL schema, probe-v2.js:108
//   principle_gaps  → principle_scores : [{ principle_id, score:0-100 }]   (omit unprobed)
//   ADD lecture_score : number 0-100   (Scorer-computed rollup)
//   required: ['student_report','prof_report','principle_scores','lecture_score']

// (b) runScorer return (probe-v2.js:170) + validateReports — carry the new fields.

// (c) persistProbeReports (db.js:3097) + DB columns + shapeProfReport aggregate (probe-v2.js:548-566):
//   storage moves from categorical status → numeric score; cohort map aggregates
//   mean/percentile per principle over present entries; lecture_score stored per session.
```

- **OPEN — field naming:** `principle_gaps`→`principle_scores` rename vs keep-name-change-type. Rec: rename for clarity (the data is no longer a gap list). Decide at build.
- **Data model (verified 2026-06-25):** per-principle result is stored in `sessions.probe_principle_gaps` **jsonb** (migration **030**), today `[{principle_id, status: solid|gap|not_probed}]`. AC7 migration changes that shape to `[{principle_id, score}]`. **No lecture-score column exists today** — AC7 must ADD one (e.g. `sessions.probe_lecture_score numeric`). Aggregate to rewrite: probe-v2.js:552 (`if (g.status === 'gap') …`).
- **Dependency:** Scott's scorer prompt must instruct emitting `lecture_score` (shared-todo logged 2026-06-25). The schema can ship first (prompt narrates the number already); the field stays unpopulated until the prompt edit lands — so **gate the AC7 build on the prompt edit**, or ship schema + accept null lecture_score transitionally.
- **Downstream:** AC8 firewall re-verified (scores are prof/aggregate data — must not leak to the student endpoint); AC10 cohort aggregate rewritten; #6b validation correlation (absent) now has a real number to correlate.

---

## 3. New-prompt wiring (AC4/AC9 + decomposer)

Current code loads `agent_decomposer.md` / `agent_prober.md` / `agent_scorer.md` (old). Scott's rewritten prompts live in `shared_files` as `probe_decomposer.md` / `probe_prober_developer.md` / `probe_prober_live.md` / `probe_scorer.md`.

- Pull all four into `summit/v1/prompts/` (local). The old files (`agent_prober.md`, `agent_decomposer.md`, `agent_scorer.md`) exist there now.
- Repoint the three loaders (all `loadActivePrompt(...)`, hot-reloaded): Prober server.js:5528 `'agent_prober'`, Decomposer server.js:5711 `'agent_decomposer'`, Scorer server.js:5473 `'agent_scorer'`. Either overwrite those files with Scott's content or change the keys to `probe_*`.
- **Prober is two variants** (dev w/ `[Probe — phase]` tags, live w/ tags stripped) — needs the variant-select + tag-strip backstop (responsibilities #10, currently absent). Until built, ship `probe_prober_live.md` as the single live prompt.
- The new Prober prompt assumes the answer-seal — so **§2.1 must land with or before the prompt swap**, else the prompt and payload disagree.

---

## 4. API contracts touched

| Method · Path | Change |
|---|---|
| `POST /api/probe/v2/configure` server.js:5792 (job `runDecomposeJob` 5734-5775) | none (AC1 built) |
| `/api/chat` probe turn → `handleProbeV2Chat` | Prober payload now sealed (§2.1); behavior change only |
| end-signal → `runScoringTrigger` | none structurally; Scorer output schema changes (§2.2) |
| student result endpoint (`getProbeResult`) db.js:~3213 | re-verify firewall after AC7 (no scores/lecture_score in student payload) |
| prof report + cohort endpoints | consume numeric scores (§2.2c) |

---

## 5. Error-handling / edge mapping (unchanged seams)

- Scorer transient failure → 3 attempts → `results_delayed` (probe-v2.js:14, 72-83). Unchanged.
- Missing payload → no-score backstop (probe-v2.js:52-56). Unchanged.
- Idempotent end_probe / finish-button race → `beginScoring` atomic claim (probe-v2.js:64). Unchanged.
- Below-threshold → `setIncomplete` (probe-v2.js:42). Unchanged.

---

## 6. Test strategy (new/changed only)

| Test | Level | Covers |
|---|---|---|
| Prober payload contains **no** seed/extension `answer` | unit (security boundary) | AC2 — counter-example: revert to raw payload |
| Scorer still receives full payload incl. answers | unit | AC2 (seal not over-applied) |
| `emit_reports` accepts numeric `principle_scores` + `lecture_score`; rejects old categorical | unit | AC7 |
| cohort aggregate computes per-principle over present numeric entries; omits absent | unit | AC10 |
| student endpoint returns no scores/lecture_score/prof_report after AC7 | integration (firewall regression) | AC8 |
| new prompts load + Prober runs sealed end-to-end (mock-anthropic) | integration | AC4/§3 |

---

## 7. Spec ↔ plan ↔ code trace

- AC1→§1 built · **AC2→§2.1 (rework)** · AC3→§1 built · AC4→§3 · AC5→§1 partial · AC6→§1 built · **AC7→§2.2 (rework)** · AC8→§1 built (re-verify) · AC9→§3 · AC10→§2.2c · Edge11→#15 absent · Edge12→§1 built · Edge13→§1 built · Edge14→§1 stub.
- The two ratified divergences were AC2 + AC7. **AC2 closed 2026-06-29 (batch 1).** AC7 remains the one code-vs-intent break in the *built* pipeline; everything else built is spec-aligned, and the remainder is greenfield backlog.

---

## 8. Build batch order (proposed)

1. ~~**Answer-seal split (§2.1)** + its security test~~ — ✅ **DONE 2026-06-29** (146/146 green).
2. ~~**New-prompt wiring (§3)**~~ — ✅ **DONE 2026-06-30**. Decomposer + Prober synced to Scott's 06-25 versions (md5-exact); loaders unchanged (overwrote live `.md`). Scorer swap moved into batch 3.
3. ~~**Numeric scoring (§2.2)** — schema + migration + aggregate + Scott's Scorer + frontend~~ — ✅ **DONE 2026-07-01** (425/425 green). `lecture_score` OPTIONAL until Scott (#51); migration 042 pending apply.
4. Backlog (separate specs as they come up): validation correlation, conversion CTA, dev/live tag-strip, pause/resume, seed QC, access gate, naming rename.
