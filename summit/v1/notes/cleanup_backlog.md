# Cleanup Backlog

Tracker for non-feature maintenance work: deletions, audit-surfaced bugs, and infrastructure tasks. Low-to-medium priority — none of this blocks demo builds. Pull from this list during the daily tech-debt slot (per gameplan 8-hour day shape) or when already in the relevant file for another reason.

---

## Deletions / replaced features

Format: `<YYYY-MM-DD>: <thing to delete> — <why> — <scope: what files/code to touch>`

- 2026-05-06: **`admin-sessions.html` + its server-side dependencies** — replaced by the database-backed admin flow. The old file-based admin UI is no longer the access path. Scope:
  - Delete `summit/v1/public/admin-sessions.html`
  - Delete `GET /api/admin/sessions/download-all.csv` endpoint (`server.js:1167-1256`)
  - Audit any other endpoints only used by `admin-sessions.html` — grep for fetches inside that file before deletion (already-known caller: `download-all.csv` at line 549)
  - Remove any links/buttons in other pages (admin.html, index.html) that point to admin-sessions.html
  - Remove any cold-read-debt or taylor-notes entries that reference admin-sessions.html or download-all.csv (e.g. `server_taylor_notes.md` table row at line 35)
  - Verify nothing in the deploy-gate or tests references the deleted endpoint

---

## Audit findings — bug fixes pending

Bugs surfaced by the 2026-05-07 async/streaming audit agent (read against server.js, db.js, token-usage.js). Verified findings — all real, none catastrophic, none blocking demo. Fix during a tech-debt slot. Pair each fix with a regression test (add to `test_debt.md` if not shipped same-sitting).

- 2026-05-07: **Token-usage write skipped on client disconnect.** [`server.js` chat endpoint, around line 920](summit/v1/server.js). The `if (!clientDisconnected)` gate at the post-stream block also gates `recordTokenUsage`, so disconnected sessions never log token usage. **Cost data missing for partial responses you've already paid for.** Fix: move `recordTokenUsage` out from under the `!clientDisconnected` guard so it always records what was consumed, regardless of whether the client stuck around. Severity: 🟡 important — relevant to BYU pricing decision (per-seat-vs-flat-vs-site math depends on cost-per-session data; disconnect-skipped data biases the dataset toward shorter/cheaper sessions). Counter-example for the regression test: gating `recordTokenUsage` under any disconnect-related condition makes the test fail.

- 2026-05-07: **Anthropic upstream stream not aborted on client disconnect.** [`server.js` chat endpoint](summit/v1/server.js). `req.on('close')` sets the `clientDisconnected` flag and the read loop breaks on it, but the upstream Anthropic SDK call keeps running until garbage collection — wastes API tokens you've already committed to. Fix: call `stream.controller.abort()` (or whatever the SDK exposes) inside the close handler so upstream work stops. Severity: 🟡 important — direct API cost waste; not catastrophic at current scale, visible at scale. Counter-example: if `clientDisconnected` flips but upstream still produces tokens for >1s after, regression test catches it (mock the upstream stream to keep emitting and assert it stops).

- 2026-05-07: **POST `/api/prompt/publish` admin endpoint has bare awaits.** [`server.js:1053`](summit/v1/server.js#L1053). The endpoint hits GitHub for the publish flow (the only async one in the prompt-admin family) and almost certainly has unwrapped `await`s — uncaught rejection would hang the request silently, exactly the failure mode Summit just taught Taylor about. Fix: wrap the handler body in try/catch, return 500 with a diagnostic message on rejection. Severity: 🟡 important — this is the only IP-defining admin endpoint (the path that publishes prompt updates to GitHub → Render redeploy); if it hangs, Drive workflow blocks until restart. Counter-example: removing the try/catch wrapper makes a mocked GitHub-failure scenario hang instead of returning 500.

---

## Infrastructure / tooling

- 2026-05-07: **ESLint setup.** Add ESLint with `eslint:recommended` + the async-correctness family (`no-floating-promises` equivalents for plain JS, `require-await`, `consistent-return`, `eqeqeq`, `no-unused-vars`). Catches the cheapest 60-70% of "classic LLM async errors" without depending on a human reading every diff. Wire to the deploy gate once configured so violations block push. Setup is ~20 min. Origin: Taylor 2026-05-07 — after the audit confirmed shipped code has the exact class of async bugs he just learned about in his Summit session, decided automated lint coverage was worth the cost. Doesn't replace cold-reads — handles the boring mechanical stuff so cold-reads can focus on logic.
