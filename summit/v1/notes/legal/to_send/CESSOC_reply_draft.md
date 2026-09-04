# DRAFT reply to Ben Burk, CES SOC — answers to the eight questions

**Drafted 2026-09-03. NOT SENT.** Source of every answer is
`../reviewed/CANONICAL_compliance_packet.md` unless noted. Two items need Taylor before
this goes out — see the FLAGS block at the bottom.

---

Hi Ben,

Thanks for your response, this has been very helpful. Answers
below, in your order. I have also attached the five artifacts you listed.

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
7 years for statutory reasons. One correction to make in advance rather than have you find
it: per-call usage telemetry — token counts and which model ran, tied to a session and
carrying no name, email, account identifier, or conversation content — has no expiry job today
and goes back to May, and it is **not** removed by account deletion. Those rows survive holding
a session id that no longer resolves to anything, which leaves them de-identified rather than
deleted. I would rather tell you that than let "we delete everything" stand unqualified.

On the Anthropic side: their published API retention policy states that prompts and model
outputs are **not retained at rest by default**, and that only what a feature technically
requires is stored. A designated set of models does require 30-day retention — Summit uses
none of them. We do not hold a formal Zero Data Retention arrangement; it is available on
request and we would like to pursue it if possible, but have not yet. I
would rather give you the current position than the intended one. Independently of any
arrangement, content flagged by Anthropic's trust-and-safety systems or under legal hold may
be retained up to two years. Links are in the attached artifacts document.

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

Attached: data-flow summary, subprocessor list, retention and deletion policy,
incident-response plan, and Anthropic's API data-handling terms.

Thanks,
Taylor Christensen
Christensen Harker LLC · support@summitproficiency.com

---

## FLAGS — resolve before sending

**FLAG 1 — CLOSED 2026-09-04. Taylor ruled: Scott stays an admin.** Q5 above is final and
accurate as written — both founders retain administrative access, and routine research
access runs through the consent-filtered views. No dashboard change to make.

**FLAG 3 — BLOCKING. The published privacy policy still describes the deleted sharing
ladder.** `public/legal/privacy.html` was generated 2026-08-31 12:55 and the canonical
markdown was rewritten at 18:11 the same day; the regeneration never ran. The live page at
summitproficiency.com/legal/privacy.html still tells students they choose their disclosure
level before beginning and may stay anonymous. Auto-report removed both on 2026-09-01. A
security reviewer will read that page against this reply and find them contradicting each
other — and it is wrong for live students regardless of BYU. Regenerate with
`node scripts/legal-md-to-html.js` before sending, and note that a legal-doc edit bumps the
terms re-acceptance CURRENT.

**Historical — FLAG 1 detail. Scott was already on the restricted connection.** He
answered shared-todo #355 the same day: `summit-research` is live in his Claude Desktop,
`consenting_sessions` returns 225 rows, and `sessions` comes back "permission denied for
table sessions." No switch was needed — the handoff had in fact completed. Q5 above is
rewritten accordingly.

**The one thing still outstanding is Taylor's, not Scott's.** Scott being *on* the
restricted connection does not by itself mean the privileged path is *gone*. If Scott
retains a Supabase project credential or member access alongside it, then "access is limited
to consent-filtered views" overstates the position to a security reviewer. Check the
Supabase dashboard for Scott's project membership and any personal access token before
sending. Note the earlier plan was imprecise: a Personal Access Token belongs to Scott's own
account, so the lever Taylor holds is removing project/organization member access, not
revoking Scott's token. Settle which is true and make Q5 match it exactly.

**Historical context for the above.** Migrations 023 + 025 created
consent-filtered research views and a restricted `scott_research` Postgres role, and the
enforcement is proven at the database. But the handoff never completed and **Scott's
privileged Supabase PAT was never revoked**, so his actual access today is unrestricted —
which is why the answer above is written the way it is. Finishing the handoff (send the
config, revoke the PAT, delete `.research-pw.txt`) is a small job and would let Q5 read
*"Scott's routine research access is limited to consent-filtered views enforced at the
database level."* That is a materially better answer to a security reviewer, and it is the
one question of the eight where the work changes the answer rather than the wording. See
memory `project_scott_research_view`.

**Verified 2026-09-03, database side is intact and needs nothing:** the `scott_research`
LOGIN role and the `research_readonly` NOLOGIN role both exist, and all three views
(`consenting_sessions`, `consenting_scores`, `consenting_memories`) are live. The three
local artifacts are also still in place, untouched since 2026-06-04 — `scott-claude-config.json`
and `.research-pw.txt` at the repo root, and `summit/v1/notes/scott_research_access_setup.md`.

**What is left is a handoff Claude cannot perform, in this order:**
1. **Taylor sends Scott** `scott-claude-config.json` (holds the live password — must go over
   a secure channel, not the shared-todos board) plus the setup doc.
2. **Scott switches** from the Supabase MCP to the Postgres MCP and confirms
   `consenting_sessions` reads and `sessions` is denied.
3. **Taylor revokes Scott's old Supabase PAT** in the dashboard. *Order matters — revoking
   before step 2 cuts off Scott's access entirely.*
4. **Delete `.research-pw.txt`.**

**Therefore the send is gated on Scott's turnaround.** If that runs longer than a few days,
send the reply with Q5 as written — it is accurate — and follow up with the improvement
rather than leaving a security reviewer waiting on an internal handoff.

**FLAG 2 — RESOLVED 2026-09-03.** Render region is **Oregon (US West)**, confirmed by
Taylor. Supabase us-west-2 is corroborated independently
(`aws-1-us-west-2.pooler.supabase.com`).

**Deliberately NOT claimed:** that account deletion has ever been exercised against a real
production account (it has not — only the automated test), that we have ZDR (we do not),
and that Prof. Reynolds has agreed the §2.3 alternative assignment (still unsettled — Q8 is
phrased as intent, which is what Ben asked, and does not depend on it).

**Artifacts to attach.** All five exist inside `../reviewed/CANONICAL_compliance_packet.md`
as §2 (data flow), §3 (subprocessors), §4 + §5 (retention and deletion), §7 (incident
response), §6 (Anthropic terms). They have never been split into standalone sendable files;
decide whether to send the packet whole or extract the five.
