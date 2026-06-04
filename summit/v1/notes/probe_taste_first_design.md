# Probe + taste-first flow — architecture design

**Created 2026-06-01.** Design for combining steps 3 + 24 + 25 of `probe_experiments_plan.md` into one ~12-18 hr build: productized Probe Mode + taste-first conversion + Stripe wiring + automated phase transitions. Replaces the original concierge-only Step 3.

**Reviewer:** Taylor, cold-read next session BEFORE implementation begins. Per the pseudocode-review-triage rule (CLAUDE.md, added 2026-06-01) the verdict + concerns up front are the load-bearing read; the body is plumbing detail mirroring existing patterns.

---

## ⚠ ARCHITECTURE CORRECTED 2026-06-03 — READ THIS FIRST (supersedes older sections below)

The original design (below) had a separate `agent_probe_report.md` synthesizing the report from intake transcript alone. **That deviates from the Probe Mode summary**, which specifies "Agent 1 (intake) + the Upward Build portion of Agent 3 — diagnostic only — find the ceiling, identify gaps. Stops before Push Back." The summary intent: Probe uses A3's gap-discovery mechanics, not an intake-only synthesis. Corrected on review 2026-06-03 with Taylor's lock.

**Corrected architecture:**

- **Two A3 variants** (placeholders; Scott replaces with pedagogy refinement later):
  - `prompts/agent3_probe_upward_build.md` — A3 runs Upward Build only, stops before Push Back, calls `produce_probe_report` when ceiling mapped
  - `prompts/agent3_single_gap.md` — A3 runs Push Back on ONE target gap from the report, calls `mark_gap_closed` when learner demonstrates understanding (option c lock per Concern 1)
- **Two new tool schemas** inline in `server.js` next to `SCORING_TOOL_SCHEMA` (no separate JSON schema file — reuses A4 inline pattern):
  - `PROBE_REPORT_TOOL_SCHEMA = { gaps: string (required, non-empty) }` — reuses A4 `gaps` text-field shape so the existing score-card UI renders without modification
  - `MARK_GAP_CLOSED_TOOL_SCHEMA = { close_summary: string (required, non-empty) }`
- **Corrected state machine:**
  ```
  intake → probe_upward_build → probe_report → taste_loop → taste_closed → awaiting_conversion → (paid | declined | abandoned)
  ```
