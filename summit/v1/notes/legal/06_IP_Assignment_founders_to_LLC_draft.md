# IP Assignment — Founders to Christensen Harker LLC (DRAFT)

**Assignors:** Taylor Christensen · Scott Harker
**Assignee:** Christensen Harker LLC, a Utah limited liability company
**Prepared** 2026-08-26 for attorney consultation 2026-08-27

> **NOT LEGAL ADVICE.** This is a non-lawyer draft written to give counsel a starting point
> and to make the founders' intent legible. The operative language must be written or
> corrected by an attorney. Where a real legal judgment is required below, it is left as a
> **question**, not answered.

---

## 0. Why this one matters more than it looks

The company's actual asset is not the web application. It is **the prompts, the pedagogy
encoding, the scoring rubric, and the curriculum decomposition method** — the things BYU
Invention Disclosure #2026-144 calls the "novel contribution." Those were authored by two
individuals. **Absent an assignment, they are owned by those two individuals, not by the
company** — which means the company cannot cleanly license, sell, or defend its own core
asset, and a departing founder could plausibly claim to walk away with half of it.

There is currently **no signed assignment of any kind** between either founder and the LLC.

---

## 1. The three-leg ownership chain (read this before drafting)

Ownership of Summit does not travel a single path. Counsel needs all three legs visible at
once, because **leg B changes what legs A and C can even say**:

| Leg | From → To | Status |
|---|---|---|
| **A** | Taylor Christensen → LLC | **Does not exist.** This document. |
| **B** | **BYU → LLC** | **Drafted, circulating, UNSIGNED.** Software Assignment Agreement, eff. 2026-08-04, 10% equity, no royalty. See `07_BYU_Assignment_review_notes.md`. |
| **C** | Scott Harker → LLC | **Does not exist.** This document. |

**The tension counsel must resolve.** BYU §6.1 warrants that **BYU owns the Technology** and
is assigning it to the LLC. But Invention Disclosure #2026-144, filed by the founders
themselves, states that they were paid as BYU Research Assistants and that **"no
IP-assignment agreement was signed."**

So either:
- **BYU does own it** (via employment scope / university IP policy attaching to RA work), in
  which case leg B is necessary, the 10% is the price, and legs A and C can only assign
  whatever the founders hold *outside* BYU's claim; **or**
- **BYU does not own it**, in which case the founders own it outright, legs A and C are the
  whole chain, and the company is about to pay 10% of itself for a release it may not need.

**The founders cannot answer this. It is the single highest-value question for counsel.**
See Q-A below.

---

## 2. What is being assigned

All right, title, and interest in the following, to the extent the Assignor holds it:

- **Source code** for Summit / "Summit Proficiency" — application, database schema,
  infrastructure.
- **Prompt content** — the agent prompts (fifteen, versioned, with developer and live
  variants and dated revision history) and the behavioral contracts between agents.
- **Pedagogy design** — the answer-withholding Socratic teaching architecture, the
  understanding-score rubric and gap taxonomy, the report formats, the source-to-curriculum
  decomposition method, and the fluency encoding and retrieval mechanism.
- **Written corpus** — specification documents, design notes, and the pedagogical framework.
- **Brand and identifiers** — names, logos, domains associated with Summit.
- **Data model** — jointly authored (Scott specified what the system must carry; Taylor
  designed how it is stored).

**Effective for work performed from ~April 2026 forward**, i.e. **including pre-formation
work**, so nothing built before 2026-07-22 is left sitting in personal hands.

---

## 3. What is expressly EXCLUDED

- **Momentum** (formerly "upShift") — a separate product authored solely by Taylor
  Christensen, excluded from the LLC per the founders' decision of 2026-08-26 and consistent
  with Invention Disclosure #2026-144, which excludes it by name.
