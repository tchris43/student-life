# Legal package — index, ownership, and where each thing goes

**Created 2026-08-27.** One row per document: what it is for, who receives it, where
it must end up, and whether Taylor has read it. Start here.

> ## ⚠ Open operational item — the support address is receive-only
>
> **`support@summitproficiency.com` is live and forwards to both founders' inboxes**
> (Taylor 2026-08-27, Scott added 2026-08-27), and it is now the contact address printed
> in the Terms, the Privacy Policy, and the Reynolds understanding — including `08`'s
> claim that it "reaches both Taylor and Scott," which is now true.
>
> **Taylor cannot yet REPLY from it.** Gmail's "Send mail as" needs an SMTP username and
> an App Password, and the App Password screen was not findable — it is hidden until
> 2-Step Verification is switched on (Google Account → Security → 2-Step Verification →
> then an "App passwords" entry appears at the bottom of that same page). The SMTP
> username is the full Gmail address, not the new one.
>
> **Consequence, and it is small but real:** a student or professor who writes to
> `support@` gets a reply from a personal Gmail address, which reads oddly on a legal
> contact and may look like a phishing bounce. Fix before students arrive, not before
> the pilot documents ship. **This is the only part still open** — Scott's forwarding
> landed 2026-08-27.

> ## ⚠ Open compliance item — Sentry contradicts a filed claim
>
> Error monitoring (Sentry) is merged and deployed but **SHIPPING DARK** — it is off
> unless `SENTRY_ENABLED` is set in Render, and it is not set, so nothing reaches Sentry
> today. The artifacts PDF sent to CES SOC on 2026-09-04 states in §3
> that there is **no analytics vendor**, and §7 commits us to disclosing a new
> subprocessor *before* it reaches a BYU course.
>
> **Do not set `SENTRY_ENABLED` until the disclosure email to Ben Burk has gone out** —
> switching it on without that breaks a written commitment to a security reviewer.
>
> The email is drafted and **NOT sent**, at
> `to_send/CESSOC_sentry_subprocessor_disclosure.md`. What Sentry would receive, what the
> log allowlist blocks, and everything still open are in
> `14_Sentry_monitoring_subprocessor_note.md`.

**Two facts that govern the whole package:**

1. **No attorney is being engaged** (Taylor ruled 2026-08-27). Every document was
   drafted assuming counsel would review it, so most still say "ask counsel about X."
   Those are now **accepted risks**, not open questions. `08` §7 has been converted;
   the rest have not.
2. **The defense is scope, not paperwork.** The pilot is deliberately small enough
   that the hard questions do not apply. The governing sentence: **Summit is not a
   BYU vendor here — it is a tool students choose to use, that happens to let them
   show results to their professor.**

---

## The ten things that must stay true

Hold every document against this list. Anything contradicting it is a finding.

- Summit is **not a university vendor**; the student is the one disclosing.
- Use is **voluntary**. **Results are never graded.** **Completion** may earn credit.
- An **alternative assignment** of comparable effort and equal credit always exists.
  It should be whatever the professor would have assigned anyway.
- **Paid features are never part of the credit** and are never professor-recommended.
- The professor sees **student NAMES** on the completion list.
- **The student alone** chooses their sharing level. The professor sets nothing.
- Three rungs — completion / aggregate / named. **Completion is a floor** nobody can
  drop below once they begin.
- **No roster** ever reaches Summit.
- **No attorney has reviewed any of this.**
- Four triggers end the posture and require BYU's review first: required use with no
  alternative · grading results rather than completion · a roster arriving · the
  professor setting sharing on students' behalf.

---

## READ PROPERLY — the three that carry the pilot

### `08_Reynolds_Pilot_Understanding_draft.md`
**Purpose:** the scope of the pilot on paper instead of in two people's memory.
**Goes to:** Prof. Reynolds. He signs it.
**Lives:** here as source; a `.docx` beside it is the sending format.
**Status:** UPDATED 2026-08-27 with the credit route, the paid-features line, the
named-roster disclosure, the four triggers, and §7 converted to accepted risks.
**Taylor read:** ☐

