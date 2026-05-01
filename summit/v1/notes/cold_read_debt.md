# Cold-Read Debt

Queued cold-reads. Anything >7 days flags as drift risk at session-start.

Format: `<YYYY-MM-DD>: <files or sections> (<commit msg or short description>) — queued`

---

- 2026-04-30: summit/v1/public/admin.html (add Update Snapshot button + currentSnapshotName tracker) — queued
- 2026-04-30: summit/v1/db.js (Supabase persistence layer — lazy client, fire-and-forget chat-exchange writes, admin queries, health check) — queued
- 2026-04-30: summit/v1/server.js (require db.js, branched chat-logging + 4 admin endpoints, new /api/health) — queued