- **The four public research literatures** the pedagogy builds on — Sweller (cognitive load),
  Evans & Stanovich (dual-process theory), Bjork (desirable difficulties), Ericsson & Kintsch
  (long-term working memory). These are **public research, cited and applied**. What the
  company claims is *the integration and its operationalization*, not the underlying science.

---

## 4. The AI-authorship limitation — deliberately under-claiming

A substantial portion of Summit's **application code** was written with AI assistance (Claude
Code). Under *Thaler v. Perlmutter* (D.C. Cir. 2023), **purely AI-generated material is not
copyrightable**; copyright requires human creative contribution.

**The founders' position, and the drafting instruction that follows from it:**

- The assignment should convey **the human-authored contribution** — the prompt content, the
  pedagogy design, the scoring rubric, the architecture and design decisions, and the written
  corpus. These were authored and directed by Scott and Taylor.
- The assignment should **NOT assert copyright ownership over material that is purely
  AI-generated**. Overclaiming invites a challenge to the parts that *are* solidly owned.
- The company's strongest protection for the AI-assisted portions is likely **trade secret /
  know-how**, not copyright — which is consistent with Disclosure #2026-144, which states
  Summit is being protected as know-how with no patent application contemplated.
- A **catch-all assignment of "all rights of whatever kind, to the extent they exist or later
  arise"** is probably preferable to an enumeration that implicitly concedes what is not
  owned. **This is a drafting judgment for counsel.**

---

## 5. Other terms for counsel to include

- **Further assurances** — assignors agree to sign whatever else is needed later (recordation,
  foreign filings, litigation cooperation).
- **Waiver of moral rights**, to the extent waivable.
- **Assignor warranties** — each assignor warrants their contribution is theirs to assign and
  does not knowingly infringe a third party. *(Note: this warranty is in tension with the
  unresolved BYU question in §1. Counsel should scope it accordingly.)*
- **No third-party code incorporated** — per Disclosure #2026-144. Vendored browser libraries
  are tracked in `public/lib/THIRD-PARTY.md`; no GPL/AGPL is in the dependency tree.
- **Third-party model APIs** — Anthropic Claude and Google Gemini are used under standard
  commercial terms; no proprietary material obtained under a restrictive transfer agreement.

---

## 6. Questions for counsel

**Q-A — the big one.** Did BYU ever acquire ownership of Summit? Both founders were paid as
BYU Research Assistants through a donor-backed experiential-learning fund administered via
Prof. Reynolds, and **no IP-assignment agreement was signed**. Does BYU's university IP
policy attach anyway by scope of employment? **If it does not, is the 10% equity assignment
necessary at all?** This determines whether the company is buying something it needs or
giving away 10% for a release it already had.

**Q-B.** Should legs A and C be **one joint assignment** signed by both founders, or **two
separate instruments**? Does the answer change given the founders' contributions are
differently characterized (Scott: prompts/pedagogy; Taylor: application/infrastructure; joint:
data model)?

**Q-C.** How should the assignment handle **AI-assisted authorship** without either
overclaiming copyright in AI output or accidentally disclaiming the human-authored parts? Is
the catch-all approach in §4 the right instinct?

**Q-D.** Does assigning **pre-formation work** (April–July 2026, before the LLC existed)
require different mechanics than post-formation work — and are there tax consequences to
contributing IP to an LLC in exchange for membership interests?

**Q-E.** Is **trade secret** the right primary protection given the disclosure states no
patent is contemplated? If so, what does the company need to actually do to maintain it
(confidentiality provisions, access controls, marking)?

**Q-F.** The BYU assignment has a **reversion clause** (§3.2) if there is no Commercial
Release or under $100 gross revenue within 12 months. **If the technology reverts to BYU,
what happens to this founders-to-LLC assignment?** Does the company retain anything?

---

## 7. Signature block — for counsel to format

Assignors: Taylor Christensen; Scott Harker.
Assignee: Christensen Harker LLC, by its members.
Governing law: Utah.
