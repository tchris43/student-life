# Pitch coverage — paywall surface

Questions banked for future Lightning Watch sessions on paywall code. Per Lightning Watch silent-logging protocol: I append unasked questions here at end-of-session rather than dumping them to Taylor. Future paywall-touching sessions PULL one in-the-moment per Lightning round (not a list).

**Why silent logging:** when questions are surfaced as a checklist, Taylor goes into rapid-fire-clear mode. That kills the in-the-moment stakes that makes Lightning work. Logged-and-pulled keeps each question one-at-a-time. Origin: Taylor 2026-05-19 — "I'll be prone to just doing rapid fire answering for the questions that could have been asked."

**Format:** `[date logged] [question] — [source: real-Reynolds / real-Scott / real-Bean / synthetic-{topic} / real-{name}]`

---

## Unasked from 2026-05-19 Lightning session (Phase 2B paywall implementation)

These were end-of-session dump in the original Lightning trial; Taylor rapid-fire answered all 3 (family right on each, nuance wrong on each). Pulling fresh in a future session:

- [2026-05-19] If Stripe webhook signature verification has a bug, what's the worst-case harm + how would you mitigate? — synthetic-security
  - First-attempt answer 2026-05-19: "attacker could pretend to be stripe and could steal people's account info"
  - Eval: family right (yes, signature verification is critical), specific attack wrong (real attack = attacker POSTs fake `checkout.session.completed` with their own user_id → free credits/bypass for themselves; it's fraudulent credit grants, not data exfil)
  - Worth a reinforcement question on next pull: *what's the simplest mitigation that closes ~all of the attack surface?* (answer: HMAC verify the Stripe-Signature header against STRIPE_WEBHOOK_SECRET on every webhook request, reject anything that doesn't match)

- [2026-05-19] What if a malicious user POSTs `consent: true` to /api/chat with a stolen session_id? — synthetic-security
  - First-attempt answer 2026-05-19: "they would cause supabase to store the session but they still wouldn't be able to see it without the access token"
  - Eval: partial credit (right that they can't READ the victim's transcript — RLS + no user-facing read endpoint). Missed: attacker CAN pollute the transcript, trigger end_intake on the victim's session → decrement the victim's credit, DoS via spam writes. Mitigation = session_id tied to user_id on every turn (`existingSessionMeta.userId === req.user_id` check on non-first turns)

- [2026-05-19] What if Supabase rate-limits us during a peak Reynolds demo moment? — synthetic-reliability
  - First-attempt answer 2026-05-19: "we would just have to wait it out"
  - Eval: that's what *happens*, not what to *do*. Real answer: defensive design — cache aggressively, use file-fallback paths (already exist in db.js!), Loom video backup (already in gameplan). Comprehension gap: the file-fallback paths in db.js exist specifically for this — worth surfacing during retroactive cold-read of db.js

---

## Banked for future sessions

Add new questions here as Reynolds / Scott / Bean ask real ones, or as I notice gaps during paywall-adjacent work.

- [empty — first real questions come after Demo 1 ships and Reynolds engages]

---

## Pull policy

When starting a Lightning Watch session that touches paywall code (gate, decrement, refund, Stripe, bypass), pull ONE question from this file before posing a synthetic in-the-moment question. Priority:
1. Questions from `real-Reynolds` / `real-Scott` / `real-Bean` (highest stakes)
2. Questions Taylor previously got nuance-wrong (reinforce understanding)
3. Synthetic-security (paywall is a security boundary)
4. Synthetic-reliability (demo-time UX matters)

After pulling, mark the question pulled-{date} and move it to a "previously asked" section so it doesn't recycle too fast.
