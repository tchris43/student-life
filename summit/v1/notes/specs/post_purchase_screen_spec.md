# SPEC — The post-purchase screen

**Status: DRAFT for Taylor to rule on. Nothing here is built.**
Drafted 2026-09-17 in the `billing-polish` worktree. Design only — the worktree
brief explicitly forbade implementing it.

**How to read this.** Claude drafted the parts that are verifiable fact (what the
product does today) and the parts that only have one sensible reading. Everywhere
a real product decision is open, it is marked **`[TAYLOR]`** and stated as a fork
with a recommendation, rather than laundered into confident prose. A spec with
visible holes is the correct output here; the holes are the point.

Two of the forks sit on the mandatory-stop list (what is charged, when a gate
fires). Those are marked and were deliberately not decided.

---

## 1. WHY — the value and the stakes

A student has just paid for Summit. This is the single highest-intent moment the
product ever gets from them: they have decided, they have committed money, and
they are looking at the screen waiting to be told what happens next.

Today that moment is spent on a receipt. The student sees a checkmark, a line
confirming access is active, and one button. Pressing it drops them into a blank
session with no more guidance than a returning user gets — and if they instead
navigate to their home screen, the headline there is *"Join a probe,"* which asks
them for an instructor's code. A self-serve subscriber does not have one. The
first thing the product says to a paying customer is a request for something they
cannot produce.

The stakes are concentrated rather than spread out. A subscription renews monthly,
so the whole question is whether this person comes back a second time — and the
strongest single predictor of that is whether they got real value in the first
session, which is decided in the sixty seconds after payment. A student who pays,
looks at a receipt, cannot tell what to do, and closes the tab has not churned
loudly. They have churned silently, and Summit finds out a month later as a
non-renewal with no signal attached.

There is a second, smaller stake: refunds and chargebacks. A customer who cannot
find the thing they bought does not always email support. Some go to their bank.

---

## 2. WHAT — the behavior contract

### 2.1 When this screen appears

Immediately after a successful payment, before the student reaches any other part
of Summit. It is the first thing they see as a paying customer.

It is the same moment the current confirmation screen occupies. **`[TAYLOR]`
Fork 1 — does this screen REPLACE the confirmation screen, or FOLLOW it?**
- **(a) Replace** — one screen that both confirms the payment and hands over the
  next action. **← Claude's recommendation.**
- (b) Follow — keep the receipt, add a second screen after it.

*Why (a):* the confirmation screen already has to handle a wait (see 2.2), and
splitting confirmation from direction means the student either clicks through two
screens to start, or gets the direction while still unsure the payment landed.
The receipt is not a destination anyone wants to linger on.
*Why (b) might win anyway:* it is a smaller change and leaves a working screen
working. If Taylor wants this shipped fast, (b) is the cheaper road.

### 2.2 The state it reads

Three things, all of which the product already knows at this moment:

1. **Whether the payment has been confirmed yet.** Confirmation arrives from the
   payment provider a moment after the student returns from checkout — usually in
   a second or two, occasionally longer. The screen must work during that gap.
2. **How the student arrived at Summit** — specifically, whether they came in
   through a diagnostic probe they have already completed, or from somewhere else.
   This is what makes the next action specific rather than generic.
3. **Whether they have any prior work in Summit at all** — a finished probe, a
   project, an earlier session.

### 2.3 What it shows

**A confirmation that the payment landed**, in wording that is true about what
they actually bought. It says a subscription is active; it does not use the word
"credits," which describes a product Summit no longer sells.

**One next action, and only one.** Not a menu, not a tour, not a feature list —
the student has already been sold. A second and third option here is what turns a
decided person back into an undecided one.

**`[TAYLOR]` Fork 2 — what IS the one next action?** This is the load-bearing
decision in the whole spec and it is genuinely Taylor's: it is a claim about where
Summit's value actually lands first, which is a pedagogy-and-product judgment, not
an engineering one.

- **(a) "Work on the gaps your probe found"** — if they arrived from a completed
  probe, send them straight into a session aimed at the specific gaps that probe
  identified. **← Claude's recommendation for anyone who has a probe.**
- (b) **"Start a project"** — send them into building a curriculum around
  something they are studying.
- (c) **"Start a session"** — today's behavior: an open session, no framing.

