# Phase 2B paywall — manual smoke tests

Run before shipping Phase 2B to production. Each test is a real flow against the live local server + live Supabase. **Tier 1 = blocks ship.**

**Pre-reqs:**
- Local server running on :3000 (`npm start` in summit/v1)
- Supabase configured (SUPABASE_URL + SUPABASE_SERVICE_KEY set)
- Two test users available: `tchris43@byu.edu` (bypass) + at least one fresh email for credit-path tests
- `/manage-users` skill ready for verification queries

After running a destructive test (M2 drops balance to 0, M4 inserts refund row), use SQL to restore state before the next run. Restore template at the bottom.

---

## M1. Bypass user: no decrement after end_intake — Tier 1

**Setup:** sign in as `tchris43@byu.edu` (is_bypass=true).

**Steps:**
1. Open `/` (chat root) in a fresh browser tab. Verify chat UI loads.
2. Run `/manage-users` → record tchris43's `credit_balance` (call it B).
3. Start a new session — full intake conversation until A1 emits `end_intake`.
4. Watch the browser SSE: `synthesizing` event → `done` event.
5. Run `/manage-users` → verify tchris43's `credit_balance` is still B (unchanged).
6. Query the new sessions row: `is_bypass_session` should be `true`.

**Expected:** credit_balance unchanged, is_bypass_session=true, no row in `credit_refunds_owed` for this session.

**If failed:** check server logs for `[end_intake]` lines — should be absent for bypass users (decrement code is gated on `!sessionIsBypass`).

---

## M2. Fresh credit user: balance drops to 0 after end_intake — Tier 1

**Setup:** fresh email, magic-link sign in. Default profile = `credit_balance: 1, is_bypass: false`.

**Steps:**
1. Verify pre-state via `/manage-users`: credit_balance=1, is_bypass=false.
2. Start a session, run intake to end_intake.
3. Verify synthesizing → done (gameplan delivered).
4. Run `/manage-users` → credit_balance is now 0.
5. Query the sessions row: `phase='loop'`, `gameplan` is non-null.

**Expected:** credit_balance=0, sessions.phase='loop', sessions.is_bypass_session=false, no credit_refunds_owed row.

**If failed:** check `atomic_decrement_credit` was called (RPC log in server.js console) + check the function exists in Supabase.

---

## M3. Fresh credit user with 0 credits: first turn blocked at gate — Tier 1

**Setup:** same user as M2, post-M2 (credit_balance=0).

**Steps:**
1. Start a new session in a fresh tab.
2. Send the first chat message.
3. Verify response is 402 `no_credits` with the paywall message.
4. Verify NO new sessions row was inserted for this attempt.

**Expected:** 402 response, no stub-insert, no token usage recorded for the attempt.

**If failed:** gate's `else { return 402 }` branch isn't firing — check `profile.creditBalance` value is actually 0 in the read.

---

## M4. A2 failure path: refund row appears + balance restored — Tier 1

**Setup:** fresh user (or re-credit M2's user by SQL: `UPDATE profiles SET credit_balance=1 WHERE user_id='<uuid>'`).

**Trigger A2 failure** via admin draft editor:
1. Open `/admin.html`, select Agent 2.
2. Replace the draft prompt with intentionally broken content (e.g. `"return invalid JSON instead of a tool_use"`).
3. Run a session as the test user until end_intake fires.
4. Expect SSE `error` event with the synthesis-failed message.

**Steps to verify:**
1. Query `/manage-users` → credit_balance restored to 1.
2. Query credit_refunds_owed for this user_id → exactly one row with `reason='synthesis_failed_validation'` (or `synthesis_threw: ...` if A2 threw instead of returning invalid).
3. sessions.phase remains `'intake'` (didn't transition).

**Expected:** refund row exists, balance restored, phase=intake.

**Cleanup:** clear the broken Agent 2 draft via admin editor (DELETE /api/prompt/draft?agent=agent2) so subsequent tests use the live prompt.

**If failed:** check the `if (!result.success)` branch in /api/chat — refund call should be there + awaited.

---

## M5. 2-tab race: second tab gets graceful error, single decrement — Tier 2

**Setup:** fresh user with credit_balance=1.

**Steps:**
1. Open the same session_id in two browser tabs (copy session_id from one tab's localStorage to the other, or open `/` twice as the same user — the frontend should reuse session_id).
2. In both tabs simultaneously, push the conversation toward end_intake.
3. Race them: send the message that triggers end_intake in both tabs as close to simultaneously as possible.

**Expected:**
- One tab succeeds: synthesizing → done event, gameplan delivered.
- Other tab gets SSE error: "Out of session credits — please refresh."
- `/manage-users` shows credit_balance=0 (exactly one decrement, not two).
- No credit_refunds_owed row (the losing tab didn't decrement, so no refund needed).

**If failed:** atomic_decrement_credit's WHERE clause may have raced. Check Postgres function definition includes `AND credit_balance > 0`.

---

## State restore (between runs)

```sql
-- Restore tchris43 bypass (in case M2/M3 accidentally targeted them)
UPDATE profiles SET is_bypass=true, credit_balance=1, updated_at=now()
WHERE user_id = (SELECT id FROM auth.users WHERE email='tchris43@byu.edu');

-- Re-credit a test user for repeat runs of M2/M3/M4
UPDATE profiles SET credit_balance=1, updated_at=now()
WHERE user_id='<test-user-uuid>';

-- Clear test refund rows after M4
DELETE FROM credit_refunds_owed
WHERE reason LIKE 'synthesis_%' AND user_id='<test-user-uuid>';
```

---

## Sign-off

When all Tier 1 (M1-M4) pass, Phase 2B is ready to commit. M5 is Tier 2 — nice to verify but not blocking.

- [ ] M1 — bypass no-decrement
- [ ] M2 — credit-path full session
- [ ] M3 — 0 credits 402
- [ ] M4 — A2 fail refund
- [ ] M5 — 2-tab race (Tier 2, optional pre-ship)

---

## Cross-reference to deferred auto-test specs (2026-05-20)

The end_intake-path specs from the 2026-05-19 Lightning Watch batch (test_debt.md specs 6-9) could not be auto-tested in the 2026-05-20 conversion pass because the mock-Anthropic SSE short-circuit at `server.js:1102` returns BEFORE the end_intake-detection logic fires — there is no `FORCE_END_INTAKE=1` mock branch yet. Until that branch is added, the manual checks above cover the same load-bearing behaviour:

| Deferred auto-spec | Covered by manual check |
|---|---|
| spec 6 — bypass user, no decrement | **M1** (bypass no-decrement) |
| spec 7 — A2 returns success:false → refund called with `synthesis_failed_validation` | **M4** (A2 fail refund) — variant: admin-draft-editor breaks A2 prompt instead of FORCE_A2_FAIL env var |
| spec 8 — A2 throws → refund called with `synthesis_threw:` prefix | **M4** (A2 fail refund) — variant: use `FORCE_A2_THROW=1` env helper instead of broken draft |
| spec 9 — decrement race → synthesizeAndStore NOT called | **M5** (2-tab race) |

**When to delete this section:** when `FORCE_END_INTAKE=1` lands in the mock-Anthropic SSE short-circuit and the four specs above are converted to auto-tests in `tests/unit/paywall-gate.test.js`. After that the manual checks are insurance, not primary coverage — keep M1/M4/M5 anyway because they exercise real Supabase, the auto tests only exercise the harness.
