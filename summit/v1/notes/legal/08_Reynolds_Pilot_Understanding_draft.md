# Summit Pilot — Written Understanding (DRAFT)

**Between:** Christensen Harker LLC ("Summit") and **Prof. Reynolds**, Computer Science, [institution]
**Course:** CS111, Fall 2026
**Prepared** 2026-08-26

> **NOT LEGAL ADVICE.** A non-lawyer draft. This is deliberately **not** a data-processing
> agreement and **not** a university procurement instrument. It exists so the scope of the
> pilot lives on paper instead of in two people's memory.

> **Drafting note — keep it one page.** The value of this document is that a busy professor
> reads all of it. If counsel expands it into a contract, it stops doing its job. Ask counsel
> whether a signed letter of understanding is the right instrument, or whether an exchange of
> emails is sufficient and lower-friction.

---

## 1. What the pilot is

Students in CS111 may use Summit, an AI-assisted learning tool, to study course material.
Summit asks questions rather than giving answers, and produces a report describing how a
student is reasoning about the material. The professor uploads his own course material;
students work through it in conversation with the tool.

The purpose of the pilot is to learn whether Summit is useful to students and to the
instructor. It is an evaluation, not a deployment.

---

## 2. Student use is VOLUNTARY and UNGRADED

These four points are the foundation of the entire pilot. Everything else depends on them.

1. **Use of Summit is optional.** It is not required and not assigned.
2. **Results are not graded** and do not factor into any grade.
3. **There is no penalty for declining, and no participation credit for using it.**
4. **The professor receives no roster linkage.** Summit does not connect student accounts to
   a class roster.

> **Why this matters, stated plainly for the record.** This pilot operates without a formal
> institutional data-privacy review **specifically because** student use is voluntary and
> ungraded and because anything the professor sees above the baseline is shared by the
> student's own choice. **If use becomes required or graded, that changes, and the pilot
> would need the institutional review process first.**

---

## 3. What data is collected

- The student's account email and sign-in identity
- The conversation transcript — what the student writes and what Summit responds
- The course material uploaded by the professor
- Derived results: an understanding score, a gap report, and learner memory

Data is stored in a cloud database (Supabase, United States). Conversation content and course
material are sent to **Anthropic (Claude)** to generate responses. **No student name, email,
or account identifier is sent to Anthropic.** A student who types identifying information
into the conversation itself would be sending that text — Summit cannot prevent this, and it
is disclosed to students.

---

## 4. What the professor WILL and WILL NOT see

Each student sets their own sharing level, and **can change it in either direction at any
time.**

| Level | What the professor sees |
|---|---|
| **Completion** | That the student completed a scan. No content. |
| **Aggregate gaps** | Class-level patterns — which concepts the class is collectively weak on — without individual attribution. |
| **Named gaps** | That individual student's specific gaps, by name. |

**The professor will NOT receive:** a roster-linked dashboard, session transcripts by default,
or any individual result a student has not chosen to share.

### Two limits stated honestly

- **Sharing has a floor.** A student who has participated **cannot drop below "completion."**
  The professor will always be able to see *that* a student took a scan, even after the
  student lowers their sharing. It would be misleading to tell a student they can take all of
  it back, and it would be misleading to let the professor believe otherwise.
- **Changes take effect on next load.** If a student lowers their sharing level while the
  professor has the class view open, the professor's screen keeps showing the previous view
  until the page is reloaded.

---

## 5. What is deferred

A roster-linked instructor dashboard, and any required or graded use, are **out of scope for
this pilot.** Both would require the institution's formal FERPA and security review, a data
processing agreement, and a "school official" designation — none of which have been done.

*(Noted for the record: the idea of making Summit a required assignment in a future course
falls in this deferred category, because it is required use.)*

---

## 6. Expectations and limits

- Summit is **early software** and can be wrong. Its output is a formative learning signal,
  **not a validated assessment instrument**, and must not be used for grades or any
  high-stakes decision.
- The professor participates as an **evaluator, not an endorser**, and takes on no obligation
  to promote, purchase, or continue.
- The professor is not responsible for the tool's performance or for any student's experience
  with it.
- **Either party may end the pilot at any time, for any reason, with no penalty.**
- Students may request deletion of their own sessions; a self-service deletion control exists
  in the product.

---

## 7. Questions for counsel

1. Is a **signed letter of understanding** the right instrument here, or does a signature
   make it look more like a contract than intended? Would an email exchange serve better?
2. Does this document create any **obligation or liability** for the professor personally
   that should be disclaimed more explicitly?
3. Is the **voluntary-and-ungraded** framing sufficient to keep the pilot outside the
   institution's required review process, or is that read too optimistic? *(This is the load-
   bearing assumption of the whole pilot and the founders would rather be told now.)*
4. Does the professor uploading **his own course material** raise any copyright or
   institutional-ownership issue, given the material is sent to a third-party AI provider?
5. Should this document say anything about **what happens to pilot data when the pilot ends**?
6. Is there exposure in the **"completion floor"** — a student cannot fully revoke — that
   needs clearer consent language on the student side?

---

## 8. Bracketed items to fill before sending

- [ ] Professor's full name and title
- [ ] Institution name *(note: institution names are deliberately kept out of mockups and
      demo material; this is a real agreement, so the real name belongs here)*
- [ ] Course number and term confirmation
- [ ] Pilot start and end dates
- [ ] Summit contact email for questions and data requests
