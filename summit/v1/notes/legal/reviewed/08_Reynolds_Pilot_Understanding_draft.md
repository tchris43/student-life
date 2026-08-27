# Summit Pilot — Written Understanding (DRAFT)

**Between:** Christensen Harker LLC ("Summit") and **Prof. Michael Reynolds**, Computer Science,
Brigham Young University
**Courses:** CS111, CS393, and CS452 - Fall 2026
**Term:** September 2, 2026 through December 17, 2026
**Summit contact:** taychris2014@gmail.com or scottrharker@gmail.com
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

Students in Prof. Reynolds' Fall 2026 courses - **CS111, CS393, and CS452** - may use Summit,
an AI-assisted learning tool, to study course material.
Summit asks questions rather than giving answers, and produces a report describing how a
student is reasoning about the material. The professor uploads his own course material;
students work through it in conversation with the tool.

The purpose of the pilot is to learn whether Summit is useful to students and to the
instructor. It is an evaluation, not a deployment.

The professor may run the pilot in any one, any two, or all three of those courses, and the job
Summit does may differ by course - checking readiness before an exam in CS111, checking where
students stand before the final in CS393, showing what students actually understand behind work
that could have been produced with AI in CS452. **Every term of this document applies identically
in all three.** Nothing here depends on which course it is, and adding a course beyond these three
means re-reading this document rather than assuming it carries over.

---

## 2. Student use is VOLUNTARY and UNGRADED

These four points are the foundation of the entire pilot. Everything else depends on them.

1. **Use of Summit is optional.** No student is required to use it.
2. **Results are not graded.** No score, gap, or report Summit produces factors into any
   grade. What a student *understands* is never graded here.
3. **Credit may be offered for COMPLETION ONLY, and only alongside a real alternative.**
   The professor may offer course credit for completing a scan — but he must also offer an
   **alternative assignment of comparable effort and equal credit** for any student who
   prefers not to use Summit. A student who declines loses nothing.
   > **Why the alternative is the load-bearing term of this whole agreement.** It is what
   > keeps use genuinely voluntary once credit is attached, and it is also what makes the
   > named completion list in §4 acceptable — a student's name appears there only because
   > they chose to be there, having had a real way not to be. Remove the alternative and
   > both protections fail at once.
   >
   > **The alternative should be whatever the professor would have assigned if Summit did not
   > exist** — in his courses that has been building something. Defining it that way makes it
   > comparable in effort by construction, and keeps the offer honest: Summit is not extra
   > work bolted onto the course, it is a substitute for work already assigned. A student
   > picks the route that suits them and the credit is identical.
   >
   > Two ways this goes wrong, both worth avoiding on purpose. If the alternative is
   > noticeably **harder**, students choose Summit to escape it and the choice is not really
   > free. If it is noticeably **easier**, nobody uses Summit and the pilot produces nothing.
   > Matching the existing assignment avoids both.
4. **Summit's PAID features are never part of the credit.** Credit attaches only to the free
   scan. The professor does not require, assign, recommend as expected, or grade anything a
   student would have to pay for. Students may discover Summit's paid offering on their own
   report; that decision is entirely theirs and has no bearing on the course.
   > Stated plainly for the record: Summit sells to students, and the professor knows its
   > founders. Nothing about that is improper, but it is the kind of thing a department would
   > rather hear early than discover later. Keeping every purchase decision away from credit
   > is what keeps it clean.
5. **The professor receives no roster linkage.** Summit does not connect student accounts to
   a class roster. Any list the professor sees is built from students who chose to
   participate, not from a roster the institution provided.

> **Why this matters, stated plainly for the record.** This pilot operates without a formal
> institutional data-privacy review **specifically because** student use is voluntary, because
> what Summit measures is never graded, and because anything the professor sees above the
> baseline is shared by the student's own choice. The governing idea in one sentence:
> **Summit is not a university vendor here — it is a tool students choose to use, that
> happens to let them show results to their professor.** So long as that is true, the student
> is the one disclosing their own information, and no institutional record is being handed to
> a third party.
>
> **Four things would end that, and each requires the institutional review process first:**
> (a) use becomes required, with no alternative; (b) Summit's *results* are graded rather
> than its completion; (c) the institution provides a roster; (d) the professor sets a
> sharing level on students' behalf rather than each student setting their own.

