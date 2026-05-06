# Cold-Read Debt

Queued cold-reads. Anything >7 days flags as drift risk at session-start.

Format: `<YYYY-MM-DD>: <files or sections> (<commit msg or short description>) — queued`

---

- 2026-04-29: summit/v1/server.js (full-file cold-read started 2026-04-29, paused mid-read — existing summit/v1/notes/server_taylor_notes.md is the partial output; sections after the chat endpoint not yet covered) — queued
- 2026-05-05: summit/v1/server.js sections B + C only (chat-endpoint SSE consumption loop ~lines 695-750 + post-stream housekeeping ~lines 750-818) — deferred from today's targeted callModel cold-read because step 2's split-by-structure design avoids modifying these sections. Re-trigger when Agent 2's synthesis endpoint is built (step 3) and needs to mirror the SSE token-capture pattern — at that point reading B becomes Watch-tier prep — queued
- 2026-04-30: summit/v1/public/admin.html (add Update Snapshot button + currentSnapshotName tracker) — queued
- 2026-04-30: summit/v1/db.js (Supabase persistence layer — lazy client, fire-and-forget chat-exchange writes, admin queries, health check) — queued
- 2026-04-30: summit/v1/server.js (require db.js, branched chat-logging + 4 admin endpoints, new /api/health) — queued
- 2026-05-05: summit/v1/token-usage.js + server.js (SSE token capture in /api/chat via message_start/message_delta + recordTokenUsage calls at all 4 Anthropic call sites) + db.js (recordTokenUsage/listTokenUsage methods) + model-prices.json + tests/unit/token-usage.test.js + public/index.html (sessionId plumbed to non-chat fetches) (background agent: token counting + cost estimation, Watch-tier per agent's reclassification) — queued
- 2026-05-05: summit/v1/tests/run-unit.js (new) + tests/run-gate.js + tests/server-tier.js + package.json (deploy gate fixes for Node 24 + Windows: explicit test-file enumeration + process.exitCode pattern) (Review-tier plumbing) — queued
