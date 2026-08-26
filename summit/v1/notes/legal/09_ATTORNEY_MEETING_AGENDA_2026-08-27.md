# Attorney Meeting — Agenda & Question List

**Christensen Harker LLC** · Prepared 2026-08-26
⚠ **THE 2026-08-27 CONSULTATION WAS CANCELLED.** The agenda and its ranking are still
current — only the date is stale. Reuse as-is when counsel is rebooked; the filename keeps
the old date so existing references do not break.
**Attending:** Taylor Christensen, Scott Harker

> **What this packet is.** Neither founder is a lawyer. Everything in the `notes/legal/`
> folder was drafted by the founders with AI assistance, specifically to **arrive with the
> business decisions already made** so that billable time goes to legal judgment rather than
> fact-gathering. **Every place a real legal judgment is required, we have left a question
> rather than writing a confident answer.** Please treat all terms as proposals to correct.

---

## 1. The company in 60 seconds

**Christensen Harker LLC** — Utah domestic LLC, filed **2026-07-22**, EIN obtained same day.
Two members: **Taylor Christensen** (application, database, infrastructure) and **Scott
Harker** (pedagogy, prompts, scoring design). Member-managed. Business bank account open.
**Pre-revenue — $0 collected to date.**

**Product:** **Summit** — an AI-assisted learning tool that withholds answers and pushes
students to build their own understanding, then scores how they reasoned. Built on a
third-party model API (Anthropic Claude). A second product, **Momentum**, is Taylor's
separately and is excluded from the company.

**Near-term:** a **voluntary, ungraded** pilot in a university CS111 course this fall, with
a paid student tier (~$10–15/semester via Stripe) intended to follow.

---

## 2. The four things we need, in priority order

| # | Item | Status | Document |
|---|---|---|---|
| **1** | **BYU assignment review** | Real document, **circulating for signature** | `07_BYU_Assignment_review_notes.md` |
| **2** | **Operating agreement** | None executed; **terms decided, ready to draft** | `05_Operating_Agreement_termsheet_DECIDED.md` |
| **3** | **IP assignment, founders → LLC** | None exists | `06_IP_Assignment_founders_to_LLC_draft.md` |
| **4** | **Pilot understanding with the professor** | Draft one-pager | `08_Reynolds_Pilot_Understanding_draft.md` |

**Why item 1 is first.** It is the only document with a **pending signature**, a **live
deadline**, and a **price of 10% of the company**. Items 2–4 we control and can take at our
own pace.

---

## 3. 🔴 PRIORITY QUESTION — does BYU own our core technology?

BYU Technology Transfer has sent a **Software Assignment Agreement** (effective 2026-08-04,
circulating for signature) assigning "Summit Proficiency" to the LLC in exchange for **10% of
units, anti-dilution floor 2%, no royalty.** §6.1 warrants that BYU owns the technology.

