# Phase 2 validation plan — pre-Reynolds Demo 1

**Run window:** Wed/Thu 2026-05-20/21, after Phase 2B has landed AND before Demo 1 ships to Reynolds.

**Why this exists:** cold-read and test debt are insurance (future-debuggability + regression resistance). They do NOT validate that the code works correctly today. This plan is the *present-validation* pass — verifying the Phase 2A/2B auth + paywall code is correct under realistic conditions before showing it to Reynolds. Two halves:

1. **Manual E2E test** — does the actual user flow work?
2. **Targeted CSO sweep** — auth middleware (server.js:52-110) + Phase 2B credit logic, against the trust-boundary checklist in CLAUDE.md § "Pre-demo polish pass."

Both halves are required. Neither replaces the other. Tier 2 Playwright QA + the existing test suite cover regression; this pass covers correctness.

---

## Part 1 — Manual E2E test plan

For each scenario, complete the flow and mark observables ✅ / ❌ inline. Use the live Render deployment (not local) so production env vars are exercised.

### 1. Golden path — new user, no bypass

Steps:
- Open incognito tab → navigate to `/`
- Sync redirect should send → `/onboarding/signin.html` (verify: NO flash of chat UI before redirect)
- Enter test email (use a real address you control) → magic link sent
- Click magic link → lands on `/onboarding/account-success.html` → redirects to `/`
- Chat loads with user authenticated (no further redirect)
- Run a full intake → end_intake → A2 synthesis → A3 loop session

Observables:
- DevTools Network: `/api/chat` request includes `Authorization: Bearer eyJ...` header ✅/❌
- Supabase MCP `/manage-users`: new row in `profiles` with `credit_balance=1`, `is_bypass=false` ✅/❌
- After end_intake: `credit_balance=0` for this user ✅/❌
- `sessions.user_id` for the new session_id matches the authenticated user ✅/❌
- `sessions.is_bypass_session=false` ✅/❌
- A1 → A2 → A3 all complete with no errors in console / Render logs ✅/❌

### 2. Bypass path

Steps:
- Sign in as `tchris43@byu.edu` (already `is_bypass=true` per migration 001 section 8)
- Run a full session

Observables:
- `profiles.is_bypass=true`, `credit_balance` NOT decremented ✅/❌
- `sessions.is_bypass_session=true` on the new session row ✅/❌
- Session completes identically to golden path ✅/❌

### 3. Auth failure modes

| Case | How to trigger | Expected | Result |
|---|---|---|---|
| 3a | DevTools: delete Authorization header before first /api/chat | 401 from session-start gate | |
| 3b | Modify JWT `exp` claim to past time (or wait >1h with no refresh) | 401, signature fails | |
| 3c | Flip one char in the JWT signature segment | 401, signature fails | |
| 3d | Sign up fresh user → exhaust the free credit → start a new session | 402 Payment Required on first turn of new session | |
| 3e | DevTools: throttle network → "Offline" mid-A2 stream | A2 either completes from cached state OR refund row lands (NOT double-charge) | |

### 4. Credit / refund edge cases (Phase 2B specific — run after 2B lands)

| Case | Steps | Expected | Result |
|---|---|---|---|
| 4a | Happy path end_intake | `credit_balance` decremented by 1, NO row in `credit_refunds_owed` | |
| 4b | end_intake fires, kill server before A2 returns (Ctrl+C the render service mid-call simulation: use Anthropic key with bad value to force A2 throw) | `credit_balance` reincremented back, `credit_refunds_owed` row with `status='pending'` and matching `reason` | |
| 4c | Force A2 to hit `max_tokens` (lower A2 max_tokens config temporarily, OR use a verbose intake transcript) | Refund row fires from post-stream check | |
| 4d | Two concurrent /api/chat from same user with `credit_balance=1` (two tabs, same magic-link session, fire end_intake at the same time) | Exactly ONE succeeds, other gets 402 | |
| 4e | Restart Render service mid-A2 | A2 never completes, refund does NOT auto-fire (known gap — /manage-users surfaces it for manual processing) | |

### 5. Mobile dry-run (iOS Safari + Android Chrome)

