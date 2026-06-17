# Plan — Seeded Session / Paid-Project Model

**Layer:** PLAN (the technical HOW). Maps every clause of `specs/seeded_session_spec.md` to a real mechanism (seams verified against the codebase 2026-06-08).
**Status:** updated 2026-06-08 to the authored spec. **One open fork flagged for Taylor → see ⚑ below.** Otherwise ready for CODE.
**Built on:** the **current per-session credit model** (token migration is a separate post-demo spec).

> ✅ **RESOLVED (Taylor 2026-06-08) — carried gaps are INPUT-ONLY; the refine is authoritative.** The carried free-probe gaps are passed to session 1 as **input** (speed up intake + inform A2 + the refine) and then **thrown out** — session 1's refine produces the **authoritative** open gap set, which *is* the map. **No merge code** (the output simply is the map), and the refine can freely **add / reword / delete**. The one persisted probe fact is the **tasted-closed gap** (clause 4) so the learner sees taste progress. Seeding does NOT persist the carried open gaps; the endpoint returns `{projectId, sessionId, topic}` (the gap list appears after session 1 runs).

---

## 1. Summary — what exists vs. what's new

**Reuse as-is (verified):** `projects` table + CRUD (db.js:1305+), `sessions.project_id` FK, the phase machine (migration 024), A1→A2 synthesis (`synthesizeAndStore`, three-agent.js:100) + `projects.master_gameplan` seeding on session 1 (server.js:2272), the credit flow (`atomicDecrementCredit` db.js:746, `refundCreditAndLog` db.js:772, `atomicGrantCredits` db.js:873), probe gap-map persistence (`sessions.probe_report`, db.js:2510), the existing `scores` table.

**New pieces (additive):**
1. **Structured gaps** — `produce_probe_report` emits `gaps[]` + nullable `suggestions`; frontend renders discrete points.
2. **`project_gap_state` table** — per-project gap tracking, identity = **UUID** (decoupled from display order).
3. **`seed_project_from_probe` RPC** — atomic seeding (project + carried gaps + session-1 stub), idempotent.
4. **Gap-selection surface** + the close/reopen affordances.
5. **Mastery flag** — derived from the existing score (no new score engine).

---

## 2. Data model

### 2a. Probe-report fields — ADDITIVE (tool schema — `probe_report` is jsonb, no migration)
**Keep the existing prose `gaps` (string) so the shipped free funnel is UNTOUCHED.** Add optional fields to `PROBE_REPORT_TOOL_SCHEMA` (server.js:2916):
```
{ gaps: string,                                     // prose — free funnel renders this (UNCHANGED)
  gap_list?: [ { title: string, detail: string } ], // structured — session-1 refine populates gap_state
  topic?: string | null,                            // free probe → seeded project name (clause 5a)
  suggestions?: string | null }                     // free-tier self-help (clause 23)
```
- **No `key` in the output** — gap identity is the row UUID assigned on insert (decoupled from order).
- **Free funnel = zero change** (still uses prose `gaps`); `lib/probe-chat.js` taste injection + `renderProbeReport()` are **NOT** touched here. Only `produce_probe_report` gains optional fields.
- **Scott's prompt** (O5) emits `topic` (free probe) + `gap_list` (refine) + `suggestions`.
- The discrete-points free-funnel render (reading `gap_list`) is a **separate post-demo polish** with its own re-smoke.

### 2b. `project_gap_state` table (NEW migration — next number, verify sequence)
```sql
CREATE TABLE public.project_gap_state (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),   -- STABLE identity (clause: decoupled from order)
  project_id           uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title                text NOT NULL,
  detail               text,
  order_index          int  NOT NULL DEFAULT 0,                      -- display order, NOT identity
  is_closed            boolean NOT NULL DEFAULT false,
  closed_at            timestamptz,
  closed_by_session_id text REFERENCES public.sessions(session_id) ON DELETE SET NULL,
  closed_by            text,                                         -- 'a3' | 'learner' | 'taste' (clause 9 / O3)
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_project_gap_state_project ON public.project_gap_state(project_id);
-- AUDIT: new table needs explicit GRANTs or supabase-js returns 42501 (project_supabase_data_api_grant_change memory)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_gap_state TO authenticated, service_role;
```

