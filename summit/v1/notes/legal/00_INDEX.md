# Legal package — index, ownership, and where each thing goes

**Created 2026-08-27.** One row per document: what it is for, who receives it, where
it must end up, and whether Taylor has read it. Start here.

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

### `04_Privacy_Policy_draft.md`
**Purpose:** the student-facing description of what happens to their data.
**Goes to:** every student. **This one ships publicly.**
**Lives:** must be deployed to `public/legal/privacy.html`, which currently holds a
version dated 2026-05-21 that never mentions a professor at all.
**Status:** draft only — NOT yet deployed. The live page is the stale one.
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
| Refund policy | `public/legal/refund-policy.html` | Dated 2026-05-21, written for a different product |

---

## Reading log

Tick as you go. Nothing here is verified until Taylor has read it himself — no agent
pass substitutes, because the thing being checked is whether it matches what he
actually intends.

- [ ] 08 Reynolds Understanding
- [ ] 11 FERPA non-involvement checklist
- [ ] 04 Privacy Policy
- [ ] 03 Terms of Service
- [ ] 02 Pilot Agreement — and rule on whether it dies
- [ ] 01 / 05 / 06 founder-side
- [ ] Decide: send the OIT inquiry, or not
