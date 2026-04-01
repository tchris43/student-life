# index.html (Chat UI) — Taylor's Notes

## What it does
The main chat interface. Users type messages, the AI responds with streaming text. Everything happens in one HTML file — structure, styles, and behavior.

## How a message flows (in the browser)
1. User types and hits Enter (Shift+Enter does nothing)
2. Message gets added to the `conversationHistory` array
3. User message bubble appears on the right side
4. Debug panel updates (message count, token estimate, messages array)
5. Input gets disabled while streaming
6. An empty assistant bubble is created with a blinking cursor
7. Browser sends POST to `/api/chat` with the full `conversationHistory` array
8. Browser reads the SSE stream — each token gets appended to the assistant bubble
9. When `type: 'done'` event arrives, the cursor is removed
10. Assistant's full response gets added to `conversationHistory`
11. Debug panel updates with response time and full response
12. Input is re-enabled

## Key things to remember
- `conversationHistory` is a JavaScript array in memory — refresh the page and it's gone
- Every message sends the FULL history to the server, not just the new message
- The SSE stream is parsed by splitting on `\n\n` — each event starts with `data: `
- Token estimate is rough (~4 chars per token) — good enough for debugging, not for billing
- Debug panel is toggled with the Debug button — hidden by default
- The blinking gold cursor shows the AI is still "typing"

## Things to tweak later
- Debug panel should only be accessible to admin (not friends/users)
- Token estimate could be replaced with real usage data from the API response
- May want to add markdown rendering for AI responses (bold, lists, code blocks)
- May want Shift+Enter to allow newlines for longer messages
