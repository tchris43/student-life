# Account deletion — operator procedure

**This is the documented human-run procedure the privacy policy §9.1 promises.**
It is not a support script to improvise from; run it as written.

> §9.1: *"you can request access to, correction of, or deletion of your personal
> information, or a copy of it, by contacting us at support@summitproficiency.com.
> We will respond as required by applicable law and may need to verify your identity."*
>
> §8: *"After you close your account or ask us to delete your data, we delete or
> de-identify it within 30 days... Residual copies may persist in routine backups
> for up to 30 days before being overwritten."*

There is **no self-service delete button**, and that is deliberate — the policy
promises a contact route, not a control. See "Why no button" at the bottom.

---

## What the user gets

Everything they wrote or that was inferred about them is **hard-deleted**: the
transcript, the scores, the uploaded material, the gap reports, learner memory, the
style inferences, the consent flags, the profile.

Their **auth row survives in de-identified form** — email replaced with a
non-routable placeholder, password and identities destroyed, permanently banned. It
is an opaque key with no person attached. This is the policy's "or de-identify"
branch, and it exists for one reason: `credit_grants.user_id` is `ON DELETE CASCADE`,
so deleting the auth row would destroy the Stripe `payment_intent_id` audit trail
that accounting law requires us to keep for 7 years.

**What is retained, and why** — tell the user this if they ask:

| Retained | Reason |
|---|---|
| `credit_grants`, `code_redemptions`, `credit_refunds_owed`, `processed_stripe_events` | Payment references. Policy §8 carves these out; 7-year statutory period. |
| `token_usage` | Cost metering. No learner content, no `user_id`. |
| `terms_acceptances` | Evidence of consent, kept "as long as needed to evidence consent" (packet §4). |
| Backups | Age out on the existing 30-day rolling cycle. Policy §8 already discloses this. |

---

## Before you run it

1. **Verify identity.** §9.1 reserves this right and you should use it. The request
   must come from the email on the account, or be confirmed by a reply to that
   address. Do not act on a request arriving from any other address.
2. **Confirm what they are asking for.** "Delete my data" sometimes means one scan —
   they can do that themselves from the report screen ("Delete this scan"). Account
   deletion is irreversible and takes their payment credits with it.
3. **Tell them it cannot be undone**, and that backups take up to 30 more days.

## Running it

Never against a database you have not confirmed. `deleteAccount` is exported from
`db.js`; run it from a server console against production only.

```js
const db = require('./db.js');

// 1. Find the user.
//    (Supabase dashboard → Authentication → Users, or query auth.users by email.)
const userId = '<uuid>';

// 2. DRY RUN FIRST. Changes nothing; prints what would be removed.
console.log(await db.deleteAccount({ userId, dryRun: true }));

// 3. Sanity-check the counts against what you expect for this person.
//    A count of 0 across the board means you have the wrong uuid.

// 4. Execute.
const result = await db.deleteAccount({ userId });
console.log(result);
```

**Read `result.complete`, not `result.deleted`.**

`deleted` only says the run happened. **`complete` is the field that licenses you to
tell a person their data is gone** — it is true only when every table succeeded AND
the auth row was de-identified.

- `result.complete === true` → done. Reply to the user.
- `result.complete === false` → **PARTIAL. Do not tell the user it is complete.**
  `result.failures` names each table and its error. Re-run `deleteAccount` for the
  same user — every step is idempotent and safe to repeat. If it fails again,
  escalate rather than closing the ticket.
  - ⚠ **A retry may not be able to finish the email-keyed cleanup.** If the run got
    as far as de-identifying, the email is already gone, and `bypass_allowlist` /
    pre-auth `interest_signups` rows can no longer be found by it. Recover the
    address from the original support@ thread and clear those two by hand.
- `result.counts` is your record of what was removed. Keep it with the ticket.

## After

- Reply within the 30-day window §8 promises. Sooner is better: deletion is
  immediate, so there is no reason to sit on it.
- Note the date and the `userId` in the support thread. That record is the evidence
  the request was honored.

---

## ⚠ The instructor case — stop and think

`deleteAccount` deletes `courses` where the user is the owner, and a course delete
**cascades its enrollments**, which belong to other students. For a learner account
this is zero rows and does not matter. For an **instructor** account it destroys
other people's enrollment records.

The dry run raises this for you: if the user owns any course, `result.instructorWarning`
is a non-null sentence saying so. **If it is set, stop** and hand the course to another
owner first, or get Taylor's ruling. Do not run it blind.

## Known floors

- **The table lists in `db.js` are keyed by name.** A new table holding user content
  joins the leak silently, with no error and no failing test. Re-run the enumeration
  query in `pilot_hub.md` whenever a migration adds a user-scoped table.
- **Anthropic's side is not reachable.** We do not have Zero Data Retention (packet
  §6), so content already sent to the API persists under their retention, up to
  2 years if flagged. The policy does not promise otherwise, but do not tell a user
  "every copy everywhere is gone."
- **This has never been run against a real account.** The first one should be a test
  account Taylor creates for the purpose, watched end to end.
- **Migration 096 is written but NOT YET APPLIED.** Until Taylor applies it,
  `deleteAccount` will delete the content and then fail at the de-identification
  step with "function does not exist" — `complete` will be false. Apply it first.
- **`auth.audit_log_entries` is empty on this project** (verified 0 rows
  2026-08-28); Supabase prunes it. The scrub covers it anyway, keyed on the email
  in `payload`, so it stays correct if that ever changes.

## Why no button

Policy §9.1 promises deletion *by contacting us*, not a self-service control.
A documented procedure honors that exactly. A button is a separate decision with a
worse failure mode — an irreversible destructive action, one misclick from a
learner's whole history, with no identity check in front of it. If it ever ships it
needs its own spec, a confirmation flow, and its own review.
