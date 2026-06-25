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

---

# ⏸ BUILD STATUS & RESUME POINTER (2026-06-25)

**This is the resume anchor. Any agent asked to "resume the student UX work" starts HERE.**

## Where it stands
- **Committed:** `e1c8228` on `main` — **NOT pushed** (Taylor commits/pushes himself). 7 frontend files.
- **Branch:** `main`. Render auto-deploys from `main` *on push* — so nothing is live yet.
- All work is **frontend only**. The demo backend (`/api/demo/start`, guest session minting, `server.js`/`db.js`/migration 037) was built by a **separate conversation** and is **FINISHED on main**.

## DONE (in commit e1c8228)
1. **Landing** — `public/intro.html`: public, no auth gate. Mandatory beta consent checkbox (client-side, stashed in `sessionStorage summit_demo_consent`) gates **Try a demo**. Try-a-demo → `POST /api/demo/start` → `/?demo=1&sessionId=<id>` (stub fallback `demo-stub` if endpoint absent). Plus **Log in** / **Sign up** links. Tagline "The climb is the reason".
2. **Login** — `public/onboarding/signin.html`: **password-first** + "magic link instead" toggle (doubles as password recovery → no reset page needed). Routes by `localStorage summit_role`.
3. **Signup (NEW)** — `public/onboarding/signup.html`: email+password + **role tiles** (student/instructor) + consent (auto-confirmed if carried from landing, else required). `?from=demo` reframes the header. On success writes `/api/me/consent` (research+memory true), sets `localStorage summit_role`, routes to the role's dashboard. Handles Supabase email-confirm ON/OFF.
4. **Student dashboard** — `public/onboarding/dashboard.html`: **launchpad** = mountain hero + **Begin** funnel (`Project / Standalone / Course / Probe`). **Continue where you left off** = dark-navy card (most recent non-closed session). **Recent sessions** = ChatGPT/Claude-style **left sidebar**, **home-view-only**, **independently scrollable** (app-shell: fixed header, sidebar + main scroll separately), rename/delete on hover. **My projects / My courses** = full-page in-page views (client-side switch, `#projects`/`#courses` hash). **Nav** = pill buttons (coral hover) `My projects · My courses · Join a probe · <email> · Settings`. **Sign-out removed** (now in Settings).
5. **Settings** — `public/settings.html`: **Set/Change password** (`auth.updateUser` — works for magic-link accounts), **Switch view** student↔instructor (pills → matching dashboard), **Sign out** lives here.
6. **Chat demo wiring** — `public/index.html`: `/?demo=1` skips the head auth gate, uses the URL sessionId directly (no `loadSession`), hides the auth-only header buttons, and on session end shows a **"Create your account" → `/signup?from=demo`** CTA. Also: logged-out `/` now → `/intro.html` (landing), not signin.

## REMAINING (NOT built yet)
1. **Professor dashboard** — restyle `public/professor.html` to match the student dashboard. Central **Create → New course / New probe**. Nav = `My courses · Settings` (sign-out in Settings). Carry the **nav-pill + navy/coral palette** treatment from the student dashboard.
2. **Spinner** — replace `public/onboarding/account-success.html` with a spinner that auto-detects the Supabase session and routes (per flow §"Page inventory"). Magic-link still lands there today.
3. Then: **Taylor commits + pushes** (runs the deploy gate) → **manual E2E + mobile smoke**.

## OPEN FOLLOW-UPS / COORDINATION (don't silently re-decide)
- **Supabase "Confirm email" must be OFF** for an instant demo→signup (project config — Taylor's call).
- **Backend:** `/api/session/score` must accept the **unauth demo guest** or the end-of-demo score 401s. Verify with the demo/backend owner. (`/api/chat` already works for the guest demo session — verified live.)
- **Server-side role persistence** (`profiles.role` + endpoint) — role is `localStorage` for now. Deferred; **do NOT edit `server.js` while other agents hold it**.
- **Consent/intake copy pass with Scott** — beta wording is placeholder-ish. Overlaps Scott pedagogy-queue **#2/#4** (expectations copy: "pick a very specific topic", what analogies are for).
- **Visual design system** (tokens: color/type/spacing) + **canonical primary color** (navy `#3d3570`/`#1a1a3e` vs coral `#e85d4a` — currently inconsistent) — **deferred to after flow/layout** per Taylor.

## DECISIONS LOCKED (so resume doesn't relitigate)
- Optimize **both** (presentability + engagement) but **flow/layout first**, tokens later. Taylor **directs**, Claude advises. Move ASAP.
- **Demo = public / no-account guest**, reachable before login.
- **Consent mandatory** (beta stub) — on landing (client-side) + written at signup. Full gating returns later.
- **Auth = password default + magic-link option.** Role client-side, switchable in Settings.
- **Recent sessions = sidebar (ChatGPT/Claude), home-only, independent scroll.**
- **Begin funnel** consolidates the four scattered start points.

## Verification method used
Inline JS verified per `feedback_verify_inline_html_js`: extract non-`src` `<script>` blocks → `node --check` each (block that catches a `<script>` mention inside an HTML comment is a known regex artifact, ignore).

## Todo tracking (Supabase)
Shared todos live in a **separate Supabase project `shared-todos`** (`nxolktahsuodbeyzkjbq`), table `shared_todos`. **Demo-mode todo #11 closed** (done). **Taylor has no open todos there** — the rest are Scott's Fluency Mode items (#7/#17/#18/#19).