### `11_FERPA_non_involvement_checklist.md`
**Purpose:** *why* the posture holds. The reasoning behind everything else.
**Goes to:** nobody. Internal to Taylor and Scott.
**Lives:** here, permanently.
**Why it matters most after 08:** this is what you would defend if a department chair
asks "how is this allowed?" If you only fully internalize one document, this one.
**Status:** predates today's rulings — check it against the ten points above.
**Taylor read:** ☐

### `CANONICAL_privacy_policy.md` ⭐
**Purpose:** the student-facing description of what happens to their data.
**Goes to:** every student. **Ships publicly.**
**Lives:** must be deployed to `public/legal/privacy.html`, which still holds a version
dated 2026-05-21 that never mentions a professor at all.
**Status:** RECONCILED 2026-08-27 from Scott's draft as base. **Supersedes
`04_Privacy_Policy_draft.md` and Scott's `shared_files` version** — read only this one.
The in-file reconciliation note was deleted 2026-08-27 so the file is publish-clean; the
provenance and the blockers it carried are preserved here instead.

**Provenance:** base is Scott's draft (more complete on subprocessors, retention, EU/UK
and California rights, COPPA, cookies, international transfers). His §5.2 and §7.1
described an enrollment-based sharing model the code does not implement; that was
rewritten. Three facts he omitted are now stated: the professor sees **NAMES**,
revocation takes effect **on next load** not instantly, and a student who began while a
material shared nothing stays **permanently invisible**.

**Blockers before it can be published:**
1. ~~Effective date, site URL, notice address~~ ✅ RESOLVED 2026-08-27/28:
   effective **August 28, 2026**, site **summitproficiency.com**, and **no mailing
   address at all** — §16 now names the email and carries no address placeholder.
   Privacy contact email is `support@summitproficiency.com`, a personal Gmail used as a
   stopgap. A business address on a real domain should replace it before the pilot
   ships; a legal notice channel that is a founder's personal Gmail is the kind of
   detail a department reviewer notices.
2. **Retention numbers** in §8 — pick what you actually keep to, not a range. STILL OPEN.
3. ~~Analytics~~ ✅ RESOLVED 2026-08-27: **none.** Verified in code — no GA/gtag,
   Plausible, PostHog, Mixpanel, or any analytics vendor; the only cookie in the
   codebase is the admin-only `summit_draft_optin`, and auth rides Supabase local
   storage. §5.1 and §10 now state plainly that there is nothing to opt out of.
4. ~~Zero Data Retention~~ ✅ RESOLVED 2026-08-27: **not available to us.** §4.3 now
   says so affirmatively rather than promising a discard we cannot deliver.
5. ~~§7.2 asserts a name the probe never collected~~ ✅ RESOLVED 2026-08-27 — but note
   it resolved to a **third** answer, not either of the two anticipated. The probe now
   asks on the start screen and blocks until answered, with **name or Anonymous** as a
   deliberate two-option choice (`public/probe.html` `#testerNameInput`; roster fallback
   pinned by `tests/unit/probe-roster-name.test.js`). So "your professor always sees
   your name" was false in the *other* direction too. §7.2 was rewritten to describe
   the actual choice, and the completion-rung table row now reads *"the name you gave —
   or 'Anonymous' if you chose that."*

   ⚠ **This interacts with the Reynolds credit term.** An anonymous completion cannot be
   credited, because the professor cannot award credit to a row he cannot identify. §7.2
   of the policy now says so and routes those students to the alternative assignment.
   `08` **§4** already said it in full — the gap was that **§2.3, the credit term
   itself**, did not point at it, so a professor reading the clause he is agreeing to
   would not reach the consequence. Fixed 2026-08-27: §2.3 now carries the consequence
   and points to §4. `08` §4 was also corrected — it described the name as "optional free
   text a student may leave blank," which is no longer the mechanism.

**§7 was re-reconciled 2026-08-27** against the class-misconceptions rulings of
2026-08-26: a new **§7.3** states that the aggregate rung carries the class
misconception map, that only a short neutral label crosses (never the learner's own
words), and that it is withheld below **2 students per concept / 5 opted-in completers
per material**. Subsections renumbered accordingly. Lowering either threshold, or adding
a field to that view, is a **consent change** — re-rule it, do not treat it as display.

**Taylor read:** ☐

