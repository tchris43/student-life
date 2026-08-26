# Summit AI — Legal Briefing & Meeting Agenda

**Prepared for:** attorney consultation
**Prepared by:** Taylor Christensen (with drafting assistance)
**Date:** 2026-07-22
**Status:** DRAFT — discussion material, not legal advice. Every document in this folder is a non-lawyer draft meant to make the meeting efficient and give you a starting point to correct. Please treat all terms, numbers, and structures as proposals to be reviewed.

> ## ⚠️ SUPERSEDED FOR THE 2026-08-27 MEETING — use `09_ATTORNEY_MEETING_AGENDA_2026-08-27.md`
>
> This July document is kept for history. **Three of its facts are now wrong**, and reading it
> cold will mislead:
> - Scott's surname is **Harker** (confirmed 2026-08-26); "confirm last name" is resolved.
> - The founders' split is **45/45 with BYU at 10%**, not 50/50 — the BYU assignment
>   (effective 2026-08-04) postdates this document entirely.
> - **A business bank account exists and there is no revenue.** Anything here implying a
>   banking problem or a Stripe-to-personal-account arrangement is out of date.
>
> It also predates the **BYU Software Assignment** and **Invention Disclosure #2026-144**,
> which are now the highest-priority items. See `07_BYU_Assignment_review_notes.md`.

---

## 1. What the business is (30-second version)

**Summit AI** is an early-stage software product built by two founders, **Taylor Christensen** and **Scott [Harker — confirm last name]**. It has two parts:

- **Summit** — a Socratic AI learning tool. It never gives answers; it pushes students to generate their own understanding, then produces a research-backed "score + report" describing how the student is learning. Pedagogy is grounded in education science (Scott's domain).
- **Momentum** — a scheduling / life-management app (already live in the Chrome Web Store).

Under the hood the product calls a third-party large-language-model API (Anthropic's Claude). Students upload their own study material (PDFs, docx, etc.) and have conversational sessions; transcripts and a derived "score" are stored in a cloud database (Supabase).

**Near-term commercial context:** a BYU faculty member (Reynolds) has signaled that professors want exactly this kind of tool for Fall 2026. The current go-to-market is **student-pays** — roughly **$10–15 per semester** via Stripe Checkout — with department/institutional sales as a later path. We are in a pilot / validation phase with a small number of testers, moving toward real paying student users.

---

## 2. The three things we need help with

1. **Entity formation + founders' agreement** — form the LLC and paper the 50/50 Scott/Taylor split with vesting and IP assignment. (Draft term sheet: `01_LLC_and_Founders_Agreement_termsheet`.)
2. **Pilot agreement** — the terms under which professors and students participate in pilots (data, consent, no-warranty, not-for-grades, liability). (Draft: `02_Pilot_Agreement_draft`.)
3. **Paying-customer terms + financial liability** — Terms of Service and Privacy Policy for when students start paying, and understanding what we're on the hook for financially. (Drafts: `03_Terms_of_Service_draft`, `04_Privacy_Policy_draft`.)

---

## 3. 🔴 Top financial-liability questions (please prioritize)

1. **Go-live banking sequence (clean slate).** LLC is now formed + EIN obtained; a **Relay business account is in progress**. **Payments are NOT yet set up** — Stripe is not live and Scott has received nothing — so there is **no commingling yet**. Confirm the correct go-live sequence (business account → business Stripe → scale) and that nothing needs truing-up before the first dollar lands in the business account.
2. **Limitation of liability.** For an AI tool that can state something incorrect to a student, what liability cap and disclaimer language actually holds up? Is a "score" that a professor might rely on a source of additional exposure?
3. **Refunds, chargebacks, and subscription/auto-renewal law.** Is $10–15/semester a one-time charge or a renewing subscription? If renewing, what auto-renewal disclosure laws (e.g. state ARL statutes) apply? What refund policy protects us without inviting chargebacks?
4. **Sales tax.** Is SaaS taxable in Utah (and other states where students live)? Do we need to collect/remit? Does Stripe Tax cover it?
5. **Selling to a university.** If a BYU department eventually pays, what changes — procurement contract, data processing agreement, FERPA obligations, insurance requirements?
6. **Insurance.** Do we need general liability / professional liability (E&O) / cyber insurance before onboarding paying students? At what point?

---

## 4. 🟡 Data, privacy & compliance questions

1. **FERPA.** Once a transcript is tied to a student's name and course context, it may be "FERPA-adjacent." BYU policy restricts putting nonpublic institutional data into AI tools without security review. Does FERPA apply to us directly (we're a third party, not the school), and what do we need before a class-wide or department pilot?
2. **Student data / minors.** All testers are currently 18+. What do we need if an under-18 student ever uses it (parental consent / COPPA)?
3. **Third-party AI (Anthropic).** Student data is sent to Anthropic's API. What disclosure and data-processing terms do we need, and does Anthropic's data-use policy create obligations we must pass through to users?
4. **Uploaded copyrighted material.** Students upload textbook pages / course PDFs. What's our exposure, and how do we frame this as personal-study / fair-use in the ToS?
5. **Consent honesty gap (disclosed proactively).** Our app collects a "remember me / research consent" toggle, but the backend does not yet fully enforce the memory toggle. We're fixing it, but want to know the legal exposure of a UI consent promise the system doesn't yet keep.

---

## 5. 🟢 Entity / founders questions

1. **State + type.** Utah LLC, cheapest viable formation — is LLC right for a business built **to operate** (founders are **not currently pursuing a sale/acquisition**; a future sale is possible but not a goal)?
2. **Vesting.** We want 50/50 with vesting so a departing founder doesn't walk with half the company. Standard is 4-year vest / 1-year cliff — is that right for us, or shorter? How is vesting even structured in an LLC (vs a corp's stock)?
3. **IP assignment.** We need all product IP (code, prompts, pedagogy rubric, brand) assigned to the entity. Note: much of the code is AI-assisted — does that affect ownership/copyright, and how should the assignment language handle it?
4. **Roles / decision-making / deadlock.** Two 50/50 members — what deadlock-breaking mechanism do you recommend?
5. **Contributions.** To date contributions have been sweat equity + Taylor paying some costs. How should past/ongoing contributions and expenses be handled?
6. **Prior/related entities.** Momentum was formerly "upShift"; the learning tool was "learnHarder." Any cleanup needed for prior names/brands/Chrome Web Store listing ownership?

