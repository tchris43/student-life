# Probe Scoring & Report Pipeline — PLAN

**Status:** PROPOSAL 2026-06-10 (maps from the LOCKED `notes/specs/probe_scoring_report_spec.md`). Subject to the spec/plan review gate — nothing is built until Taylor signs off.
**Spec:** `summit/v1/notes/specs/probe_scoring_report_spec.md`
**`/claude-api` consulted:** 2026-06-10 (model IDs, model-scoped caching, tool_choice forcing, input_schema constraints, max_tokens/streaming).

---

## 0. Decisions locked into this plan (triaged 2026-06-10)

| # | Decision | Resolution |
|---|---|---|
| 1 | Data model | §4 below (extends `sessions` + new `course_materials` payload columns + `free_full_session_claims`). |
| 2 | Firewall mechanism | Separate `probe_learner_report` / `probe_prof_report` columns; learner endpoint selects **only** the learner column. §3.4. |
| 3 | Model-scoped cache | Accepted — payload caching is a **Prober-turn** optimization; the Sonnet Scorer eats the payload once (caching only helps its 2 retries). |
| 4 | Decomposer model | **`claude-sonnet-4-6`** (once-per-upload, cost amortized). Reversible via env override; bump to Opus only if seed quality is weak. |
| 5 | Scorer model + thinking | **`claude-sonnet-4-6`** + adaptive thinking + `effort: "medium"` (rubric-grading is the IP read; one call per probe = cheapest place to spend). `SCORER_MODEL` env hatch to **A/B Haiku on real transcripts during validation**; Opus is the up-path only if reads disappoint. |
| 6 | Test seams | Mock-anthropic extension + in-process handler + firewall/idempotency/atomic-claim regression tests. §6. |
| 7 | Migration seams | New `lib/probe-v2.js` alongside the old `lib/probe-chat.js`; cut routing over; delete the old once green. §2.1. |

---

## 1. Agents — the three new Anthropic call sites

| Agent | Model | Call helper | tool_choice | Streaming | Caching |
|---|---|---|---|---|---|
| **Decomposer** | `claude-sonnet-4-6` (`options.model`) | `callModelWithTool` (server.js:735) | forced `{type:"tool", name:"emit_decomposition"}` | no (≤16K out) | n/a (one-shot per upload) |
| **Prober** | `claude-haiku-4-5` (needs `options.model` added to `callModel`) | `callModel` + `end_probe` tool, `tool_choice` **auto** | yes (existing SSE path) | **yes** — payload+answer-key prefix `cache_control:ephemeral`, reused across turns (Haiku 4096-token min) |
| **Scorer** | `claude-sonnet-4-6` (`options.model`) | `callModelWithTool` | forced `{type:"tool", name:"emit_reports"}` | no (≤16K out) | payload cached but model-scoped → only helps its own retries |