### `CANONICAL_terms_of_service.md` ⭐
**Purpose:** the terms students accept. **Ships publicly** to `public/legal/terms.html`
(live version also dated 2026-05-21).
**Status:** RECONCILED 2026-08-27 from Scott's draft as base. **Supersedes
`03_Terms_of_Service_draft.md` and Scott's `shared_files` version — read only this
one.** The in-file reconciliation note was deleted 2026-08-27 so the file is
publish-clean; the provenance and the blockers it carried are preserved here instead.

**Provenance:** base is Scott's draft — it carries credits and refunds, DMCA, acceptable
use, warranty disclaimers, liability caps, indemnification, and arbitration, none of
which a from-scratch rewrite would have matched. His §2(b), §3.3, and §14 described an
**enrollment** model Summit does not implement (no enrollment, no roster, no
instructor-set visibility); §14 was rewritten to state the actual model and **must stay
identical in substance to §7 of the Privacy Policy** — change one, change the other.
§7.4 adds the pilot posture: voluntary, results ungraded, paid features never required
for credit. **NOT LEGAL ADVICE. No attorney reviewed this** (Taylor ruled 2026-08-27).

**Reynolds-note protections folded in 2026-08-27** so the public terms carry what the
professor agreement already promised: **§8.6 (new)** — the Service cannot prevent a
student copying, screenshotting, or forwarding a professor's material, and the Company
is not liable for it; that expectation belongs in the professor's course policy where it
is enforceable. **§8.3** now adds that uploads are never inspected for
ownership/licensing and the Company is not liable for material an uploader had no right
to share. Inaccurate output (§5, §16) and no-grade-guarantee (§6) were already covered.

**Blockers before it can be published:**
1. ~~Effective date, site URL~~ ✅ RESOLVED 2026-08-27/28: effective
   **August 28, 2026**, site **summitproficiency.com**. Legal contact email is
   `support@summitproficiency.com`, matching the Privacy Policy.
2. ~~Notice address~~ ✅ RESOLVED 2026-08-28: **there is no mailing address in the
   document.** §20 and §23 name the email only. A ToS does not require one, and the
   only address on file was the registered agent's — a home address (Taylor's parents),
   which invites service and mail to a house. **The one thing still bought by having an
   address:** registering a DMCA agent with the Copyright Office, which is what would
   make §8.5's safe harbor real. Not needed to publish; revisit if uploads of
   third-party material become a live problem.
3. ~~Refund window~~ ✅ RESOLVED 2026-08-28: **30 days** (§10.5). The *window* matches
   the refund page and always did.

   ✅ **RESOLVED 2026-08-28 (second ruling, same day) — the Terms now match the refund
   page.** §10.5 was rewritten so a purchase is refundable in full within 30 days
   **including consumed Credits**, with the anti-abuse line kept and a terminated-account
   carve-out added so §10.5 and §15.3 agree. Taylor ruled it after considering and
   rejecting a tiered cap; the reasoning is worth keeping because it will come up again:
   the "a session broke after they'd spent a lot" case is **§10.4** (automatic credit-back
   for our own technical failure), not a refund at all, so capping refunds would not have
   covered it. A partial refund is also the most chargeback-prone outcome there is —
   Stripe's dispute fee alone exceeds a $10 pack — and `profiles.credit_balance` is a
   single fungible int with no per-purchase lots, so a tiered rule would need new
   plumbing. **Revisit trigger, not a feeling:** more than 2 refunds after ≥80%
   consumption, or refunds above 10% of purchases; both are queryable from
   `credit_refunds_owed` where `reason = 'stripe_refund_after_partial_use'`.

   *History — what the contradiction was:*
   §10.5 as published says *"Credits already consumed are not refundable."*
   `public/legal/refund-policy.html` has promised the opposite since 2026-05-21 —
   *"even if you've used some of the credits. No questions asked."* Both are live; a
   student can read both today and they disagree about whether the money comes back.
   Ambiguity in a consumer contract is construed against its drafter, so the practical
   answer is already the refund page's — the Terms just fail to say so.

   Amended on the grounds that maximum exposure is $10 a head, a stingy policy costs more
   in support email than it saves, and the fall pilot's second hypothesis is *"students
   pay"* — a no-questions promise is a conversion instrument, and hedging it would have
   made a weak conversion number unreadable.