**But the invention disclosure we ourselves filed (#2026-144) states that we were paid as BYU
Research Assistants from a donor-backed fund and that _no IP-assignment agreement was
signed_.** We also paid our own API, hosting, and hardware costs.

1. **Does BYU's IP policy attach to RA work absent a signed assignment?** Does BYU actually
   own this?
2. **If ownership is doubtful, what are our options** — sign for certainty, negotiate the
   percentage, or seek an acknowledgment instead of an assignment? **What is the risk of
   each, including the relationship risk?** BYU is also our pilot customer.
3. Are we better off signing a possibly-unnecessary agreement for a clean chain of title than
   litigating this later?

---

## 4. 🔴 The reversion clock

**§3.2:** the technology **reverts to BYU** if there is no *"Commercial Release"* **or** under
**$100 gross revenue** within **12 months of 2026-08-04** — i.e. by **2027-08-04**. We have
**$0 revenue**, and **"Commercial Release" is not defined anywhere in the agreement.**

4. Can we sign a clause that terminates our ownership on a term nobody defined? How should
   "Commercial Release" be defined?
5. Is the trigger conjunctive or alternative? Should the 12-month clock run from **signature**
   rather than the backdated effective date?
6. **If reversion happens, what survives** — including our own founders-to-LLC assignment?
7. **§3.1** carries a derivative-works clawback on uncured material breach. What is "material,"
   what is the cure period, and how far does "derivative works" reach after a year of building?
8. Does BYU's 10% carry **any governance rights** — vote, consent, information — or is it
   purely economic? We have assumed purely economic and have not verified it.
9. Cleanup from the deleted royalty clause: **§1.1 cross-references the wrong section for the
   equity assignment**, and §7.2 and §2.1 still reference payments that no longer exist.

---

## 5. 🟡 Operating agreement — decided terms, needing mechanics

**No operating agreement was executed at formation.** The founders have decided the business
terms; we need them turned into an enforceable instrument.

**Decided:** cap table **45 Taylor / 45 Scott / 10 BYU** · **3-year vesting** ·
**start backdated to ~April 2026** (actual start of work) · **15% immediate vest** · **no
cliff** · departure = keep vested, forfeit unvested, **company buyback right at its option** ·
deadlock = **split decision domains** (Scott: pedagogy/product; Taylor: technical/infra) then
mediation, **no shotgun clause** · **Momentum excluded** · expenses reimbursed, not converted
to capital · **no founder salary** for now.

10. **How is vesting mechanically implemented for an LLC membership interest** rather than
    corporate restricted stock? Repurchase right on unvested units? Profits interest?
11. **Tax treatment of the backdated start plus the 15% immediate vest** — is there an
    **83(b)-equivalent election, is there a deadline, and have we already missed it?**
12. What **fair-value formula** for the buyback is enforceable and cheap to administer for a
    pre-revenue two-member LLC?
13. Is a **domain-split deadlock mechanism** enforceable and specific enough to be useful?
    What is the fallback if mediation fails?
14. Does BYU's **2% anti-dilution floor** need protective language in the operating
    agreement, and how does it interact with a future raise or option pool?
15. With a **45/45/10** cap table, **what majority amends the operating agreement?**
16. **Tax election** — pass-through vs. S-corp. (May be a CPA question; flagging so it does
    not fall between the two.)

---

## 6. 🟡 IP assignment — and the AI-authorship wrinkle

Nothing has ever been assigned from either founder to the LLC. The actual asset is the
**prompts, pedagogy encoding, scoring rubric, and curriculum method** — authored by two
individuals, currently owned by them personally.

A substantial portion of the **application code** was written with AI assistance. Under
*Thaler v. Perlmutter*, purely AI-generated material is not copyrightable.

17. **How should the assignment handle AI-assisted authorship** without overclaiming
    copyright in AI output or accidentally disclaiming the human-authored parts? Is a
    catch-all "all rights to the extent they exist or later arise" the right instinct?
18. Is **trade secret** the correct primary protection? The disclosure states no patent is
    contemplated. What must we actually *do* to maintain trade-secret status?
19. **One joint assignment or two separate instruments**, given the founders' contributions
    are differently characterized?
20. Does assigning **pre-formation work** (April–July 2026) need different mechanics, and are
    there tax consequences to contributing IP for membership interests?

---

## 7. 🟢 The pilot — is our read correct?

The fall pilot runs **without** a formal institutional privacy review, on the basis that
student use is **voluntary and ungraded** and that anything the professor sees above a
completion baseline is **shared by the student's own choice**. A roster-linked dashboard and
required/graded use are deferred.

21. **Is that read correct, or too optimistic?** This is the load-bearing assumption of the
    entire pilot and we would rather be told now.
22. Is a **signed letter of understanding** with the professor the right instrument, or does
    a signature make it look more like a contract than intended?
23. Students **cannot fully revoke** — a participant can never drop below "completion," so the
    professor always sees *that* they took a scan. Does that need clearer consent language?
24. Any exposure from the professor uploading **his own course material** to a third-party AI
    provider?

---

## 8. 🟢 Consumer-facing terms — lower priority, flagged for scope

Our published Terms, Privacy Policy, and Refund Policy are **dated 2026-05-21 and are stale** —
they predate the professor-facing feature entirely and none of them mentions an instructor.
Corrected drafts exist but are **not** part of this meeting's priority.

25. **Scope question:** should you review these now, or is it reasonable to correct them
    ourselves and have you review at a later engagement? They bind going forward rather than
    backward, which is why we have ranked them last.
26. Enforceable **limitation-of-liability cap** for a low-priced consumer AI product that can
    state something incorrect to a student?
27. One-time vs. auto-renewing billing — which **auto-renewal disclosure laws** apply?
28. Do we need **insurance** (general liability / E&O / cyber) before onboarding paying
    students, and at what point?

---

## 9. Facts we can confirm on request

- No revenue collected; business bank account open; Stripe not live under the LLC yet
- All model calls send **no name, email, or account identifier** to Anthropic
- Uploaded file contents and filenames **are** sent to the model verbatim, unscrubbed — in the
  pilot the uploader is the professor, uploading his own material
- Anthropic's commercial terms: retained data not used for training without permission; **Zero
  Data Retention available on request** — we intend to request it
- Data rests in Supabase (US); hosting on Render; payments via Stripe
- Self-service session deletion exists; **account-level deletion does not yet exist**
- All users are 18+ (the model provider's terms require it)

---

## 10. What we are NOT asking for

Not asking you to review everything. The ranked list above is deliberate. If time runs short,
**sections 3 and 4 are the ones that cannot wait** — they carry a pending signature, a
deadline, and 10% of the company.
