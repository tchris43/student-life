# Scott handoff — 2026-06-03 meeting outcomes + what's on your plate

**Quick context:** Taylor's shipping a 4-day demo sprint to get prof conversations started by Thursday. Probe Mode + free taste + conversion offer end-to-end, then demo recordings + prof outreach. After first conversations land, we iterate based on what profs actually want.

This doc covers everything that's YOUR work + when Taylor will have each piece ready for you.

---

## What's ready for you RIGHT NOW (EOT today)

By end of Tuesday Taylor's workday today, the admin panel at `/admin.html` will have an expanded agent selector with **all the prompts you can iterate on**, including the new ones. You can start any of these tonight or tomorrow morning.

### Brand-new placeholder prompts you should refine

These are mechanical placeholders Taylor wrote to make the flow run. Hard rules are locked (don't relax them on rewrite); pedagogy is yours.

1. **`agent_probe_triage`** — Probe Mode triage agent. New concept per yesterday's meeting: scope/breadth scan across the topic to find biggest gaps, NOT drilling. Like a teacher asking "do you get this? do you get this?" — moving on quickly when they show 80%+, slowing down (but not stopping) on weaker areas. Builds a map of the worst gaps, then calls `produce_probe_report`. Hard rules locked: no revealing answers, no explaining content, no resolution strategies, no drilling. (Replaces my earlier mislabeled placeholder — Probe is triage, not upward build.)
2. **`agent3_single_gap`** — Simplified Agent 3 for the taste session. Drills into the ONE gap the Probe report named (upward build on the target gap, not the full Push Back / Summarize / Loop). Calls `mark_gap_closed` when learner demonstrates understanding. Hard rules locked: one gap only, no transfer_problem, terminate via mark_gap_closed only.
3. **`agent1_returning`** — Project session 2+ intake. The placeholder you already drafted (per your email). Wasn't editable in admin before today.

### Your prompts to audit (Claude-edited, in `scott_prompt_audit_queue.md`)

These are recent changes I made to existing prompts that you flagged in your email. Audit at your pace — they're all working in production, just not yet pedagogy-blessed by you.

4. **`agent4`** — (a) Don't flag AI-surfacing-code as posture failure on AI-coding projects, (b) dual-score proposal (session score + project score for project sessions) — your call on whether to keep dual scoring or stick with single.
5. **`agent3`** — Quote source from context (don't delegate lookup), scoring removed (A4's job), transfer problem answered THIS session, best-analogy default (use best, learner's domain when it fits — **you wanted to check if this is actually better**), end_loop tool calling required.
6. **`agent1`** — Skip Operation 1 + Operation 2 when global learner context exists.
7. **`agent2`** — Project context handling (session 1 curriculum + session N+ refinement, hardened MUST language so Sonnet doesn't soft-skip the required fields).

---

## What's coming Tuesday (Taylor ships, then you write/iterate)

These need Taylor to land code before you can iterate the prompt.

8. **`agent4_chat_mode_extension`** — Agent 4 chat mode. Per yesterday's discussion: after the score lands, A4 transitions into back-and-forth chat helping the student understand WHY they got the score. Skip button optional. Taylor extends agent4.md (or creates a separate extension prompt slot) and wires the phase machine; you write the chat-mode pedagogy. **Available end of Tuesday.**

---

## Decisions you need to make (anytime, but earlier helps)

These are unblocked now — your call:

- **Dual scoring (session + project) — yes or no?** Tradeoff: better at showing growth across a project but more complexity. Stays in agent4.md as an option.
- **Best-analogy-default** — you wanted to verify if it's actually better. Test it in a session and confirm.
- **Triage breadth criterion** — how many principles should Probe scan before producing the report? Different for short topics vs. full course material.
- **Gap prioritization in Probe report** — when multiple gaps surface, which one goes first? The biggest? Most fundamental? Most testable?

---

## Bug you flagged — Taylor handles Tuesday

**Transfer-problem response deletion.** Your reply to the closing problem disappears from chat history + Supabase. Taylor diagnoses + fixes Day 2 (Tuesday). No work from you needed.

---

## Strategic items we aligned on (no action, just context)

- **Fall pilot = the real validation.** June/July is prof conversations + relationship building. August 15 = pilot profs link Probe in fall syllabi.
- **Pre-prof-conversation product readiness:** Probe + free taste + conversion offer + clean chat UI. Targeting first conversations Thursday this week.
- **Pitch frame:** "CS research assistants working with Reynolds at BYU, Rollins-funded, building this for YOUR market." Use verbatim — kills the mastermind objections.
- **Summit is a SYSTEM, not a tool.** Reframe all language accordingly. ("Tell it what you want to learn; Summit takes care of the rest.")
- **Stand-alone disappearing as a separate concept** — everything becomes a project under the hood. Taylor ships Week 2. No prompt impact.
- **No session limit on projects** — score-as-progression (no one hits 100 anyway). Taylor ships Week 2.
- **UX redesign** ("what do you want to learn?" hero question on dashboard, magic-link → dashboard) — Taylor ships Day 3 (Wednesday).
- **Bypass codes for prof full-access demos** — already supported. Taylor will generate code names as needed (e.g. `BROWNS-FULL-ACCESS`).
- **Door-to-door market** — you confirmed: building a course for a buddy, use the courses feature, treat door-to-door as post-summer market. No prompt impact for Summit core.

---

## Timeline TL;DR — what blocks what

| When | Taylor ships | You can start |
|---|---|---|
| **Today EOT** | Admin panel with 3 new prompts editable | All 7 prompts (3 new + 4 existing audits) |
| **Mon EOD** | Full Probe → taste → conversion flow end-to-end | Iterate any of the 7 against real smoke sessions |
| **Tue EOD** | A4 chat mode wiring + bug fix | Write `agent4_chat_mode_extension` |
| **Wed EOD** | Dashboard redesign + demo recorded | (no prompt impact) |
| **Thu** | First prof conversations | Be available for "Scott, look at this prof's reaction" follow-ups |

You're never blocked by Taylor for more than a day on anything. Most of what's on your plate is unblocked today.

---

## TL;DR ACTION LIST

**Tonight or tomorrow:**
1. Refine `agent_probe_triage` (Probe = triage/scope per yesterday's framing)
2. Refine `agent3_single_gap` (taste session, upward build on ONE gap)
3. Refine `agent1_returning` if the placeholder needs improvement

**This week (in parallel):**
4. Audit `agent4` (AI-surfacing carveout + dual-score proposal)
5. Audit `agent3` (5 changes — check if best-analogy-default actually works)
6. Audit `agent1` (Op 1+2 skip on returning)
7. Audit `agent2` (project context handling)

**Tuesday onward:**
8. Write `agent4_chat_mode_extension` when Taylor ships the wiring

Open decisions whenever you have a free 10 min:
- Dual scoring yes/no
- Triage breadth criterion
- Gap prioritization

Send anything you have questions about and Taylor will surface it in our next async or sync.