*Why (a):* it is the only option that is about **them** rather than about Summit.
The paywall's first promise is "a personal AI tutor that works through the gaps
your probe found," and most paying traffic arrives from a completed probe report —
the report is where the subscribe link lives. Delivering literally the promised
thing, immediately, is the strongest possible first session.
*Why (b) might win:* a project is the thing that brings someone back next week,
and (a) may be satisfying once and then over.
*The gap in Claude's reasoning, stated honestly:* whether a gap-targeted first
session or a project produces better second-week retention is a question about
Scott's pedagogy and about real learner behavior. Claude does not know it and did
not guess.

**`[TAYLOR]` Fork 3 — what does a subscriber with NO prior probe see?** Some
buyers arrive without one.
- **(a)** Offer to run a probe first, framed as "let's find out where you are."
  **← Claude's recommendation** — it is the same promise, one step earlier, and
  it produces the input the tutor needs.
- (b) Fall back to an open session.

### 2.4 What it must NOT show

- **Anything that sells.** No price, no plan comparison, no upgrade. They just
  paid. (The home screen already gets this right — its subscription strip stays
  silent for an active subscriber.)
- **A request for an instructor's probe code**, which a self-serve subscriber does
  not have.
- **A dead end.** Every state of this screen offers a way forward.

### 2.5 The spend cap — NOT DECIDED HERE

A subscription carries a soft monthly spend cap. Whether this screen mentions it,
and in what words, decides what a customer believes they bought at the exact
moment they bought it.

**`[TAYLOR]` Fork 4 — MANDATORY STOP (what is charged / when a gate fires).**
Deliberately not decided by Claude. Options span from saying nothing here (the
cap is disclosed in the terms and surfaced on the home screen when it is
approached) to naming it plainly on this screen. There is a real tension: silence
reads better and is what most subscription products do, but a customer who hits a
cap they were never told about at purchase has a fair complaint, and that
complaint is a chargeback. **Taylor rules. Claude has no recommendation here** —
this one turns on how Taylor wants to stand behind the cap, not on UX.

---

## 3. Acceptance criteria

Each is a pass/fail check against the running product.

**AC1 — the promise is kept immediately.**
GIVEN a student who completed a probe and has just paid,
WHEN the post-purchase screen finishes loading,
THEN it confirms the subscription is active AND offers exactly one next action,
AND that action names the probe's findings specifically rather than generically.

**AC2 — one action, not a menu.**
GIVEN any successful purchase,
WHEN the screen is displayed,
THEN exactly one primary action is offered. Secondary links (legal, support,
account) may exist but are visually subordinate and are not presented as choices
about what to do next.

**AC3 — nothing sells to a customer.**
GIVEN a student who has just paid,
WHEN the screen is displayed,
THEN no price, plan, upgrade or purchase prompt appears anywhere on it.

**AC4 — no instructor code is demanded.**
GIVEN a self-serve subscriber with no instructor-issued probe code,
WHEN they proceed from this screen,
THEN they reach a usable next step without ever being asked for a code.

**AC5 — the wording matches what was bought.**
GIVEN a subscriber,
WHEN the screen is displayed,
THEN it does not describe their purchase as "credits."

**AC6 — it is reachable only once, by design.**
GIVEN a subscriber who has already passed through this screen,
WHEN they next open Summit,
THEN they land on their normal home screen, not on this one again.
*(Depends on Fork 5 below.)*

---

## 4. Failure cases

**FC1 — payment confirmation is slow.**
GIVEN the payment provider has not yet confirmed the charge,
WHEN the student lands on this screen,
THEN the screen tells them the payment was received and is being confirmed, keeps
them informed while it waits, and never implies anything false about what they
bought.
*(The current screen already does this correctly and the behavior must survive.)*

**FC2 — confirmation never arrives.**
GIVEN confirmation has not arrived after a reasonable wait,
WHEN the wait expires,
THEN the student is still given a way into Summit rather than being stranded on a
spinner, and is told plainly that access will be active shortly.
*(Also already correct today. This is the state a real customer is angriest in,
and it is the one nothing can write to after the fact.)*