- **NOT building:** `agent_probe_report.md` (deviates from summary), `schemas/probe_report.json` (reusing inline pattern), `agent1.md` change (cohort routing happens at server's chat-handler entry per isolation discipline, not via A1 prompt).

**Build status (as of 2026-06-03):**
- ✅ Migration 019 + db.js Probe-event/report helpers (batch 1) — shipped, applied
- ✅ Migration 020 + cohort routing in `/api/redeem-code` (batch 2) — shipped, applied
- 🔨 Batch 3 (this batch) — two A3-variant prompt placeholders + two inline tool schemas in server.js
- ⏳ Batch 4+ — chat-handler phase machine extension, frontend phase handling, `/api/experiment/event` endpoint, `/probe/offer.html` + `thanks.html`, manual smoke

Sections below this point describe the pre-correction design and remain only for reference / git history readability. The "State machine" table, "Files NEW/MODIFY" lists, and "Placeholder prompts" section reflect the OLD shape — read this CORRECTED section as the authority.

---

## Design-soundness verdict — MEDIUM

Architecture mirrors the existing phase-aware `/api/chat` pattern (intake → loop → awaiting_close_response → closed) — those transitions are tested and the new ones follow the same shape. BUT three real intent-vs-design decisions sit underneath that ONLY Taylor (+ Scott) can verify. They're pedagogy/product calls, not plumbing.

## Concerns worth your time

### 1. Intent-vs-design — "when is the first gap considered closed?"
The single biggest load-bearing decision. A3-single-gap mode runs Push Back on ONE gap from the Probe report and then has to stop. We need a clear stop signal. Three options:
- **a.** A3 calls `end_loop` with a new `close_type='first_gap_closed'`. Closest to existing pattern; reuses `end_loop` tool semantics. Risk: A3's existing close conditions (transfer_problem completion, incomplete_session) may not fit "single-gap closed enough to show paywall."
- **b.** Server-side turn-counter — after N turns in `taste_loop` phase, force the conversion offer regardless of A3 state. Robust but arbitrary; might cut off a productive close.
- **c.** A3 produces a structured "gap_closed: true" signal via a new tool (`mark_gap_closed`) when the learner's understanding stabilizes. Cleanest pedagogically; new tool to design + wire.

**LOCKED 2026-06-01: option (c).** Scott authors A3-single-gap's pedagogy on "what counts as gap closed"; Taylor wires the `mark_gap_closed` tool. Pedagogy reasoning preserved by giving A3 an explicit judgment call instead of overloading end_loop's full-session-close semantics. Tool wiring mirrors end_loop's pattern (tool definition → server handler → SSE event → frontend transition). Too lenient → student bounces feeling unfinished; too strict → student never reaches paywall — Scott calibrates the prompt.

### 2. Intent-vs-design — Probe report content
Scott's domain (item 1 of the four things you signed off on). Placeholder per the existing Agent 2/3/4 pattern: schema-aware draft that produces valid report shape so the flow runs, replaced by Scott's pedagogy later. The placeholder must encode the load-bearing constraint: NEVER reveal X, Y, Z's correct answers, NEVER explain what was missing in content terms — only that gaps exist and WHERE on the principle map. Same constraint pattern as agent2.md's hardened MUST language (see `scott_prompt_audit_queue.md` 2026-05-27 entries).

### 3. Implicit decision — cohort routing via bypass code
You confirmed bypass-code cohort tagging. Concrete shape: extend `bypass_codes.metadata` JSONB (already exists) to carry `{ cohort: 'probe_1' }`. Redeem flow already writes redemption row; extend to copy `cohort` from code's metadata onto the user's `profiles.experiment_cohort` (or read on-the-fly from `code_redemptions`). Chat handler reads cohort at session start; non-null cohort routes to Probe variant prompts + state machine.

## Rest-quickly

State-machine extension is parallel to the existing intake→loop transition; auth-gated conversion screen is the existing paywall pattern (server.js:4526); experiment_events table is small additive infra; Stripe path is unchanged. Green-light the architecture; the three concerns above are where the eyes need to land.

---

## State machine

Existing (unchanged for non-cohort users):
```
intake → loop → awaiting_close_response → closed
```

New (cohort='probe_1' routing):
```
intake → probe_report → taste_loop → taste_closed → awaiting_conversion → (paid | declined | abandoned)
```

Transitions:

| From | Trigger | To | Notes |
|---|---|---|---|
| `intake` | A1 `end_intake` tool + cohort=probe_1 | `probe_report` | Skips A2 synthesis. Instead, server runs probe-report agent. |
| `probe_report` | Probe report agent returns structured report; client renders + user clicks "Close first gap" | `taste_loop` | Server logs `experiment_event: viewed_report`. New endpoint accepts the click. |
| `taste_loop` | A3-single-gap calls `end_loop` with `close_type='first_gap_closed'` | `taste_closed` | A3 system prompt = agent3_single_gap.md (placeholder). |
| `taste_closed` | Server auto-transitions, client renders conversion offer screen | `awaiting_conversion` | Server logs `experiment_event: view`. |
| `awaiting_conversion` | User clicks "Start paid session" | (Stripe checkout, webhook grants credits → continue as normal Full Summit) | Logs `click_start`. |
| `awaiting_conversion` | User clicks "Take map elsewhere" | `declined` (terminal) | Logs `decline`. |

Stripe webhook path is the existing one — no probe-specific branch needed (we're now using user_id + existing credit grant).

---

## Files

### NEW
- `summit/v1/migrations/019_probe_experiment.sql` — `experiment_events` table + cohort column on profiles (or rely on code_redemptions, see Concern 3)
- `summit/v1/prompts/agent_probe_report.md` — placeholder Probe report generator
- `summit/v1/prompts/agent3_single_gap.md` — placeholder A3 single-gap variant
- `summit/v1/public/probe/report.html` — Probe report display + "Close first gap" CTA (or modal in index.html — see Concern A below)
- `summit/v1/public/probe/offer.html` — conversion offer screen (auth-gated, two buttons per locked decisions)
- `summit/v1/public/probe/thanks.html` — decline destination
- `summit/v1/schemas/probe_report.json` — JSON schema for the report tool call

### MODIFY
- `summit/v1/server.js` — phase-aware `/api/chat` extension for new phases; new tools (`produce_probe_report`, `mark_gap_closed` if option 1c chosen); new endpoint `POST /api/experiment/event`
- `summit/v1/db.js` — `recordExperimentEvent(userId, cohort, eventType, metadata)`, `getCohortForUser(userId)`, `setProbeReport(sessionId, report)`, `getProbeReport(sessionId)`
- `summit/v1/public/index.html` — render new phase states (probe_report rendered inline or redirect to /probe/report.html); SSE event handlers for new phase transitions
- `summit/v1/prompts/agent1.md` — minimal change: in cohort='probe_1' system prompt, `end_intake` semantics shift (intake completion routes to Probe report, not A2 synthesis). May be expressible via system-prompt prefix injected at chat handler, no agent1.md edit needed — TBD during build.

### CONCERN A — UX shape for the report display — LOCKED 2026-06-01, EXTENDED 2026-06-03
Reuse the existing Agent 4 score-card component in `index.html` and pull it sooner in the flow. Same rendering primitives Scott has already iterated on; consistent visual language between Probe report and full-session score; saves frontend work. Adaptation: hide the numerical score field. **LOCKED 2026-06-01 (Taylor): pure gap list, no numeric signal at all.** Reuses A4 score-card layout/CSS but with the score block conditionally suppressed for cohort=probe_1 reports. Implication for `agent_probe_report.md` placeholder: tool schema does NOT include a score field — only `gaps[]` with location-on-map + evidence-from-transcript per gap. Scott's prompt rewrite preserves this constraint.

**⚠ 2026-06-03 — conversion offer is now INLINE, not a standalone page (supersedes the standalone `/probe/offer.html` lock below).** Taylor's flow decision (demo-sprint Day 1): when the taste session closes (`taste_complete`), the chat screen re-renders the **same gap list with the just-closed gap struck through** (the close summary on top), then presents the two options inline — "Keep closing gaps with Summit" / "Close them on my own." No redirect, no `/probe/offer.html`, no `thanks.html`. Rationale: matches Taylor's mental model ("pull up their list of gaps with the one they just closed crossed off"), less to build, and the `?p=<participant_id>` attribution the standalone page was carrying is not load-bearing yet — today's smoke account is auth'd so the funnel is tracked by `user_id` in `experiment_events` regardless. Implemented in `public/index.html` under `// === PROBE COHORT FLOW` (`renderConversionOffer` / `strikeFirstGap`). **Known placeholder constraint:** report `gaps` is a free-form string (tool schema `gaps: string`), so "cross off the first gap" is best-effort — strikes the first `<li>` if the text rendered as a list (aligns with backend target-gap = "first distinct gap"), else falls back to a banner. Clean structured-gaps treatment is Scott's prompt-schema domain. **Decline** = inline farewell that keeps the map on screen + `decline` funnel event; no separate destination page.

---

## Migration 019

```sql
-- Experiment events for funnel measurement
CREATE TABLE public.experiment_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cohort        text NOT NULL,
  event_type    text NOT NULL CHECK (event_type IN (
    'viewed_report', 'click_close_first_gap',
    'view_offer', 'click_start', 'decline',
    'abandoned'
  )),
  session_id    text REFERENCES public.sessions(session_id) ON DELETE SET NULL,
  metadata      jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_experiment_events_user_cohort
  ON public.experiment_events(user_id, cohort);
CREATE INDEX idx_experiment_events_cohort_type
  ON public.experiment_events(cohort, event_type);
GRANT SELECT, INSERT ON public.experiment_events TO service_role;

-- Cohort tagging on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS experiment_cohort text;

-- Probe report persistence — stores the structured report A1/probe-agent produces
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS probe_report jsonb;
```

AUDIT: 'paid' is NOT in event_type enum — Stripe webhook is the source of truth for payment via existing tables. Funnel paid-count = `JOIN experiment_events ee ON ee.user_id = sp.user_id WHERE ee.cohort = 'probe_1' AND ee.event_type = 'click_start' AND stripe_payment_exists(sp.user_id, after=ee.created_at)`.

---

## New endpoints

### `POST /api/experiment/event`
```
auth-gated (req.user_id required)
body: { event_type, session_id?, metadata? }
- validate event_type
- get cohort from profile (or 400 if not in a cohort — defends against general users polluting funnel)
- db.recordExperimentEvent(req.user_id, cohort, event_type, session_id, metadata)
- 200 { ok }
```

### Extensions to `/api/chat`
- At session start: read cohort from profile; if cohort='probe_1', set up Probe variant flow
- New phase handling:
  - phase=`probe_report`: when end_intake fires for cohort user, run probe-report agent (new prompt, new tool `produce_probe_report`), persist report to `sessions.probe_report`, SSE event `probe_report_ready`
  - phase=`taste_loop`: load `agent3_single_gap.md` as system prompt, inject `{ probe_report, target_gap: report.gaps[0] }`, normal A3 streaming
  - When A3 fires `end_loop` with new close_type, transition phase=`taste_closed`, SSE event `taste_complete`
- After `taste_closed`, the next `/api/chat` call from the client transitions phase=`awaiting_conversion` and the client redirects to `/probe/offer.html`

---

## Frontend phase handling — SHIPPED 2026-06-03 (demo-sprint Day 1, Batch 1)

`public/index.html` SSE event listeners got new branches (under `// === PROBE COHORT FLOW`):
- `phase_transition` — flips client `probeMode`; on `→probe_triage` hides Full-Summit "Finished" and shows the Probe "Show my map" finish control.
- `probe_report_ready` — renders the report inline (`renderProbeReport`, reuses `.score-card`, no score block), shows "Close my first gap with Summit" CTA, locks the composer (server 409s if you `/api/chat` from `probe_report`).
- CTA click (`onCloseFirstGap`) — POST `/api/probe/click-close-first-gap` (sets phase=taste_loop + logs `click_close_first_gap`) THEN `sendMessage({syntheticUserMessage:'Begin.'})` to kick off A3-single-gap. Order matters — kickoff must land after the phase flip.
- Finish control (`onFinishProbe`) — POST `/api/probe/force-finish` {sessionId, messages}; renders the report from the returned `gaps`.
- `taste_complete` — renders the conversion offer INLINE (`renderConversionOffer`): close summary + gap list with first gap struck + two buttons. Fires `view_offer` on render.
- "Keep closing gaps with Summit" (`onStartPaid`) — POST `click_start`, then POST `/api/stripe/create-checkout` (existing), redirect to Stripe URL.
- "Close them on my own" (`onDecline`) — POST `decline`, inline farewell (no redirect).

**Superseded design (pre-2026-06-03):** standalone `/probe/offer.html` + `/probe/thanks.html` with redirects. See Concern A for the inline override rationale. Those pages are NOT built.

---

## Placeholder prompts (Claude drafts; Scott replaces)

### `agent_probe_report.md` (NEW)
Pattern: schema-aware placeholder using MUST language for the hard rules, mirrors how agent2.md was hardened on 2026-05-27 (see `scott_prompt_audit_queue.md`).

Load-bearing constraints to bake into the placeholder so the flow can run + smoke-test even before Scott's pedagogy lands:
- MUST call `produce_probe_report` tool exactly once, no text output
- MUST populate `gaps` array (≥1 entry) with `{ gap_id, location_on_map, evidence_from_transcript }`
- MUST NOT include correct answers, explanations, or "what they should have said" content in any field
- MUST NOT include resolution strategies or "how to learn this" content

The placeholder is a stand-in. Scott authors the real prompt against the queue entry that will be logged in `scott_prompt_audit_queue.md`.

### `agent3_single_gap.md` (NEW)
Variant of agent3.md. Same posture/Push-Back machinery, but system prompt adds:
- "You are operating in single-gap mode. The learner has come from a Probe diagnostic that surfaced multiple gaps; today's session closes EXACTLY ONE of them: `{target_gap}`."
- "When the learner has demonstrated understanding of THIS gap (criteria: [Scott to define]), call `end_loop` with `close_type='first_gap_closed'`. Do NOT extend into other gaps. Do NOT run the transfer_problem close — this is the taste session, not the full session."

Same placeholder discipline; Scott replaces with pedagogy-refined version. Queue entry logged.

---

## Cohort routing

1. **Bypass code created (manual in Supabase):**
   ```sql
   INSERT INTO bypass_codes (code, grants, max_redemptions, metadata, notes)
   VALUES ('PROBE-EXP1-2026', 'credits:1', NULL,
           '{"cohort":"probe_1"}'::jsonb,
           'Experiment 1 cohort tag — 1 free first-gap session');
   ```
2. **Recruitment → student signs up + redeems PROBE-EXP1-2026** — existing flow grants 1 credit (for the free first-gap session) AND writes to `code_redemptions` with the cohort metadata.
3. **Extend `atomic_redeem_code` (or post-redeem hook in server.js)** to copy `metadata.cohort` from `bypass_codes` onto `profiles.experiment_cohort` for the user.
4. **Chat handler at session start** reads `profile.experiment_cohort`. If non-null + matches a known cohort, routes to variant flow.

AUDIT: `credits:1` grant means students don't burn money on the free first-gap session. The PAID conversion grants more credits via existing Stripe flow on top of any remaining.

---

## What's Scott-blocked vs Taylor-buildable now

**Scott-blocked (can run with placeholders; quality is Scott's domain):**
- `agent_probe_report.md` pedagogy
- `agent3_single_gap.md` pedagogy + the "when is the gap closed" criteria
- Probe report SCHEMA shape (what fields, what granularity) — Scott will want to tune this; locking it now risks rework

**Taylor-buildable in parallel with Scott:**
- Migration 019
- `experiment_events` table + endpoint
- Cohort routing logic (bypass-code → profile.experiment_cohort)
- Phase machine extension in `/api/chat` (with placeholder prompts wired)
- `/probe/offer.html` + `/probe/thanks.html`
- Frontend SSE handlers
- Existing-Stripe wiring (no changes needed — already exists)

**Build in this order (Watch-tier batch boundaries):**
1. Migration 019 + db.js helpers — smallest, reviewable, no functional change
2. Cohort routing (code redeem → profile column)
3. Placeholder prompts + probe_report.json schema (Drive-tier-ish; flag for Taylor's eyes)
4. Phase machine extension in /api/chat for cohort users
5. Frontend rendering of probe_report phase + taste_loop UI
6. `/probe/offer.html` + experiment_event endpoint
7. Manual end-to-end smoke against test cohort code
8. Hand off to Scott for prompt replacement; restart smoke with real prompts

---

## Isolation discipline — don't overwrite the main system (LOCKED 2026-06-01)

Taylor flagged 2026-06-01: this is real production code for cohort=probe_1, but it must not destabilize the main flow that's live for non-cohort Summit users. Pattern:

```js
async function chatHandler(req, res) {
  const cohort = await db.getCohortForUser(req.user_id)
  if (cohort === 'probe_1') {
    return handleProbeChat(req, res, /* ... */)  // NEW function, ideally in new file
  }
  // existing code path — completely unchanged, untouched
  // ...
}
```

Rules:
- **Cohort gate is the FIRST check at the chat handler entry.** Probe users route to `handleProbeChat` (new function); existing users hit the unchanged existing code path.
- **`handleProbeChat` lives in a new file** (e.g. `summit/v1/lib/probe-chat.js`) so the diff against `server.js` is a single small entry-point edit, not 300+ lines of inline branching.
- **No deletion of existing code.** Every change is additive.
- **Deploy gate stays green throughout the build.** Existing tests on the main /api/chat flow are the regression-safety net; never disable the gate.
- **Batch-boundary review on every chunk.** Per CLAUDE.md Oversight Policy — Taylor cold-reads each batch as it lands; no "land 5 batches then review" stacking.
- **Naming convention:** new functions get a `probe` prefix/suffix so review can grep the new surface area (`handleProbeChat`, `recordExperimentEvent`, `getCohortForUser`, etc.).
- **New files preferred over modifying existing.** Prompts go in new files (`agent_probe_report.md`, `agent3_single_gap.md`); migrations are additive; new endpoints live in new handler functions. Where modifying `index.html` for the frontend phase rendering is necessary, the new code lives in clearly-labeled new sections (`// === PROBE COHORT FLOW ===`) so it can be grep'd and reviewed in isolation.

This is safer than forking to a parallel `/api/probe/chat` endpoint (which avoids touching server.js but duplicates 300-500 lines of chat-handler logic that will drift over time). We're building production Probe Mode, not throwaway test code — additive-with-isolation is the right pattern.

---

## Handoff for next session

Cold-read this design doc + the triage verdict + concerns. The three intent-vs-design decisions (gap-closed signal, report content, cohort wiring) need your read before any code lands. If the architecture is green-lit, step 1 of the build order (migration 019 + db helpers) is the smallest reviewable batch to land first.

Open notes / placeholders that need decisions before implementation:
- Concern 1 default (option a — new close_type) vs alternatives
- Concern A (inline report rendering vs standalone page)
- Whether `agent1.md` needs an edit for Probe variant, or whether system-prompt prefix injection at the chat handler is cleaner

Scott-side: this design implies two new queue entries in `scott_prompt_audit_queue.md` once placeholder prompts land:
- `agent_probe_report.md` — load-bearing pedagogy on the report content rules
- `agent3_single_gap.md` — load-bearing pedagogy on single-gap close criteria