4. ~~Arbitration and class-action waiver~~ ✅ RESOLVED 2026-08-27: **keep §21.2–21.4
   as written.** Scott flagged them for counsel; none came, so Taylor ruled it as an
   accepted risk after reading them. Reasoning: the class-action waiver is the only
   thing standing between a $10 product and a bundled suit worth real money, the
   arbitration clause is most of what makes the waiver worth having (keep or drop them
   together — keeping §21.4 alone is incoherent), and §21.5 still leaves small-claims
   court open so a student with a genuine grievance has a forum. This is the
   conventional consumer-app default. **Not a blocker anymore.**

   ⚠ **The ruling did not match the file, and nobody noticed for a day.** Scott's draft
   carried an instruction — *"if you drop arbitration, delete §21.2–21.4 and keep
   §21.5."* The reconciliation took that path: binding arbitration and the class-action
   waiver were deleted and the remainder renumbered. So when Taylor ruled "keep
   §21.2–21.4 as written" the numbers pointed at informal-resolution, Utah-courts, and
   the one-year limit — the fallback clauses, not the thing he was ruling on. The ruling
   read as a no-op change and was committed as one (`baa12a2` touches only this index).
   **Restored 2026-08-27** from Scott's draft verbatim: binding arbitration, the
   class-action waiver, the court carve-outs, the one-year limit. §21.1's reference to
   the Federal Arbitration Act had been stripped along with the clause it existed to
   support, and is back.

   **Generalize it:** a blocker written as a section *number* survives an edit that
   changes what the number points to. Quote the clause, not the numeral. The other ToS
   blockers on this list were phrased the same way — worth re-reading them against the
   text rather than the numbering.

   ✅ **30-day opt-out ADDED 2026-08-27** (Taylor ruled yes) as **§21.5**, pushing the
   carve-outs to §21.6 and the one-year limit to §21.7. A user may opt out of arbitration
   and the class-action waiver within 30 days of first accepting the Terms, by email, with
   no form, no fee, and no consequence to their account; opting out routes them to the
   Utah courts instead. **Why it is worth having:** an opt-out is one of the main things
   courts look at when deciding whether a consumer arbitration clause was unconscionable,
   so it makes the clause it appears to weaken considerably more likely to survive. At
   pilot scale essentially nobody will use it. Numbering within §21 has now shifted twice
   in one day — check any cross-reference before trusting it.
5. **Under-18 users.** §3.1 sets 18+, with 13–17 only under adult consent. University
   students are almost all adults, so this is likely fine — but if Summit is ever
   pointed at a high-school course, this section breaks first.
**Taylor read:** ☐

### `CANONICAL_refund_policy.md`
**Purpose:** how refunds actually run, in plainer language than §10 of the Terms.
**Ships publicly** to `public/legal/refund-policy.html`.
**Status:** NEW 2026-08-28. **The page it replaces was hand-maintained**, which is why it
sat at "Effective: 2026-05-21" naming no entity and a personal gmail address for three
months, and why nobody noticed it disagreed with the Terms about the one thing a customer
would actually argue over. It is generated now, from here.

**What carried over unchanged:** the 30-day window, the full refund to the original
payment method, the balance-to-zero rule, the 2-business-day/5–10-business-day timing,
the repeat-purchase-then-refund anti-abuse line, and the terminated-account carve-out.
**Substance was preserved deliberately** — this pass was staleness and provenance, not a
change to what a student is owed.

**What changed:** operator is Christensen Harker LLC, contact is
`support@summitproficiency.com` (was a personal gmail), effective date 2026-08-28. The
"a lawyer will review this before broader pilot launch" banner was **removed** — counsel
was cancelled 2026-08-26, and both other public pages already say no attorney reviewed
them. Leaving it up was a claim about the document's own provenance that had stopped
being true.

**Added cross-references, because the pages were disagreeing by omission:** §10.4 of the
Terms (a session that fails on our side is credited back automatically — the faster
remedy, and the page never mentioned it) and §10.9 (a chargeback on a legitimate charge
may suspend the account — the page invited students to chargeback without saying so).