**FC3 — an account that did not pay lands here.**
GIVEN an account with access granted some other way — a beta code, an internal
bypass grant — that reaches this screen,
WHEN it is displayed,
THEN nothing on it claims a payment was made or describes a purchase that did not
happen.
*(A real bug of exactly this shape was fixed on 2026-09-17: a bypass account was
told it had "∞ (bypass) credits in your account." The new screen must not
reintroduce the class.)*

**`[TAYLOR]` Fork 5 — should a non-paying account reach this screen at all?**
- **(a)** No — redirect a bypass or code-redeeming account to its normal
  destination; this screen is for purchases. **← Claude's recommendation.**
- (b) Yes, with adapted wording.
*Note:* this is adjacent to the mandatory-stop list but is not on it — it changes
which screen an account sees, not who has access or what they are charged. Flagged
rather than decided because it interacts with Fork 1.

**FC4 — the student closes the tab immediately.**
GIVEN a student who pays and closes the tab without pressing anything,
WHEN they return to Summit later,
THEN they are not shown a purchase prompt, and they reach a usable state.
*(Open: whether the intended first action is offered again later, or lost. Falls
out of Fork 5 and AC6.)*

**FC5 — the student paid but has no prior work at all.**
GIVEN a subscriber with no completed probe, no project and no prior session,
WHEN the screen is displayed,
THEN it still offers exactly one concrete next action. It does not degrade to a
blank session or to the instructor-code home screen.
*(Behavior depends on Fork 3.)*

**FC6 — a second payment.**
GIVEN an account that already holds an active subscription,
WHEN a payment flow completes again for it,
THEN the screen does not imply a second subscription was created.
*(Second purchases are already refused upstream, so this is a belt-and-braces
case rather than a live path.)*

---

## 4b. Two open copy questions inherited from the 2026-09-17 fix

These came out of the intent-check on the bypass wording fix. They are about the
screen that exists TODAY, not the one this spec designs — but the new screen
inherits both, so they are parked here rather than lost.

**`[TAYLOR]` Fork 6 — what should a COMPED account's confirmation screen say?**
A bypass account now reads title "Full access", sentence "∞ (bypass) — unlimited
access is active on your account." Two things in that are debatable:
- The title was "Credits ready" before the fix and is now "Full access". The
  change was not strictly required by the bug and it was Claude's call to make
  it; the subscriber screen also uses the words "Full access" (in its sentence,
  under the distinct title "You are subscribed"). The two screens remain
  distinguishable — the ∞ marker is right there — but they are now closer.
- `(bypass)` is an internal term. The accounts that see it are Reynolds-forwarded
  professors, pilot participants, and Taylor's and Scott's own demo accounts.
  **Claude has no recommendation** on whether an external professor should read
  the word "bypass"; that depends on how Taylor wants a comped account framed.

*Both are pure copy — neither changes who has access or what is charged.*

## 5. Explicitly out of scope

- The price, and anything that changes it.
- Who gets access, and the rules of the bypass grant.
- The spend cap's value or when it fires — only what this screen *says* about it
  is in scope, and that is Fork 4, unruled.
- The home screen's own headline. It is named in §1 as evidence of the problem,
  but changing it is separate work.

---

## 6. Appendix — grounding (for whoever builds it)

Verifiable facts, so the builder does not re-derive them. Not part of the contract
above.

- Today's post-purchase screen is `summit/v1/public/onboarding/success.html`. It
  handles FC1 and FC2 correctly already (polls for confirmation, degrades to a
  "still processing" state with the way-forward button enabled).
- Its ready-state button goes to `/`, which is the session page, not the
  dashboard. The worktree row's phrasing ("dropped on the plain dashboard") is
  imprecise — but the substance holds: an unframed session is as blank a landing
  as the dashboard would be.
- The home screen's headline is "Join a probe" with an instructor-code field:
  `summit/v1/public/onboarding/dashboard.html`, around line 487.
- The home screen's subscription strip already stays silent for an active
  subscriber, which is the §2.4 "nothing sells" rule being honored elsewhere.
- Purchase state is readable from the existing credits endpoint, which already
  returns subscription status alongside balance and bypass — no new endpoint is
  needed for §2.2 items 1 and 3. Item 2 (how they arrived) may need something new.
- The paywall's stated promises, which §2.3(a) is built on, are Taylor's verbatim
  words and are not to be reworded: `summit/v1/public/onboarding/paywall.html`,
  the "What you get" list.
