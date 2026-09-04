# Reply to Ben Burk, CES SOC — answers to the eight questions

**READY TO SEND as of 2026-09-04.** Every claim below was verified against the live database
or the code on that date, not against the compliance packet — the packet had three wrong
claims and they are corrected at the source now.

**How to send.** The email body is everything between "Hi Ben," and the signature. Do NOT
paste anything below the horizontal rule that follows it. Attach
`Summit_Security_Artifacts_2026-09-04.pdf` and nothing else — do not attach the compliance
packet, which is an internal document.

---

Hi Ben,

Thanks for your response, this has been very helpful. Answers below, in your order. The five
artifacts you listed are in the single attached PDF.

**1. What exact information is collected during account creation?**

Email address and a password. Nothing else. There is an optional access code field used to
redeem prepaid or grant-funded credit; it carries no personal data. We do not collect a
name, an institution, a student ID, or a course at signup, and there is no name field on
the account record at all.

Separately, a student who starts a diagnostic scan types a display name on the start
screen. It is free text, typed by the student, and it is the only name Summit ever holds.

**2. Can students use aliases, or are real names and BYU email addresses required?**

Aliases are fully supported and nothing is required. Any email address works — we do not
require a byu.edu address, do not verify institutional affiliation, and have no domain
restriction. The display name described above is whatever the student types.

The practical trade-off, stated plainly: on finishing a scan, a student's results are
shown to their professor under that self-typed name. A student who uses an alias is not
identifiable to the professor — and correspondingly cannot be given completion credit for
it, because there is no way to tell whose it is. The student makes that choice knowingly;
it is disclosed on the start screen before the first question.

**3. Is student work or conversation content retained, and for how long?**

Yes, and the schedule is in the attached retention policy. In summary: account and profile
data for the life of the account plus 30 days after closure; conversation transcripts and
uploaded material for the life of the account, individually deletable by the student at any
time; application logs 30 days; backups on a 30-day rolling window; payment references
7 years for statutory reasons.

One category I want to flag rather than leave you to find in the attachment: per-call usage
telemetry — one row per model call, recording token counts, latency, what
the call cost, which model ran, and the session or account it belongs to — has **no expiry
job**. Those rows are the cost record for the pilot and go back to May. They hold no
conversation content. On account deletion they are **de-identified rather than deleted**: the
account identifier and the session link are both cleared in the same routine, so what survives
is token counts, a cost, and a model name attached to nobody. I would rather tell you that than
let "we delete everything" stand unqualified.

**4. Where is the application and data hosted?**

Application and compute: Render, **Oregon (US West)**. Database, authentication, and file
storage: Supabase, running on AWS **us-west-2**. Payments are processed by Stripe. All
United States.

**5. Who can access student submissions and conversations?**

Administrative access is limited to the two founders of Christensen Harker LLC. There are no
employees and no contractors.

Routine research access to learner data runs through filtered database views. A restricted
Postgres role can read only the sessions, scores, and learner notes belonging to accounts
carrying the research flag, and is denied at the database level on the underlying tables —
enforced by database permissions rather than by query discipline. We re-verified this on
2026-09-04: the restricted connection returns those sessions and is refused with "permission
denied" on the raw session table.

To be precise about what that flag represents, since "consent" can imply more than it should
here: Summit is in private beta, and account creation states that sessions may be reviewed to
improve the Service. Accepting that, along with our Terms and Privacy Policy, is a condition
of creating an account rather than a separate opt-in toggle, and the flag is set for every
account on that basis. A student who does not want their sessions reviewed can ask us to turn
it off, and the filtered views honor that immediately. We would rather describe it that way
than call it opt-in consent.

Professors see only what the attached data-flow summary describes — their own students'
completion and gap results, never raw transcripts and never another professor's material.

**6. Is there a deletion process for student accounts and submitted content?**

Yes, at two levels. A student deletes an individual scan themselves from their own report
page; the operation is owner-scoped, so it affects only their own rows. Full account
deletion is run by us on request to support@summitproficiency.com, which is what our
privacy policy promises. It deletes the user's content from every table that holds it —
sessions with their transcripts and scores, projects and uploaded material, learner notes,
enrollments, and the profile — by a combination of explicit per-table deletes and database
cascades. The authentication row is de-identified rather than dropped, deliberately, so that
the 7-year Stripe payment trail survives. The account is left scrubbed and unable to
authenticate. Deletion is immediate and backups age out on the existing 30-day cycle. The
procedure is documented and covered by an automated test that seeds a user across every
affected table and asserts each is emptied.

**7. What happens if students enter sensitive or personally identifiable information?**

Honest answer: there is no automated detection or redaction today, and I would rather flag
that than imply a control we do not have.

Two mitigations are structural rather than technical. First, **in this pilot students do not
upload files at all** — the instructor uploads his own lecture material. File contents and
filenames are passed into the model prompt as-is, so enabling student upload without first
adding filtering is a change we would not make lightly; today the exposure simply is not
open. Second, what we send to Anthropic per turn is the conversation and that session's study
material and **nothing else** — no name, no email, no account identifier. We verified this in
code: every model call funnels through a single wrapper, the display name is persistence-only,
and the user ID is used for authentication and never enters a prompt.