✅ **The consumed-credit contradiction with ToS §10.5 was resolved later the same day** by
amending the Terms to match this page — see blocker 3 under the Terms above. This page
still promises exactly what it always promised; the Terms changed, not it.

**Taylor read:** ☐

---

## SKIM

### `03_Terms_of_Service_draft.md`
**Purpose:** the terms students accept. **Ships publicly** to `public/legal/terms.html`
(live version also dated 2026-05-21). **Taylor read:** ☐

### `02_Pilot_Agreement_draft.md`
**Purpose:** unclear — it may duplicate or contradict `08`.
⚠ **RESOLVE THIS FIRST.** Two pilot agreements is a real hazard: the wrong one gets
sent, or they disagree and both are signed. Decide which is canonical and mark the
other superseded. **Taylor read:** ☐

---

## FOUNDER-SIDE — does not gate the pilot, but hardest to unwind later

These are the documents where having no attorney is genuinely expensive. They do not
block students, so they run on their own clock — but do not let them drift past the
point where money is real.

### `01_LLC_and_Founders_Agreement_termsheet.md`
**Purpose:** the deal between Scott and Taylor — split, vesting, what happens if
someone leaves. **Goes to:** Scott. Both sign. **Lives:** with the LLC's records.
**Blocks:** taking student money. Payments currently route to Scott's personal bank.
**Taylor read:** ☐

### `05_Operating_Agreement_termsheet_DECIDED.md`
**Purpose:** how Christensen Harker LLC governs itself.
**Goes to:** Scott. Both sign. **Lives:** with the LLC's records. **Taylor read:** ☐

### `06_IP_Assignment_founders_to_LLC_draft.md`
**Purpose:** assigns the prompts and pedagogy design — the actual asset — to the LLC.
Without it the company does not clearly own what it sells.
**Goes to:** Scott. Both sign. **Lives:** with the LLC's records. **Taylor read:** ☐

---

## BACKGROUND — read if a question comes up, not before

- **`07_BYU_Assignment_review_notes.md`** — notes on BYU's process. Internal.
- **`12_FERPA_counsel_memo.md`** — the FERPA reasoning long-form. Internal. The
  "counsel" in the title is now a misnomer; it is the founders' own memo.
- **`10_OIT_genai_policy_inquiry_draft.md`** — a drafted inquiry to BYU OIT.
  ⚠ **DO NOT SEND WITHOUT DECIDING.** Tier 1/2 does not require BYU's permission.
  Asking invites an answer you are not obliged to seek and creates a record that a
  question was raised. There are real arguments both ways — good faith and durable
  goodwill on one side, an avoidable "no" on the other. **This is a decision for
  Taylor and Scott, not a task to complete.**

---

## FROM SCOTT — the BYU IP track, and it is a SEPARATE CHAIN

`from_scott/` was missing from the first version of this index. It is not a subset of
the pilot work — it is a different track with its own clock, and it is unfinished.

**The short version: BYU has a claim on Summit, and unwinding it is in flight.**

- **BYU Invention Disclosure #2026-144 — "Summit Proficiency."** Filed with BYU's
  Technology Transfer Office. Inventors: Scott Harker, Taylor Christensen.
- **Software Assignment Agreement, BYU → Christensen Harker LLC.** Sent by Dave Brown
  (BYU Tech Transfer) 2026-08-17, effective 4 August 2026. The 5% perpetual
  commercialization fee was **deleted** — it assigns royalty-free. **Circulating for
  BYU approvals; NOT yet signed**, and to be signed only once the disclosure completes.
- **Funding of record: the BYU donor-backed Experiential Learning Fund, RA payroll,
  routed via Prof. Reynolds.**

### Why this matters more than it looks

**1. The IP chain has TWO links, and the founder assignment is only one of them.**
`06_IP_Assignment_founders_to_LLC` covers founders → LLC. But the work was BYU-funded,
so BYU → LLC is the *other* link, and it is the one still unsigned. Until it is, the
LLC does not cleanly own what it is selling — no matter what the founders sign between
themselves. **Do not treat `06` as closing the ownership question.**

**2. Reynolds is not a neutral evaluator, and it is more concrete than "he knows the
founders."** The funding that paid to build Summit was routed through him. A professor
offering course credit for a tool he helped fund is a conflict a department would want
disclosed by the founders rather than discovered later. It does not stop the pilot, and
nothing here is improper — but §2.4 of `08` should say it plainly, and Reynolds should
hear it from Taylor before he signs, not after someone else notices.

