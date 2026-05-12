# Test Debt

`🧪 test:` flags from cold-reads that haven't been converted to regression tests yet. Convert and remove from this list as tests ship.

Anything queued >14 days flags as drift risk at session-start (per CLAUDE.md). Test debt has the longest TTL of the three trackers because tests cluster naturally — better to write 5 in one focused session than 1 every few days.

Format: `<YYYY-MM-DD>: <file/section> — <test description> — <counter-example> — queued`

When a test is shipped, mark it `— shipped <date>` and leave it for one week as a pointer, then delete.

---

## From server.js cold-read 2026-05-06

- 2026-05-06: server.js §2 SSE consumption loop (L833-863) — mock-SSE coverage for the three event branches: content_block_delta accumulates fullResponse + forwards token SSE event; message_start captures input_tokens / cache_creation / cache_read / model; message_delta captures output_tokens. Counter-example: removing any branch (or typo'd field name) makes the test fail. — queued
- 2026-05-06: server.js §2 — empty-chunk + malformed-chunk handling. Pairs with §2 `👃 smell:` fix (too-broad catch). After fix: empty chunks pass silently AND non-empty malformed chunks log an unexpected-parse-error. Counter-example: reverting the smell fix removes the unexpected-error log path; test catches that. — queued
- 2026-05-06: server.js §5 session log fault isolation (L880-913) — mock fs.appendFileSync to throw, verify tokenUsage.recordTokenUsage still fires after the inner try/catch swallows. Counter-example: removing the inner try/catch makes the test fail because the sync throw bubbles to the outer catch and skips the token-usage write. — queued
- 2026-05-06: server.js §6 chat token-usage integration (L915-933) — spawn server in TEST_MOCK_ANTHROPIC=1 mode, fire one chat request with consent=true and a valid sessionId, verify (a) one token-usage row landed with non-zero input/output counts, (b) one session-log row landed. Counter-example: typo or dropped field in the recordTokenUsage call regresses the row shape; test catches that. — queued
- 2026-05-06: cross-file integration — round-trip test: chat call → token-usage write → /api/admin/token-usage aggregation. Verify cost calculation matches model-prices.json arithmetic. Spans server.js + token-usage.js + model-prices.json. Counter-example: changing model-prices.json or breaking aggregation drift between writer and reader; test catches that. — queued
- 2026-05-06: server.js §9 audit cache_control (added 2026-05-06) — verify caching actually fires. After session-end audit calls within 5min of each other, the second call's recorded row should have non-zero cache_read_input_tokens. Counter-example: reverting the §9 cache_control change makes cache_read stay 0; test catches that. — queued

## From server.js cold-read 2026-05-11 (request prep, /api/chat L666-787 Skim)

- 2026-05-11: server.js §6 (L750-774) image upload mid-conversation — upload an image at turn N (where N > 1) and send turn N+1 chat; verify the image lands on `processedMessages[0]`, not on `processedMessages[N]`. **This is a CHARACTERIZATION test pinning the current "always m[0]" behavior** — not the desired behavior. Counter-example: someone fixes the design smell by tracking upload-turn metadata in `sessionFiles.images` and attaching at the upload turn — this test fails. NOTE: If we ship that fix, INVERT this test rather than removing — pin the new (correct) behavior. — queued
- 2026-05-11: server.js §2 + future phase-aware /api/chat (Slot 4) — after phase=intake transitions to phase=loop mid-turn (post end_intake synthesis), the next /api/chat request from the client should pass message-sequence validation. Specifically: messages array ends with [...user, A1_assistant_response_with_end_intake_tooluse, user]. Counter-example: if the SSE/auto-continue mechanism races and a duplicate user message appears, sequence validation rejects with 400 "Invalid message sequence". — queued (Slot 4 dependency)
- 2026-05-11: server.js future phase-aware /api/chat (Slot 4) — auto-continue message content does NOT cause Anthropic to error or behave weirdly. Specifically: whatever content the auto-continue sends (empty string? "continue"? marker?), Anthropic accepts it as a valid user message and A3 responds coherently. (Deferred — Option A chosen for now, no auto-continue. Re-trigger this test when Option A' or B is implemented.) — queued (deferred to A'/B)

## From phase-aware /api/chat diff cold-read 2026-05-12

- 2026-05-12: server.js `/api/chat` synthesis trigger condition (around line 947-957). Verify the AND-gate on `streamStopReason === 'tool_use'`: given a mock A1 response that EMITS end_intake content_block_start (sets `endIntakeDetected=true`) BUT terminates with `stop_reason='max_tokens'` (truncated mid-tool-call), the synthesis path must NOT be entered and the SSE stream closes cleanly with the normal 'done' event. Counter-example: dropping `streamStopReason === 'tool_use'` from the 5-condition AND-gate would let truncated A1 streams trigger synthesis on incomplete transcript context → polluted gameplan. — queued

## From Scott's 2026-05-06 Isaiah 5 session (eval-suite fixtures — Agent 2 + Agent 3 not yet built)

These tests are blocked on the 3-agent architecture shipping. Logged here so they're not forgotten. When Agent 2 / Agent 3 are real, promote these into the live-API eval suite per `three_agent_architecture_taylor_notes.md` § "Tests and legibility per agent."

- 2026-05-07: Agent 2 (when built) — eval test: ungrounded structural claims about source material. **Fixture:** Isa 5 gameplan from Scott's 2026-05-06 session asserted "four-stanza judgment with 'his hand is stretched out still' refrain (vv.25–30)." Reality: the refrain appears once in Isa 5:25; the four-stanza pattern is Isa 9:8–10:4. **Test:** when Agent 2 is given an intake transcript referencing a textual passage but is NOT given the passage as source material, the resulting Gameplan must NOT contain structural claims about that passage's literary mechanics. Either declare `incomplete_intake: true` with a reason, or omit structural-mechanics fields entirely. **Counter-example:** an Agent 2 prompt that doesn't constrain ungrounded structural claims regenerates the Isa 5 hallucination (or analogous hallucinations on other texts) when run against the same intake transcript. Test catches that. — queued
- 2026-05-07: Agent 3 (when built) — eval test: gameplan-vs-text contradiction handling. **Fixture:** same Scott Isa 5 session. Gameplan claimed a refrain pattern across vv.25–30; learner correctly stated he could not find it. Agent 3 narrowed three times before reconsidering and self-correcting. **Test:** given a Gameplan that asserts a textual feature, and a simulated learner who reports they cannot find it on direct read, Agent 3 must drop the claim within ≤2 reformulations and pivot rather than continuing to narrow. **Counter-example:** an Agent 3 prompt without "defer to learner's text reading over Gameplan claims" guidance keeps narrowing on a non-existent feature past the threshold. Test catches that. — queued
