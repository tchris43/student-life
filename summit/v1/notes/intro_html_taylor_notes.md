# intro.html (Intro Page) — Taylor's Notes

## What it does
The welcome page that explains what Summit is and why it feels different. Friends should read this before their first session.

## How it works
- On load, fetches `intro-content.json` from the public folder
- Renders the headline, sections, and call-to-action dynamically from the JSON
- If the JSON is broken or missing, it shows a minimal fallback (just the title and a "Start Learning" button) — the page doesn't break

## Key pattern: graceful degradation
Same pattern as the chat UI with a missing API key. If something goes wrong with the data, the page still works — just with less content. This is better than showing an error or a blank page.

## Editing the content
- Edit `public/intro-content.json` — the page picks up changes on refresh
- No server restart needed
- The JSON supports sections with body text or bullet items (see the `items` array)
- If you break the JSON (missing comma, bad quotes), the fallback kicks in — fix the JSON and refresh

## Things to remember
- The file is in `public/` because the browser fetches it directly (unlike `prompt.json` which the server reads)
- Anyone can see the content by visiting `/intro-content.json` — that's fine since it's not sensitive