**3. Both primaries are missing from this repo.** What is here are Scott's summaries.
The real documents live on his machine:
  - `BYU  Scott and Taylor  draft assignment 2026-08-17.docx` — the actual agreement
  - `BYU_Invention_Disclosure_2026-144_Summit_Proficiency_FILLED.pdf` — the filed form
**Ask Scott for both.** Taylor should read the assignment he is a party to, in full,
before it is signed — with no attorney reviewing it, his own eyes are the only check.

**Files:** `from_scott/README.md` · `from_scott/byu_assignment_SUMMARY.md` ·
`from_scott/invention_disclosure_2026-144.md`
**Goes to:** nobody new — it is between Scott, Taylor, and BYU TTO.
**Taylor read:** ☐ summaries ☐ the two primaries

### ⚠ THREE MORE OF SCOTT'S DOCUMENTS ARE NOT IN THIS REPO AT ALL

Sent 2026-08-26, living only in the `shared_files` table of the shared-todos project:

| `shared_files` name | Size | What it competes with |
|---|---|---|
| `summit/v1/legal/summit_privacy_policy_DRAFT_2026-08-26.md` | 14.8k | `04_Privacy_Policy_draft.md` |
| `summit/v1/legal/summit_terms_of_service_DRAFT_2026-08-26.md` | 24.4k | `03_Terms_of_Service_draft.md` |
| `summit/v1/legal/summit_compliance_security_packet_2026-08-26.md` | 10.2k | nothing — new material |

**THE PROBLEM: there are now TWO privacy policies and TWO terms of service**, drafted
independently on each side, and nobody has reconciled them. Only one of each can ship,
and shipping the wrong one — or worse, shipping one while the other is what Scott
believes is live — is exactly the kind of thing that makes a policy unenforceable and
embarrassing at the same time.

**Resolve before anything is deployed to `public/legal/`.** Do not merge them by
instinct: pick a base, diff the other against it, and keep the differences
deliberately. Scott's are substantially longer, which usually means they cover more,
not that they are better fitted to what the code actually does.

The compliance/security packet has no counterpart here and is worth reading on its own
— it is the artifact list a BYU security review would ask for, which is tier-3 work
but useful to have banked.

---

## SUPERSEDED — no attorney is coming

Mark and ignore. Kept for history only.

- `00_LAWYER_BRIEFING_AND_AGENDA.md`
- `09_ATTORNEY_MEETING_AGENDA_2026-08-27.md`
- `13_counsel_outreach_and_package.md`

---

## NOT DOCUMENTS — the parts that live in the product

These carry the same obligations but ship as code, so they are easy to forget when
reviewing a folder of markdown.

| What | Where it lives | Status |
|---|---|---|
| Pre-Begin disclosure | `lib/probe-v2.js` `DISCLOSURE_NOTICES` + the Begin screen | Copy approved 2026-08-27, **not yet built** |
| The share-ask (three rungs) | the post-scan share control | Exists; **now load-bearing** — if every student stays at the floor the professor sees only names |
| Professor's privacy picker | `public/professor.html` create-probe form | **To be removed** — his control is a posture trigger |
| Scott's privacy statement | written by Scott | **Reachable from nothing.** Must be linked |
| Refund policy | `public/legal/refund-policy.html` | ✅ Regenerated 2026-08-28 from `reviewed/CANONICAL_refund_policy.md`, and ToS §10.5 now agrees with it on consumed credits |

---

## Reading log

Tick as you go. Nothing here is verified until Taylor has read it himself — no agent
pass substitutes, because the thing being checked is whether it matches what he
actually intends.

- [ ] 08 Reynolds Understanding
- [ ] 11 FERPA non-involvement checklist
- [ ] 04 Privacy Policy
- [ ] 03 Terms of Service
- [ ] CANONICAL refund policy + the amended ToS §10.5 (ruled 2026-08-28, read the text)
- [ ] 02 Pilot Agreement — and rule on whether it dies
- [ ] 01 / 05 / 06 founder-side
- [ ] Decide: send the OIT inquiry, or not
