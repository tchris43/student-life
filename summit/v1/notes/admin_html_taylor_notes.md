# admin.html (Admin Page) — Taylor's Notes

## What it does
Lets Scott edit the system prompt in a browser textarea and save it. Changes take effect immediately on the next chat message — no server restart needed.

## How it works
- On load, fetches the current prompt from `GET /api/prompt`
- On save, sends the new prompt to `POST /api/prompt`, which overwrites `prompt.json`
- The chat endpoint reads `prompt.json` fresh on every request, so the new prompt is used immediately
- Ctrl+S / Cmd+S works as a keyboard shortcut for saving

## Why changes are instant
The server reads `prompt.json` on every API call (not cached in memory). So when the admin page overwrites the file, the very next chat message uses the new version. No restart needed.

## Things to remember
- No auth — anyone with the URL can edit the prompt. Don't share the admin URL with friends during testing.
- Shows character count and rough token estimate so Scott can gauge prompt size
- Empty prompts are rejected (client-side check)
