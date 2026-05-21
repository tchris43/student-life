# Tagline Sweep — TODO

**Change:** `Learning Through Struggle` → `No shortcuts to the top`

**Decided:** Taylor 2026-05-16 while specing onboarding v2.

**Status:** NOT swept across the codebase. v2 onboarding files already use the new tagline; legacy surfaces still on old one.

## Files that need update (per grep 2026-05-18)

- `summit/v1/public/intro.html` — header subtitle
- `summit/v1/public/index.html` — header subtitle (main chat page — visible to current testers)
- `summit/v1/public/theme.css` — verify whether tagline is content in CSS or just styling
- `summit/v1/public/intro-content.json` — if tagline lives here as data, swap value
- `summit/v1/public/onboarding/index.html` — v1 scaffold (Friday) — sweep or delete-when-deprecated
- `summit/v1/DEBUGGING.md` — text reference, low priority
- `summit/v1/notes/summit_gameplan_shared.html` — shared doc, may not need update depending on context

## Files already using "No shortcuts to the top"

- `summit/v1/public/onboarding/welcome.html`
- `summit/v1/public/onboarding/dashboard.html`

## How to do the sweep

```bash
# Re-verify scope first (catches any drift since this note)
grep -rn "Learning Through Struggle" summit/v1/

# Then edit each file. Single line change per file.
```

Watch-tier work. ~10 min total.

## Important: don't sweep yet

**Wait until:**
- v2 onboarding flow is tested + approved (so we're not changing branding mid-test)
- Testers currently on /api/chat have either finished sessions or it's a safe window

The change is visible to anyone currently using Summit — sweeping the main `index.html` while testers are mid-session is mildly jarring. Schedule for a quiet moment.

## Origin

Taylor 2026-05-16 conversation while specing the onboarding welcome page — picked "No shortcuts to the top" as the new tagline, more aspirational + plays well with the mountain/summit imagery.
