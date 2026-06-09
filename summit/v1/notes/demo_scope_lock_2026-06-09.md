# Demo Scope Lock — 2026-06-09

**Portable scope contract. Paste into any other conversation to triage it (keep open vs. close).** Full detail: `demo_sprint_4day.md` § "TIMELINE RESET 2026-06-09". Strategy: `vision-articles/summit_current_angle_2026-06.md`.

---

## The one goal this week
**Live, in-person prof demos.** Test demand, get profs talking, line up the fall pilot. Validation-quality, not production.

## Locked decisions (Taylor 2026-06-09)
- Demos are **LIVE / in-person** (lower polish bar).
- **Problem-seeded Probe IS in the demo** (pitch leads with it → integrity requires showing it).
- **Meta-debrief DEFERRED**; **A1 Probe-closing copy ACCEPTED as-is** for this week.

---

## ✅ IN SCOPE — the demo-week critical path (work on these)
1. **Problem-seeded Probe.** Scott: pick the mechanic shape (ladder / triage / seed-then-spread) + rewrite `agent_probe_triage.md`. Taylor: wire "present the seed problem at Probe start." **← Scott's decision is the long pole.**
2. **One curated exam-style seed problem** for the demo topic (Taylor + Scott, hand-made).
3. **Cohort gap-map mock** (`public/class-gap-map.html`) — built; Taylor reviews the copy/concepts.
4. **Own the Probe funnel code** — cold-read `lib/probe-chat.js` + the `/api/probe/*` endpoints so Taylor can run + defend it live.
5. **Funnel on Render** — DONE (dry-run passed end-to-end).
6. **Prof outreach** — start in parallel (meetings have lead time).

## ❌ OUT OF SCOPE — defer; close or pause these conversations
- **Req A — seeded paid session** (migration 027, `seed_project_from_probe`, `feat/seeded-session` branch). Invisible in a first prof demo; matters for the *fall pilot's conversion number*. → **Commit/merge the branch clean, then PAUSE until pre-pilot.**
- **Token / pay-per-usage credit model** — post-demo (billing plumbing a prof never sees).
- **Post-Close meta-debrief** — pre-pilot.
- **A1 Probe-closing copy rewrite** — accepted as-is this week; Scott's real copy pre-pilot.
- **Paid professor TA / dashboard** — Phase-2; founder is the interface in the pilot.
- **Returning-user paywall-after-report** — pre-pilot.
- **Full-Summit score / transfer-log resume-rendering bug** — pre-pilot (a first demo never resumes a session).
- **Mobile polish** — laptop is the demo surface.
- **Dual scoring, no-session-limit, standalone removal, file-upload/RAG** — deferred.
- **Req B — research consent views** (migrations 023/025) — **SHIPPED + verified.** → closeable (only Scott handoff + old-PAT revoke remain).

---

## Triage rule for each conversation
Ask: **"Does this work need to be true for a LIVE prof demo THIS WEEK?"**
- **Yes** → keep open; it's on the critical path (the 6 items above).
- **No** → close/pause it, and note where it resumes (pre-pilot / post-demo).
- ⚠ **Don't lose in-flight work.** If a conversation has uncommitted/unmerged work (e.g. the seeded-session branch), **commit/preserve it before closing.**
