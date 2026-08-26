# BYU → LLC Software Assignment — Review Notes

**Document under review:** "BYU  Scott and Taylor  draft assignment 2026-08-17.docx", sent by
**Dave Brown (BYU Technology Transfer)** on 2026-08-17. **Effective date 4 August 2026.**
**Status: circulating for BYU approvals. NOT YET SIGNED.**
**Prepared** 2026-08-26 for attorney consultation 2026-08-27.

> **NOT LEGAL ADVICE.** These are review notes by non-lawyers, prepared so counsel can go
> straight to the contested points instead of reading cold. **This is the only agreement in
> the set that is a real, near-final document with a pending signature** — everything else in
> `notes/legal/` is a draft the founders control. Treat it as the priority item.

> **Source note.** These notes are built from the founders' own summary of the agreement
> (`byu_assignment_2026-08-17_no-royalty_SUMMARY.md`) and from Invention Disclosure
> #2026-144. **Counsel should read the actual .docx**, which lives on Scott's machine —
> the full operative text has not been reviewed here.

---

## 1. The deal in one paragraph

BYU assigns "Summit Proficiency" (BYU Invention Disclosure **#2026-144**) to **Christensen
Harker LLC** in exchange for **10% of issued and outstanding units, with an anti-dilution
floor of 2%**. **No royalty** — a 5% gross-revenue commercialization fee that appeared in the
2026-07-28 draft was **deleted**, intentionally, confirmed both by line-by-line diff and by
Dave Brown's email. Founders retain ownership of the company.

**The no-royalty edit is a genuinely good outcome** and should not be reopened.

---

## 2. THE THRESHOLD QUESTION — does BYU own this at all?

**§6.1 — BYU warrants that it owns the Technology.**

But **Invention Disclosure #2026-144, §VI**, written by the founders, states:

> "Both inventors were paid as BYU Research Assistants through a donor-backed
> experiential-learning fund (administered via Prof. Reynolds); the only stated expectation
> was a thank-you note to the donor, and **no IP-assignment agreement was signed**."

It further notes that **Summit's API, hosting, and hardware costs were paid independently by
the inventors.**

So BYU is warranting ownership of technology whose ownership predicate — that RA work fell
within a scope of employment to which university IP policy attached — **was never
established by any signed instrument.** The founders' own summary flags this as "the deeper
question."

**Two possible worlds, and they lead opposite directions:**

- **BYU does own it.** Then the assignment is necessary, 10% is the price of a clean chain of
  title, and the company should sign — after fixing the items in §3 and §4 below.
- **BYU does not own it.** Then the founders already own it, and the company is about to
  transfer **10% of itself** in exchange for a release of a claim that may not exist.

**⚠️ This is the highest-value question in the entire legal package.** It is worth more
billable time than everything else combined, because the answer is worth 10% of the company.

**A caution against being too clever.** Even if the legal answer is "BYU probably doesn't own
it," there is a **relationship** consideration: BYU is the pilot customer, Reynolds is the
champion, and Dave Brown's office negotiated in good faith and removed the royalty. Counsel
should advise on the *legal* position; the founders decide what to do with it. **Ask counsel
for the risk picture, not just the entitlement.**

---

## 3. THE REVERSION CLOCK — a live deadline

**§3.2 — the Technology reverts to BYU if, within 12 months of the effective date, there is
no "Commercial Release" OR less than $100 in gross revenue.**

| Fact | Value |
|---|---|
| Effective date | **2026-08-04** |
| Reversion trigger date | **2027-08-04** |
| Gross revenue to date | **$0** (confirmed by Taylor, 2026-08-26) |
| "Commercial Release" | **UNDEFINED IN THE AGREEMENT** |

**Why this needs counsel now rather than later.** An undefined term controlling an automatic
reversion is exactly the kind of clause that gets litigated. "Commercial Release" could mean
a public launch, a paid launch, general availability, or something else. **The founders should
not sign a clause that can terminate their ownership on a term nobody defined.**

The $100 threshold is trivially low and probably clearable — but only if the paid pilot
actually charges someone before 2027-08-04, which is currently blocked by the unsigned
founder documents. **These two problems are connected.**

**Ask counsel:** define "Commercial Release" in the document; confirm whether $100 gross
revenue and a Commercial Release are conjunctive or alternative (the summary reads them as
alternatives — verify against the actual text); and consider whether the 12-month clock
should run from signature rather than the backdated 2026-08-04 effective date.

---

## 4. Other terms carried forward, reviewed and accepted as non-blocking

- **§3.1 — derivative-works clawback on uncured material breach.** Scott reviewed and accepted
  this. **Ask counsel** what counts as material breach and what the cure period is, since the
  clawback reaches derivative works — i.e. everything built on top since.

---

## 5. Cleanup left over from deleting the royalty (cosmetic, but fix before signing)

These are artifacts of removing the old §2.1 Commercialization Fee. All non-substantive; all
free to fix while the document is still open.

| Item | Problem |
|---|---|
| **§1.1** | Cross-reference still points to "Section 2.1" for the Equity assignment. Equity is now **§2.2**. |
| **§7.2** (audit) | Still references "payments hereunder" — there are no payments any more. |
| **§2.1** (taxes) | Same — references payments that no longer exist. |

**Do not sign with a broken cross-reference in the clause that assigns the equity.** It is the
kind of ambiguity that costs nothing to fix now and is expensive to argue about later.

---

## 6. Interaction with the founders' documents

- **Cap table.** The 10% must appear in the operating agreement. Founders are **45/45/10**,
  not 50/50. See `05_Operating_Agreement_termsheet_DECIDED.md` §1.
- **BYU's rights beyond economics.** The founders **assume** BYU's 10% is purely economic —
  no vote, no consent right, no information right. **This has not been verified against the
  actual document.** If BYU holds consent rights, the deadlock mechanism in the operating
  agreement is wrong.
- **Anti-dilution floor.** BYU dilutes to 2% and no further. This constrains any future
  issuance or option pool and should be reflected in the operating agreement.
- **Reversion vs. the founders' assignment.** If the technology reverts to BYU under §3.2,
  what survives of the founders-to-LLC assignment? See `06_IP_Assignment...` Q-F.

---

## 7. Questions for counsel, consolidated

1. **Does BYU actually own Summit?** RA payroll from a donor-backed fund, no signed
   IP-assignment, founders paid their own API and hosting costs. Does university IP policy
   attach by scope of employment anyway? *(§2 above — the 10% question.)*
2. **If ownership is doubtful, what are the options** — sign anyway for certainty and
   relationship, negotiate the percentage, or seek a written acknowledgment instead of an
   assignment? What is the risk of each?
3. **Define "Commercial Release."** Do not leave an automatic reversion keyed to an undefined
   term. *(§3.)*
4. **Reversion mechanics.** Conjunctive or alternative trigger? Should the 12-month clock run
   from signature rather than the backdated effective date? What survives reversion?
5. **§3.1 derivative-works clawback** — scope of "material breach," cure period, and what
   "derivative works" reaches after a year of development.
6. **§6.1 warranty** — how much protection does BYU's own ownership warranty actually give
   the company if the predicate turns out to be wrong?
7. **Does BYU's 10% carry any governance rights**, or is it purely economic?
8. **Fix the §1.1 / §7.2 / §2.1 cleanup items** before signature.

---

## 8. Recommended posture for the meeting

**Do not sign anything at the meeting.** The agreement is circulating for BYU's approvals, so
there is no pressure to countersign today. The goal for this meeting is to get counsel's read
on questions 1–3, which determine whether the company is negotiating or just executing.
