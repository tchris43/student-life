# Summit — Security & Data-Handling Artifacts

**Prepared for the BYU CES Security Operations Center Vendor Security Risk Assessment**
**Christensen Harker LLC · 2026-09-04 · contact: support@summitproficiency.com**

This document contains the five artifacts requested: a data-flow summary, the subprocessor
list, the retention and deletion policy, the incident-response plan, and Anthropic API
data-handling terms.

Summit is a third-party web application. It has no integration with Learning Suite, Canvas,
or any BYU system, receives no roster or student record from the university, and produces
no grade. Students create accounts directly with Summit and participate voluntarily.

---

## 1. Data-flow summary

### What Summit stores

Held in Supabase (Postgres database and authentication). Summit uses no object-storage bucket — uploaded material is stored as text in database rows:

- Account record and email address, and the sign-in identity
- Conversation transcripts from diagnostic sessions
- Study material uploaded by the instructor
- Understanding scores and gap reports
- Cross-session learner notes
- Consent flags and terms-acceptance records
- Credit balance and payment references (never card numbers)
- Usage telemetry

The only name Summit holds is a **display name the student types themselves** on the scan
start screen. There is no name field on the account record; account creation collects an
email address and a password only.

### What is sent to Anthropic

Per learner turn: **the conversation and that session's study material, and nothing else.**
No name, no email address, and no account identifier are transmitted.

This is verified in code rather than by policy: every model call funnels through a single
wrapper function, the student's display name is used for persistence only, and the internal
user identifier is used for authentication, cost accounting, and consent lookup — never as part
of a prompt.

**One limitation, stated plainly.** Uploaded file contents and filenames are passed into the
prompt as-is, with no automated scrubbing or PII redaction.

In the diagnostic scan — the activity this pilot is about — **students upload nothing.** The
instructor uploads his own lecture material and students only converse with the tutor. Summit
does have one separate paid feature, outside the scan flow, that accepts a text file from the
person using it to build a personal study deck; it has been used once, by us, in testing.
Broadening student upload is a change we would not make without adding content filtering
first.

A student can still type identifying information into the conversation itself, and nothing
detects it. The mitigation is disclosure, not a control: the privacy policy asks users not to
upload sensitive personal information they are not authorized to share, or another person's
information without the necessary rights (§2.5), and states that content they type or upload
is the only route by which personal information reaches the model (§4.2). Any such content is
subject to the retention and deletion terms below.

### What is sent to Stripe

Payment details, collected and processed by Stripe directly. Summit stores transaction
references only and never handles or stores card numbers.

### What an instructor sees

An instructor sees, for his own course only: which students completed a scan, under the
display name each student typed, and their concept-level gap results. An instructor never
sees raw conversation transcripts, and never sees another instructor's material or students.

### Hosting

- **Application and compute:** Render — Oregon, United States
- **Database and authentication:** Supabase on AWS **us-west-2**, United States
- **Payments:** Stripe

### Internal access

Administrative access is limited to the two founders of Christensen Harker LLC. There are no
employees and no contractors.

Routine research access to learner data runs through **filtered database views**: a restricted
Postgres role can read only sessions, scores, and learner notes belonging to accounts carrying
the research flag, and is denied at the database level on the underlying tables. This is
enforced by database permissions rather than by query discipline, and was re-verified on
2026-09-04.

**What that flag means, stated precisely.** Summit is in private beta. Account creation states
that sessions may be reviewed to improve the Service, and accepting that alongside the Terms
and Privacy Policy is a condition of creating an account rather than a separate opt-in toggle.
The flag is set for every account on that basis. A student who does not want their sessions
reviewed can ask us to clear it, and the filtered views honor that immediately. We describe it
as a disclosed condition of the beta rather than as opt-in consent, because that is what it is.

---

## 2. Subprocessor list

| Subprocessor | Role | Data it receives |
|---|---|---|
| **Anthropic** | LLM generating tutoring output | Conversation and session study material. **No direct identifiers** — no name, email, or account ID |
| **Supabase** | Postgres database, authentication, transactional email | All stored account and session data |
| **Render** | Application hosting and compute | Data in transit during request handling |
| **Stripe** | Payment processing | Payment method and transaction data |
| **Resend** | Signup-alert email to the founders | The email address and free-text note from the interest-signup form only. No session content, transcript, or score |
| Analytics | — | **None. Summit uses no analytics vendor.** |

Summit sets no tracking cookies. The only cookie is an administrator-only preference flag;
authentication uses Supabase session storage.

---

## 3. Retention

| Category | Retention | Deletion trigger |
|---|---|---|
| Account and profile | Life of account, plus **30 days** after closure | Account deletion request |
| Session transcripts | Life of account; individually deletable by the student at any time | Student deletes the scan, or account closure |
| Uploaded study material | Until the project or account is deleted | Project or account deletion |
| Scores, gap reports, learner notes | Life of account | Account closure. *Withdrawing research consent removes this data from the research views immediately; it does not delete it.* |
| Payment references | **7 years** | Statutory period |
| Consent and terms-acceptance records | As long as needed to evidence consent | — |
| Application logs | **30 days** | Rolling expiry at the hosting provider |
| Usage telemetry — one row per model call: token counts, latency, cost, model name, and the session or account it is attributed to. No conversation content. | **Retained.** These rows are the cost record for the pilot and have no expiry job | **De-identified on account deletion**, not deleted: both the account identifier and the session link are cleared, and the row survives carrying only counts, cost, and a model name |
| Backups | **30-day** rolling window | Overwritten on cycle |
| Content held by Anthropic | Anthropic's standard commercial retention | See §5 |

