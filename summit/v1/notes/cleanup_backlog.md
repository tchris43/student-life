# Cleanup Backlog

Dead-code / replaced-feature deletions queued for a focused cleanup pass. Low priority — these are not blocking the demo build. Get to them when there's a natural lull or when you're already in the relevant file for another reason.

Format: `<YYYY-MM-DD>: <thing to delete> — <why> — <scope: what files/code to touch>`

---

- 2026-05-06: **`admin-sessions.html` + its server-side dependencies** — replaced by the database-backed admin flow. The old file-based admin UI is no longer the access path. Scope:
  - Delete `summit/v1/public/admin-sessions.html`
  - Delete `GET /api/admin/sessions/download-all.csv` endpoint (`server.js:1167-1256`)
  - Audit any other endpoints only used by `admin-sessions.html` — grep for fetches inside that file before deletion (already-known caller: `download-all.csv` at line 549)
  - Remove any links/buttons in other pages (admin.html, index.html) that point to admin-sessions.html
  - Remove any cold-read-debt or taylor-notes entries that reference admin-sessions.html or download-all.csv (e.g. `server_taylor_notes.md` table row at line 35)
  - Verify nothing in the deploy-gate or tests references the deleted endpoint