### 2c. Seeding provenance + idempotency (same migration)
```sql
ALTER TABLE public.projects ADD COLUMN seeded_from_probe_session_id text
  REFERENCES public.sessions(session_id) ON DELETE SET NULL;
CREATE UNIQUE INDEX idx_projects_seeded_from ON public.projects(seeded_from_probe_session_id)
  WHERE seeded_from_probe_session_id IS NOT NULL;
-- AUDIT: the UNIQUE index is the idempotency guard — one project per probe session.
```

### 2d. Target gap on a teaching session (same migration)
```sql
ALTER TABLE public.sessions ADD COLUMN target_gap_id uuid
  REFERENCES public.project_gap_state(id) ON DELETE SET NULL;  -- which gap this teaching session works (clause 8)
-- AUDIT: nullable — probe/intake-only sessions have no target gap.
```

### 2e. Sufficiency / mastery flag — DERIVED, no new schema
- Score lives in the existing `scores` table (per session).
- **Project score = most-recent session's score** (clause 22, placeholder; Scott designs the real aggregation).
- **Flag** (clauses 20–21) is computed in the frontend from the score: gray (none) / red / yellow / green ≥70 / blue ≥90. No DB column — derived at render from the latest score on the session-list + project-list views.

### 2f. Atomic seeding RPC
```sql
CREATE FUNCTION public.seed_project_from_probe(p_user_id uuid, p_probe_session_id text)
RETURNS TABLE(project_id uuid, session_id text, topic text) SECURITY DEFINER ...
-- One transaction: (1) read the probe row, verify p_user_id OWNS p_probe_session_id (privacy, clause 2);
-- (2) find-or-return existing project for this probe (idempotency on idx_projects_seeded_from, 2c);
-- (3) INSERT project (seeded_from; name = probe_report->>'topic', fallback until Scott emits it);
-- (4) INSERT session-1 stub. NO gap rows — ALL gap_state (open + any tasted-closed) comes from
--     session 1's refine (clause 4); the carried gaps are session-1 input only. RETURN ids + topic.
-- AUDIT: whole body is one txn → atomic (AC-F8). Partial failure rolls back; no orphaned project.
```

---

## 3. Mechanisms

### 3a. Seeding endpoint — `POST /api/projects/seed-from-probe` *(load-bearing: idempotency + ownership + atomicity)*

success.html, after checkout returns, calls this (it does **not** wait for the credit to post — session 1 is soft-gated, clause 18):
```
POST /api/projects/seed-from-probe   (auth required)
1. if !req.user_id → 401
2. // NO credit gate here (clause 18 soft-gate: just-paid learner starts session 1 on the payment signal)
3. result = db.rpc.seed_project_from_probe(user_id, mostRecentOwnedProbeId)   // atomic (2f); owner-scoped (clause 2)
      // the RPC find-or-returns on the 2c unique index → idempotent (double-call → ONE project)
4. if no owned probe-with-gaps → 422 { reason:'no_probe_data' }   // E5: client tells learner + routes to fresh project (Entry B)
5. return 200 { projectId, sessionId, topic }   // gap list comes from session-1 refine, not here (⚑)
// AUDIT: idempotency lives in the RPC, not JS — no catch/retry race window.
```
Client:
```
after checkout success:
  res = POST /api/projects/seed-from-probe
  200 → redirect /?sessionId&projectId   (Entry A, session 1)
  422 → "couldn't find your map" → dashboard → fresh project (Entry B)
```

### 3b. Unified session 1 — intake → A2 → gameplan-aware probe *(Option 3)*
Branch on **provenance** (`seeded_from_probe_session_id`), not gap-count.
```
session 1 = intake → A2 synthesis (existing server.js:2258-2294) → gameplan-aware probe:
  carriedGaps = seeded ? probe_report.gaps (INPUT only — thrown out after) : null
  A2 input: inject carriedGaps into buildA2ProjectContextBlock (server.js:2264)   // O-a — gameplan reflects them
  run A3-as-probe (tool produce_probe_report; emits structured gap_list — Scott's prompt):
     ENTRY A → QUICK REFINE: input = carriedGaps + gameplan; emits the AUTHORITATIVE gap_list —
               free to add / reword / delete (no merge). If the probe had a TASTE (free-funnel), the
               tasted gap is emitted CLOSED (clause 4); a Probe-button probe → nothing pre-closed (all open).
               copy (placeholder): "Let me ask you a few more questions to refine your gap analysis before we continue closing."
     ENTRY B → FULL probe: no carriedGaps; emits the full gap_list (all open).
  output = gap_list → db.insertProjectGap(...) for each → gap-state (this IS the map; open + any closed)
  session 1 is DIAGNOSTIC: NO teaching, NO score (clause 15). Frontend shows the GAP MAP + CTA "start your next session".
  credit: decrement at end_intake (clause 17, SOFT gate — proceeds even if grant not yet posted, clause 18).
  freeze the set (clause 12) — gap-state = refine output; no changes after session 1.
```

