# Memo to counsel — does FERPA attach to our product?

**Prepared 2026-08-26 · Christensen Harker LLC (Utah) · for outside counsel review**

Doubles as the scoping brief for getting quotes. Written to be read cold by an
attorney with no prior context — deliberately free of internal file references.

---

## 1. What we are

A two-founder Utah LLC, both founders BYU students. We sell a web-based study tool
directly to university students. A student creates their own account with us, pays us
directly for credits, and uses the tool voluntarily. **No university is our customer,
and no university pays us anything.**

## 2. What the product does

A professor uploads course material they already teach. The tool generates a link. A
student opens the link, works through a diagnostic conversation about the material, and
receives a report naming the concepts they appear to misunderstand.

The professor can optionally see results back — and **how much they see is chosen by
each student individually**, on a four-rung ladder:

| Rung | What the professor sees |
|---|---|
| **none** | Nothing at all. |
| **completion** | Which students finished. No answers, no results. |
| **aggregate** | The above, plus anonymous class-level trends. No individual results. |
| **named** | The above, plus which specific concepts *that named student* found hardest. |

Two mechanisms govern this, and we believe they are the crux of the analysis:

- **The student's own choice is the ceiling.** A professor can lower what they receive
  but can never raise it above what the student selected.
- **A student's choice is locked at the time they participate.** If a professor later
  turns sharing on, students who participated while it was off remain permanently
  invisible. The setting cannot reach backward.

## 3. What we receive from the university: nothing

We have verified in our own codebase that there is:

- no single sign-on or university identity integration
- no learning-management-system integration
- no class roster import
- no storage of any university-issued identifier
- no path by which we write anything into a university system

Students supply their own name and email at signup. All content in the system was
either uploaded by the professor from material they already teach, or written by the
student during the conversation.

## 4. The three claims we would like tested

1. **We hold no education records.** FERPA covers records maintained by an institution,
   or by a party acting on its behalf, about a student. We believe we are neither — the
   student creates the content on an account they made themselves and discloses it by
   their own choice.
2. **We are not a "school official."** No contract with the university, no designation
   requested or granted, no data-processing agreement, and we perform no function the
   university would otherwise perform itself.
3. **Student-initiated disclosure is the student's own right to exercise.** When a
   student chooses to show their own results to their instructor, we believe that is
   their disclosure, not ours.

**We would rather be told these are wrong now than find out during a pilot.**

## 5. Two soft spots we already know about

We raise these ourselves rather than have them found:

- **A completion floor the student cannot revoke.** If a professor is set to anything
  above "none", they always see who finished, regardless of what the student later
  chooses. It carries no content — only the fact of completion — but it is the one
  disclosure that is not chosen. Our student-facing copy states this plainly.
- **Small-cohort re-identification.** Anonymous class-level results can identify
  individuals in a very small class ("2 students missed this" beside a three-person
  roster). We withhold the entire block below a five-student threshold and pool results
  by concept rather than by individual belief. **Is five defensible, or should it be
  higher?**

## 6. The specific question we most need answered

A professor wants to make use of the tool a **required, graded assignment**. We
understand that changes the analysis materially, and our intended answer is to remove
the professor-facing data path entirely for such a class:

- the professor receives **nothing** from us — the reporting feature is switched off
  before the link is distributed
- students see no purchase prompt
- proof of completion travels through the university's **own** system — the student
  submits a screenshot to the LMS, and the professor's copy of that is the university's
  record, held under obligations the university already has

**Does that work?** Our reasoning is that this puts us in the position of a textbook or
any other assigned outside resource: being assigned does not make a vendor a school
official when no student data flows back to the institution through the vendor. We
would like that confirmed or corrected before the term starts.

## 7. What we are asking for

A short written opinion on §4 (the three claims), §5 (whether our two known soft spots
are adequately handled, and whether the five-student threshold is defensible), and §6
(whether the required-assignment structure works). Written, because we intend to rely
on it.

## 8. Other matters, for scoping a quote

Not part of this question, but relevant to what we would engage counsel for overall:

- A signature-pending software assignment from BYU to the LLC (10% of units, no
  royalty) with a reversion clock running to **2027-08-04**, and an open question as to
  whether the university owns the software at all.
- A founders' operating agreement, drafted but never reviewed. No agreement was
  executed at formation.
- Founder-to-LLC IP assignment.
- Student-facing terms of service, privacy policy, and refund policy — drafted, live,
  and now out of date with the product.

---

**Contact:** Taylor Christensen · christensenharkerlearning@gmail.com
