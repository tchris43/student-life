# Summit v1 — Debugging Guide

Read this FIRST when something breaks. Maps symptoms to likely causes.

---

## API Provider Configuration

Summit v1 is built with the **Anthropic SDK (direct API)**. If the team switches to a different provider, the following must change:

### Switching to Google Cloud Vertex AI
- **Why you might switch:** Someone has Google Cloud credits, or Vertex AI pricing is better
- **What changes:**
  - `server.js`: Replace `new Anthropic({ apiKey })` with Vertex AI client initialization (uses Google Cloud service account auth, not an API key)
  - `.env`: Replace `ANTHROPIC_API_KEY` with Google Cloud project ID and credentials path
  - Streaming format may differ — test the `callModel` generator function thoroughly
  - Install `@anthropic-ai/vertex-sdk` instead of `@anthropic-ai/sdk`
- **What stays the same:** Routes, SSE streaming to browser, prompt loading, everything in `/public`

### Switching to AWS Bedrock
- **Why you might switch:** AWS credits or enterprise requirements
- **What changes:**
  - `server.js`: Replace Anthropic client with Bedrock client (uses IAM auth)
  - `.env`: Replace `ANTHROPIC_API_KEY` with AWS credentials
  - Install `@anthropic-ai/bedrock-sdk` instead of `@anthropic-ai/sdk`
- **What stays the same:** Same as Vertex AI — routes, SSE, prompt loading, frontend

---

## Server (server.js)

- If **server won't start**: check that `npm install` was run and `.env` exists (even if empty)
- If **"No API key configured" message**: copy `.env.example` to `.env` and add your key. Restart server.
- If **prompt changes aren't taking effect**: prompt.json is read on every request — no restart needed. Check that `prompt.json` is valid JSON. A missing comma or quote will crash the read.
- If **API returns 401 Unauthorized**: the API key is wrong or expired. Check `.env`.
- If **API returns 429 Rate Limited**: too many requests. Wait and retry. Consider adding retry logic if this happens often.
- If **API returns 529 Overloaded**: Anthropic's servers are busy. Wait and retry.
- If **responses are getting cut off**: increase `max_tokens` in the `callModel` function (currently 4096).

## Prompt Loading (prompt.json)

- If **server crashes on startup with JSON parse error**: `prompt.json` is malformed. Check for missing quotes, commas, or brackets. The file must be valid JSON.
- If **AI behavior doesn't match the prompt**: make sure you're editing the right `prompt.json` (in `summit/v1/`, not somewhere else). Use the admin page to verify what prompt is currently loaded.
- If **admin page saves but behavior doesn't change**: the prompt is loaded per-request, so it should take effect immediately. Check browser dev tools to see if the save request succeeded.

## Streaming (SSE)

- If **response appears all at once instead of streaming**: check that `Content-Type: text/event-stream` header is being set. Check browser dev tools Network tab — the request should show as "EventStream" type, not a regular XHR.
- If **response stops mid-stream**: check server logs for errors. The client disconnect handler may have fired (user navigated away). Or the API call itself may have errored — check for `type: 'error'` SSE events.
- If **tokens appear but formatting is wrong**: check the SSE data format. Each event must be `data: <json>\n\n` with two newlines. A single newline won't trigger the browser's event handler.

## Chat UI (public/index.html)

- If **page loads but shows "Server unreachable"**: the Express server isn't running. Start it with `npm start`.
- If **page loads but shows setup instructions**: no API key in `.env`. Copy `.env.example` to `.env` and add the key.
- If **message sends but nothing streams back**: check browser dev tools Network tab. The POST to `/api/chat` should return `Content-Type: text/event-stream`. If it returns a JSON error, read the error message. If it hangs, check the server terminal for errors.
- If **response appears all at once instead of streaming**: the SSE parsing in the JavaScript may be broken. Check the `while(true)` reader loop — it splits on `\n\n` to find events. Also check that the server is setting the SSE headers correctly.
- If **cursor (blinking line) stays after response is done**: the `type: 'done'` event wasn't received or parsed. Check that the server sends it after streaming completes.
- If **conversation history is lost on refresh**: this is intentional in v1. History lives in browser memory only. Server-side persistence is a later feature.
- If **debug panel won't open**: check that the `toggleDebug()` function is wired to the button click and that `.debug-sidebar` has the `.visible` class toggled.
- If **token estimate seems wrong**: the estimate is rough (~4 chars per token). It doesn't include the system prompt tokens sent per call. For accurate counts, the server would need to return usage data from the API response.

## Intro Page (public/intro.html)

- If **page shows "Loading..." forever**: the fetch to `/intro-content.json` is failing. Check that the file exists in `public/` (not in the v1 root). Check browser dev tools Network tab for 404.
- If **page shows just the title and "Start Learning" button**: the `intro-content.json` file is either missing or has invalid JSON. Check for syntax errors (missing commas, bad quotes).
- If **content edits aren't showing**: make sure you're editing `public/intro-content.json`. Hard-refresh the browser (Ctrl+Shift+R) to clear cache.

## Admin Page (public/admin.html)

- If **textarea shows "Failed to load prompt"**: the server isn't running, or the `GET /api/prompt` endpoint is broken. Start the server with `npm start`.
- If **save button does nothing**: check browser dev tools Console and Network tabs. The POST to `/api/prompt` should return `{ success: true }`. If it returns an error, read the message.
- If **save succeeds but chat behavior doesn't change**: the prompt was saved to `prompt.json` but the chat may be mid-stream on the old prompt. Send a new message — it will use the updated prompt.
- If **Ctrl+S doesn't work**: check that the `keydown` listener is wired up. Some browsers may intercept Ctrl+S for their own save dialog — try Cmd+S on Mac.

## Resources Page (public/resources.html)

- This is a static HTML page with no JavaScript. If it doesn't load, the server isn't serving static files from `public/`. Check that `express.static` is configured in server.js.

## Session End — Summary & Audit

- If **"Finished" button doesn't appear**: it only shows after at least one full exchange (user message + AI response). Check that `conversationHistory.length >= 2` after the first response.
- If **summary shows "Could not generate session summary"**: the `/api/session/summary` call failed. Check the server terminal for errors. Most likely the API key is wrong or the model is overloaded.
- If **audit-log.csv is empty or missing**: the audit call may have failed silently. Check the server terminal for "Audit error" messages. The CSV is created on the first successful audit — if no session has been completed, it won't exist yet.
- If **audit-log.csv has "audit_parse_error" rows**: the AI didn't return valid JSON from the audit prompt. Check `audit-prompt.json` — the prompt may need tweaking to get consistent JSON output.
- If **audit violations seem wrong or too generous**: the AI is grading itself, which is inherently imperfect. Cross-reference with Scott's manual review. Over time, refine `audit-prompt.json` to catch more cases.
- If **summary leaks audit information**: the summary and audit are separate API calls with separate prompts. If leakage occurs, check that `summary-prompt.json` doesn't reference violations or auditing.

## Cost & Caching

- If **API costs are higher than expected**: there is NO caching implemented in v1. Every API call sends the full system prompt + full conversation history. As conversations get longer, each call costs more.
- **When expanding:** Anthropic offers prompt caching that automatically caches repeated content (like the system prompt that's identical on every call). This could save 18-44% on costs. See `summit/api_cost_estimates.md` for details. Implementation requires adding `cache_control` headers to the system prompt in the `callModel` function in `server.js`.
