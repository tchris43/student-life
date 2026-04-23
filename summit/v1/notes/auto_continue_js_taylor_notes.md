# auto-continue.js — Taylor's notes

## What this file is

Two pure functions the client uses to manage long-session continuation. Pure = no DOM, no fetch, no side effects. Lives at `public/auto-continue.js` so the browser loads it via `<script>` AND node:test can `require()` it for unit tests. Dual-export at the bottom makes both work.

## shouldAutoContinue — what it does

Decides whether to auto-continue BEFORE sending a message to the server. Takes 5 things:
- `conversationHistory` — the array of messages so far
- `newUserMessage` — the message the user is about to send
- `serverSideContextChars` — how much space the server's system prompt + any uploaded files are taking up (reported back by the server in each `done` event)
- `serverCapChars` — the server's cap (500,000 in production)
- `maxResponseChars` — the worst-case size of Claude's reply (12,288 — comes from max_tokens × 3 chars/token)

It sums all of these up and checks if the total is greater than or equal to the cap. If yes, return `true` (auto-continue should fire). If no, return `false` (proceed with send).

The `>=` is load-bearing. Chars are an estimate of tokens — if we're AT the cap in chars, we might already be OVER in real tokens for some content. Better to refresh one char early than to send a doomed request.

The `|| 0` on each optional parameter is safety — if a caller forgets to pass `maxResponseChars`, we treat it as 0 instead of propagating NaN.

## shouldAutoContinue — why budget max_response in the formula

This was the core insight that fixed Scott's bug. Without this term, a conversation at 89% of cap could send a message, then Claude's reply pushes it to 105% — and the NEXT message gets rejected by the server. "Tipover race."

By including max_response in the PRE-SEND check, we guarantee that even in the worst case (Claude responds with a full 12k chars), the total never exceeds the cap. Auto-continue fires before the send, a new session starts, user keeps going.

## buildContinuationState — what it does

After auto-continue fires and the summary is generated, this function builds the new conversation state.

- If `summaryText` is present: returns 2 messages (a user-role message starting with `[CONTINUATION —` and containing the summary, plus a fake assistant message acknowledging it). The prefix tells Claude not to re-introduce itself. The fake ack is necessary so the alternation user/assistant/user/assistant stays valid — without it, the next real user message would create two consecutive user messages, which the server rejects.
- If `summaryText` is empty or null (summary generation failed): returns empty history + a warning string. The UI displays the warning so the user KNOWS their context was lost. Silent context loss is worse than a noisy warning.

## Things I should know when debugging this

- If shouldAutoContinue returns wrong answers, check which term is miscounting. Most likely culprit: `serverSideContextChars` is stale (server stopped sending it in `done` events, or client stopped capturing it at [index.html:580](summit/v1/public/index.html#L580)).
- If buildContinuationState is producing malformed state, the issue is probably upstream: the `/api/session/continue-summary` endpoint returned something unexpected. Check the summary text before this function is called.
- The CONTINUATION_PREFIX and CONTINUATION_ACK strings are intentional. Don't "clean them up" without understanding why they're there.

## What I learned that wasn't obvious

- Pure functions + dual-export (CommonJS + browser globals) is how you unit-test frontend code without spinning up a browser.
- The same function can be called in both the browser and Node — just keep DOM/fetch out of it.
- `reduce()` is how you sum over an array. `arr.reduce((sum, item) => sum + item.value, 0)` = "for each item, add item.value to the running sum, starting at 0."