---

## 6. Current status snapshot (facts for the lawyer)

- **Entity:** ✅ **Christensen Harker LLC** — Domestic Utah LLC, filed 2026-07-22. Member-managed; registered agent is Taylor's mother at parents' Utah address.
- **EIN:** ✅ Obtained 2026-07-22 (CP 575 saved).
- **Bank/payments:** Stripe → Scott's personal account (unchanged). No business bank account yet — next operational step.
- **Founders' agreement:** verbal only (50/50 + vesting agreed 2026-05-26); nothing signed.
- **Users:** pilot/validation phase, small tester pool (friends/family + a few professors), all 18+. Not yet charging at scale.
- **Pricing intent:** student-pays ~$10–15/semester via Stripe Checkout.
- **Data:** transcripts + scores in Supabase (cloud). Student uploads. Data sent to Anthropic (Claude) API.
- **No ToS / Privacy Policy / Pilot Agreement currently published** — the drafts in this folder are the first pass.

---

## 7. Documents in this folder

| File | What it is |
|---|---|
| `00_LAWYER_BRIEFING_AND_AGENDA` | This document — overview + question list |
| `01_LLC_and_Founders_Agreement_termsheet` | Entity + 50/50 vesting + IP assignment term sheet |
| `02_Pilot_Agreement_draft` | Terms for professor/student pilot participants |
| `03_Terms_of_Service_draft` | Paying-user terms + liability/disclaimer language |
| `04_Privacy_Policy_draft` | Data handling, FERPA-adjacent, third-party AI disclosure |

**Bracketed `[...]` items** mark things the lawyer needs to confirm or we need to fill in (legal names, addresses, final entity name, final pricing).
