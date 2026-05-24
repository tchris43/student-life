# Cleanup Backlog

Tracker for non-feature maintenance work: deletions, audit-surfaced bugs, and infrastructure tasks. Low-to-medium priority — none of this blocks demo builds. Pull from this list during the daily tech-debt slot (per gameplan 8-hour day shape) or when already in the relevant file for another reason.

---

## Deletions / replaced features

Format: `<YYYY-MM-DD>: <thing to delete> — <why> — <scope: what files/code to touch>`

- 2026-05-06: **`admin-sessions.html` + its server-side dependencies** — DONE 2026-05-23 (during security audit). Removed: `public/admin-sessions.html`, `GET /api/admin/sessions/download-all.csv`, `GET /api/admin/sessions/:id`, `DELETE /api/admin/sessions/:id`. Kept: `GET /api/admin/sessions` (list, metadata only — still used by Scott's Agent 4 testbed in admin.html). Updated stale references in `db.js`, `DEBUGGING.md`. Driver: closed FERPA-exposure surface (no-consent-filter transcript dumps) flagged by 2026-05-22 security audit. Deploy gate still green after deletion. **Remaining residue (low-priority cleanup):** `db.streamAllForCsv()` and `db.deleteSession()` in `db.js` are now orphaned — no callers. Safe to remove in a future tech-debt pass; not removed in this batch to keep the security-audit diff minimal. `server_taylor_notes.md` table rows referencing deleted endpoints are also stale.

---

## Audit findings — bug fixes pending

Bugs surfaced by the 2026-05-07 async/streaming audit agent (read against server.js, db.js, token-usage.js). Verified findings — all real, none catastrophic, none blocking demo. Fix during a tech-debt slot. Pair each fix with a regression test (add to `test_debt.md` if not shipped same-sitting).

- 2026-05-07: **Token-usage write skipped on client disconnect.** [`server.js` chat endpoint, around line 920](summit/v1/server.js). The `if (!clientDisconnected)` gate at the post-stream block also gates `recordTokenUsage`, so disconnected sessions never log token usage. **Cost data missing for partial responses you've already paid for.** Fix: move `recordTokenUsage` out from under the `!clientDisconnected` guard so it always records what was consumed, regardless of whether the client stuck around. Severity: 🟡 important — relevant to BYU pricing decision (per-seat-vs-flat-vs-site math depends on cost-per-session data; disconnect-skipped data biases the dataset toward shorter/cheaper sessions). Counter-example for the regression test: gating `recordTokenUsage` under any disconnect-related condition makes the test fail.

- 2026-05-07: **Anthropic upstream stream not aborted on client disconnect.** [`server.js` chat endpoint](summit/v1/server.js). `req.on('close')` sets the `clientDisconnected` flag and the read loop breaks on it, but the upstream Anthropic SDK call keeps running until garbage collection — wastes API tokens you've already committed to. Fix: call `stream.controller.abort()` (or whatever the SDK exposes) inside the close handler so upstream work stops. Severity: 🟡 important — direct API cost waste; not catastrophic at current scale, visible at scale. Counter-example: if `clientDisconnected` flips but upstream still produces tokens for >1s after, regression test catches it (mock the upstream stream to keep emitting and assert it stops).

- 2026-05-07: **POST `/api/prompt/publish` admin endpoint has bare awaits.** [`server.js:1053`](summit/v1/server.js#L1053). The endpoint hits GitHub for the publish flow (the only async one in the prompt-admin family) and almost certainly has unwrapped `await`s — uncaught rejection would hang the request silently, exactly the failure mode Summit just taught Taylor about. Fix: wrap the handler body in try/catch, return 500 with a diagnostic message on rejection. Severity: 🟡 important — this is the only IP-defining admin endpoint (the path that publishes prompt updates to GitHub → Render redeploy); if it hangs, Drive workflow blocks until restart. Counter-example: removing the try/catch wrapper makes a mocked GitHub-failure scenario hang instead of returning 500.

### Security audit residue — 2026-05-23

Items surfaced by the 2026-05-22/23 security audit that were **not** auto-fixed. Critical/high items were fixed inline (see 2026-05-23 entry in `cold_read_debt.md`); these are the medium/low tier that need a decision or a slightly bigger change.

- 2026-05-23: **`/api/redeem-code` returns different statuses for "code doesn't exist" vs "you already redeemed it"** ([`server.js` redeem-code handler](summit/v1/server.js) — 404 vs 409). Lets an attacker enumerate valid codes by probing which patterns produce which error. Fix: unify both paths to return the same 404 + generic message. Severity: 🟡 medium — code patterns like `BYU-PROFS-2026` are guessable; rate-limit blunts but doesn't eliminate.
- 2026-05-23: **Session ID validation regex accepts 8–64 alphanumeric** ([`server.js:212`](summit/v1/server.js#L212)) but UUIDs are always 36 chars. Tighten to actual UUID v4 shape if that's what the frontend generates. Severity: 🟢 low — no concrete exploit, just sloppy validation.
- 2026-05-23: **Email validation in `/api/interest` is just length + contains-`@`** ([`server.js` ~L2665](summit/v1/server.js)). Garbage emails pollute the signups table. Add a real email regex + per-endpoint rate limit (`apiLimiter` covers `/api/*` generally but `/api/interest` could use stricter caps to prevent table-pollution attacks). Severity: 🟢 low — data quality, not security per se.
- 2026-05-23: **No magic-byte validation on file uploads** ([`server.js` upload endpoint](summit/v1/server.js)). File type determined by extension only — a `.exe` renamed to `.pdf` is rejected by pdf-parse (caught error), but if pdf-parse / mammoth / officeparser ever has a 0-day, a crafted binary could trigger it. Defense-in-depth: check magic bytes before passing to parsers (PDF starts with `%PDF`, docx/pptx are PK zip headers). Severity: 🟡 medium — pre-pilot.
- 2026-05-23: **No backpressure handling on SSE writes** in `/api/chat` ([`server.js` chat endpoint](summit/v1/server.js)). `res.write(...)` return value never checked; a slow/idle client could cause the server to buffer large SSE events in memory. Fix: check `res.write()` return; pause stream on false and resume on `drain`. Severity: 🟢 low at current scale.
- 2026-05-23: **No rate limit on `POST /api/upload`** ([`server.js`](summit/v1/server.js)). Mitigated by the 30/min `apiLimiter` covering `/api/*` (uploads count), so this is mostly already in place. Verify `apiLimiter` actually applies to /api/upload (not bypassed by route ordering). Severity: 🟢 low — likely already mitigated.
- 2026-05-23: **No per-session token budget** (cost amplification within a single paid session). Credit decrements once at `end_intake`; user can then send 1000 turns and burn $50+ of Anthropic spend on one credit. Bounded by the 500k char-cap per request but not by total-session-tokens. Fix: track per-session input-token cumulative and 402 / refund when over budget. Severity: 🟡 medium-pre-pilot — wait until a real malicious case is seen before adding the bookkeeping.
- 2026-05-23: **Admin password has no rotation mechanism** ([`server.js` checkAdminPassword](summit/v1/server.js)). Single `ADMIN_PASSWORD` env var, no expiry, no per-user audit trail (Scott + Taylor share it). If leaked, requires redeploy to revoke. Fix: time-limited session token after password entry (HttpOnly cookie). Severity: 🟢 low — multi-user-admin is post-pilot work; rate-limiter already gates brute-force.
- 2026-05-23: **`db.streamAllForCsv()` and `db.deleteSession()` are now orphaned** in `db.js` (callers deleted 2026-05-23). Safe to remove in a tech-debt slot — left in this batch to keep the security-audit diff minimal.

---

## Infrastructure / tooling

- 2026-05-07: **ESLint setup.** Add ESLint with `eslint:recommended` + the async-correctness family (`no-floating-promises` equivalents for plain JS, `require-await`, `consistent-return`, `eqeqeq`, `no-unused-vars`). Catches the cheapest 60-70% of "classic LLM async errors" without depending on a human reading every diff. Wire to the deploy gate once configured so violations block push. Setup is ~20 min. Origin: Taylor 2026-05-07 — after the audit confirmed shipped code has the exact class of async bugs he just learned about in his Summit session, decided automated lint coverage was worth the cost. Doesn't replace cold-reads — handles the boring mechanical stuff so cold-reads can focus on logic.
