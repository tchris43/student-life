# Patterns Library

Reusable patterns Taylor has encountered + the contexts where they applied.

**Purpose:** durable hooks for "I've seen this pattern before, I know what to do." Each entry = pattern name + 1-2 sentence explanation + where first seen + cross-domain applicability. Re-quiz on recurrence (when same pattern appears in new code, Claude pulls the entry + verifies internalization before moving on).

**Workflow:**
- New pattern surfaced during cold-read / Lightning Watch / build → append entry here
- Gap surfaced (partial answer / don't-know) → append with `gap: <date>` tag, mark for re-quiz
- After re-quiz confirms internalization (correct answer cold) → tag `internalized: <date>`
- Entries are durable — internalized patterns stay listed as reference; don't delete

**Format:**

```
## <pattern name>
**Domain:** <category — security / state / API / etc>
**Where first seen:** <date — file:line if applicable>
**Status:** <fresh | gap-2026-XX-XX | internalized-2026-XX-XX>
**Pattern:** <1-2 sentence explanation>
**Cross-domain examples:** <where else this applies>
**Counter-pattern (what to avoid):** <the wrong version of this>
```

---

## Verify first, trust after

**Domain:** Security (signed-payload validation)
**Where first seen:** 2026-05-21 — Stripe webhook pseudocode review, Frame 2
**Status:** gap-2026-05-21 (partial answer; missed the "all fields pre-verify are attacker-controlled" principle)
**Pattern:** Don't read or branch on ANY field of an inbound signed payload until the signature is verified. Every byte pre-verify is attacker-controlled — including IDs, types, timestamps, anything that looks "innocent."
**Cross-domain examples:**
- Stripe webhooks (`stripe.webhooks.constructEvent` first, THEN read `event.id` / `event.type`)
- JWT validation (verify signature + expiry, THEN read claims)
- GitHub webhooks (verify HMAC, THEN process payload)
- SAML assertions (verify signature, THEN trust user attributes)
- OAuth state parameter (verify session-bound, THEN trust returned data)
**Counter-pattern:** logging `event.id` or branching on `event.type` BEFORE `constructEvent` returns. Attacker can spoof any field to (a) collide with prior idempotency entries, (b) trigger specific branches, (c) poison logs.

---

## Allow-list logging (not deny-list)

**Domain:** Security / PII handling
**Where first seen:** 2026-05-21 — Stripe webhook pseudocode review, Frame 5
**Status:** gap-2026-05-21 (don't-know answer)
**Pattern:** Explicitly enumerate WHICH fields get logged. Don't say "log everything except sensitive stuff." New sensitive fields default to BLOCKED instead of LEAKED.
**Cross-domain examples:**
- Webhook handler logs: explicitly log `event.id`, `user_id`, `credits` — not `console.log(event)`
- Firewall rules: allow-list ports (default deny) vs deny-list (default allow)
- HTML sanitizers: allow-list tags (`<p>`, `<b>`) vs deny-list (`<script>` blocked but `<svg>` slips through)
- Env vars passed to child processes: explicit `{ PATH, NODE_ENV }` not `process.env` spread
- CORS origins: explicit domain list, not `*`
**Counter-pattern:** `console.log(req.body)` or `logger.info('event received', { event })` — the second a new sensitive field is added by Stripe, it leaks to logs.
**Principle:** in security, the safer side of the deny/allow trade is ALWAYS allow-list — because the failure mode of forgetting is "thing isn't logged" (recoverable) instead of "thing leaks" (not recoverable).

---

## Immutable IDs > mutable user input for system linkage

**Domain:** Data integrity / cross-system linkage
**Where first seen:** 2026-05-21 — Stripe webhook pseudocode review, Frame 4
**Status:** fresh (correct answer cold)
**Pattern:** Link records across systems using IDs WE control + that don't change. Never key on user-mutable input (email, username, phone).
**Cross-domain examples:**
- Stripe `client_reference_id` = Summit `user_id` (not `customer.email`)
- Foreign keys in SQL: reference `id` PKs not `name` columns
- OAuth `sub` claim: persistent identifier, not `email` (emails change)
- Webhook subscription identification: use the webhook endpoint ID, not URL (URLs change on redeploy)
- File metadata: store `file_id` not `filename` (renames break references)
**Counter-pattern:** "look up user by email in the webhook handler" — fails on email change, fails on typos at Checkout, fails when Stripe customer.email ≠ Summit account.email.

---

## `express.raw()` placement for signature-required endpoints

**Domain:** API integration / body parsing
**Where first seen:** 2026-05-21 — Stripe webhook pseudocode review, Frame 1
**Status:** fresh (correct answer cold)
**Pattern:** Endpoints that require byte-exact body verification (HMAC signature) MUST be registered with `express.raw({ type: 'application/json' })` BEFORE the global `express.json()` middleware. Otherwise JSON parsing re-serializes the body with potentially-different bytes → signature mismatch.
**Cross-domain examples:**
- Stripe webhooks (HMAC over raw bytes)
- GitHub webhooks (HMAC over raw bytes)
- Slack request signing (HMAC over raw bytes)
- Any HMAC-signed callback from any provider
**Counter-pattern:** registering the webhook route AFTER `app.use(express.json())` — parser runs first, replaces `req.body` with parsed object, signature verification can't reconstruct the original bytes.

---

## Idempotency via transaction-wrapped UNIQUE-constraint insert

**Domain:** Distributed systems / retry safety
**Where first seen:** 2026-05-21 — Stripe webhook pseudocode design (bug caught during self-review)
**Status:** fresh
**Pattern:** For retry-safe event processing: wrap the `INSERT INTO processed_events ON CONFLICT DO NOTHING` AND the actual processing in a single transaction. Commit only after BOTH succeed. On rollback, retry processes cleanly.
**Cross-domain examples:**
- Webhook handlers (Stripe, GitHub, Slack — any provider that retries)
- Background job queues (insert "job_processed" + job result in one txn)
- Idempotency-Key header on REST APIs (insert key + perform action in one txn)
**Counter-pattern:** insert idempotency row FIRST + commit, THEN do the work. If work fails, retry short-circuits on idempotency check → silent failure. Bug surfaced during 2026-05-21 self-review.

---

# Category checklists

Apply these BEFORE writing code (testability planning) and AFTER (verification).

## Payment / webhook code checklist

| Category | Question |
|---|---|
| **Auth boundary** | Who can call this? Does the route verify identity BEFORE doing work? |
| **Signature / integrity** | If webhook, is signature verified BEFORE reading any field? |
| **Idempotency** | What happens if called twice with the same input? Is the dedup transaction-wrapped? |
| **Atomicity** | Are state changes inside a transaction? What if step N-1 succeeds but N fails? |
| **Concurrency** | Two simultaneous calls — what's the race? Any UNIQUE constraints to lock? |
| **PII / logging** | What hits logs/disk? Allow-list or deny-list? |
| **Failure modes** | Downstream service down — what happens? Will retries succeed? |
| **State linkage** | Keying on immutable IDs (user_id, payment_intent_id) or mutable user input (email)? |
| **Refund / undo path** | Reversible cleanly? Reverse symmetric to forward? Where do partial-refund signals land? |
| **Pre-condition validation** | Inputs we trust that we shouldn't? (Dashboard metadata typos, currency assumptions, etc.) |

## ANY API endpoint code checklist

| Category | Question |
|---|---|
| Auth boundary | Who can call this? |
| Input validation | What's the attacker surface? |
| Idempotency | What if called twice? |
| Concurrency | What if called simultaneously? |
| Error handling | What fails silently vs loudly? |
| Logging | What gets logged? Any PII? |
| State changes | Atomic? Rollback-safe? |
| External dependencies | What if downstream is down? |
