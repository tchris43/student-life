# Demo sprint — 4-day timeline (created 2026-06-03)

**Goal:** demo-able Probe + taste-first product + first professor conversations within 4 working days. Per the Scott meeting 2026-06-03 (`scott_meeting_2026-06-03.md`), the **fall pilot is the real validation gate** — pre-fall is about getting professors talking + a polished demo in their hands. Experiment 1 softens from "25-40 student paid-conversion test" to "concierge with prof-referred students."

**Supersedes** Phase A of `probe_experiments_plan.md` for the next 4 days. Plan resumes after first conversations land + we know what to build next based on prof feedback.

---

## ⚡ TIMELINE RESET 2026-06-09 — read this first (supersedes the 2026-06-05 + 2026-06-08 blocks for current priorities)

**Trigger:** a new strategy doc crystallized the angle (`vision-articles/summit_current_angle_2026-06.md` — saved 2026-06-09). It's ~80% continuous with the plan; the load-bearing shift is its **§7 framing — near-term success = the institutional wedge (prof adoption + exam correlation), with conversion as UPSIDE.** That partially reverses the 2026-06-08 "full arc in the demo" call.

### Status
- **Demo dry-run = CLOSED + worked (2026-06-09).** Full chain (0-credit account → A1 intake → triage → map → taste → offer → Stripe checkout) verified on the Render deploy. Punch-list items 2–3 (Stripe env + full-chain smoke) = ✅ DONE. The demo is alive.

### Three rulings (Taylor 2026-06-09)
1. **Req A (seeded paid session) — OUT of this week's demo; resume pre-pilot.** Commit/merge what's cleanly on `feat/seeded-session` (migration 027 is done — preserve it), then set it down. It's invisible in a first-time prof demo and matters for the *fall pilot's conversion number*, not this week's prof conversations. This is the time-freeing decision. (Reverses the 2026-06-08 "Req A in the demo" call.)
2. **Problem-seeded Probe — INTO this week's demo scope.** The new pitch leads with "Probe seeds from an exam-style problem"; the current Probe is a breadth-triage scan. ⚠ **This is a real mechanic decision (ladder vs. triage vs. seed-then-spread), and the pedagogy half is Scott's lane** — see `scott_handoff_2026-06-09.md` item 1. **Puts a Scott dependency on the demo critical path.** Fallback if Scott can't turn the prompt in time: demo the current triage Probe, describe the ladder verbally as "the direction."
3. **Post-Close meta-debrief — BUILD this week (small).** The "why-Summit" conviction beat after the taste close. Vision §7.1 calls it 80% of the value at 20% of the build. **Taylor has started the frontend/phase side**; pedagogy content is Scott's (handoff item 3).

