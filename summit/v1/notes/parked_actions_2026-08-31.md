# Parked actions — captured 2026-08-31 before closing three sessions

Captured from the transcripts of three Code-tab sessions that finished their work
and were parked waiting on Taylor to act outside the repo. The sessions are closed;
everything they were holding is below. Nothing here has been executed.

Source sessions: `cb67d857` (Open todos from Scott), `15675d51` (Scott bank account /
Anthropic org), `6a1566ec` (Reynolds draft stripe).

---

## ⚠️ Conflict to resolve FIRST — the two org plans disagree

Two sessions independently planned the Anthropic org move and **did not agree**.
Resolve this before doing either, or you will create the org twice — and an email
address can only ever own one Anthropic org, so a wrong choice is not cheaply undone.

| | `cb67d857` | `15675d51` |
|---|---|---|
| Owner address | `support@summitproficiency.com` | `billing@summit.com` / `admin@summit.com` |
| Billing source | not specified | the Replay card, auto-reload $25–50 |
| ZDR request timing | after old key revoked (step 8) | not sequenced |
| Old org | don't close — keep for invoices | don't close — keep for invoices |

Both agree on the *shape*: new org, not a takeover of the personal one; role address,
not a personal one; Scott as co-owner; one Render env var to cut over; leave the old
key live ~a week before revoking.

**They disagree only on the address.** `support@summitproficiency.com` is a domain you
already control; `billing@summit.com` is not a domain you own. **Recommendation: use the
`summitproficiency.com` address** — it exists, and the compliance packet already names
that domain. `billing@` vs `support@` is a coin flip; pick one role address and use it.

---

## Action 1 — Anthropic org cutover (blocks the ZDR claim in three docs)

**Why it matters:** the compliance packet, privacy policy, and Reynolds draft all make a
data-retention claim that only becomes true once ZDR is enabled, and ZDR is **per-org**.
The org that serves learner traffic today is owned by a personal gmail.

1. Create a new org owned by the chosen role address. Invite Taylor's gmail and Scott as Admin.
2. Put billing on it — payment method plus credits. **Skipping this causes a real outage**;
   a new org with no balance errors on the first request.
3. Set an org spend limit as a runaway guard (~$300/mo suggested).
4. Create workspace `summit-prod`, mint an API key there. Don't touch Render yet.
5. Swap `ANTHROPIC_API_KEY` in Render, redeploy. One value, one variable
   ([server.js:851](../server.js#L851)). Every call site reads it from env — verified, no
   hardcoded keys in `server.js`, `lib/replay-worker.js`, or the experiment/test scripts.
   **Leave the old key active.**
6. Verify: run one real session end to end in prod, confirm new rows land in `token_usage`,
   and confirm spend appears on the **new** org's dashboard — that's the proof the swap took
   rather than the old org quietly still paying.
7. Revoke the old key once that session is clean. **Don't close the old org** — its invoices
   are the only spend record for the pre-cutover period.
8. Request ZDR from Anthropic sales (claude.com/contact-sales) from the role address, naming
   the new org. Do this only after step 7, so you're certifying the org that actually serves traffic.

**Rollback through step 6 is pasting the old key back into Render.** That's the whole safety net.

**When ZDR enablement is confirmed, update three docs together:**
- `CANONICAL_privacy_policy.md` §4.3
- `CANONICAL_compliance_packet.md` §6 **and** its resolution log
- `08_Reynolds_Pilot_Understanding_draft.md` §3

The storage claim moves from *"deleted within 30 days"* to *"not stored at rest."*
**Keep the trust-and-safety exception in all three** — flagged content can still be held
up to 2 years, and that survives ZDR.

### Two things that would make the claim quietly false
- **ZDR is per-org.** A personal org is not covered. Once the packet claims zero retention,
  don't run learner transcripts through personal-org keys.
- **The Batch API isn't ZDR-eligible**, and `experiments/gapfinder/replay.js` uses it on real
  recorded transcripts. Either stop feeding it learner data, or record it as a stated exception.

---

## Action 2 — Rollins grant reimbursement (Scott's todo #340)

- Reimbursement routes to **Replay**, not a personal account — keeps Scott's
  "Registered entity: Direct deposit" application answer true.
- Seed Replay **$50 each** (Taylor + Scott). Prior 8 weeks of `token_usage` priced at
  roughly $22–27/typical week, ~$82 peak week, ~$100–110/month run rate — but that history is
  the two of them dev-testing plus paid features, **not pilot shape**. The fall CS111 pilot
  will differ. A real per-student Probe-scan price was offered and never run; worth doing
  before sizing the seed for the pilot.
- Send Replay's routing + account number to **andreafarrell@byu.edu**.
  **By email, never the todo board** — that table reads with the anon key.
- Tell Scott the numbers are Replay's, not personal.

**Still undrafted:** the reply to Scott and the email to Andrea. Neither was written.

---

## Action 3 — Stripe live test (PILOT_SCOPE blocker #5)

Prod routes verified live and behaving, via unauthenticated probes:
- `summitproficiency.com` → 200
- `POST /api/stripe/webhook` with no signature → 400 `invalid_request` (matches webhook spec §1)
- `POST /api/stripe/create-checkout` unauthenticated → 401 `sign_in_required` (auth gate fires first)

**The untested path is an actual purchase.** Test mode means the 4242 card run is free and
safe — no real money can move.

1. Sign in at `summitproficiency.com`
2. Go to **`/onboarding/paywall.html`** — the Subscribe button shows by default as of
   2026-09-09; `?stripe=1` is now inert and no longer needed. This skips the Probe funnel.
   The redeem-code card sits below Subscribe on the same page.
3. Run the 4242 test card through checkout.
4. Confirm the paid features actually unlock afterward — that's the half the route probes
   cannot prove.

Commit `d3890e6` (paywall test file only, `paywall.html` byte-identical) is **already on
`origin/main`** — nothing unpushed was lost when this session closed.

---

## Not captured here

The **Fluency `/scott-todo-gaps` draft** (#324 escalation engine + #325 slot-and-order
matcher) was written in `cb67d857` and never handed over. Scott's full backend spec was found
in `shared_files` rather than on his desktop, so it is better sourced than the todos implied.
That draft dies with the session — if you want it, re-run `/scott-todo-gaps` against #324/#325
and point it at `shared_files`.