- `/onboarding/signin.html` on narrow viewport → form usable, magic-link button not hidden by keyboard ✅/❌
- `/onboarding/account-success.html` → `/` redirect lands on chat without horizontal scroll ✅/❌
- Chat input row not covered by mobile keyboard during typing ✅/❌
- Magic link tapped from mobile email app opens in same browser session (deep link works) ✅/❌
- Bypass tester account works identically on mobile ✅/❌

---

## Part 2 — Auth middleware CSO sweep

Target: `summit/v1/server.js:52-110` (auth middleware + `getAuthClient` helper). Phase 2B additions to the session-start gate are reviewed concurrently when they land.

Per finding: ✅ verified safe / ⚠ fix-before-demo / 🟡 monitor / ❌ blocker.

### F1. JWT signature is actually verified (not just decoded)
Concern: if `client.auth.getUser(jwt)` only base64-decoded the JWT, anyone could forge identity.
Check: forge a JWT with same shape but a self-signed key → middleware must NOT set `req.user_id`. Also flip one char in the signature → must fail.
Severity if broken: **❌ critical** — entire auth is theater.

### F2. Supabase outage → fail-CLOSED, not fail-open
Concern: server.js:105-108 catches network errors from `getUser`, logs, calls `next()` with `req.user_id=null`. Phase 2B session-start gate MUST reject `null user_id` with 402/401 — NOT silently bypass to a "free tier."
Check (after Phase 2B lands): read the gate code at /api/chat first-turn entry. Confirm the path `req.user_id === null` returns an error response, not continues.
Severity if missing: **❌ blocker**.

### F3. Missing env vars → silent fail-open in production
Concern: server.js:91-95 returns `next()` with `null user_id` when `SUPABASE_URL` or `SUPABASE_SERVICE_KEY` is unset. Intentional for local dev / deploy gate, but in production a misconfigured deploy or key rotation accident makes ALL requests unauthed.
Check: add a startup assertion — when `NODE_ENV !== 'test'`, refuse to start if either env var is missing. One-line check before `app.listen`.
Severity: **⚠ fix-before-demo**.

### F4. DoS surface on JWT validation
Concern: every request with an `Authorization` header round-trips to Supabase `/auth/v1/user`. Spammed bogus tokens → 1000s of upstream calls → cost spike or Supabase rate-limit on the project.
Check: Phase 2D rate limit (`express-rate-limit`) must cover ALL routes that pass through the auth middleware, not just `/api/chat`. Best: mount global rate-limit BEFORE the auth middleware so bogus-token spam never reaches Supabase.
Severity: **🟡 monitor** (rate limit lands in Phase 2D regardless; verify coverage).

### F5. JWT logging hygiene
Concern: `console.error('[auth] getUser failed:', err.message)` on line 107 — verify `err.message` from Supabase SDK never includes the JWT. Also: any other code path that logs `req.headers` or `authHeader` leaks tokens to Render logs.
Check: grep `console\.(log|error).*authHeader|console\.(log|error).*headers\.authorization` in server.js — should be zero matches outside line 107.
Severity: **⚠ fix-before-demo** if JWT shows up in any log statement.