### Scope LOCKED 2026-06-09 (Taylor's decisions)
- **Demos are LIVE / in-person** — lower polish bar; warts forgivable in conversation; reads prof reactions in real time.
- **Problem-seeded Probe MUST be in the live demo** (Taylor chose the integrity path — don't pitch problem-seeding then show triage). So ruling #2's "verbal hedge" is now the **fallback/risk**, not the plan. ⚠ **This makes Scott's Probe-mechanic decision the demo's long pole** (handoff item 1). Ping Scott NOW.
- **Meta-debrief DEFERRED** to pre-pilot (enhancement, not a blocker; keeps the week's code surface smaller to own).
- **A1 Probe-closing copy ACCEPTED as-is** for this week (no dependency; Scott's real copy lands pre-pilot).

**Critical path (in order):** (1) Scott picks Probe mechanic shape → (2) Scott rewrites `agent_probe_triage.md` → (3) Taylor + Scott curate ONE exam-style seed problem for the demo topic → (4) Taylor wires "present seed problem at Probe start" (needs the shape from 1–2). **Unblocked in parallel:** Taylor cold-reads/owns the existing Probe funnel code (5) + reviews the gap-map copy (6).

### Revised demo-week stack (Tue 2026-06-09 →)
**Taylor's lane:**
1. ✅ Funnel solid on Render (Stripe env + full-chain smoke) — DONE.
2. **Cohort gap-map mock 1-pager** — promoted to demo-critical (prof-facing "what to teach next" is half the new pitch). ~30 min, reuse report-card styling. **← working on this first.**
3. **Problem-seeded Probe — wiring half** (present the seed problem at Probe start, handle the opening phase/state). Gated on Scott's mechanic decision.
4. **Post-Close meta-debrief — frontend/phase half** (started).
5. Commit/merge `feat/seeded-session` cleanly, then defer.

**Scott's lane (queued in `scott_handoff_2026-06-09.md` — gating):** problem-seeded Probe rewrite (the crux), A1 Probe-closing copy fix, meta-debrief pedagogy content.

### Docs created 2026-06-09
- `vision-articles/summit_current_angle_2026-06.md` — the new strategy/angle doc (saved).
- `scott_handoff_2026-06-09.md` — Scott's three demo-week pedagogy items with context.

### Stale-doc flag (not demo-blocking)
`summit/VISION.md` (March 2026) still frames Summit as Momentum + D2D sales training with "a 1-10 score visible to your teacher/manager" — which **contradicts** the locked completion-not-score / prof-never-sees-individual-scores positioning. Needs a rewrite or a superseded-by pointer before anyone external reads it.

---

## ⚡ PRIORITIES REASSESSED 2026-06-05 — read this first

Two inputs reshaped priorities since this sprint was written: (a) the prof-dashboard vision work (**Canvas A′** — `vision-articles/v1/vpc_prof_dashboard_canvas_v1.md`), and (b) Taylor's goal of being **demo-ready within ~10 hours**. Net read: the demo path is essentially built; the real build risk is **Req A (the paid payoff), not the dashboard.**

### Demo-ready in ~10 hours — punch list (student-facing Probe funnel, laptop surface)
The funnel is already verified end-to-end (Day 1 done 2026-06-04). Demo-blocking work remaining:
1. **Deploy today's Day-2 work** — commit the two uncommitted changes (intake→triage auto-advance, free-taste decline button), push, Render deploy. (`3f1b3ed` already pushed, pending deploy + smoke per the Day-2 shipped note below.)
2. **Verify Stripe checkout fires on Render (not 503)** — confirm `STRIPE_SECRET_KEY` + `STRIPE_PRICE_5CREDITS` are set in Render env. The "Keep closing" button is the demo's climax; a 503 ends the demo on a broken button.
3. **Manual smoke the full chain on the deployed surface** — fresh 0-credit account → A1 intake → triage → map → taste → offer → checkout. This IS the demo dry-run.
4. **A1 Probe-closing copy** — either accept placeholder quality for the demo, or a 5-min Taylor tweak so it stops promising a Full-Summit synthesis Probe doesn't do (flagged for Scott; visible to a prof if unfixed).

**Nice-to-have, not demo-blocking:** UI cleanup (Scott's "messy" — headers/spacing); 90-sec Loom (only if forwarding vs. live); the A′ mocked class gap-map (see below — ~30 min, do it if there's slack since the demo's purpose is prof conversations).
**NOT in the 10-hr demo (correctly deferred — invisible in a first-time prof demo):** A4 chat mode, Req A seeded session, prof dashboard, returning-user paywall, mobile polish.

### A′ re-sequencing (the broader arc)
1. **THIS WEEK — prof-dashboard-demand probe (free; do it in the Day-4 prof conversations).** Put a 1-page **mocked** class gap-map (reuse the report-card styling) in front of each prof + ask: *"Would this change how you run a review session?"* and *"Would you require a free 20-min tool to get this each midterm?"* Tests the A′ thesis at zero build cost. Most urgent A′ action.
2. **WEEK 2 — Req A (post-conversion seeded session) is the real critical-path build.** It's the operational form of *"paid delivers durable transfer"* (Taylor confirmed 2026-06-05) — the paid payoff that justifies $10 AND the precondition for the fall pilot's conversion number (step 34) meaning anything. Drive-tier, needs pseudocode + sign-off, leans on Scott's A4-memory architecture (step 30, Scott-gated). Protect its design pass early.
3. **PILOT — concierge the prof dashboard.** Manual Supabase query over `consenting_sessions` → hand-built class report for 2-3 profs. Do NOT build it before Aug 15.

### Locked decisions (2026-06-05)
- **Monetization = model (b)** — free Probe → $10 Full Summit conversion. Ratified by the shipped funnel; revisit B2B prof-dashboard revenue (Canvas A′ option a/c) only post-validation if conversion is weak.
- **Completion-not-score** — prof sees who completed (concierge for the pilot), never individual scores. Already supported: probe report renders no-score; consent views (023) gate research reads.
- **Aug 15 holds** — A′ adds nothing to the build critical path.

### Architecture refined 2026-06-05 (EOD) — Probe / Project session-1 unification

Taylor clarified how free Probe and paid Projects compose. **Three flows, one shared spine** — a probe pass always precedes gap-work:

1. **Free Probe Mode** *(dashboard "Probe" button; free / 0-credit):* **skip intake** — go straight to the probe agent (A3-as-probe / triage), produce the gap map (no score, no teaching), stop, offer to pay. *Change from shipped:* probe currently runs A1 intake first; that intake is being REMOVED.
2. **Seeded paid session** *(Req A — a free-Probe user pays):* their next session **does intake + builds the gameplan (A2)**, then goes **straight to working the carried-over gaps** — the free probe already found them, so no re-probe. Learner **chooses which gap** to target each time. ⚠ **Reverses the earlier "carry the intake" decision** — free Probe no longer gathers intake, so there's nothing to carry; the seeded session does intake fresh. What carries over is the **gap map** (tasted gap marked closed).
3. **Fresh paid Project session 1** *(paid directly, no prior probe):* session 1 **does intake + A2 gameplan + A3-as-probe** to discover the gaps — it does NOT teach the first slice, just gathers gaps and passes them to session 2. Session 2+ works the gaps (learner chooses).

**The only difference between paid-Project-session-1 and free-Probe-Mode:** the paid project session 1 does intake + creates a gameplan; free Probe just probes.

**Ownership rule (load-bearing):** the seeding reads the learner's **own** most-recent Probe, never another user's.

**Owner split:** flow/routing + the dashboard Probe button + the seeding mechanism = Taylor. The probe / A3-as-probe prompt behavior = **Scott's lane** (pedagogy prompts) — new/changed prompt work to queue. The Req A seeded-session spec is being written at `notes/specs/seeded_session_spec.md`.

### Scope decision 2026-06-08 — full-arc added to the demo

Taylor: the free-funnel is the **main** thing (polish it hard), **and** the **full arc** (the paid payoff) is now **in** the demo too.

- **Free Probe funnel → checkout = the polished priority.** The punch list (Stripe env + full-chain smoke) still leads.
- **Req A (seeded session) is now IN the demo** (full-arc) — built on the **current per-session credit model**, NOT the token model. Its plan moves up (write now, not Week 2).
- **Token / pay-per-usage model stays POST-demo.** Billing plumbing a prof never sees, and it touches the live funnel → no demo value, real risk. Spec locked (`token_credit_model_spec.md`); build deferred.
- **Timeline:** adding the full arc grows the build past the ~10-hr target. Accepted — free funnel stays the quality bar, full arc is the stretch.

Supersedes the earlier "NOT in the 10-hr demo: Req A seeded session" deferral (below, ~line 21) **for Req A only**. A4 chat mode / prof dashboard / returning-user paywall / mobile polish remain deferred. **Specs:** `seeded_session_spec.md` (LOCKED), `token_credit_model_spec.md` (LOCKED, post-demo). Next artifact: the Req A PLAN.

---

## Today (2-2.5 hr)

1. **Prompt revisions** — kill `agent3_probe_upward_build.md` (mislabeled), write `agent_probe_triage.md` (Probe = scope/triage per Scott's framing), reframe `agent3_single_gap.md` as upward-build-on-target-gap
2. **Admin panel additions** — add ALL new prompts (`agent1_returning`, `agent_probe_triage`, `agent3_single_gap`) to `VALID_AGENTS` set + UI selector so Scott can iterate
3. **probe-chat.js revision** — drop credit gate (Probe is free for everyone routed here), rename phase to `probe_triage`, update prompt loading
4. **Server.js cohort routing + 4 endpoints** — entry routing based on `creditBalance===0 && !isBypass`; `/api/probe/click-close-first-gap`, `/api/probe/force-finish`, `/api/experiment/event`, `/api/me/set-cohort`
5. **Doc updates** — `probe_experiments_plan.md` + gameplan reflecting Scott meeting outcomes
6. **Buffer + backend smoke**

EOT: backend wired end-to-end, admin panel ready for Scott to start iterating in parallel.

---

## Day 1 (Mon, 8 hr) — Frontend Probe + offer + smoke

- **AM (4 hr):** Frontend phase rendering — reuse A4 score-card UI for Probe report (hide score block), SSE handlers (`probe_report_ready`, `taste_complete`, `phase_transition`), "Close first gap" CTA, finish button
- **Mid (2 hr):** `/probe/offer.html` + `/probe/thanks.html` (two buttons, Stripe checkout TEST keys, decline tracking)
- **PM (2 hr):** End-to-end smoke (`tchris.byu+probe1@gmail.com`), flip `PAYWALL_DISABLED` OFF, fix what broke

EOD1: Demo-able product end-to-end, placeholder-prompt quality.

---

## Day 2 (Tue, 8 hr) — A4 chat mode + transfer-problem bug + UI cleanup

- **AM (3.5 hr):** A4 → chat mode. New phase `score_review_chat` after the taste session. Extend A4 prompt for back-and-forth. Frontend renders the score, then chat continues until user clicks "Done" or skips
- **Probe message persistence (PULLED FORWARD from Week 2 — Taylor 2026-06-04, ~45 min):** the Probe path (`lib/probe-chat.js`) streams + tracks `phase`/`probe_report` but does **NOT** call `recordChatExchange`, so probe sessions show `message_count=0` and no transcript lands in Supabase. Fix: persist user+assistant messages per probe turn (mirror the main `/api/chat` `recordChatExchange` call) with the per-row `consent` flag. **Prerequisite for the consent research views (migration 023):** `consenting_sessions` filters by consent, but with no probe transcript persisted there's nothing for Scott to query regardless of consent. Also unblocks probe **session resume**. Discovered during Day-1 smoke (sessions at `probe_intake` with `message_count=0`).
  - **TWO HALVES (confirmed 2026-06-04 by Taylor resume repro: "finish the taste, resume the session → no messages, no map; Probe says 'no messages yet'").** (1) *Persistence* — `recordChatExchange` in all 3 streaming phases (intake/triage/taste_loop). (2) *Resume rendering* — `loadSession()` in `index.html` only branches on `phase==='closed'`; it has NO probe-phase branch, so even once messages persist, a resumed `probe_report`/`taste_loop`/`taste_closed`/`awaiting_conversion` session won't re-render the gap **map** (`meta.probeReport` IS persisted + already returned by `/api/my-sessions/:id`, just unused on resume) or restore the right CTA / locked input. Both halves needed to fully close the bug.
- **Free-taste-offer decline logging + yes/no buttons (Taylor 2026-06-04, funnel instrumentation):** at the probe report → "Close my first gap" stage, add an explicit **"No, not now"** button alongside the CTA so a decline/stop is captured, not just silent drop-off. Fire an experiment event for it. NOTE: `experiment_events.event_type` CHECK only allows 6 values — either reuse `'decline'` with `metadata:{stage:'free_taste'}` (no migration, recommended) or add a `decline_free_taste` type (migration to widen the CHECK, like 024 did for phases). Distinct from the *paid*-offer decline we already log. Matters for Experiment 1 drop-off measurement.
- **Probe intake → triage auto-advance (batched here per Taylor 2026-06-04):** after `end_intake`, auto-kick the triage scan (mirror the synthesis→A3 `'Begin.'` auto-continue) so there's no dead beat after A1's "give me one second" line. Also flag A1's Probe-context closing copy for Scott (it currently promises a full-Summit synthesis that Probe doesn't do).
- **Mid (1.5 hr):** Transfer-problem deletion bug — diagnose + fix + verify
- **PM (1.5 hr):** Chat UI cleanup (Scott's "messy" feedback — headers, spacing)
- **Buffer (1.5 hr)**

EOD2: A4 chat mode shipped, probe transcripts persisting (consent-tagged), bug fixed, UI cleaner.

---

## Day 3 (Wed, 8 hr) — Dashboard redesign + polish + demo prep

- **AM (3 hr):** Dashboard redesign — "What do you want to learn?" hero question. Simplify layout. Magic-link redirect → dashboard
- **Mid (2 hr):** Pre-demo Tier 1/2/3 polish pass — CSO sweep, mobile QA, trust-boundary review
- **PM (1.5 hr):** Record 90-second Loom demo, watch back, fix anything embarrassing
- **Prof outreach drafts (1.5 hr):** Reynolds re-baseline, Browns, 5-10 cold profs using "CS research assistants + Rollins + Reynolds" anchor

EOD3: Demo recorded, conversations ready to start.

---

## Day 4 (Thu, 8 hr) — First prof conversations + buffer

- **AM:** Reach out to all targets. In-person if available.
- **PM:** Handle what surfaces from morning conversations. If a prof is available afternoon, jump on it. Start LLC kickoff if time.

EOD4: First conversations underway.

---

## Day 5 (Fri, 8 hr) — Buffer + secondary features

Whatever didn't fit Day 1-3 (dual scoring, no session limit, stand-alone removal, file upload robustness, cold-read debt, **returning-user paywall-after-report — see below**, **full-Summit score + transfer-log resume rendering — see below**) plus continuing prof conversations.

- **Full-Summit score + transfer-log don't persist on resume (BUG, logged 2026-06-05 — Taylor).** When you load an old (full-Summit) session, the **score card and the transfer/application-problem log disappear** — they render live during the session but are gone after you leave and reload it. Root cause is the same as the Day-2 probe-resume bug: `loadSession()` in [index.html](../public/index.html) only branches on `phase==='closed'` and has no branch that re-renders the score card or the transfer-problem/application log on resume, even though that data IS persisted (`scores` table via `getLatestScoreForSession`; the application_problem lives on the closed session) and is reachable through `/api/my-sessions/:id`. **Fix shape:** mirror the probe-resume `loadSession()` work (Day 2) for the full-Summit `closed` phase — fetch + re-render the latest score and the transfer-problem/response on load. **Not demo-blocking** (a first-time prof demo never resumes a session) — but it's a real "my results vanished" trust hit for returning users, so it should land before the fall pilot when sessions accumulate. Best done in the same sitting as the Day-2 probe resume rendering — same function, same code-context. Origin: Taylor 2026-06-05.

- **Returning-user: paywall after the probe REPORT, not after the taste (LOCKED 2026-06-03).** First-timer gets the free taste once; a returning user who already tasted hits the offer right after the report (no second free taste, or they close one gap free forever). Mechanism: `has_completed_taste` flag on `profiles`, set on `taste_complete`; branch the report CTA. Deferred from Day 1 because it adds state + a routing branch and is invisible in a first-time prof demo. Full detail in the "Still deferred to Week 2+" section below. Origin: Taylor 2026-06-03.

---

## Prompt list for Scott (admin panel allows editing all of these EOT)

**NEW placeholders (Scott writes or refines):**
1. **`agent_probe_triage.md`** — Probe Mode triage agent (scope/breadth — find biggest gaps, don't drill)
2. **`agent3_single_gap.md`** — Simplified A3 for taste (upward-build-on-target-gap — drill into the ONE gap)
3. **`agent4_chat_mode_extension`** (or extension to `agent4.md`) — A4 chat-after-score, ships Day 2

**Existing Claude-edited prompts to audit** (logged in `scott_prompt_audit_queue.md`):
4. **`agent4.md`** — AI-surfacing-code carveout + dual-score proposal
5. **`agent3.md`** — quote source from context, scoring removed, transfer-problem-this-session, best-analogy-default, end_loop required
6. **`agent1.md`** — skip Op 1+2 with global learner context
7. **`agent2.md`** — project context handling (hardened MUST language)
8. **`agent1_returning.md`** (NEW FILE) — session 2+ of a project, lighter intake

---

## Cuts vs. original 5-day plan

Reintroduced from 3-day compressed plan:
- ✅ A4 chat mode (Day 2)
- ✅ Dashboard redesign (Day 3)
- ✅ Transfer-problem deletion bug fix (Day 2)
- ✅ Admin panel updates for all new prompts (Today)

Still deferred to Week 2+ (reintroduce based on prof conversation feedback):
- **Returning-user: paywall after the probe REPORT, not after the taste (LOCKED 2026-06-03, build Week 2).** The free taste (close one gap) is a one-time first-timer conversion hook. A *returning* user who already tasted should hit the offer right after the report — no second free taste — else they close one gap free forever and never pay. Mechanism: `has_completed_taste` boolean on `profiles`, set true on `taste_complete`; on the report screen, branch the CTA (first-timer → "Close my first gap" taste; returning → straight to offer/checkout). Deferred because it adds state + a routing branch and is INVISIBLE in a first-time prof demo (the demo always shows a fresh funnel). Origin: Taylor 2026-06-03.
- **Post-conversion → seeded full 3-agent session (Req A, LOCKED 2026-06-04, build Week 2 — needs design pass).** ⭐ **REVENUE-THESIS LINCHPIN (reassessed 2026-06-05):** this is the operational form of *"paid delivers durable transfer"* — the paid payoff that justifies $10 AND the precondition for the fall-pilot conversion number (step 34) meaning anything. It, not the prof dashboard, is the real critical-path build between now and the pilot. When a user clicks "Keep closing gaps with Summit" → pays → Stripe webhook grants credits, their NEXT session must NOT be a blank Full-Summit intake. It should open like a PROJECT seeded from their Probe: it **does intake + builds the gameplan (A2)** from their carried-over **Probe gap-map** (tasted gap marked closed), then lets the learner **choose which gap to work next** (no auto-order). ⚠ **Architecture refined 2026-06-05** — the seeded session does intake *fresh* (free Probe now skips intake, so there's nothing to "remember"); what carries over is the gap map. See § "Architecture refined 2026-06-05" above. This is the conversion *payoff* — the paid experience that justifies the $10. Reachable only after Stripe checkout completes, so it's post-funnel. Leans on the projects/learner-memory machinery + Scott's "A4-owns-memory" architecture. **Needs a proper design pass (pseudocode + Taylor sign-off) before building** — it's a real state/data flow, not plumbing. Origin: Taylor 2026-06-04.
- **Research access obeys consent (Req B — IN PROGRESS in a parallel convo, target before fall pilot).** Scott's + Taylor's research/admin queries must only see consenting rows. Data is already written regardless of consent (decoupled 2026-05-23); the gate belongs at READ time: a `WHERE consent = true` Postgres VIEW + a restricted Supabase token scoped to the view (per the queued `project_scott_research_view` plan). **Being built in a separate conversation — do not double-build here.** Not demo-blocking, but should land before real student data accumulates at scale (pre-pilot). Origin: Taylor 2026-06-04.
- **Probe Mode as an option WITHIN paid Summit (idea, Taylor 2026-06-04).** Today Probe is the free diagnostic tier and Full Summit is the paid resolution product — they're separate cohort paths. Taylor's note: a paid/bypass user will *also* likely want to run Probe on demand (diagnose-only, "where am I weak across this material" before deciding what to resolve), not just get routed to it because they have 0 credits. So Probe should become a *mode* a paying user can choose, not just the free-tier fallback. Open design questions for later: (a) does running Probe cost a credit or is it free-within-paid; (b) entry point (dashboard "Diagnose" vs "Learn" choice?); (c) how it composes with the post-conversion seeded full session (Req A) — Probe → pick a gap → resolve. Decouples "Probe" from "free cohort routing." Deferred — not demo-blocking; revisit after the free→paid funnel is validated. Origin: Taylor 2026-06-04.
- **Admin prompt-editor cleanup (deferred 2026-06-09).** Remove the localStorage snapshot system; replace the version dropdown with two agent pickers (live + developer/draft, the dev picker showing the current working version per agent). Invisible to profs, touches the publish→live-IP path, no demo value. Pre-pilot UX cleanup of Scott's tool. Origin: Taylor 2026-06-09.
- Stand-alone removal (current works)
- No session limit on projects (small, slot anytime)
- Dual scoring (single score works for demos)
- File upload robustness / RAG (no upload in demo)
- Cold-read debt (less urgent post-pivot)
- Mobile polish (laptop is demo surface; phone is "would be nice")

---

## Shipped 2026-06-05 (Day 2 partial — probe persistence + quick cluster — VERIFIED on deploy)

**Status: all three shipped, pushed, and smoke-verified on the Render deploy 2026-06-05.** Commits: `3f1b3ed` (persistence + resume), `9788f62` (auto-advance + decline), `ea76c48` (syntax-error fix), `3d9b8e2` (DEBUGGING doc). Migration 023 confirmed fully applied (views + `research_readonly` role + grant boundary) — the persistence work was its data prerequisite. **Consent-filter semantics updated 2026-06-05 (migration 025, authoritative filter — committed + LIVE):** the views now JOIN `profiles.consent_research IS TRUE` (authoritative, revocable, "explicit consent only" — Taylor's call) instead of the per-row `sessions.consent` snapshot. Prod data drove it: of 145 consent=true rows, only 19 sessions / 6 scores / 3 memories belonged to users with explicit `consent_research=true` (the rest anonymous or NULL). The per-row `consent` flag probe persistence writes is now a *recorded signal only* (available for an optional per-session opt-out), not the view filter. (025 was the file `024_consent_views_authoritative_filter.sql`, renumbered on commit — 024 was already taken by `024_sessions_phase_check_probe.sql`.)

- **Probe message persistence + resume rendering** (`3f1b3ed`). Both halves of the resume bug: `lib/probe-chat.js` now `recordChatExchange`s every turn (consent ← per-account `consent_research`, sourced via `getProfile().consentResearch`); `loadSession()` re-renders the map/offer + lock state for resumed probe phases (reads `meta.probeReport`). Resume now shows transcript + map instead of "no messages yet." Test specs logged in `test_debt.md` (5 specs, 3 Tier-1 privacy-boundary — not yet converted).
- **Intake→triage auto-advance** (`9788f62`) — frontend `probeTriageKickoff` flag mirrors the synthesis→A3 `'Begin.'` auto-continue; on the intake→triage `phase_transition`, the triage scan auto-kicks after the stream closes (no dead beat after A1's closing line). A1's Probe-context closing copy flagged for Scott (`scott_prompt_audit_queue.md` 2026-06-05 — it still promises a Full-Summit synthesis Probe doesn't do; punch-list item 4 = accept-for-demo or 5-min tweak).
- **Free-taste decline button** (`9788f62`) — "No, not now" secondary button on the probe-report CTA, logs `decline` + `metadata:{stage:'free_taste'}` (no migration; reuses the existing event_type). Paid-offer `onDecline` retagged `{stage:'paid_offer'}` so the two declines separate cleanly in the Experiment 1 funnel.
- **⚠ Regression found + fixed during smoke (`ea76c48`):** `3f1b3ed` shipped a fatal `Identifier 'opts' has already been declared` SyntaxError in `renderConversionOffer` (new param `opts` collided with the body's `const opts`). A SyntaxError in the main inline `<script>` kills the WHOLE block → no handlers wired → chat page inert for ALL users (Send dead, Enter newlines, nothing renders) until fixed. Surfaced via the browser console during smoke. Lesson captured in `DEBUGGING.md` (Chat UI) + memory `feedback_verify_inline_html_js`: verify index.html inline-JS edits with `node --check` on the sed-extracted `<script>` block, NOT a regex/`vm.Script` splitter (truncates on the literal `<script` in an HTML comment → false results).

**Top punch-list (lines ~13-21) status:** item 1 (deploy Day-2 work + smoke) = ✅ DONE. Still open: item 2 (verify Stripe env on Render — `STRIPE_SECRET_KEY` + `STRIPE_PRICE_5CREDITS` — so the "Keep closing" climax doesn't 503), item 3 (full-chain smoke through checkout = the demo dry-run), item 4 (A1 Probe-closing copy).

## Shipped 2026-06-04 (Day 1 — Probe frontend flow, verified end-to-end)

**Status: Day 1 DONE.** Full Probe chain verified live (placeholder-prompt quality): A1 intake → `end_intake` → `probe_triage` scan → "Show my map"/`produce_probe_report` → gap map renders (no score) → "Close my first gap" → `taste_loop` (A3-single-gap drills one gap) → `mark_gap_closed` → inline conversion offer (struck first gap + two buttons) → "Keep closing" calls Stripe checkout.

- **Frontend (`public/index.html`):** PROBE COHORT FLOW section — SSE handlers (`phase_transition`, `probe_report_ready`, `taste_complete`), `renderProbeReport` (reuses score-card, no score block), close-first-gap CTA + kickoff, "Show my map" finish control, inline `renderConversionOffer` (gap list w/ first struck + Stripe/decline buttons), funnel events. Friendlier transient-error copy.
- **Migrations applied to PROD Supabase:** 021 (new users → 0 credits → Probe is the default free tier; trigger + column default) and 024 (widen `sessions_phase_check` to allow the 6 probe phases).
- **5 bugs fixed (all in DEBUGGING.md):** positional `updateSessionPhase` (×6 → object form), missing phase CHECK constraint, SDK stream consumed as fetch-Response (`toReadableStream` fix), `done`-event blank (fullResponse fallback), `probeReport` camelCase mapping in `_sessionRowToMeta` (taste-loop blank).
- **NOT done locally:** Stripe TEST keys — checkout returns `503 payment_not_configured` without `STRIPE_SECRET_KEY` + `STRIPE_PRICE_5CREDITS` in `.env` (Render likely has them). The funnel works up to the checkout call.
- **Scott can test Probe** via a `+alias` (e.g. `scottrharker+probe@gmail.com`) — new account = 0 credits + non-bypass → routes to Probe. His main account is bypass and would skip Probe. Requires this code DEPLOYED to Render.
- **Day 2 is next** (see Day 2 section): A4 chat-after-score, **probe message persistence** (prereq for consent views 023 + resume), **free-taste decline buttons**, **intake→triage auto-advance + A1 Probe copy for Scott**, transfer-problem bug, UI cleanup.

## Shipped 2026-06-03 (pulled forward from Day 3 dashboard work)

- **Dashboard "Join a course" promoted to the header top bar** (commit `fab4bec`) — most students enter by joining a course.
- **First-run welcome page + role-based post-login routing** (commit `37d6387`; cold-read queued in `cold_read_debt.md`). New users land on `/onboarding/welcome.html` (modal flow: learner/instructor → join-a-course / try-Summit / create-a-course), **plus a "Have an access code?" path** that redeems a code for full Summit instead of Probe. Returning users route via one server-side decision (`lib/landing.js` `decideLanding`, reached through `GET /api/me/landing`): no consent → intro; not onboarded → welcome; free explorer (0 credits, no bypass, no course) → chat/Probe; paid/bypass/enrolled/instructor → dashboard. **Migration 022 (`profiles.onboarding_completed`) applied to Supabase.** No role is stored — routing derives from credits + bypass + has-any-course.

### Open follow-ups from the 2026-06-03 onboarding build

- **⚠ Migration 021 (credit default → 0) NOT yet applied.** Until it is, new signups get the OLD default of 1 credit, so "Try Summit" gives them a free *full* session instead of Probe. Apply `021_probe_default_zero_credits.sql` in Supabase + commit the file when ready for Probe-default behavior. (021 is still uncommitted in the working tree.)
- **Manual smoke pending:** new signup → consent → welcome → each of the 4 paths (Try Summit / Join / Create / access code).
- Future: locked-down view for free users — see gameplan § "Deferred product ideas (post-validation)".