### 3c. Gap selection + teaching *(clauses 8–11, 14; session 2+)*
```
GAP SELECTION (project page, session 2+):
  show listOpenProjectGaps(projectId) as discrete points (order_index)
  pick gap G → start teaching session: insertSessionStub({projectId}); setSessionTargetGap(sessionId, G.id)
     credit: decrement at SESSION START (clause 17; HARD gate — no credit → "no credits, contact us", clause 18 / E6)
     A3 teaching runs with project context + G injected; phase 'loop'
  click a CLOSED gap → prompt "reopen this gap?" → reopenProjectGap(G.id)   // clause 10 / AC8
  learner SELF-MARK open gap closed → closeProjectGap(G.id, closed_by:'learner')   // clause 9

GAP CLOSE during teaching:
  A3 fires a CLOSE-GAP TOOL CALL (clause 9 — A8 "should be a tool call"); server detects it →
     closeProjectGap(target_gap_id, closed_by:'a3', closed_by_session_id)  +  A4 scoring runs → score shown (clause 14)
// idempotency (clause 11): closeProjectGap = UPDATE ... WHERE is_closed=false → double-close no-op (AC-F7)
```

### 3d. Credit seam *(current per-session; clauses 16–19)*
- **Standalone probes** (free-tier, Probe button) → **free**, no decrement (clause 16).
- **Session 1** (paid, has intake) → decrement at `end_intake` (existing hook server.js:2228), **SOFT gate**: a just-paid learner proceeds on the payment signal even if the grant hasn't posted (clause 18). Refund on build-fail (existing 2298/2309; clause 19).
- **Session 2+** (paid, no intake) → decrement at **session start**, **HARD gate**: no credit → don't start, show "no credits — contact us" (clause 18 / E6). NEW small hook mirroring `atomicDecrementCredit`.

### 3e. Resume *(E3)* — `loadSession()` (index.html:518-653): add branches to re-render the gap-map + selection surface for a resumed seeded project (open/closed state preserved). Reuse `showProjectIndicator`.

---

## API contracts
Auth = Bearer JWT → `req.user_id`.

