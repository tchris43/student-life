# server.js — Taylor's Notes

## What it does
The server sits between the browser and Claude's API. It exists so the API key stays on the server and never goes to the browser (where someone could steal it and run up our bill).

## How a message flows
1. Browser sends the FULL conversation history (not just the new message) to `/api/chat`
2. Server reads the system prompt from `prompt.json` fresh on every request — so Scott can edit it without restarting
3. Server calls Claude's API with the system prompt + full history
4. Claude streams tokens back one at a time
5. Server forwards each token to the browser via SSE (Server-Sent Events)
6. Browser displays each token as it arrives

## Key endpoints
- `POST /api/chat` — the main one. Receives messages array, streams back the AI response
- `GET /api/setup-status` — checks if the API key is configured. Browser checks this on load
- `GET /api/prompt` — returns the current system prompt (for admin page)
- `POST /api/prompt` — saves a new system prompt (from admin page)

## Why SSE?
A normal HTTP request waits for the full response before returning anything. That means 10-30 seconds of blank screen. SSE keeps the connection open so the server can push tokens as they arrive — the response types out in real-time.

## What I need to remember
- The API key lives in `.env` — never in code, never in the browser
- `callModel()` is the ONE function to change if we switch API providers (Vertex AI, Bedrock, etc.)
- No caching yet — every call sends full history. Will matter at scale but fine for friends test. **When expanding:** look into Anthropic's prompt caching feature — it automatically caches repeated content (like the system prompt) across calls. Could save 18-44% on API costs. See `summit/api_cost_estimates.md`.
- No auth on any endpoint — anyone with the URL can use it. Must add before scaling
- System prompt on EVERY call = the key advantage over Claude Projects (prevents drift)