A student can still type identifying information into the conversation itself, and nothing
stops them. We address that by telling them: our privacy policy asks users not to upload
sensitive personal information they are not authorized to share, or another person's
information without the necessary rights (§2.5), and states explicitly that the only route by
which personal information reaches the model is content they type or upload themselves
(§4.2). Anything they do enter is subject to the retention and deletion terms above. We are
not claiming a control here — the mitigation is disclosure and a closed upload path, not
detection.

**8. Is the tool intended only for voluntary practice, with no grading or official
academic-record function?**

Yes. Summit produces no grade, is not connected to Learning Suite or Canvas, receives no
roster or student record from BYU, and writes nothing to any official record. A professor
may choose to offer credit for *completing* a scan, on the understanding that an equivalent
alternative assignment is available to any student who prefers not to use it — but nothing
Summit measures is itself graded, and results carry no academic consequence.

**Two quick follow-ups:**

1. **Anthropic and the conditionally-approved GenAI list.** My reading is that the list
   governs direct use by BYU faculty and students, and that in a vendor assessment
   Anthropic is evaluated as our disclosed subprocessor — the same as our database or
   hosting providers — rather than needing separate approval. Is that right? Switching
   model providers would be a substantial rebuild.
2. **SOC 2.** We are a two-person company without it. What does the path look like for a
   vendor our size — is a completed assessment plus these artifacts the substitute at this
   scale, or is there an interim attestation you would want to see?

**Two things I expect to build, so you can tell me now whether either needs re-review.**
Both are small and neither adds a vendor, but I would rather have your read than guess:

1. **Additional quality metrics** — measures of how well a scan is working, computed from the
   session data already described in the attached document. No new collection, no new
   recipient.
2. **An in-product way for students to send us feedback** — a text box whose contents are
   stored in our own Supabase database and read only by the two of us. It would be a new
   category of student-authored text, which is why I am raising it rather than assuming.

My working assumption is that neither requires re-review, because neither introduces a
subprocessor or a new recipient of student data. A third-party analytics or feedback service
would be a different matter, and the attached document commits us to telling you before
anything like that lands. If you would rather see either of these when they are built, say so
and I will send them.

**One forward-looking question, so I can plan rather than surprise you later.** 

If a faculty member later wanted to require completion of a scan
for credit — the way a required course material works, where students still create their
own accounts and there is no roster or LMS integration on our side — what additional review
would that trigger? I ask because that is the shape most instructional tools eventually take
at scale, and I would rather understand the path in advance than discover it after a
professor has built a syllabus around it. If the answer is that it needs a different
conversation with different stakeholders, pointing me at them is a perfectly good answer.

Attached — one document, *Summit — Security & Data-Handling Artifacts*, containing the
data-flow summary, subprocessor list, retention and deletion policy, incident-response plan,
and Anthropic's API data-handling terms. Anthropic's own terms and DPA are linked there rather
than attached, so you get the current versions.

Thanks,
Taylor Christensen
Christensen Harker LLC · support@summitproficiency.com

---

## Internal notes — not part of the email

**All blockers closed.** Recorded here so the reasoning survives.

**Scott's access (Q5).** Taylor ruled 2026-09-04 that Scott stays an administrator. Q5 is
accurate as written: both founders retain administrative access, and routine research access
runs through the consent-filtered views. Scott confirmed on shared-todo #355 that he is already
on the restricted connection — `consenting_sessions` returns rows, `sessions` returns
"permission denied" — so the June handoff had in fact completed. Note for any future wording: a
Supabase Personal Access Token belongs to Scott's own account, so the lever Taylor holds is
project membership, not token revocation.

**Published privacy policy (was blocking).** `public/legal/privacy.html` had been generated
before the auto-report rewrite and still described the deleted sharing ladder and an anonymous
option. Regenerated, committed, and confirmed live at summitproficiency.com — a reviewer
reading that page against this reply now finds them consistent.

**Usage telemetry (was blocking).** `token_usage` gained a `user_id` column on 2026-09-04 so
that session-less spend counts against the subscription cap. That would have left an account
identifier in a table the deletion routine did not touch. Commit `1f148f1` brings the table
into `deleteAccount` as a de-identification — both the account identifier and the session link
are cleared, the row is retained as the pilot cost record — with the clearing ordered before the
sessions delete and a failure marking the purge incomplete. 13 of 13 tests pass, including a
simulated-failure case. Q3 above describes that behavior.

**Deliberately NOT claimed:** that account deletion has ever been exercised against a real
production account (only the automated test has), that we hold Zero Data Retention (we do not),
and that Prof. Reynolds has agreed the §2.3 alternative assignment (still unsettled — Q8 is
phrased as intent, which is what Ben asked, and does not depend on it).

**Worth confirming before you hit send:** production is serving commit `f3b856b` or later.
`GET /api/admin/version` reports the deployed SHA — it exists precisely because "merged" and
"live" were indistinguishable here for 22 hours on 2026-09-03. Q3's de-identification answer
describes code that is on `main` and pushed; if Render has not finished deploying, it will have
long before anyone requests an account deletion, but the check is two seconds.
