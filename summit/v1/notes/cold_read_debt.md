# Cold-Read Debt

Queued cold-reads. Anything >7 days flags as drift risk at session-start.

Format: `<YYYY-MM-DD>: <files or sections> (<commit msg or short description>) — [IP-class] — queued`

**IP-class annotation (added 2026-05-05):**
- `[plumbing]` — design ownership = valid IP claim; cold-read still required for the "debug at 11pm" standard but authorship is intact.
- `[IP-adjacent]` — touches pedagogy/scoring/prompt logic; cold-read alone may not suffice for honest authorship — verify during read whether Drive-tier rewriting is needed.

**Salvage assessment 2026-05-05:** all current debt is `[plumbing]`. **No Drive-violations.** Nothing IP-defining got built without Taylor in the design loop. Reads still need to happen for debug-fluency, but the BYU pitch authorship claim is intact for everything currently queued.

---

- 2026-04-29: summit/v1/server.js (full-file cold-read started 2026-04-29 — sections after the chat endpoint not yet covered). **PARTIAL CLOSURE 2026-05-06**: token-usage call sites at the three session-end endpoints (summary L1413-1431 Audit ✅, continue-summary L1486-1501 Recap ✅, audit L1581-1597 Recap ✅) closed. **Still queued**: file-upload endpoints (442-570), full bodies of summary/continue-summary/audit endpoints (validation + prompt load + Anthropic call), admin password gate (890-915), /api/prompt admin routes (917-1052), /api/admin/sessions routes (1054-1245), /api/admin/token-usage (1247-1286), server start + exports (1531-1562 area). — `[plumbing — confirm during read whether session-end endpoint bodies encode pedagogy logic; audit endpoint specifically becomes scoring engine v2's seed → escalate to IP-adjacent at that rewrite]` — queued
- 2026-05-05: summit/v1/server.js sections B + C only (chat-endpoint SSE consumption loop + post-stream housekeeping). **CLOSED 2026-05-06** (Recap mode for fresh DB-branch + token-usage diffs). Sections covered: stream open + state init (§1, L807-832), SSE consumption loop (§2, L833-863), done event (§4, L866-878), session log dispatch (§5, L880-913), real-chat token-usage write (§6, L915-933). **Still open**: §3 mock-mode short-circuit (L776-805) — useful prep when designing Agent 2's deploy-gate mock — and the chat error handler (~L935-955). Re-trigger when building Agent 2's synthesis endpoint mock. — `[plumbing]` — partially closed
- 2026-04-30: summit/v1/public/admin.html (add Update Snapshot button + currentSnapshotName tracker) — `[plumbing]` — queued
- 2026-04-30: summit/v1/db.js (Supabase persistence layer — lazy client, fire-and-forget chat-exchange writes, admin queries, health check) — `[plumbing — schema design was Taylor-owned; wiring is Claude-written]` — queued
- 2026-04-30: summit/v1/server.js (require db.js, branched chat-logging + 4 admin endpoints, new /api/health) — `[plumbing]` — queued
- 2026-05-05: summit/v1/token-usage.js + server.js (SSE token capture in /api/chat via message_start/message_delta + recordTokenUsage calls at all 4 Anthropic call sites) + db.js (recordTokenUsage/listTokenUsage methods) + model-prices.json + tests/unit/token-usage.test.js + public/index.html (sessionId plumbed to non-chat fetches) (background agent: token counting + cost estimation, Watch-tier per agent's reclassification) — `[plumbing — observability, not pedagogy]` — queued
- 2026-05-05: summit/v1/tests/run-unit.js (new) + tests/run-gate.js + tests/server-tier.js + package.json (deploy gate fixes for Node 24 + Windows: explicit test-file enumeration + process.exitCode pattern) (Review-tier plumbing) — `[plumbing]` — queued