---

## 3. What data is collected

**About a student:**

- The student's account email and sign-in identity (used to log in, and for nothing else here)
- **A display name the student types in themselves.** It is optional and free-text - Summit never
  asks for a student ID and never receives one. This self-entered name is what appears on the
  completion list in section 4; a student who leaves it blank appears as "Anonymous."
- The conversation transcript - what the student writes and what Summit responds
- Derived results: an understanding score, a gap report, and learner memory
- If a student chooses to buy something, a payment record - handled by **Stripe**, which processes
  the card. Summit stores a credit balance, never card numbers.
- Ordinary operational data: usage and cost measurements per session, plus the request logs any
  web host keeps

**From the professor:**

- The course material he uploads, and the sharing setting he sets on it

**What Summit does NOT collect at all:** no student ID or net ID, no class roster, no grades, no
single sign-on, no connection to any university system. Nothing is ever sent back to BYU.
*(Verified against the code 2026-08-26; a standing re-check lives in Summit's internal checklist.)*

Data is stored in a cloud database (Supabase, United States). Conversation content and course
material are sent to **Anthropic (Claude)** to generate responses. **No student name, email, or
account identifier is sent to Anthropic** - verified in the code. A student who types identifying
information into the conversation itself would be sending that text - Summit cannot prevent this,
and it is disclosed to students.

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

### The completion list shows the name a student puts on it

At the baseline level the professor sees **a list of participating students and whether each
completed a scan** — not gaps, not content. The identity on that list is **a name the student
enters themselves**; Summit has no roster and no student ID to draw one from. A student who
enters nothing appears as "Anonymous."

This is deliberate and it is what makes credit for completion workable at all: the professor
needs to know who did it. But it must be said out loud in three places — here, in the
student's disclosure screen before they begin, and in any announcement the professor makes —
because "your professor sees that you took it" reads as anonymous, and it is not.

A student who does not want their name on that list has two routes, and both are real:

- **Take the alternative assignment in §2.3.** They use Summit not at all, and lose nothing.
- **Participate anonymously.** The display name is optional free text, so a student may leave it
  blank or use a pseudonym and still take a scan. They appear on the completion list as
  "Anonymous," and their gaps still feed the class-level patterns in the table above. **The cost is
  that the professor cannot give them completion credit** - he has no way to tell who they are,
  which is exactly what makes it anonymous. A student who wants the credit has to be identifiable;
  a student who wants to help the class without being named can be.

That both routes exist, freely and before the student starts, is what makes the named list
legitimate.

### Two further limits stated honestly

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

*(Noted for the record: making Summit a **required** assignment — one with no alternative —
falls in this deferred category, because it is required use. Offering credit for completion
**with** the alternative in §2.3 does not, which is the route this pilot takes.)*

**There is a route to required use, and it costs the professor view.** If Summit ever were
assigned outright with no alternative, it would only be on terms that switch two things off
together, before the link is distributed: the professor receives **no Summit-side results at
all** — no completion list, no class gap map — and students see **no purchase prompt**. Proof
of completion would travel through BYU's own system, as a screenshot submitted to Learning
Suite, exactly the way an assigned textbook or outside tool already works. That is what keeps
Summit a tool the class was pointed at rather than a service acting for the university, and it
is why required use and the professor view cannot be had at the same time. Stated here so the
trade is visible in advance rather than negotiated mid-term; **this pilot does not take that
route.**

---

## 5b. What happens to the data when the pilot ends

- **Student accounts and their work persist.** Summit is a product students chose to use, not
  a class exercise that gets torn down. A student keeps their account and their reports.
- **The professor's view ends with the pilot.** Once the term is over, the class view is no
  longer maintained for him.
- **Any student may delete their own scans at any time**, during or after, using the
  self-service control in the product.
- **Summit may use pilot data internally** to improve the product and to understand whether it
  worked. Research use beyond that is governed by the separate consent students give, and is
  not assumed here.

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

### What Summit does not promise, stated plainly

Below are the ordinary limits of early software
used by real students, written down now so that neither party has to reconstruct them later from
memory.

- **Summit can be wrong, and sometimes will be.** It is a large-language-model product: it can
  state something inaccurate, misjudge what a student understands, or miss a gap that is really
  there. **Summit is provided as-is, with no warranty of accuracy**, and neither Summit nor its
  founders is liable for a student acting on an incorrect output. Anything that matters
  academically should be checked against the course material.
- **No promise about grades or outcomes.** Summit does not guarantee improved grades, exam
  performance, retention, or any measurable learning gain. Whether it helps is the open question
  this pilot exists to answer - which is also why nothing here is graded.
- **What students do with the material is outside Summit's control.** A student can copy,
  screenshot, or forward what they see, including questions generated from the professor's uploaded
  material. Summit has no technical means to prevent redistribution and is not liable for it. If
  the professor needs course material kept within the class, that expectation belongs in his own
  course policy, where it is actually enforceable, rather than in a tool's terms.
- **The professor decides what he uploads.** He confirms at signature that he has the right to
  upload the material he uploads, and is comfortable with it being sent to a third-party AI
  provider. **Summit is not liable for material uploaded that the professor did not have the right
  to share** - including non-public institutional material, another instructor's material, licensed
  textbook content, or anything a publisher agreement restricts. Summit does not inspect uploads
  for this and makes no attempt to.
- **This is not a security or compliance certification.** Summit has not undergone an institutional
  security review, a SOC 2 audit, or a formal FERPA review, and this document does not claim
  otherwise (see §5 and §7).

---

## 7. Known limits, accepted without counsel

**Taylor ruled 2026-08-27: no attorney is being engaged for the pilot.** These were drafted as
questions for counsel. They are now recorded as **risks the founders have read and accepted**,
which is a different and more honest thing than an open question nobody is going to answer.

The mitigation for every one of them is the same, and it is the reason the pilot is scoped the
way it is: **keep it small enough that the hard questions do not apply.** Voluntary, ungraded
results, no roster, student-controlled sharing, three courses with one instructor, one term.

Accepted risks, in plain terms:

1. **Instrument.** A signed one-page understanding may read as more contractual than intended.
   Accepted — a signature is what makes the §2 terms real, and that is worth more than the
   ambiguity costs.
2. **Professor's exposure.** The document does not exhaustively disclaim obligations for the
   professor personally. §6 says he is an evaluator, not an endorser, and that either party
   may end the pilot at any time. Accepted as sufficient for a one-term evaluation.
3. **The load-bearing assumption.** That voluntary-and-ungraded keeps this outside the
   institution's required review is the founders' own reading, not a lawyer's. **This is the
   single biggest accepted risk in the pilot.** It is mitigated by the four triggers in §2 —
   if any is crossed, the pilot stops until the review is done.
4. **Course material and copyright.** The professor uploads his own material to a third-party
   AI provider. Not resolved; the professor should upload only material he is comfortable
   sending, and §8 asks him to confirm that.
5. **End-of-pilot data.** Now stated in §5b below rather than left open.
6. **The completion floor.** A student cannot fully revoke. Mitigated by disclosing it before
   they start, on the screen and in this document, and by the alternative assignment.

**If any of this later turns out to be wrong, the fix is the institutional review process —
not a quiet continuation.**

## 7b. Superseded — the original questions for counsel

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

## 8. The specifics of this pilot

| | |
|---|---|
| **Professor** | Prof. Michael Reynolds, Computer Science |
| **Institution** | Brigham Young University |
| **Courses** | CS111, CS393, CS452 - any or all, at his discretion |
| **Term** | September 2, 2026 - December 17, 2026 |
| **Summit contact for questions and data requests** | taychris2014@gmail.com or scottrharker@gmail.com |

*(Institution names are deliberately kept out of mockups and demo material. This is a real
agreement between real parties, so the real name belongs here.)*

---

## 9. Signatures

By signing, both parties confirm they have read this document and agree to what it says.
The professor additionally confirms that **he has the right to upload the course material he
uploads**, and is comfortable with that material being sent to a third-party AI provider
(§3, §6).

Either party may end the pilot at any time, for any reason, with no penalty (§6).

| | |
|---|---|
| **Prof. Michael Reynolds** | ______________________________   Date: ____________ |
| **For Christensen Harker LLC** | ______________________________   Date: ____________ |
