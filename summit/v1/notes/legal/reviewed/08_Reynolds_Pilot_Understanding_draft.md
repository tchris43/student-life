# Summit Pilot — Written Understanding

**DRAFT for Prof. Reynolds' review — not for signature yet.** See the note at the
foot of §8 on why the signature waits.

**Between:** Christensen Harker LLC ("Summit") and **Prof. Michael Reynolds**, Computer Science,
Brigham Young University
**Courses:** CS111, CS393, and CS452 - Fall 2026
**Term:** September 2, 2026 through December 17, 2026
**Summit contact:** support@summitproficiency.com (reaches both Taylor and Scott)
**Prepared** 2026-08-26

> **NOT LEGAL ADVICE.** A non-lawyer draft. This is deliberately **not** a data-processing
> agreement and **not** a university procurement instrument. It exists so the scope of the
> pilot lives on paper instead of in two people's memory.

---

## 1. What the pilot is

Students in Prof. Reynolds' Fall 2026 courses - **CS111, CS393, and CS452** - may use Summit,
an AI-assisted learning tool, to study course material.
Summit asks questions rather than giving answers, and produces a report describing how a
student is reasoning about the material. The professor uploads his own course material;
students work through it in conversation with the tool.

The purpose of the pilot is to learn whether Summit is useful to students and to the
instructor. It is an evaluation, not a deployment.

**Summit is a commercial product, and students will be offered a paid version.** The probe this
pilot uses is free and stays free. Inside the product a student who wants more than that -- more
sessions, the deeper work of closing the gaps the probe finds -- will see a paid upgrade, and some
will buy it. That is stated here in plain sight rather than buried, because the professor is
recommending a tool built by people he knows to students who pay their own tuition, and he should
be able to say all of that out loud to a student or a colleague who asks. What keeps it clean is
section 2.4: nothing a student pays for is ever required, assigned, expected, or graded.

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
   The professor may offer course credit for completing a probe — but he must also offer an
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
   >
   > **One operational consequence, spelled out here because it lands on the professor
   > rather than on us.** Summit asks each student, before they begin, whether to give a
   > name or stay anonymous — and an anonymous completion **cannot be credited**, because
   > there is no way to tell whose it is. So a professor offering completion credit should
   > expect some completions to arrive uncreditable, and should say up front that credit
   > requires putting a name on it. A student who wants the credit has to be identifiable;
   > a student who would rather not be named takes the alternative assignment and loses
   > nothing. §4 sets out the mechanism in full.
4. **Summit's PAID features are never part of the credit.** Credit attaches only to the free
   probe. The professor does not require, assign, recommend as expected, or grade anything a
   student would have to pay for. Students may discover Summit's paid offering on their own
   report; that decision is entirely theirs and has no bearing on the course.
   > Stated plainly for the record: Summit sells to students, and the professor knows its
   > founders. Nothing about that is improper, but it is the kind of thing a department would
   > rather hear early than discover later. Keeping every purchase decision away from credit
   > is what keeps it clean.
5. **The professor receives no roster linkage.** Summit does not connect student accounts to
   a class roster. Any list the professor sees is built from students who chose to
   participate, not from a roster the institution provided.

> **Why this matters, stated plainly for the record.** Student use being voluntary, what
> Summit measures never being graded, and anything above the baseline being shared by the
> student's own choice are the reasons we believe this pilot sits outside BYU's required
> data-privacy process. **We are not relying on that reading alone.** Summit is going through
> BYU's Vendor Security Risk Assessment with the CES Security Operations Center regardless,
> because "nonpublic institutional data" is BYU's term to define and not ours to interpret in
> our own favour. The governing idea in one sentence:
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
- **A display name the student types in themselves.** Summit asks for it on the start screen and
  will not let a student past without an answer - a name, or a deliberate choice to stay
  anonymous. It is free text; Summit never asks for a student ID and never receives one. This
  self-entered name is what appears on the completion list in section 4; a student who chooses
  anonymity appears there as "Anonymous."
- The conversation transcript - what the student writes and what Summit responds
- Derived results: an understanding score, a gap report, and learner memory
- If a student chooses to buy something, a payment record - handled by **Stripe**, which processes
  the card. Summit stores a credit balance, never card numbers.
