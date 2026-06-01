# Onboarding walkthrough — flagged follow-ups

Captured 2026-05-28 during the intro-walkthrough build (Driver.js coach-mark tours + consolidation onto intro.html). These are deliberately NOT done in the walkthrough pass because they touch privacy/correctness boundaries or need Scott. The walkthrough copy *describes* intended behavior; these items make it real.

## 1. Memory-consent → Projects enforcement gate  (privacy/correctness)
The new "Remember me across sessions" toggle (`summit_consent_memory`) is **presentational only** — nothing reads it server-side. Intended behavior:
- memory ON  → `learner_memories` persist (global background + per-session); returning project sessions use lighter intake; Projects work.
- memory OFF → no cross-session memory; **Projects should be hidden/disabled** (standalone-only), or they become hollow shells (a curriculum that can't remember you).
Work: read the flag server-side, gate memory writes, and hide/disable project creation on the dashboard when off. **Intersects Scott's A4 memory architecture (2026-05-26) — don't build the gate until that schema lands** (per CLAUDE.md "don't build memory code that depends on it yet").

## 2. Wire the intro consents to the backend  (privacy)
- **Research** (`summit_consent`): already flows — index.html reads it and sends `consent` per `/api/chat` message; rows are tagged. OK today.
- **Memory** (`summit_consent_memory`): brand-new, read by nothing. Needs a server-side home once #1 is designed.
- Both are written client-side in `intro.html` `persistConsent()`. `summit_consent` is load-bearing for the index.html redirect gate (must be non-null or the user loops).

### 2a. Move the consent gate to AFTER sign-in + persist server-side  (Taylor 2026-05-29, refining #2)
**Symptom Taylor observed during Slice 4:** a returning user who clears site data and then tries to start a session gets bounced back to /intro.html and re-sees the consent UI + welcome tour, because `summit_consent` is null in localStorage and the [index.html:63-64](summit/v1/public/index.html#L63) redirect fires. Same happens across browsers (signing in on a 2nd device re-triggers consent). Consent is treated as per-browser state, not per-account state.

**Intent:** consent prompt should fire **once per user account, after first sign-in**, never again — even after a site-data clear, a new browser, or a new device.

**Required changes:**
1. **Schema:** add `consent_seen_at`, `consent_research`, `consent_memory` columns to `public.profiles` (or a new `user_consents` table). `consent_seen_at` is the one-time gate; the two booleans persist the choices.
2. **Server endpoint:** `POST /api/me/consent` writes the three fields for `req.user_id`; `GET /api/me/consent` reads them.
3. **intro.html:** on Save, POST to `/api/me/consent` instead of (or in addition to) writing localStorage.
4. **index.html redirect logic** (L56-65): drop the localStorage gate. After auth, check `consent_seen_at` server-side; redirect to /intro.html only if null.
5. **dashboard.html / paywall flow:** same — consent check happens once post-sign-in.
6. **Backfill:** anyone who has already passed the localStorage gate can have `consent_seen_at` backfilled lazily on first authed page-load (read localStorage values into the server once, then trust server).

**Interaction with the Slice 4 tour-gating fix:** the dashboard tour itself + the new-project mini-tour are both now gated on "no DB activity" (Slice 4). But the intro.html *welcome* tour fires on every visit to /intro.html — so the only way a returning user stops seeing it is to stop being bounced to /intro.html. That bounce is what 2a fixes.

**Estimated effort:** small schema (~10 min), endpoint pair (~30 min), client wiring (~30 min), test pass (~30 min). ~1.5–2 hr total. **No Scott dependency** — pure infra, not pedagogy. Intersects with #1: when both land, the `summit_consent_memory` localStorage flag becomes a write-through cache of the server state, not source of truth.

## 3. Make research-consent scope explicit AND enforced  (privacy / BYU-FERPA posture)
- Copy now states research consent covers **session transcripts/content**, and that anonymous usage stats are always collected to run the service. Token-usage/operational data is NOT gated by consent (confirmed 2026-05-28).
- Enforcement is still query-time discipline (`WHERE consent = true`) per the 2026-05-23 consent-decoupling — there is no write-gate. Tightening this is the [[scott-research-data-view-plus-restricted-token]] work (CREATE VIEW consenting_sessions + restricted key).

## 4. Consent default = opt-in (both unchecked)  (decision — confirm with Scott)
Changed from the old intro.html behavior (research pre-checked / default-ON, opt-out) to **both unchecked (opt-in)**. More honest / no dark-pattern, but lowers research-data capture rate vs before. Flagged for Scott — easy to flip the default if he wants opt-out for the validation phase.

## 5. Depth calibration placement  (Scott-gated — feedback_registry.md 2026-05-28)
"How deep do you want to go?" — decide prompt-side (agent asks) vs UX-side (user picks at onboarding). Walkthrough leaves a neutral placeholder; no depth control built until Scott calls it.

## 6. Minor: tester-name field dropped
The old intro.html collected `summit_tester_name`. The short redesign drops the visible field; index.html still reads the localStorage key (empty for new users). Re-add a field somewhere if tester attribution is still wanted.

## 7. Stale docs from the consolidation
- `notes/intro_html_taylor_notes.md` — describes the old JSON-fetch architecture; now stale (Taylor to update/retire).
- `notes/onboarding_v1_vs_v2_comparison.md` — compared the now-deleted onboarding/index.html (v1) vs welcome.html/role.html (v2); obsolete after consolidation onto intro.html.
- `notes/tagline_sweep_TODO.md` — references the deleted files; prune those lines.

## 8. Optional follow-ups from the 2026-05-28 build (walkthrough + session rename/delete)
Feature is shipped (commit `054a078`) + tested (gate 120/120). None are blockers:
- **Scott copy review (the load-bearing one):** ALL walkthrough copy is placeholder — intro consent toggles, the 3 Driver tours (intro / dashboard masterclass-vs-lecture / pre-session brief), and the pre-session slides. Marked `COPY: placeholder` in `intro.html` / `onboarding/dashboard.html` / `index.html`. Scott owns the pedagogy framing (2026-05-26 meeting). This is the real remaining piece.
- **project.html session-row rename/delete** — redundant (those sessions also show on the dashboard Recent-sessions list, which has the controls), but add if you want them in-context. Needs `getProject` to return `title` for display.
- **3 Playwright regression tests for the tours** — (a) intro teardown reveals `.consent-desc` (was a real bug, highest value), (b) fires-once gating + replay link, (c) pre-session brief skip-on-resume + project/standalone branch + memory-slide conditional.
- **Verify the 2 sessions-crud test files** (`sessions-crud-api.test.js` + `sessions-crud-db.test.js`) — cold-read deferred 2026-05-28.
- **Mobile tap-target bump** — dashboard session Rename/Delete buttons are 29px tall (ideal 44px); low-risk since both open a modal rather than executing on tap. Bump in the `@media (max-width:600px)` block if wanted.
