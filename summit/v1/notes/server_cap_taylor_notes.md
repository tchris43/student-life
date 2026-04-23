# Server cap — Taylor's notes

## What this is

The server-side enforcement that rejects chat payloads bigger than Anthropic can handle. Lives in `server.js` in three pieces: the CAP CONFIGURATION block, the char cap check inside `/api/chat`, and the contract on `done` SSE events.

## CAP CONFIGURATION block

Top of server.js (after CORS, before RATE LIMITING). Five constants:

- `CHARS_PER_TOKEN_CONSERVATIVE = 3` — the worst-case ratio of chars-per-token. Plain English is ~4, but token-dense content (emoji, code, non-English, LaTeX) can go down to 3. Using 3 means our cap is safe even for dense content.
- `ANTHROPIC_TOKEN_LIMIT = 200000` — Claude Sonnet/Opus context window.
- `MAX_RESPONSE_TOKENS = 4096` — matches `max_tokens` in the `callModel` function. MUST stay in sync.
- `MAX_RESPONSE_CHARS = 12288` — just `MAX_RESPONSE_TOKENS × CHARS_PER_TOKEN_CONSERVATIVE`. The worst-case size of Claude's reply.
- `SERVER_CAP_CHARS = 500000` — hardcoded. Derivation: 200k tokens − 33k safety margin = 167k "safe input" tokens × 3 chars/token ≈ 500k chars. The 33k margin absorbs content denser than our 3:1 estimate.

## Char cap check

Inside `/api/chat`, AFTER the system prompt is loaded and uploaded file content is appended. Computes `totalInputChars = messagesChars + systemPrompt.length`. Rejects with a 400 if `totalInputChars + MAX_RESPONSE_CHARS > SERVER_CAP_CHARS`.

Error message keeps the words "too long" because the client UI detects that to decide whether to show the manual "Continue in a new session" button.

This replaces the old `messages.length > 100` cap that was Scott's bug. The new cap is measured in chars — same unit across client and server — so the two can agree.

## Done-event contract

When /api/chat finishes streaming, the server sends one last SSE event with `type: "done"` that includes:
- `fullResponse` — Claude's complete reply text (for display in UI)
- `total_chars_used` — how much of the cap is used including the response (informational/telemetry)
- `server_side_context_chars` — the size of the system prompt + uploaded files in chars. THIS IS LOAD-BEARING — the client uses it in the predictive formula to budget for stuff the client can't see directly.

If the server ever stops sending `server_side_context_chars`, the client's shouldAutoContinue uses stale 0 values for uploads → could miss auto-continue triggers → user sees the cap error. Don't break this contract without updating the client too.

## Things I should know when debugging this

- If the server is rejecting short conversations with the cap error: the `systemPrompt.length` is probably bigger than expected. Check what's being loaded (main prompt + uploaded files). Use `tests/live_verify.sh` to recalibrate if the cap needs lowering.
- If Anthropic is returning token-limit errors despite our cap: the char-to-token ratio assumption is off for this content shape. Run `tests/live_verify.sh` with ALLOW_LIVE_TESTS=1 to check, then lower SERVER_CAP_CHARS.
- If the mock mode is producing weird values for `total_chars_used`: the mock block uses the same `totalInputChars` as the real path, so a mismatch usually means the computation above it is wrong.
- If Test B is failing because the 800k payload isn't rejected: the char cap check isn't running, or `express.json({ limit: '2mb' })` got reverted and the payload is being rejected earlier.

## What I learned that wasn't obvious

- Express's default body-parser limit is 100kb — much smaller than our cap. Raised to 2mb so legit long conversations go through.
- Char-to-token ratios vary a LOT by content. Plain English ≈ 4, but code/emoji/math notation can drop to 3 or even 2. The conservative 3:1 estimate makes the cap safe across content types.
- The server reports its own context size (`server_side_context_chars`) back to the client. The client doesn't know the system prompt directly — that's server-owned — so the server telling the client after each response keeps the client's predictive formula calibrated.
- Test K (live_verify.sh) is how we actually verify the char cap is safe against real Anthropic. Costs money, runs rarely, but it's the only way to empirically prove the formula holds.
