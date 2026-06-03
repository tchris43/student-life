# Demo sprint — 4-day timeline (created 2026-06-03)

**Goal:** demo-able Probe + taste-first product + first professor conversations within 4 working days. Per the Scott meeting 2026-06-03 (`scott_meeting_2026-06-03.md`), the **fall pilot is the real validation gate** — pre-fall is about getting professors talking + a polished demo in their hands. Experiment 1 softens from "25-40 student paid-conversion test" to "concierge with prof-referred students."

**Supersedes** Phase A of `probe_experiments_plan.md` for the next 4 days. Plan resumes after first conversations land + we know what to build next based on prof feedback.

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
- **Mid (1.5 hr):** Transfer-problem deletion bug — diagnose + fix + verify
- **PM (1.5 hr):** Chat UI cleanup (Scott's "messy" feedback — headers, spacing)
- **Buffer (1.5 hr)**

EOD2: A4 chat mode shipped, bug fixed, UI cleaner.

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

Whatever didn't fit Day 1-3 (dual scoring, no session limit, stand-alone removal, file upload robustness, cold-read debt, **returning-user paywall-after-report — see below**) plus continuing prof conversations.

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
- Stand-alone removal (current works)
- No session limit on projects (small, slot anytime)
- Dual scoring (single score works for demos)
- File upload robustness / RAG (no upload in demo)
- Cold-read debt (less urgent post-pivot)
- Mobile polish (laptop is demo surface; phone is "would be nice")

---

## Shipped 2026-06-03 (pulled forward from Day 3 dashboard work)

- **Dashboard "Join a course" promoted to the header top bar** (commit `fab4bec`) — most students enter by joining a course.
- **First-run welcome page + role-based post-login routing** (commit `37d6387`; cold-read queued in `cold_read_debt.md`). New users land on `/onboarding/welcome.html` (modal flow: learner/instructor → join-a-course / try-Summit / create-a-course), **plus a "Have an access code?" path** that redeems a code for full Summit instead of Probe. Returning users route via one server-side decision (`lib/landing.js` `decideLanding`, reached through `GET /api/me/landing`): no consent → intro; not onboarded → welcome; free explorer (0 credits, no bypass, no course) → chat/Probe; paid/bypass/enrolled/instructor → dashboard. **Migration 022 (`profiles.onboarding_completed`) applied to Supabase.** No role is stored — routing derives from credits + bypass + has-any-course.

### Open follow-ups from the 2026-06-03 onboarding build

- **⚠ Migration 021 (credit default → 0) NOT yet applied.** Until it is, new signups get the OLD default of 1 credit, so "Try Summit" gives them a free *full* session instead of Probe. Apply `021_probe_default_zero_credits.sql` in Supabase + commit the file when ready for Probe-default behavior. (021 is still uncommitted in the working tree.)
- **Manual smoke pending:** new signup → consent → welcome → each of the 4 paths (Try Summit / Join / Create / access code).
- Future: locked-down view for free users — see gameplan § "Deferred product ideas (post-validation)".
