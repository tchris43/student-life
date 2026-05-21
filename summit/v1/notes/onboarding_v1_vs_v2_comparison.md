# Onboarding v1 vs v2 — Comparison findings

**Context:** Friday 2026-05-15 produced a single-page state-machine HTML scaffold (call it v1). Saturday 2026-05-16 produced a 5-page version reflecting Taylor's full spec (v2). Both untested in browser as of 2026-05-18 AM.

**Status:** v2 is the working direction. v1 retained for reference. Comparison done in conversation Saturday — captured here so it persists past chat reset.

## File inventory

**v1 (Friday):**
- `summit/v1/public/onboarding/index.html` — single-page state machine, 4 screens

**v2 (Saturday):**
- `summit/v1/public/onboarding/welcome.html` — FAQ + consent + Get Started
- `summit/v1/public/onboarding/role.html` — Student / Teacher cards
- `summit/v1/public/onboarding/paywall.html` — magic-link account creation
- `summit/v1/public/onboarding/account-success.html` — signed-in confirmation
- `summit/v1/public/onboarding/dashboard.html` — welcome [name] + sessions list

## Key differences

| Aspect | v1 (Friday) | v2 (Saturday) |
|---|---|---|
| Flow length | 4 screens (welcome → role → topic → expectations → Begin) | 5 pages (welcome → role → /api/chat → paywall → success → dashboard) |
| Topic selection | Dedicated screen w/ dropdown + freeform + topic-fit gate flag | Removed — A1 handles in /api/chat intake |
| Expectations | Dedicated screen | Folded into welcome FAQ ("How long?") |
| Architecture | Single-page state machine + localStorage | Multi-page navigation + localStorage |
| Account creation | Not built | Magic-link via Supabase Auth |
| Session length copy | "9 min" placeholder | "10 min" per Taylor 2026-05-16 |
| Tagline | "Learning Through Struggle" (placeholder) | "No shortcuts to the top" |
| End state | "Begin" alert (sandbox) | Full flow → /api/chat → paywall → dashboard |
| Welcome content | Generic placeholder | FAQ structure (4 questions) — Taylor-authored copy |
| Consent | Not present | Data collection checkbox above Get Started |

## Trade-offs the comparison surfaced

**v1's strengths v2 loses:**
- **Topic selection visibility.** v2 relies entirely on A1 conversational discovery. Risk: if A1 fumbles cold-entry *"what do you want to learn?"*, the topic-fit failure modes from 2026-05-14 (Japanese, time-mgmt) reappear at scale.
- **Topic-fit gate placement.** v2 can't gate at intake-time because there's no separate topic screen — gate logic would have to move into A1 itself.

**v2's strengths v1 lacks:**
- Real account creation flow end-to-end
- Dashboard for return users
- Aligned with Taylor's 2026-05-16 decision to send users straight to /api/chat for "real feel"
- Real FAQ content reflecting Taylor's authorship, not Claude placeholder

## Open question to verify before Demo 1 ships

**Does A1's current prompt handle cold-entry "what do you want to learn?" cleanly?**

- If yes → v2 wins on simplicity + reduced friction
- If no → either restore v1's topic selection screen as a hybrid, OR update A1's prompt to handle cold entry (Scott's prompt-tuning pass)

**Test:** pull a fresh transcript where user lands on /api/chat with no topic context and observe A1's first 2-3 turns. Or ask Scott in the 2026-05-18 meeting whether current A1 prompt is cold-entry-ready.

## Untested items (still pending)

Neither v1 nor v2 has been browser-tested as of 2026-05-18 AM. Pending tasks for v2:
- Walk through welcome → role → paywall in browser
- Mobile viewport check (CLAUDE.md mobile-required rule)
- Magic-link end-to-end (paywall → email → account-success → dashboard)
- Sample data on dashboard renders correctly

## Recommendation

Test v2 in browser first. If it walks cleanly AND A1 cold-entry handles topic discovery, v2 is the path. If A1 fumbles or v2 feels off, fall back to hybrid (v2 shell + restore v1's topic selection screen between role.html and /api/chat).

**Don't delete v1 yet** — keep as reference until v2 is confirmed working end-to-end.

## Inline-flagged decisions in v2 files (search `CLAUDE INLINE NOTE`)

- `role.html` — Teacher destination wasn't specced; defaulted to same as Student (`/`)
- `paywall.html` — Supabase backend integration (link guest session → user_id on auth callback) is unfinished engineering, not done in this draft
- `dashboard.html` — sessions list is SAMPLE DATA; needs backend endpoint that filters by authed user_id
