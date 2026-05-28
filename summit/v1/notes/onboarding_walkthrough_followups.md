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