1. **`POST /api/projects/seed-from-probe`** *(AC1, AC-F5, AC-F8)* — Request `{}`. **200** `{ projectId, sessionId, topic }` *(gap list comes from session-1 refine, not here)*. **422** `{reason:'no_probe_data'}`. **401**. *(No 409 — session 1 is soft-gated, no credit check here.)*
2. **`GET /api/projects/:id`** *(extend, AC6)* — add `gaps:[{ id, title, detail, order_index, is_closed, closed_by }]` + `latestScore` to the response.
3. **`POST /api/projects/:id/gaps/:gapId/close`** *(AC7, AC-F7)* — learner self-mark. **200** `{ id, is_closed:true }`, idempotent. **404** non-owner (no-leak).
4. **`POST /api/projects/:id/gaps/:gapId/reopen`** *(AC8)* — **200** `{ id, is_closed:false }`. **404** no-leak.
5. **Start a teaching session** *(AC6, AC11)* — **extend `/api/chat`** first-turn with `projectId` + `targetGapId`. Session 2+: hard credit gate at start → **402** "no credits, contact us" if none; else decrement, `setSessionTargetGap`, skip intake, inject context + gap. Existing SSE.
6. **In-session close-gap tool** *(AC7)* — A3 emits a `close_gap` tool call during teaching; server detects (like `end_loop`) → `closeProjectGap(target_gap_id, closed_by:'a3')` → A4 score.
7. **Probe button** *(7a)* — **no new endpoint**: starts a standalone probe (skip intake), **free** (clause 16); on conversion reuses `seed-from-probe` (#1).

## Error handling
| Failure AC | Mechanism |
|---|---|
| AC-F1 (payment late) | Session 1 soft-gated (3d) — starts on payment signal; **no** 409 at seeding. |
| AC-F2 (build fails pre-teaching) | No decrement before commit; `refundCreditAndLog` (existing). |
| AC-F3 (abandon+resume) | `loadSession()` resume branches (3e); map state preserved. |
| AC-F4 (zero gaps) | probe returns empty `gaps[]` → frontend "you have no gaps" message (loud). |
| AC-F5 (no probe data) | `seed-from-probe` **422** + server log → fresh project. |
| AC-F6 (paid but no access) | Session-2 **hard gate** (3d) → "no credits, contact us". |
| AC-F7 (stale double-action) | `UPDATE WHERE is_closed=<opp>` no-op; idempotent. |
| AC-F8 (atomic seeding) | `seed_project_from_probe` RPC = one txn → rolls back on partial failure (2f). |

## Spec-clause → mechanism trace
| Clause | Mechanism |
|---|---|
| 1–3 seed+ownership | RPC owner-scoped + most-recent-owned-probe (2f/3a) |
| 4 tasted closed | RPC inserts tasted gap `closed_by:'taste'` (2f) |
| 5/5a/5b entry/topic/free | provenance branch (3b); topic from probe; free routing (landing.js) |
| 6–7 one fresh intake | session 1 intakes; 2+ skip (3b/3c) |
| 7a probe button free | #7 reuses seeding; clause 16 (3d) |
| 8 gap selection | 3c + `listOpenProjectGaps` |
| 9 close (A3 tool + learner) | 3c close-gap tool (#6) + self-mark |
| 10 re-open | click closed → reopen (3c) |
| 11 idempotent | `WHERE is_closed=false` (3c) |
| 12 frozen (v1) | append path closes after session 1 (3b) |
| 13 deeper | A3 depth unbounded |
| 14–15 score timing | A4 on teaching; session 1/probe no score (3b/3c) |
| 16–19 credit | 3d (free probes; session 1 soft; 2+ hard) |
| 20–22 sufficiency/flag/proj-score | derived from score (2e), most-recent placeholder |
| 23 free-probe suggestions | nullable `suggestions` (2a; Scott prompt) |
| E1–E8 | see Error handling |

## Test strategy
| Level | Test | Covers |
|---|---|---|
| in-process | seed called twice → ONE project | AC1 idempotency |
| in-process | learner B seeds, only probe is A's → 422, never A's data | AC1 ownership |
| in-process | seed, no probe → 422 + log | AC-F5 |
| in-process | gap close→close (no-op), reopen→open, close by non-owner→404 | AC7/8/F7, authz |
| in-process | session-2 start, no credit → 402 "no credits" | AC-F6 / clause 18 hard gate |
| unit | `seed_project_from_probe` partial-failure → full rollback (no project) | AC-F8 atomicity |
| unit | gap-state close/reopen/double-close; latest-score → flag color | AC7/8, AC12 |
| mock-anthropic | session-1 probe appends gaps, **no score**; session 1 decremented (soft) | AC5/10/11 |
| mock-anthropic | teaching (2+) → close-gap tool → A4 score; 1 credit (hard) | AC10/11 |
| smoke | re-run `smoke_probe_funnel.md` (structured gaps) | regression guard 2a |
| smoke | full Entry-A arc: pay→seed→s1 refine→s2 teach→close→score→flag | AC1–AC13 |
| migration | gap-state + provenance + target_gap_id + RPC apply; **GRANTs present** | 2b–2f |

**Counter-examples:** idempotency test fails if the `seeded_from` UNIQUE index is dropped; ownership test fails if the RPC's owner-scope is removed; atomicity test fails if seeding is split into non-transactional JS calls.

## Open / Scott
- **O-d (Scott):** A3-as-probe prompt (full + append-refine variants), the `close_gap` tool prose, the free-probe `suggestions` prose. We ship placeholders + own the tool calls.
- **O2 (Scott):** project-score aggregation replacing the most-recent placeholder (clause 22).
- **⚑ (Taylor):** append-only refine vs replace (top of doc).

## Pseudocode-review triage
**Verdict: LOW-MEDIUM.** Most mirrors tested patterns (project CRUD, A1→A2, credit decrement/refund, probe persistence) — green. Novel surface: the **seeding RPC (atomicity + idempotency + ownership)** and the **append-only refine**. Spend attention on: (1) the **⚑ append-only vs replace** call; (2) RPC **idempotency** (double-call → one project) + **ownership** (A can't seed B's probe); (3) the **soft/hard credit gate** split (session 1 proceeds on pay-signal, session 2 hard-checks). Rest-quickly: gap-state CRUD, flag derivation, resume rendering, GRANTs.