**Touch-point:** `callModel` (server.js:575) must gain `options.model` (5-line additive change, mirrors callModelWithTool's resolution chain). Prober resolution: `options.model || process.env.PROBER_MODEL || 'claude-haiku-4-5'`.

**Schema constraint (CLAUDE.md gotcha):** keep `strict` OFF on both tools (Ajv post-validate + retry, as A2 already does); no top-level `allOf`; `additionalProperties:false`. Validate every tool output with a compiled Ajv fn before persist; retry ≤2× on invalid (mirror `synthesizeAndStore`).

**Caching policy (decision 2026-06-10):** the Prober prompt (~3–4K) + payload almost certainly clears Haiku's 4096-token cache minimum naturally — **verify once via `usage.cache_read_input_tokens`; do NOT pad the prefix to force caching** (padding caches dead tokens for pennies of "savings" — an AI code-smell). Revisit only if probe cost becomes a real line item. The Scorer is one-shot → caching is irrelevant to it regardless of model.

---

## 2. The HOW — mechanisms & seams

### 2.1 Migration approach (decision #7)
- New module `summit/v1/lib/probe-v2.js` exports `handleProbeV2Chat`, `PROBE_V2_PHASES`, `runDecomposer`, `runScorer`. The old `lib/probe-chat.js` stays untouched and routed-to until probe-v2 is green on a flag.
- `/api/chat` freemium routing (server.js:~1254, the open `ide_selection`) gains a branch: if `existingSessionMeta.phase ∈ PROBE_V2_PHASES` → `handleProbeV2Chat`; the old `PROBE_PHASES` branch remains until cutover.
- Cutover = flip new probe sessions to mint `probe_v2_active` instead of `probe_triage`. Old in-flight sessions drain on the old path. Delete `probe-chat.js` + old phases in a cleanup commit once no live sessions reference them.
- **Reused, do NOT re-derive:** SSE streaming, `recordChatExchange`, `_sessionRowToMeta` resume scaffold, 404-not-403 auth, `recordExperimentEvent`, `_scoringAjv` validation, Stripe conversion path, score-card UI shell.

### 2.2 Phases (replace the old triage→report→taste chain)
`probe_v2_active` (Prober runs) → [`end_probe` | force-close] → `probe_v2_scoring` → `probe_v2_report` → conversion (`offer` → free-session | paywall | decline) · `probe_v2_incomplete` (≤5 exchanges, no Scorer).

### 2.3 Prober turn loop (pseudocode — load-bearing)
```
// handleProbeV2Chat(req,res,deps) — per user turn, phase=probe_v2_active
1. session = getSessionMeta(sessionId); assert owner (404 if not req.user_id)
2. if phase !== 'probe_v2_active' → 409 wrong_phase   // rejects turns after scoring
3. payload = getProbePayload(session.materialId)       // server-only; answer key never to client
4. sys = proberPrompt + DELIMIT(payload)               // cache_control on last block
5. recordChatExchange(user turn)                        // consent ← getProfile().consentResearch
6. stream = callModel(sys, messages, {model: PROBER_MODEL, tools:[END_PROBE_TOOL], cache:true})
7. relay SSE; accumulate assistant text + detect end_probe tool_use
8. recordChatExchange(assistant turn)
9. if end_probe fired → forceClose(reason:'agent')      // → §2.4
   // finish button (POST /api/probe/force-finish) → forceClose(reason:'explicit')
```
**AUDIT:** time limit DEFERRED — no active-time cap; session ends only via `end_probe` or the finish button. **AUDIT:** resume restores the same session (no active-budget accounting).

### 2.4 end_probe → Scorer trigger (pseudocode — idempotent, the race-safe core)
```
// runScoringTrigger(deps, {sessionId, userId, endId}) — lib/probe-v2.js
1. exchanges = countExchanges(sessionId)                // COUNT FIRST: a throw here takes
                                                        //   NO claim → session stays active →
                                                        //   immediate retry, no lease wait
2. if exchanges <= 5:                                   // spec: ≤5 → no Scorer
      setIncomplete(sessionId)                          //   phase-guarded (only if still active)
      return {scored:false, reason:'incomplete'}
3. payload = getPayload(sessionId)                      // PREREQUISITE, BEFORE claiming. A missing
   if !payload:                                         //   payload is STRUCTURAL (config error), not
      return {scored:false, reason:'no_payload'}        //   transient → no claim, no Scorer (no
                                                        //   ungrounded judgment), session stays active
4. claimed = beginScoring(sessionId, userId, endId)     // atomic_begin_scoring RPC: UPDATE WHERE
                                                        //   user_id=userId AND (phase='probe_v2_active'
                                                        //   OR stale lease) → ownership + idempotency
                                                        //   + lease-recovery. Claimed only NOW, so a
                                                        //   count/payload failure never spends it.
5. if !claimed → return {scored:false, reason:'already_scoring'}
6. transcript = getTranscript(sessionId)
7. reports = runScorer({transcript, payload}) w/ ≤2 retries   // Sonnet, forced emit_reports
      → on final failure: markResultsDelayed(sessionId)       //   NULL lease stamp → immediate re-claim
        return {scored:false, reason:'results_delayed'}
8. // FIREWALL: persist the two reports to SEPARATE columns + complete the session
   persistReports(sessionId, {student: reports.student_report, prof: reports.prof_report})
   // db.persistProbeReports also flips phase→report, completion→complete, scored_at→now
9. return {scored:true}
```
**AUDIT:** step 1 is the idempotency + race gate — `phase='probe_v2_active'` in the WHERE makes both end_probe-twice and end_probe∥force-close resolve to exactly one Scorer run (mirrors `recordStripeEventIfNew`). **AUDIT:** step 6 failure path = "results delayed", never a dead error (spec failure criterion).

### 2.5 Testability seam pass (per CLAUDE.md, before code)
- **Mock-anthropic:** extend the `TEST_MOCK_ANTHROPIC` short-circuit (server.js:770) to Decomposer/Prober/Scorer — canned tool_use payloads + a scripted Prober stream + a scripted `end_probe`. Lets the deploy gate exercise the full chain with zero API spend.
- **In-process:** `handleProbeV2Chat`, `runDecomposer`, `runScorer` are plain exported fns taking `deps` (db, callModel, validators) — invoked directly in tests, no server spawn (mirrors how probe-chat is structured).
- **Firewall seam:** the learner result endpoint is a thin `SELECT probe_learner_report` — testable by asserting the response body never contains any `probe_prof_report` substring.
- **Atomic seams:** `atomic_begin_scoring` and `atomic_claim_free_session` are SECURITY DEFINER RPCs (mirror `atomic_decrement_credit`) — testable for the concurrent-double case.

---

## 3. API contracts

> Auth: `req.user_id` from Bearer JWT (existing middleware). "owner 404" = the no-existence-leak pattern from `/api/my-sessions/:id`.

### 3.1 Configure-probe (professor)
**`POST /api/courses/:courseId/probe/decompose`** — prof-owner only.
- Auth: 401 no JWT; 404 if course not owned by `req.user_id`.
- Req: `{ materialId }`.
- 202 `{ status:'decomposing' }` (kicks Decomposer; or 200 `{ status:'ready', summary }` if run sync). On Decomposer failure after 2 retries → 502 `{ error:'decompose_failed' }` (professor-facing). On oversize source → 413 `{ error:'material_too_large' }`.

**`POST /api/courses/:courseId/probe/publish`** — prof-owner only.
- Req: `{ materialId }`. 200 `{ status:'published' }`. 409 `{ error:'not_ready' }` if payload_status≠ready.
- ⚠ **MUST guard `payload_status='ready'`** — never publish a material whose Decomposer payload is null/invalid (failed or still-decomposing). This is the **upstream prevention** for the scoring-time `no_payload` backstop (§2.4 step 3, **cause C**: "published without a valid payload").

### 3.2 Student probe (turn) — via existing `/api/chat`
- Entry first-turn (no session): enrollment + published-payload gate.
  - not enrolled → 403 `{ error:'enrollment_required' }`
  - wrong course → 404 `{ error:'course_not_found' }`
  - no published payload → 409 `{ error:'probe_not_ready' }`
  - ok → mint `probe_v2_active` session **with `material_id` set on the row** (so scoring can later resolve the payload), seeded with the payload's seed problem; SSE first Prober message.
- ⚠ Setting `material_id` + gating on a *published* payload here is the **upstream prevention** for the scoring-time `no_payload` backstop (§2.4 step 3, **cause B**: "session minted with no/wrong material_id"). The remaining cause — **A: prof deletes/unpublishes the material mid-probe** — is an unpreventable race the backstop handles (session stays active; operator re-publishes; student re-closes).
- Subsequent turns: SSE stream; may emit `phase_transition` (→scoring), `results_delayed`, or `report_ready`.

### 3.3 Force-finish / explicit end
**`POST /api/probe/force-finish`** — owner only. Triggers §2.4 `forceClose(reason:'explicit')`. 200 `{ ok:true, phase }`.

### 3.4 Learner result (firewall read)
**`GET /api/probe/:sessionId/result`** — owner only (404 cross-user).
- 200 `{ studentReport }` — selected from `probe_student_report` **only**. Never selects/returns `probe_prof_report`. `incomplete` → `{ status:'incomplete' }`. scoring in flight → `{ status:'results_delayed' }`.

### 3.5 Professor report (class map)
**`GET /api/courses/:courseId/probe/report`** — prof-owner only (404 otherwise; students always denied).
- 200 `{ students:[{ userId, name, completion, profReport }], classMap }` — **consent-gated**: rows filtered to `profiles.consent_research IS TRUE` (same gate as migration 025 views).

### 3.6 Conversion
**`POST /api/probe/convert`** — owner only.
- `{ action:'decline' }` → 200 `{ message }`.
- `{ action:'accept' }` → atomic free-claim: if first-ever → 200 `{ started:true, sessionId }` (full Summit session); if used → 200 `{ paywall:true }`.

---

## 4. Data model (migration `028_probe_v2`)

> Verified against `_sessionRowToMeta` (db.js:267) + `getProfile` (db.js:574). New tables need explicit GRANTs (memory `project_supabase_data_api_grant_change`).

**ALTER `sessions`** (additive, like migration 019 added `probe_report`):
| Column | Type | Notes |
|---|---|---|
| `probe_student_report` | `jsonb` | **firewall — student only** |
| `probe_prof_report` | `jsonb` | **firewall — prof only** |
| `probe_completion` | `text` | `complete` / `incomplete` (CHECK) |
| `probe_scored_at` | `timestamptz` | set when scoring completes |
| `probe_scoring_started_at` | `timestamptz` | scoring-claim **lease** stamp (recovery) |
| `probe_end_id` | `text` | idempotency key |
| `material_id` | `uuid` | FK → course material |

**Course-material payload** (extends migration 016's courses/materials — **dependency**, see Risks):
| Column | Type | Notes |
|---|---|---|
| `probe_payload` | `jsonb` | hierarchy + seeds + **answer/rubric** + depth target. **Server-only — never in a client response.** |
| `probe_payload_status` | `text` | `decomposing`/`ready`/`published` (CHECK) |
| `probe_published_at` | `timestamptz` | |

**New table `free_full_session_claims`:**
`user_id uuid PRIMARY KEY REFERENCES auth.users`, `claimed_at timestamptz`, `session_id text`, `status text`. + RPC `atomic_claim_free_session(user_id) → claimed boolean` (SECURITY DEFINER, INSERT … ON CONFLICT DO NOTHING). + GRANTs.

**RPC `atomic_begin_scoring(session_id, user_id, end_id) → boolean`** — SECURITY DEFINER conditional UPDATE. The WHERE guard enforces idempotency (`phase='probe_v2_active'`), ownership (`user_id`), **and lease-based recovery** (re-claimable if stuck in `scoring` > 1 min, so a dead claimant never wedges the session; `markResultsDelayed` sets the stamp stale for immediate re-claim). Sets `probe_scoring_started_at = now()` on claim (§2.4 step 1).

**Phase CHECK:** widen `sessions_phase_check` to allow the `probe_v2_*` phases (mirror migration 024).

**Decomposer payload schema** (`schemas/probe_payload.json`, Ajv-validated): `{ principle_hierarchy[], seeds[ { problem, conceptual_or_recall, answer, rubric, extensions[ {condition, answer, rubric} ] } ], depth_target }`. No top-level `allOf`; `additionalProperties:false`.

**Scorer tool schema** (`emit_reports`): `{ learner_report: {...}, prof_report: {...} }` — two top-level objects → persisted to the two firewall columns. No numeric score field anywhere.

---

## 5. Error handling (each spec failure → mechanism → criterion)

| Failure | Mechanism | Spec criterion |
|---|---|---|
| Not enrolled / wrong course / no payload | gate at first-turn (§3.2) | Access |
| Decompose fails | retry ×2 in `runDecomposer`; 502 to **professor** | Configure |
| Material too big | size check before Decomposer; 413 to professor | Configure |
| ≤5 exchanges | §2.4 step 4 → `incomplete`, no Scorer | Session |
| end_probe ×2 / end_probe∥force-close | `atomic_begin_scoring` (§2.4 step 1) | Session idempotency |
| Pause/resume | active-ms clamp (§2.3 step 5) | Session |
| Bad/mismatched seed (no ground truth) | Scorer prompt instructed to score-with-note, no false floor; payload flag surfaced | Scorer |
| Expert-tier above rubric | Scorer judges rubric-free (prompt + payload depth_target) | Scorer |
| Consent absent/revoked | prof report filtered on `consent_research` | Consent |
| Scorer fails ×2 | `results_delayed`, transcript persists for re-score | Failure/infra |
| Server 500 | existing global handler → "server is down" | Failure/infra |
| Concurrent free-accept | `atomic_claim_free_session` | Conversion |

---

## 6. Test strategy (each test → criterion + seam)

| Level | Test | Criterion | Seam |
|---|---|---|---|
| unit/in-proc | enrollment/course/payload gates return 403/404/409 | Access | in-proc handler |
| in-proc (mock-anthropic) | full chain start→Prober→end_probe→Scorer→report | end-to-end | mock short-circuit |
| **regression** | **learner result body never contains prof-gap text** | **firewall** | `SELECT learner` endpoint |
| regression | double end_probe → exactly one Scorer run | idempotency | `atomic_begin_scoring` |
| integration | dead claim (stuck `scoring`) → re-scores after 1-min lease | recovery | `atomic_begin_scoring` stale-lease (needs live DB + clock) |
| regression | two concurrent accepts → one free grant | conversion | `atomic_claim_free_session` |
| unit | ≤5 exchanges → no Scorer, `incomplete`, no claim taken | session | `countProbeExchanges` + count-before-claim |
| unit | count fails → no claim taken (session stays active for retry) | resilience | count-before-claim order |
| unit | Scorer fail ×2 → `results_delayed` not error | failure | mock Scorer throw |
| unit | prof report excludes non-consenting rows | consent | consent filter |

Test specs are Claude-drafted, **Taylor-reviewed at implementation** (TDD division of labor). Live-API tier (real Decomposer/Scorer quality) is env-gated, excluded from the deploy gate.

---

## 7. Spec ↔ plan trace

| Spec acceptance criterion | Plan mechanism |
|---|---|
| zero decomposition on student start | payload read from cache (§3.2, §4) |
| answer key server-only | `probe_payload` never in any client response (§3, §4) |
| learner-only field, not filtered at read | separate column + `SELECT learner` (§3.4) |
| Scorer grades against rubric, transcript=data | Scorer prompt + payload ground-truth (§1, §5) |
| any end_probe/force-close → score once | `atomic_begin_scoring` (§2.4) |
| non-owner can't trigger scoring | endpoint 404 + `atomic_begin_scoring` user-scoped WHERE (§2.4) |
| 15-min active, pause/resume | active-ms clamp (§2.3) |
| one free session globally | `atomic_claim_free_session` (§4) |
| prof report respects current consent | consent filter (§3.5) |
| Prober Haiku / Scorer Sonnet, cache payload | §1 |
| results delayed on Scorer fail | §2.4 step 6 |

---

## 8. Known risks carried from the spec (design against)
- **Courses/enrollment dependency (DECIDED 2026-06-10 — option b):** first build **stubs a single demo course + enrollment** (keeps the critical path on the new Decomposer/Prober/Scorer IP, not on un-parking migration 016). The real enrollment gate + prof↔course-ownership authz wires to 016's tables **before the pilot**. The stub must be obvious in code so it doesn't ossify (per CLAUDE.md demo-shortcut guardrail).
- Source material = untrusted input → Decomposer prompt-injection: delimit payload as data; validate.
- Schema-validate all LLM JSON (payload + reports) before persist; output-encode the rendered learner report.
- Resume two-tab concurrency → optimistic lock on the session row.
- Prober context holds the answer key → leak is prompt-enforced (Scott's lane); add a guard where feasible.
