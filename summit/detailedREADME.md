# Summit v1 — Architecture & Decisions

This document explains how Summit works and why we made the decisions we did. Updated as the product evolves.

---

## Overview

Summit is a Socratic AI learning tool. It never gives answers — it pushes learners to generate understanding through struggle. The v1 product is a chat interface backed by the Claude API with a carefully crafted system prompt.

## Why We're Building This (Instead of Staying on Claude Projects)

Scott built a working prototype as a Claude Project (Anthropic's built-in project feature). It works, but has two problems:

1. **Context drift** — as conversations get long, the AI stops following Summit's behavioral rules (gives answers, summarizes, breaks character). This happens because the system instructions get pushed back in the context window and the model attends more to recent exchanges.
2. **Anthropic's system prompt competes** — the Claude Project layers Anthropic's own default behavior under Summit's instructions, diluting compliance.

**Our fix:** Build our own app that calls the Claude API directly. This means the full Summit system prompt is re-injected in the `system` field on every single API call. It never gets pushed back, never gets compressed, never competes with Anthropic's defaults.

## How a Message Flows

1. User types a message in the browser
2. Browser sends the message to our Express server (hosted on Railway or Render)
3. Server reads the latest system prompt from `prompt.json`
4. Server builds the full API request: system prompt + full conversation history + new message
5. Server sends the request to Claude's API (Opus model)
6. Claude streams the response back to our server token-by-token
7. Server streams each token to the browser via Server-Sent Events (SSE)
8. Browser displays each token as it arrives (real-time typing effect)

## Key Architecture Decisions

### Server exists to protect the API key
The browser cannot call Claude's API directly because that would expose the API key in frontend code. Anyone could scrape it and run up the bill. The server acts as a secure middleman — the API key lives on the server only.

**Why not a browser extension?** We considered it (upShift uses this approach with Gemini). But with Opus pricing, the risk of key exposure is too high. An extension stores the key in the browser where it can be found.

### Conversation history lives in browser memory (v1)
The full message history is stored in the browser's JavaScript memory. If the user refreshes the page, the conversation is lost. This is acceptable for the friends test — they don't expect persistence, and it keeps the architecture simple. Server-side persistence comes later.

### System prompt is loaded from a file on every request
The system prompt lives in `prompt.json`. The server reads it fresh on every API call. This means Scott can edit the prompt (via an admin page) and the next message from any user immediately uses the updated prompt — no server restart needed.

### Model: Opus first, optimize cost later
We're starting with Claude Opus (the most capable model) to validate that the product works. If the learning experience is good on Opus, we'll test whether cheaper models (Haiku, Gemini Flash) can replicate it. Starting cheap and discovering the product doesn't work leaves you unsure whether the idea is bad or the model is bad.

### Hosting: Railway or Render
We need the server running 24/7 so friends can use it anytime. Localhost (Taylor's laptop) won't work — it goes down when the laptop sleeps. Railway and Render are simple Node.js hosting platforms: push code, get a URL, server runs continuously. Free/cheap tiers are sufficient for 5 test users. Hosting cost is negligible compared to API costs.

## Cost Model

See `summit/api_cost_estimates.md` for detailed pricing. Summary:
- Opus: ~$1-5 per 30-minute session
- For 5 friends testing over a few weeks: estimated $15-75 total
- This is a validation cost, not an ongoing operating cost

## What's NOT in v1

- Auth / user accounts
- Session persistence across page refreshes
- Understanding scores stored in a database
- Principal (teacher) dashboard
- Source material upload / Canvas integration
- A/B testing between models
- Watchdog agent for drift detection (testing whether system prompt re-injection alone solves drift first)