- Ordinary operational data: usage and cost measurements per session, plus the request logs any
  web host keeps

**From the professor:**

- The course material he uploads. **He sets no sharing level** — each student sets their own,
  and there is no control anywhere in Summit that lets him set one on their behalf. That is
  deliberate: it is trigger (d) in section 2.

**What Summit does NOT collect at all:** no student ID or net ID, no class roster, no grades, no
single sign-on, no connection to any university system. Nothing is ever sent back to BYU.
*(Verified against the code 2026-08-26; a standing re-check lives in Summit's internal checklist.)*

Data is stored in a cloud database (Supabase, United States). Conversation content and course
material are sent to **Anthropic (Claude)** to generate responses. **No student name, email, or
account identifier is sent to Anthropic** - verified in the code. A student who types identifying
information into the conversation itself would be sending that text - Summit cannot prevent this,
and it is disclosed to students.

**What Anthropic does with it.** Summit uses Anthropic's commercial API, which is a different
policy from the consumer Claude apps that news coverage usually describes. Under the commercial
terms, **conversation content is never used to train Anthropic's models**, and Anthropic
**automatically deletes inputs and outputs from its systems within about 30 days**. It is stored
during that window - Summit does not currently have a Zero Data Retention arrangement, which would
remove the storage entirely, so we do not claim that it is not stored. Content flagged by
Anthropic's trust-and-safety systems can be held longer. The no-training and 30-day-deletion
behavior happens on Anthropic's side: it is a published contractual commitment Summit passes
through, not something Summit can inspect or enforce - the same kind of vendor assurance any
approved university tool rests on. *(Verified against Anthropic's published policy 2026-08-28.)*

## 4. What the professor WILL and WILL NOT see

Each student sets their own sharing level, and **can change it in either direction at any
time.**

The student is asked **after their probe**, on the report screen, once they have read
their own results and can judge what they would be sharing. Until they answer, only the
first row applies. The wording in the right-hand column is what the student actually reads
on the button.

| Level | What the student is asked | What the professor sees |
|---|---|---|
| **Completion** | "Just that I finished" | That the student completed a probe. No content. |
| **Aggregate gaps** | "My gaps, but not my name" | Class-level patterns — which concepts the class is collectively weak on — with nothing attributed to an individual. |
| **Named gaps** | "My gaps, with my name" | That student's own specific gaps, listed under the name they entered — or under "Anonymous", if that is what they chose at the start. |

Note the last row: the two choices are **independent**. A student may share their
individual gaps while still appearing as "Anonymous", and the product tells them so at
the moment they choose. Sharing detail and being identified are not the same decision,
and Summit does not bundle them.

**The professor will NOT receive:** a roster-linked dashboard, session transcripts by default,
or any individual result a student has not chosen to share.

### The completion list shows the name a student puts on it

At the baseline level the professor sees **a list of participating students and whether each
completed a probe** — not gaps, not content. The identity on that list is **a name the student
enters themselves**; Summit has no roster and no student ID to draw one from. A student who
chooses not to give one appears as "Anonymous."

This is deliberate and it is what makes credit for completion workable at all: the professor
needs to know who did it. But it must be said out loud in three places — here, in the
student's disclosure screen before they begin, and in any announcement the professor makes —
because "your professor sees that you took it" reads as anonymous, and it is not.

A student who does not want their name on that list has two routes, and both are real:

- **Take the alternative assignment in §2.3.** They use Summit not at all, and lose nothing.
- **Participate anonymously.** The start screen puts the question directly and will not let a
  student past without answering it: give the name their professor knows them by, or choose to
  stay anonymous. There is no default and nothing to drift into — a name nobody chose is never
  sent. A student who picks anonymity appears on the completion list as
  "Anonymous," and their gaps still feed the class-level patterns in the table above. **The cost is
  that the professor cannot give them completion credit** - he has no way to tell who they are,
  which is exactly what makes it anonymous. A student who wants the credit has to be identifiable;
  a student who wants to help the class without being named can be.

That both routes exist, freely and before the student starts, is what makes the named list
legitimate.

### Two further limits stated honestly

- **Sharing has a floor.** A student who has participated **cannot drop below "completion."**
  The professor will always be able to see *that* a student took a probe, even after the
  student lowers their sharing. It would be misleading to tell a student they can take all of
  it back, and it would be misleading to let the professor believe otherwise.
- **Changes take effect on next load.** If a student lowers their sharing level while the
  professor has the class view open, the professor's screen keeps showing the previous view
  until the page is reloaded.
- **"Anonymous" means unnamed, not untraceable.** Each anonymous participant is still their
  own row on the list, so the professor can see *how many* took it anonymously and can read
  each one's shared gaps separately. In a small section — or where a student has mentioned
  taking it — an anonymous row can be worked out by elimination. Summit does not claim
  otherwise to students, and the professor should not assume anonymity is absolute. It is a
  reason to keep the class large enough for the option to mean something, and a reason not
  to go looking.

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
- **Any student may delete their own probes**, using the self-service control on the
  probe's own results screen once it has finished. A probe they did not finish, and the
  account itself, are deleted on request to support@.
- **Summit may use pilot data internally** to improve the product and to understand whether it
  worked. Research use beyond that is governed by the separate consent students give, and is
  not assumed here.

## 5c. Showing a session to anyone outside the pilot

*(Carried over from the retired `02_Pilot_Agreement_draft.md`, which had it and nothing
else did.)*

Summit will sometimes want to show a real session — to another professor, to a
prospective buyer, or in a recorded walkthrough. **No student's session is ever shown
outside Summit without that student's separate, specific permission.**

- It is asked for **on its own**, not folded into any other consent. Declining changes
  nothing about a student's access or experience.
- **Declining is not visible to the professor** and has no bearing on credit.
- Summit's own founders' sessions, and sessions from accounts Summit controls, carry no
  such restriction — those are what demos should normally use.

## 5d. Telling students what is allowed in this course

The professor is responsible for telling his students **whether and where AI tools are
permitted in his course**, and how Summit fits that. Summit does not give answers — it
asks questions — but some courses restrict AI use generally, and a student cannot be
expected to work that out alone.

The practical ask: when the professor announces the probe, he says in the same breath
whether using Summit is permitted for the course's other work. That single sentence is
what keeps a student from being caught between an invitation from their professor and an
honor-code rule they did not think to check.

## 6. Expectations and limits

- Summit is **early software** and can be wrong. Its output is a formative learning signal,
  **not a validated assessment instrument**, and must not be used for grades or any
  high-stakes decision.
- The professor participates as an **evaluator, not an endorser**, and takes on no obligation
  to promote, purchase, or continue.
- The professor is not responsible for the tool's performance or for any student's experience
  with it.
- **Either party may end the pilot at any time, for any reason, with no penalty.**
- Students may request deletion of their own probes; a self-service deletion control exists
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
  otherwise (see §5).

---

## 7. The specifics of this pilot

| | |
|---|---|
| **Professor** | Prof. Michael Reynolds, Computer Science |
| **Institution** | Brigham Young University |
| **Courses** | CS111, CS393, CS452 - any or all, at his discretion |
| **Term** | September 2, 2026 - December 17, 2026 |
| **Summit contact for questions and data requests** | support@summitproficiency.com (reaches both Taylor and Scott) |

*(Institution names are deliberately kept out of mockups and demo material. This is a real
agreement between real parties, so the real name belongs here.)*

---

## 8. Signatures

By signing, both parties confirm they have read this document and agree to what it says.
The professor additionally confirms that **he has the right to upload the course material he
uploads**, and is comfortable with that material being sent to a third-party AI provider
(§3, §6).

Either party may end the pilot at any time, for any reason, with no penalty (§6).

| | |
|---|---|
| **Prof. Michael Reynolds** | ______________________________   Date: ____________ |
| **For Christensen Harker LLC** | ______________________________   Date: ____________ |

> **Why the signature waits, and it is not hesitation.** Summit is currently going
> through BYU's Vendor Security Risk Assessment (§2). If that review comes back asking
> for anything — institutional SSO, a data-sharing agreement, a change to what is
> retained — those terms belong **in this document** rather than bolted on afterward.
> An amended agreement invites the question of what else might change; a complete one
> does not. The review is typically one to two weeks.
>
> So this version is for Prof. Reynolds to **read and correct**. The paragraph most
> worth his attention is **§2.3** — the alternative assignment — because it is the term
> that lands on him rather than on us, and because the whole voluntary framing depends
> on it being real.
