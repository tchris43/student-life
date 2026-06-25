# Student UX Flow Rehaul — Flow & Layout Reference

*v0.1 · June 2026. Captures the agreed student-facing flow + layout restructure. Taylor drove the decisions; this is the reference, not a behavior spec. Scope: flow + layout first; visual tokens/color come after.*

---

## Goals

- **Demo-ready:** a prof or student can try Summit with zero friction (no login to see the product).
- **Engagement:** the hub becomes a launchpad with one obvious action, not a cluttered list. Returning users resume fast.
- **Simpler onboarding:** kill the dead handoff screen and the post-login role interstitial; push consent + role onto the public surfaces.

---

## Flow

```
PUBLIC LANDING  (repurpose intro.html)
   "Summit is in Beta. We may review your sessions to improve it."
   [ ] I consent   (required to enable Try a demo)
   [ Try a demo ] (big)          [ Log in ]   [ Sign up ]
        |                            |            |
   guest demo session           login page    signup page (NEW)
   (backend convo)              (+password)   email+pw+consent+role
        |                            |            |
   demo finishes                     +-----+------+
        |                                  |
   SIGNUP page (?from=demo) ---------------+
                                           v
                          STUDENT dash   /   PROFESSOR dash
                          (role on profile decides landing)
```

---

## Page inventory

| Page | Action |
|---|---|
| **landing** | Repurpose `intro.html` → beta notice + required consent + Try-a-demo + Log in / Sign up |
| **signup** | **NEW page** — email + password + consent + role choice (student/instructor) |
| **login** | Modify `signin.html` → add email+password (keep magic-link as an option) |
| `account-success.html` | **Delete** → replaced by a spinner during auth handoff |
| `welcome.html` | **Delete** → role choice absorbed into signup |
| **student dashboard** | Modify `dashboard.html` → launchpad: Begin funnel + "Continue where you left off" + nav (My projects · My courses), remove Professor button |
| **professor dashboard** | Restyle `professor.html` to match student dashboard → central Create → New course / New probe; nav = My courses · user · sign out |
| **settings** | Add "Switch view" (student ↔ instructor) |

Net: **1 new page (signup)**, 2 deletions, rest modifications.

---

## Layout — dashboards

**Student dashboard** — nav: `My projects · My courses · <user> · sign out`
```
        (mountain hero, no subtext)
        Start your climb
            [ Begin ]
   Begin -> [Project] [Standalone] [Course] -> existing / new
   "Continue where you left off" card (most recent in-progress
    session + a description of what it was)
```

**Professor dashboard** — nav: `My courses · <user> · sign out`
```
        (mountain hero)
            [ Create ]
   Create -> [New course] [New probe]
```

---

## Key decisions (locked)

- **Demo is public / no-account.** Reachable before any login. Runs a special demo session against `prompts/demo`; A4 (scoring) is the same as normal sessions.
- **Consent is mandatory** for the beta. Checked before the public demo *and* on signup. Wording makes clear sessions may be reviewed to improve Summit. (Full consent gating returns later — this is a beta stub. Revisit wording with Scott before real BYU students.)
- **Auth:** add email+password as the default; keep magic-link as an option.
- **Role** (student/instructor) chosen at signup, stored on the profile, decides which dashboard you land on, switchable in Settings.
- **Begin funnel** consolidates the four scattered "start a session" entry points (standalone / project / course / probe) into one action.
- **Continue-where-you-left-off** quick-resume keeps daily use fast despite the Begin funnel.

---

## Demo seam (handed to the backend conversation)

- `POST /api/demo/start` → mints a guest (no-account) demo session → `{ sessionId }`
- `[ Try a demo ]` → calls it → redirects to `/?demo=1&sessionId=<id>`
- On demo finish → redirect to `/signup?from=demo`
- Backend convo owns: `/api/demo/start`, guest-session lifecycle (no `user_id` → auth-middleware + persistence impact), demo-prompt routing.
- Frontend (this convo) owns: landing button, chat-page `demo=1` handling, post-demo signup page. Frontend may stub `/api/demo/start` for clickability until the backend lands.

---

## Build order (frontend)

1. Landing (`intro.html`) — demo / login / signup + consent gate
2. Signup page (new) + password on login
3. Student dashboard launchpad (Begin funnel + Continue card + nav)
4. Professor dashboard restyle
5. Settings switch-view
6. Spinner replacing `account-success`

---

## Open / deferred

- Visual design system (tokens: color, type scale, spacing) — **after** flow/layout.
- Canonical primary color (currently navy vs coral vs navy across pages) — resolve during the token pass.
- Consent wording pass with Scott before real students.
- Role-switching UX details beyond the Settings toggle.
