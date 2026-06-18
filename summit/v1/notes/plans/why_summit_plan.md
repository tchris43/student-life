# Why Summit — PLAN (the HOW)

**Status:** DRAFT for Taylor review · **Date:** 2026-06-16 · **Spec:** `../specs/why_summit_spec.md` (locks the WHAT/WHY/A#/F#)
**Branch base:** `fix/new-session-id-reuse` (rebase onto `main` before PR). **Latest migration:** 031 → this feature is **032**.

> **Read order:** §1 mechanisms → §2 data model → §3 API contracts → §4 error handling (F-trace) → §5 test strategy → §6 spec↔plan trace.
> **Load-bearing-modification flag:** this feature **modifies the Phase-2B paywall gate** ([server.js:1440](../../server.js#L1440)) and the **scoring path**. Those edits do **NOT** pass the skip-pseudocode gate — each gets a pseudocode-first review pass before CODE (called out inline as **⚠ PSEUDOCODE-FIRST**). Additive new files (start endpoint, seed builder, entitlement helpers mirroring `atomicDecrementCredit`) pass the additive gate and can be batched.

---

## 1. The HOW (mechanisms + seams)

### 1.1 Entry & variant freeze — the spine

The single entry: probe done → user clicks into free session → variant pipeline runs. Implemented as a **dedicated start endpoint** mirroring `POST /api/probe/v2/start`, so /api/chat stays mostly intact and the variant is stamped on the session row at creation (this is what makes A3 "frozen at session start" true by construction).

**Scope (post-A5-reversal):** this endpoint is the **free-taste entry only**. Why Summit is always free; paid sessions run the **standard** pipeline through the existing entry/gate (untouched by this feature).

```
POST /api/why-summit/start  (auth required)
  1. entitlement = getWhySummitEntitlement(user_id)        // new helper, §2.2
  2. IF entitlement.status === 'in_progress':
        return { sessionId: entitlement.session_id, resumed: true }   // A15/A16/F4/F9
  3. IF no completed probe for user_id:                    // hasCompletedProbe(user_id)
        return 409 { error: 'probe_required' }             // F1 → frontend routes to probe
  4. IF entitlement.status === 'consumed':
        return 409 { error: 'free_taste_consumed', standard: true }   // A2/F2 → frontend routes to standard paid entry (offer shown there)
  5. // status === 'available'
     sessionId = mintSessionId()
  6. insertSessionStub({ sessionId, userId, isBypassSession:false, tasteVariant: 'why_summit' })
  7. setWhySummitEntitlement(user_id, status='in_progress', session_id=sessionId)  // NOT consumed yet (A14)
  8. recordExperimentEvent(why_summit_started)             // A29
  9. return { sessionId, resumed: false }
```

**Why a stamped column, not a runtime fork:** stamping `taste_variant='why_summit'` on the session row at creation means every downstream read (A1 select, A2 synth, A3 loop, the gate, the end-of-session consume) just reads the row — no re-deciding, no mixing (A3, A4). Because Why Summit is free-only, `taste_variant='why_summit'` alone fully implies "free taste" — no separate `funding_source` needed.

### 1.2 Variant threading through A1 → A2 → A3

Single new selector, read off the stamped row. **Additive** — extends the existing `selectAgent1Prompt` switch.

- **A1 (intake):** [server.js:1774](../../server.js#L1774) `turnAgent = await selectAgent1Prompt(meta)`. Extend `selectAgent1Prompt` ([server.js:1125](../../server.js#L1125)): `if (meta.tasteVariant === 'why_summit') return 'agent1_why_summit'` (checked before the project-returning branch). Prompt loads via existing `getDraftPromptForAgent || prompts/<agent>.md` — `agent1_why_summit` already in `VALID_AGENTS` ([server.js:314](../../server.js#L314)), so admin drafts work for free.
- **A2 (synthesis):** the synthesis call (`threeAgent.synthesizeAndStore`, [server.js:2505](../../server.js#L2505)) takes a system prompt. Pass `loadActivePrompt('agent2_why_summit')` when `meta.tasteVariant === 'why_summit'`, else the base A2 prompt. **One-line variant pick at the call site.**
- **A3 (loop):** [server.js:1776](../../server.js#L1776) `turnAgent = 'agent3'`. Extend to `meta.tasteVariant === 'why_summit' ? 'agent3_why_summit' : 'agent3'`. `agent3_why_summit` already in `VALID_AGENTS`.

Net: **3 read-the-stamped-column edits**, no new state. No base/variant mixing possible because all three read the same frozen column (satisfies A4).

### 1.3 Probe → intake seeding (8-field handoff)

A1's 8 handoff fields (a–h). Variant seeds **a, d, f** from the probe; **g** = Method Priming (NOT probe); **h** = A1 source invitation (runs); **b, c, e** = in-session intake. The probe Rule-3 Probe phase is **shortened** because gaps already exist.

**Seed source — RESOLVED (Taylor 2026-06-17, option 1).** `probe_student_report` is **free-form prose** (Scott's scorer writes the learner-facing report), NOT a structured object — the only structured probe data is `probe_principle_gaps` (`gap`/`solid`/`not_probed` per principle id, needing a decomposition join to be human-readable). So the seed does NOT extract a/d/f as keys; it injects the probe's learner-facing prose + a directive, and `agent1_why_summit` maps it into its a/d/f handoff itself. (Structured `principle_gaps` resolution = deferred option 2.)

Mechanism — a new seed block appended to A1's system prompt (mirrors `loadGlobalLearnerContextBlock`):

```
buildWhySummitSeedBlock(userId):                      // server.js, additive, exported for tests
  IF !userId OR !db.isEnabled(): return ''
  report = db.getLatestCompletedProbeReport(userId)   // { studentReport, materialId } | null
  IF !report.studentReport: return ''                 // F3 → A1 falls back to "didn't surface" machinery
  return "--- PROBE FINDINGS ---\n<studentReport prose>\n
          DIRECTIVE: gaps already diagnosed — SHORTEN your Probe phase (Rule 3); do not
          re-run a full diagnostic; use these findings to seed topic & scope, observed
          relationship, and what didn't surface.\n--- END ---"   // A6/A7
```

Injected only when `phase === 'intake' && meta.tasteVariant === 'why_summit'`, right beside the existing globalCtx injection. **g/h/b/c/e need no plumbing** — produced by A1's own prompt machinery (Method Priming, source invitation, intake).

> **FIREWALL:** `getLatestCompletedProbeReport` selects `probe_student_report` ONLY (already learner-facing prose) — never `probe_payload` (answer key/rubric). The seed cannot leak ground-truth to A1.

> **⚠ OPEN — SCOTT'S LANE (found in live test 2026-06-18):** the seed is correctly INJECTED into A1's system prompt + found in context, but `agent1_why_summit.md` has **no instruction to consume it** and its designed flow opens with a fresh first-contact intake — so A1 doesn't *proactively* lead with the probe findings (it references them only once the learner surfaces them). The injected DIRECTIVE was strengthened as an interim nudge (`buildWhySummitSeedBlock`), but the **proper fix is a prompt hook in `agent1_why_summit.md`** telling A1 to open from the probe findings + pre-fill handoff a/d/f. Also reconcile with `agent3_why_summit` line 580, which says the probe gap-map joins as an **Agent 2** input — decide A1-seeded vs A2-seeded (or both) with Scott.

### 1.4 Entitlement consume + paid metering (end of session)

The free taste consumes on `end_loop` → A4 path, NOT at start. Paid sessions decrement a credit at the same point. Both are **idempotent on the session row** so resume/abandon never double-charges (A15/A20/F5/F10).

Why Summit is free-only, so the consume hook is **just the free-taste transition** — no credit decrement (paid metering lives in the existing standard-session path, not here).

**IMPLEMENTED — THREE genuine-completion sites (batch 5 + 2026-06-18 fix):** the consume fires wherever the session genuinely completes on **A4 success**, guarded on `tasteVariant === 'why_summit'`:
1. `/api/chat` **awaiting_close_response** (transfer-problem close) → `phase='closed'` + consume.
2. `/api/chat` **end_loop incomplete_session** (agent-driven close) → `phase='closed'` + consume.
3. `/api/session/score` — the **Finished button** (`endSession()`), the path most learners actually use → on success: `updateSessionPhase('closed')` + consume + `session_completed`. **(This was missed in the original batch 5 — "/api/session/score is not a consume site" was wrong; a manual Finish IS a genuine completion. Live bug found 2026-06-18: a finished session stayed `loop`, never consumed, no offer.)**

Each: `await db.consumeFreeSession(userId)` (A14 — RPC flips in_progress→consumed, idempotent across all three) + `recordExperimentEvent('session_completed')` (A29).

**F8 ruling (Taylor 2026-06-17):** on A4 **failure** all three paths bail before the hook (the `/api/chat` ones roll back to `loop`; `/api/session/score` returns the error before the hook), so the taste stays `in_progress` (resumable) — a transient scoring error never burns the free taste.

**Idempotency (F5/F9):** `consume_free_session` only flips rows `WHERE status='in_progress'` → a second/concurrent completion is a no-op. No double-consume possible. Non-fatal: a consume error is logged but the learner still gets their score.

**Abandon path:** nothing consumes mid-session, so leaving = entitlement stays `in_progress` → `POST /api/why-summit/start` returns the same sessionId (A15/A16). Resume of the conversation itself reuses the existing /api/chat resume-by-sessionId (continue mid-conversation, like probe.html) — no new resume mechanic.

> **⚠ PSEUDOCODE-FIRST:** the consume hook sits in the **scoring/end-of-session path** — load-bearing state transition. Pseudocode pass + the idempotency review before CODE (no credit math now, so the review is lighter than originally scoped).

### 1.5 Paywall-gate modification (free-taste sessions have 0 credits)

The first-turn gate ([server.js:1475-1484](../../server.js#L1475)) currently 402s a 0-credit non-bypass user. A free-taste Why-Summit session is exactly that, so the gate must learn the entitlement:

```
in the gate / end_intake decrement, for the session row:
  IF session.taste_variant === 'why_summit':
        ALLOW, do NOT require credit, do NOT decrement                       // A1/A14
        (consume happens at session end per §1.4)
  ELSE: existing credit/bypass logic unchanged
```

Because the start endpoint (§1.1) creates the stub *before* the first /api/chat turn, the gate sees `isFirstTurn === false` for these sessions and reads `taste_variant` off the row — so the cleanest implementation routes the allow through the existing "not first turn" branch ([server.js:1535](../../server.js#L1535)) and suppresses the end_intake credit decrement when `taste_variant === 'why_summit'`. **Confirm at pseudocode time which branch owns the allow.**

> **⚠ PSEUDOCODE-FIRST:** modifies the paywall gate — the canonical load-bearing path. Pseudocode + the IDOR/credit-leak blind-spot review. Key invariant to state explicitly: `taste_variant` is **server-stamped on the row at start (§1.1.6), never read from the request body** — a forged body value cannot reach the gate to mint a free session.

### 1.6 Scoring: indictment exclusion (render-strip → §1.9 / batch 7)

- **Exclude from A4 score (A22) — IMPLEMENTED (batch 6):** the Indictment Close is tagged `[Agent 3 — Why Summit — Indictment]` by `agent3_why_summit` and is the TERMINAL phase (transfer problem → unaided answer → Indictment → end_loop). `excludeIndictmentExchange(messages)` (pure, exported) cuts from the first assistant turn carrying the tag to the end — preserving the unaided answer (what A4 scores), which comes *before* the indictment. Applied **inside `scoreSession`** (one site, covers all 3 callers) guarded on `session.meta?.tasteVariant === 'why_summit'`; the `end_loop` synthetic session now carries `tasteVariant` so the guard fires there too. **F11 fail-open:** no tag → return messages unchanged (score full transcript), don't error. Tag regex is loose (case-insensitive, em-dash/en-dash/hyphen, flexible whitespace) to absorb LLM formatting drift. The admin `/api/admin/score-test` testbed is intentionally NOT filtered (Scott iterates against the full transcript). 5 pure-function unit tests.
- **Render-strip (A23) → batch 7 (frontend).** Re-scoped (Taylor 2026-06-17): base agent3 has no tags; `agent3_why_summit` tags EVERY turn (`[Agent 3 — Why Summit — <phase> — Tier <N>]`) and "live versions strip them" (prompt §578). So render-strip is a display concern, not scoring — strip the whole `[Agent 3 — Why Summit — …]` family from the live transcript at [index.html:1039](../../public/index.html#L1039) (`textContent` render); persisted transcript stays raw.
- **A4-prompt delta (deferred to Taylor/Scott):** the A4 prompt could *also* be told to discount the indictment as defense-in-depth (prompt §584's unwritten "Agent 4 delta") — Drive-tier, out of this mechanical batch.

### 1.7 Persistence (A4 chooses global context)

Reuses the existing learner-memory mechanism: A4 already emits what persists as global learner context (the `loadGlobalLearnerContextBlock` source). **No new mechanism** — A24/A25 are satisfied by the existing A4→learner_memories→A1-injection loop. Transcripts/handoffs/briefs/decomposed source already persist on the session/project rows (A26). Verify the A2 brief + handoff are stored (they are, via synthesizeAndStore) at build time.

### 1.8 Post-session summary + offer

Summary screen renders A4 output + what-was-built + offer (A27). On A4 failure → "the agent failed to summarize" (F8); session still marked completed for entitlement (consume already happened in §1.4 — confirm ordering so a late A4 failure doesn't un-consume). Offer = the purchase path (credit packs, existing Stripe checkout). **Commerce firewall (A21):** agents never receive credit/entitlement state — none of §1.2/1.3 inject payment data into any system prompt; the offer is frontend-only on the summary screen.

---

## 2. Data model (migration 032)

> All new columns/tables follow `project_supabase_data_api_grant_change.md` — **explicit GRANTs** on any new table or supabase-js returns 42501.

### 2.1 `sessions` — one new column (variant freeze)
```sql
ALTER TABLE sessions ADD COLUMN taste_variant text
  CHECK (taste_variant IN ('why_summit'));                 -- NULL = standard/legacy session
```
> Post-A5-reversal: `funding_source` + `credit_charged` are **dropped** — Why Summit is free-only, so `taste_variant='why_summit'` fully implies "free taste, no credit." Paid sessions are standard (NULL variant) and use the existing credit path untouched.

### 2.2 `why_summit_entitlements` — the one free taste (state machine)
```sql
CREATE TABLE why_summit_entitlements (
  user_id     uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'available'
              CHECK (status IN ('available','in_progress','consumed')),
  session_id  text REFERENCES sessions(session_id),    -- the in-flight/consuming session
  consumed_at timestamptz,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- GRANT SELECT, INSERT, UPDATE ON why_summit_entitlements TO authenticated, service_role;
```
State machine: `available → in_progress` (start, §1.1.9) → `consumed` (end, §1.4). Single-in-flight is enforced by the PK + the start endpoint returning the existing `session_id` when `in_progress` (A16/F4/F9). **[DEFAULT — confirm]** no expiry column in MVP (A17); add `expires_at` later for Scott D6.

> **Helper functions (new, mirror `atomicDecrementCredit` in db.js):** `getWhySummitEntitlement(userId)`, `setWhySummitEntitlement(userId, {status, sessionId, consumedAt})`, `hasCompletedProbe(userId)`. Additive — pass the skip-pseudocode gate.

### 2.3 Probe report read (no schema change)
`getLatestCompletedProbeReport(userId)` reads the most recent completed probe-v2 session's stored student report (migration 030 `probe_prof_reports` / session `probe_report`). **Build-time TODO:** confirm the exact column + field names (`observed_relationship_to_material`, gap-list key) against migration 030 before writing `buildWhySummitSeedBlock` (§1.3).

### 2.4 Credits / payments — **no new model**
Reuse `profiles.credit_balance`, `atomicDecrementCredit`, `atomic_grant_credits` (Stripe webhook), existing credit-pack checkout. Credit packs already grant N credits (A18). MVP meters at **session granularity** (1 credit per completed paid session, §1.4) — **[DEFAULT — confirm]**; per-token metering deferred.

---

## 3. API contracts

### `POST /api/why-summit/start`  (auth: Bearer JWT required)
- **Req:** `{}` (user identified by JWT). No client-supplied variant (server-stamped — security).
- **200** `{ sessionId, resumed: false }` — new free-taste session created, `taste_variant='why_summit'` stamped.
- **200** `{ sessionId, resumed: true }` — in-progress session resumed (A15/A16/F4/F9).
- **409** `{ error: 'free_taste_consumed', standard: true }` — free taste already used (A2/F2) → frontend routes to standard paid entry (offer shown there).
- **409** `{ error: 'probe_required' }` — no completed probe (F1) → frontend routes to probe.
- **401** `{ error: 'sign_in_required' }`.
- **500** `{ error: 'why_summit_start_failed' }` — stub insert / entitlement write failed.

### `POST /api/chat`  (existing — modified, ⚠ gate change §1.5)
- For a `taste_variant='why_summit'` session: same SSE contract; gate allows free-taste session without credit; A1/A2/A3 use variant prompts; end-of-session consume per §1.4.
- New failure body (F6/F7): `data: {type:'error', message:'Couldn't build your session — please try again.'}` on A2 failure; turn-level retry on A3 failure; **free taste not consumed** (consume-on-end only).

### `GET /api/why-summit/status`  (auth) — optional, for frontend gating
- **200** `{ status: 'available'|'in_progress'|'consumed', sessionId?, hasProbe: bool, creditBalance }` — lets the entry UI decide button state without a failed start round-trip.

### `POST /api/session/score`  (existing — modified, ⚠ §1.6)
- For why_summit sessions: indictment exchanges excluded from scoring; full-transcript fail-open on malformed tag (F11). On failure → summary shows "the agent failed to summarize" (F8). Contract otherwise unchanged.

### Payments — **no new endpoints** (reuse existing Stripe credit-pack checkout + webhook).

---

## 4. Error handling (maps every spec failure case)

| Spec | Condition | Handling | Where |
|------|-----------|----------|-------|
| F1 | No completed probe | 409 `probe_required` → frontend routes to probe | start §1.1.4 |
| F2 | Free taste already used | 409 `free_taste_consumed` → route to standard paid entry + offer | start §1.1.4 |
| F3 | Probe seed field empty | `buildWhySummitSeedBlock` returns '' → A1 "didn't surface" fallback | §1.3 |
| F4 | Session in progress, new-start attempt | return same sessionId (resume), no dup | start §1.1.3 |
| F5 | Abandon then return | entitlement stays in_progress; resume mid-conversation; no double-consume | §1.4 |
| F6 | A2 fails after retry | SSE error "couldn't build your session"; free taste NOT consumed | /api/chat synth |
| F7 | A3 fails mid-session | turn-level retry; session resumable; not consumed | /api/chat loop |
| F8 | A4 fails | "the agent failed to summarize"; session still completed (consume already done §1.4) | score path |
| F9 | Concurrent start (2 tabs) | PK + in_progress → both resolve to same session (idempotent) | entitlement §2.2 |
| F10 | Pay succeeds, standard session start fails | credits intact (granted by webhook, decrement only at standard-session end); user retries — Why Summit not involved (free-only) | existing credit path |
| F11 | Indictment tag malformed/absent | fail-open: score full transcript; nothing to strip | score §1.6 |

---

## 5. Test strategy (maps every acceptance criterion)

**Levels:** unit (pure fns, in-process handler), mock-anthropic (short-circuit the model), smoke (Playwright). Existing seams already support in-process handler tests (`app` exported, test-auth header, `__setMockClient` on db.js — per the 2026-05-20 testability work).

| Spec | Test | Level |
|------|------|-------|
| A1 | start → session stamped `taste_variant='why_summit'`; A1/A2/A3 load `*_why_summit` prompts | in-process + mock-anthropic |
| A5 | a credit-funded (standard) session loads **base** `agent1`/`agent2`/`agent3`, NOT the variant | in-process |
| A2, F2 | consumed entitlement → 409 `free_taste_consumed` → standard entry | in-process |
| A3, A4 | variant frozen on row; flip entitlement mid-session → prompts unchanged; never base+variant mixed | in-process |
| A6, A8, A9, A10, F3 | `buildWhySummitSeedBlock`: a/d/f seeded from probe report; empty report → '' ; g/h not seeded from probe | unit |
| A7 | seed block contains the "shorten Probe phase" directive | unit |
| A11 | start endpoint required before any /api/chat turn (no auto-launch) | in-process |
| A14, F8 | consume on end_loop; entitlement → consumed; A4-fail still consumes | in-process |
| A15, A16, F4, F5, F9 | in_progress → start returns same sessionId; no dup; idempotent under concurrent calls | unit + in-process |
| A17 | probe completion does NOT consume free taste | in-process |
| A18, A19, A20, F10 | (existing standard-session credit path — out of Why-Summit scope) buy credits; 1 credit/session at end; durable | in-process (existing) |
| A21 | no system prompt in A1/A2/A3 contains credit/entitlement state (commerce firewall) | unit (assert on assembled prompt) |
| A22, A23, F11 | indictment exchange excluded from score; tag stripped from render; persisted raw; malformed → full-transcript fail-open | unit (pure filter fn) |
| A24, A25, A26 | A4-chosen memory persists + injects into next A1; transcript/handoff/brief/source persisted | in-process |
| A27, A28 | summary renders A4 + what-was-built + offer | smoke |
| A29, A30 | events fired in order; token cost captured; indictment queryable | in-process (assert recordExperimentEvent calls) |

**Testability seams (build before code):** the indictment filter and `buildWhySummitSeedBlock` are **pure functions** (transcript→filtered, report→block) — designed that way so A22/A23/A6 test without a server. Entitlement helpers test via existing `__setMockClient`. The gate change tests via the existing in-process `app` + test-auth header.

---

## 6. Spec ↔ plan trace (debug chain)

| Spec component | Plan mechanism |
|----------------|----------------|
| Eligibility/variant (A1–A5) | §1.1 start endpoint + §1.2 stamped-column threading + §1.5 gate |
| Probe seeding (A6–A10) | §1.3 `buildWhySummitSeedBlock` |
| Session run (A11–A13) | §1.1 click-in start + existing A1→A2→A3→A4 pipeline |
| Entitlements (A14–A17) | §1.4 consume-on-end + §2.2 state machine |
| Payments (A18–A21) | existing standard-session credit path (A5: paid=standard, Why Summit free-only) + §1.8 firewall + the post-taste offer |
| Scoring/tags (A22–A23) | §1.6 exclude + strip |
| Persistence (A24–A26) | §1.7 existing A4→memory→A1 loop |
| Summary/offer (A27–A28) | §1.8 |
| Instrumentation (A29–A30) | recordExperimentEvent calls at start/end/indictment/offer/purchase |

**Build order (batches) — ALL SHIPPED 2026-06-17:**
1. ✅ **Migration 032** + entitlement/probe helpers — `85a6a08` (14 tests). Migration applied + live-verified.
2. ✅ **`buildWhySummitSeedBlock`** + variant threading (selectAgent1Prompt/A2/A3) — `c943add` (9 tests).
3. ✅ **`POST /api/why-summit/start`** + `/status` — `67a658d` (10 tests).
4. ✅ **Gate skip** (§1.5) — `75fabb9` (test-debt logged: end_intake decrement path unreachable in-process).
5. ✅ **Consume hook** (§1.4) — `f5dc81d` (3 tests). F8 reversed: no consume on A4-fail.
6. ✅ **Indictment exclusion** (§1.6, A22/F11) — `5fd7168` (5 tests). Render-strip → batch 7.
7. ✅ **Frontend** (probe-completion entry, tag-strip render, summary+offer, resume) — `7cd3b92`.
8. ✅ Tests land per-batch (44 new). Gate green (352). Batches 1–6 PUSHED; batch 7 awaits a dry-run.

---

## 7. Resolved (2026-06-16) + remaining build-time TODOs
**Ruled by Taylor:** A5 = paid runs **standard** (Why Summit free-only) · A19 = per-session metering (standard product) · A17 = no expiry (one session) · F8 = A4-fail still consumes.

**Remaining build-time TODOs (not decisions):**
1. §1.5 — confirm which gate branch owns the free-taste allow (decide at pseudocode time, batch 4).
2. §2.3 — confirm probe-report field names (migration 030) before `buildWhySummitSeedBlock` (batch 1/2).