### F6. CORS Origin fallback to '*'
Concern: server.js:44 sets `Access-Control-Allow-Origin: *` when the request has no Origin header. Combined with `Allow-Headers: Authorization`, any non-browser client (curl, Postman, scripts) can hit the API. Browsers always send Origin, so this only affects non-browser clients — which weren't going to be CORS-gated regardless. Defensible.
Check: confirm no auth-sensitive route uses Origin header as a trust signal (it shouldn't — JWT is the trust signal).
Severity: **🟡 monitor** (document, not block).

### F7. Service-role key reused in auth client
Concern: server.js:72 creates the auth-validation client with `SUPABASE_SERVICE_KEY`. Service-role key bypasses RLS. If the client were ever used for table queries while pretending to act as the JWT user, RLS would not protect anything.
Check: grep for all usages of `_authClient` / `getAuthClient` in server.js — should appear ONLY in the middleware, calling ONLY `auth.getUser(jwt)`. No `.from(table).select()` calls on this client.
Severity: **✅ verify safe** (likely fine, pin it).

### F8. Auth header parsing edge cases
Mentally verify each case against server.js:84-88:
- `"Bearer "` (trailing space, no token) → `slice(7)=''`, `trim()=''`, falsy → `next()` unauthed ✅
- `"bearer foo"` (lowercase) → `startsWith('Bearer ')` false → `next()` unauthed ✅
- `"Bearer  foo"` (double space) → `slice(7)=' foo'`, `trim()='foo'` → validates ✅
- Multiple `Authorization` headers? Node merges to comma-separated → `startsWith` fails → unauthed ✅

Severity: **✅ verified safe**.

### F9. req.user_email PII surface — FERPA check
Concern: server.js:104 attaches `req.user_email` from the JWT. If any downstream handler logs this to the sessions JSONL file or writes it to a Supabase column, you've expanded the PII footprint.
Check: grep `req\.user_email` in server.js — every usage is a data-flow to audit. Acceptable: passing to `db.refundCreditAndLog` for the audit log (it's a refund audit trail, user_email is appropriate). Not acceptable: writing to `sessions.user_email` column or appending to JSONL transcript files.
Severity: **⚠ fix-before-demo** if any unintended write surface.

### F10. JWT-in-URL/query (SSE workaround) — verified absent
Concern: native EventSource doesn't support custom headers, so some apps put the JWT in `?token=` — which leaks to proxy logs, Render's request logs, and browser history.
Check: `index.html:674,693` uses fetch + `response.body.getReader()` for SSE. Header-based throughout.
Severity: **✅ verified safe**.

### F11. Race condition in lazy auth-client init
Concern: `getAuthClient()` (server.js:69-78) has no synchronization. Two simultaneous first requests can both call `createClient` — one assignment wins, the other client gets GC'd.
Severity: **✅ verified safe** (cosmetic, no correctness impact).

### F12. Phase 2B atomic decrement — review when 2B code lands
Concern: end_intake → decrement → A2 invocation must be atomic w.r.t. `credit_balance`. If two concurrent requests both check then update, you can over-spend below zero.
Check (after Phase 2B lands): `db.js` decrement must use a single SQL statement — `UPDATE profiles SET credit_balance = credit_balance - 1 WHERE user_id = $1 AND credit_balance > 0 RETURNING credit_balance` — NOT a SELECT-then-UPDATE pattern in Node.
Severity: **❌ blocker** if 2B uses SELECT-then-UPDATE; **✅** if single-statement RMW.

### F13. Stripe webhook signature verification (Tue/Wed)
Concern: if Stripe webhook handler doesn't verify the signature using the raw body + webhook secret, an attacker can POST forged `checkout.session.completed` events and grant themselves credits.
Check (when Stripe lands): `stripe.webhooks.constructEvent(rawBody, sigHeader, webhookSecret)` is called BEFORE any business logic. Raw body parsing (not JSON-parsed) is used for the webhook route only — verify the Express body-parser middleware ordering.
Severity: **❌ blocker** if missing or misordered.

---

## Sign-off checklist (Wed/Thu before Demo 1 ships)

- [ ] Part 1 manual E2E — all 5 scenarios green
- [ ] Part 2 CSO sweep — no ⚠ or ❌ open
- [ ] `tests/browser/render.spec.js` Playwright suite still green
- [ ] Deploy gate green on the demo commit
- [ ] Anthropic monthly cap confirmed in console (per 2026-05-18 gameplan note)
- [ ] /manage-users skill shows expected user state (test accounts visible, bypass flags correct)

**Any ❌ open → block demo.** Any ⚠ open → triage with Taylor before showing Reynolds.

---

## Why this is the right tool (vs. cold-read / test debt)

From CLAUDE.md § "How to own AI-written code efficiently":
- Cold-reading verifies "I can debug this later" — comprehension insurance.
- Tests verify "this won't silently regress when I change something else" — regression insurance.
- Neither answers "does this code work correctly today" — that's what manual E2E + adversarial review answers.

This plan instantiates the existing CLAUDE.md pre-demo polish pass (Tier 1 CSO + Tier 2 QA + Tier 3 trust boundaries) for the specific Phase 2A/2B + Stripe shipment going to Reynolds. Reusable shell — refresh the test cases for Demo 2 (course-config upload) when that ships.