---

## 4. Deletion

**Student-initiated, per session.** A student deletes an individual scan from their own
report page. The operation is owner-scoped: an attempt by anyone other than the owner
affects zero rows.

**Full account deletion.** Run by Christensen Harker LLC on request to
support@summitproficiency.com, which is the mechanism the published privacy policy commits
to. It deletes the user's content from every table that holds it — sessions and their
transcripts and scores, projects and uploaded material, learner notes, enrollments, and the
profile itself — partly by explicit per-table deletes keyed by user id and partly by database
cascades from those rows. The authentication record is de-identified rather than dropped, so
that the seven-year Stripe payment trail required for statutory purposes survives; the account
is left scrubbed and unable to authenticate.

Two categories are retained in de-identified form rather than deleted, and both are worth
stating plainly.

**Redeemed access codes** are kept as financial artifacts, with the redeemer unlinked.

**Per-call usage telemetry** is kept as the cost record for the pilot. Each row carries token
counts, latency, cost, and a model name, and is attributed either to a session or — for calls
that belong to no session, such as generating a course's concept map — directly to the account.
On account deletion both of those links are cleared in the same routine, so the row survives
carrying no identifier of any kind. Two things are worth noting about how that is enforced,
because "we clear it" is easy to claim: the clearing runs **before** the session rows it depends
on are deleted, and a failure to clear marks the whole purge incomplete rather than reporting it
as finished. Both are covered by automated tests, including one that simulates the failure.

Deletion takes effect immediately. Backup copies age out on the existing 30-day cycle.

The procedure is documented internally and is covered by an automated test that seeds a user
across every affected table, runs the deletion, and asserts each table is emptied and that
the deliberately-retained payment references survive.

---

## 5. Anthropic API data-handling terms

Summit uses the Anthropic Claude API under Anthropic's Commercial Terms of Service.

- **No training on our data.** Content submitted through the API is not used to train
  Anthropic's models without express permission.
- **Data Processing Addendum.** Anthropic's DPA, incorporating Standard Contractual Clauses,
  is part of the Commercial Terms.
- **Retention — conversation content is not retained by default.** Anthropic's published
  API data-retention policy states that prompts and model outputs are not retained at rest
  by default on the Claude API, and that only what is technically necessary for a feature
  to function is stored. The exception is a designated set of "Covered Models" requiring
  30-day retention; **Summit does not use any of them.** Verified 2026-09-04 against our own
  usage telemetry rather than against configuration: every model call logged in the last 120
  days ran Claude Sonnet 4.6, Haiku 4.5, or Opus 5.
- **Zero Data Retention is a separate, formal arrangement, and Summit does not have it.**
  ZDR is requested through Anthropic sales and enabled per organization. It is available to
  commercial customers and Summit would like to pursue it, but has not yet.
  We state the current position rather than the intended one. Note that ZDR is a
  contractual guarantee on top of the default behavior described above — its absence does
  not mean conversation content is being stored.
- **Retention regardless of arrangement.** Content flagged by Anthropic's automated
  trust-and-safety systems, or subject to a legal hold, may be retained for up to **two
  years**. This applies even to organizations that hold ZDR.
- **Anthropic's own compliance posture,** including its SOC 2 report, is published on the
  Anthropic Trust Center. Anthropic's subprocessor list is published separately.

### Reference links — all verified to resolve on 2026-09-04

| Document | URL | Verified |
|---|---|---|
| Commercial Terms of Service | https://www.anthropic.com/legal/commercial-terms | ✅ Effective 2025-06-17; states Anthropic may not train models on Customer Content |
| Data Processing Addendum | https://www.anthropic.com/legal/data-processing-addendum | ✅ Effective 2025-02-24; incorporates SCC Modules Two and Three |
| Subprocessor list | https://www.anthropic.com/subprocessors | Cited by Schedule 4 of the DPA |
| API and data retention | https://platform.claude.com/docs/en/manage-claude/api-and-data-retention | ✅ Source for the retention statements above |
| Trust Center | https://trust.anthropic.com | ✅ Resolves; SOC 2 and compliance reports are requested there |

*The `/legal/commercial-dpa` path returns 404 — use `/legal/data-processing-addendum`.*

---

## 6. Incident-response plan

**Roles.** Incident lead: Taylor Christensen. Technical responder: Taylor Christensen.
Backup: Scott Harker.

**Detection.** Provider notifications from Supabase, Render, Stripe, and Anthropic;
internal alerting; and user reports to support@summitproficiency.com.

**Response.** Identify and contain; preserve logs; eradicate; recover service; document a
timeline throughout.

**Notification.** Affected users, and any affected institution under its agreement, without
undue delay and within **72 hours** of confirming a breach. Authorities notified where
required.

**Post-incident.** Root-cause review, with a tracked remediation item filed and closed.



---

## 7. Changes to what is described here

This document describes Summit as of **2026-09-04**. Two kinds of change would make it
inaccurate, and we will tell the CES Security Operations Center before either takes effect in
a BYU course:

- **A new subprocessor**, or an existing one receiving a category of data it does not receive
  today. The table in §2 is exhaustive as written — including the statement that Summit uses
  no analytics vendor.
- **A new category of data collected from students**, or a new path by which a person can read
  student conversations.

Ordinary product work — new question types, scoring changes, interface changes, or additional
quality metrics computed from data already described in §1 — does not change this document,
and we would not expect it to require re-review. If that expectation is wrong, we would rather
hear it now than assume it.
