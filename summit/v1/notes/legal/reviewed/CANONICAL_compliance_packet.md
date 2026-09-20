# Summit — Compliance & Security Packet (CANONICAL)

**Operated by Christensen Harker LLC**
**Base drafted 2026-08-26 by Scott. Tags resolved 2026-08-28 by Taylor.**

> **What this is.** The security-and-privacy artifact set a university review asks for
> before a tool can handle student data at the roster or graded level. **It does not
> gate the fall pilot** — the pilot runs at Tier 1–2, which needs no school process.
> It exists so that when Tier 3 is worth pursuing, the ask takes days rather than weeks.
>
> **NOT LEGAL ADVICE. No attorney has reviewed this** (Taylor ruled 2026-08-27).
>
> **Provenance:** base is `summit/v1/legal/summit_compliance_security_packet_2026-08-26.md`
> in `shared_files`, which stays there as Scott's original. Twelve items were tagged
> `[verify]` or `[set]` for Taylor; **all twelve are now resolved** from decisions taken
> 2026-08-25 through 2026-08-28. **Nothing is open.** The packet is ready to answer
> a CES SOC intake questionnaire from.

---

## Resolution log — what changed from Scott's draft

| Scott's tag | Status | Answer |
|---|---|---|
| Analytics provider | ✅ **AMENDED 2026-09-19** | **No product analytics.** Still verified in code — no GA/gtag, Plausible, PostHog, or Mixpanel, and the only cookie is the admin-only `summit_draft_optin`. **But this line was filed as an unqualified “none” on 2026-09-04 and Sentry landed 2026-09-19**, so read it narrowly: it means no usage tracking, not no third-party recipient of application data. See the Sentry row in §3. The §7 disclosure went to CES SOC the same day, before Sentry collected anything. |
| Email sender | ✅ | **Supabase** (magic link and transactional). No separate provider. |
| Retention numbers | ✅ | **30 days** after deletion request or account closure; **30-day** rolling backup window. Now published in the live privacy policy §8. |
| Zero Data Retention | ✅ | **Not in place — but available on request, and Summit qualifies.** Corrected 2026-08-28 against Anthropic’s published policy (platform.claude.com/docs/en/manage-claude/api-and-data-retention): ZDR is requested through Anthropic sales and *enabled per organization*. There is no stated tier that excludes us, and Summit already runs under the Commercial API terms — so the earlier reading (“requires an arrangement Summit does not have”) understated it; the arrangement **is** the request. Feature check done the same day: Messages API, prompt caching, adaptive thinking, effort and structured outputs are all ZDR-eligible, and nothing on Summit’s learner path is ineligible (no Files API, no code execution, no MCP connector, no Managed Agents; the Batch API appears only in an internal replay experiment, and Summit runs Opus 5 / Sonnet 4.6, not the retention-required Fable/Mythos models). ZDR would therefore need **no code change**. The privacy policy §4.3 correctly states we do not have it today — do not claim it until it is enabled. Whether to pursue it is Taylor’s open call, shared-todo #341. |
| Session deletion scope | ✅ | **Owner-scoped, shipped `cab07f8`.** "Delete this scan" on the learner's own report; a non-owner's delete flips zero rows. |
| Security contact | ✅ | **support@summitproficiency.com**, forwarding to both founders. Live 2026-08-27. |
| Unscrubbed upload contents | ✅ | Confirmed real (`server.js:3466`). **In the pilot the uploader is the PROFESSOR**, uploading his own course material — students do not upload. A scrub step is a **prerequisite before any student-upload flow**, not before this pilot. |
| Consent record | ✅ | **Migration 095 `terms_acceptances`** now records which version of the Terms and Privacy Policy each user accepted, append-only. Did not exist when Scott drafted this. |
| Account-level deletion | ✅ | **Shipped 2026-08-28** as the operator-run capability §9.1 actually promises. `db.deleteAccount()` hard-deletes every table carrying the user's content; migration 096 de-identifies the auth row rather than deleting it, so the 7-year Stripe payment references survive. See §5. |
| Incident lead | ✅ | **Taylor Christensen** (ruled 2026-08-28), with Scott Harker as backup. |
| Breach notification window | ✅ | **72 hours** from confirming a breach (ruled 2026-08-28). |
| Monitoring / alerting | ✅ **ANSWERED — and it named a MISSING SUBPROCESSOR** | Signup alerts are **Resend** (`api.resend.com`), not Discord. `notifyEmailSignup` (`server.js:10877`) sends the **email address and free-text note** from the interest form. Discord (`notifyDiscordSignup`) still exists in code but its webhook is **not set in Render** — switched away 2026-08-25 because Discord's edge rate-limits Render's shared outbound IP, so two real professor signups alerted nobody. Both paths are independently env-gated. **Resend was absent from §3 and is now listed.** No session content, transcript, or score reaches either — the interest form only. |

---

## 1. Product and the three-tier data model

*(REVISED 2026-08-31. The prior version defined Tier 3 partly by whether students are
**identified by default**. That was the wrong axis and is corrected below: what triggers
the school process is where the identity **comes from** and whether use is compelled —
not whether disclosure is automatic. See the zyBooks note under the table.)*

| Tier | What the instructor sees | School process required |
|---|---|---|
| **Tier 1** | Aggregate, class-level — which concepts the class is collectively weak on. No individual attribution. | **None.** |
| **Tier 2** | An individual student's results, under **a name that student typed themselves on the probe start screen**, disclosed to them before the first question. Automatic on completion. Voluntary because the student chose to use Summit, having a real alternative. | **None.** Student-supplied identity, student-initiated participation. **This is the fall pilot.** |
| **Tier 3** | A **roster-linked** dashboard — identity supplied by the institution rather than the student — **or** required use with no alternative, **or** grading *results* rather than completion. | **FERPA designation + DPA + security review.** Not built, not this fall. |

The fall pilot with Prof. Reynolds runs at **Tier 2**. The governing idea is unchanged:
**Summit is not a university vendor here — it is a tool students choose to use, that
happens to show results to their professor.** So long as that holds, the student is the
discloser and no institutional record changes hands.

> **Why automatic disclosure does not move this to Tier 3 — the zyBooks precedent.**
> zyBooks reports every student's name, email, section, and per-activity scores to the
> instructor with no student-side choice, and states plainly that it is **not a "School
> Official"** under FERPA: students supply their own names and emails, so FERPA does not
> reach a third party receiving data *from the student* rather than *from the school*
> (https://www.zybooks.com/statement-ferpa/). Summit's position is identical — no roster,
> no LMS integration, no institutional record, no instruction from the school. The
> load-bearing facts are the **source of the identity** and the **existence of a real
> alternative**, and both are unchanged.

**Three things end that**, each requiring the school process first: required use with no
alternative · grading *results* rather than completion · a roster arriving.

*(The former fourth trigger — "the professor setting sharing on students' behalf" —
is retired as a trigger because there is no sharing level for anyone to set. The
professor configures nothing; visibility is fixed by us and identical for every student.
Should a per-student instructor control ever be built, it returns to this list.)*

**The alternative assignment is now the entire voluntariness argument.** Students
previously had two routes out — the alternative assignment, or participating anonymously.
Anonymity is gone, so §2.3 of the pilot understanding carries it alone. A professor
offering credit for completion **must** offer an alternative of comparable effort and
equal credit, or the pilot is at Tier 3 whatever this document says.

## 2. Data flow

**Stored (Supabase):** account record and email, sign-in identity, conversation
transcripts, uploaded study material, gameplans, understanding scores and gap reports,
learner memory, consent flags, terms-acceptance records, credit balance and payment
references, usage telemetry.

**To Anthropic, per learner turn:** the tutoring conversation and that session's study
material. **No name, email, or account identifier.** Verified 2026-08-25: all model calls
funnel through `callModel` / `callModelWithTool`; `testerName` is persistence-only, email
appears only in a signup alert, and `user_id` is used for auth and consent lookup and
never enters a prompt.

> **The one caveat, carried forward deliberately.** Uploaded file **contents and
> filenames are injected into the prompt verbatim with no scrubbing**
> (`server.js:3466`). In this pilot the uploader is the professor, uploading his own
> material. A student typing identifying information into the conversation is possible
> and is disclosed to them. **A scrub step is a prerequisite before any student-upload
> flow, and therefore before Tier 3.**

**To Stripe:** payment details, collected and processed by Stripe. Summit stores
transaction references only, never card numbers.

**Infrastructure:** Supabase (database, auth, storage) and Render (hosting, compute).

**Consent:** read per-turn from `profiles.consent_research` and stamped on persisted
rows. Terms acceptance is recorded separately in `terms_acceptances` (migration 095).

## 3. Subprocessors

| Subprocessor | Role | Data it receives |
|---|---|---|
| **Anthropic** | LLM generating tutoring output | Conversation + session study material; **no direct identifiers** |
| **Stripe** | Payment processing | Payment method and transaction data |
| **Supabase** | Database, auth, file storage, transactional email | All stored account and session data |
| **Render** | Application hosting and compute | Data in transit during request handling |
| **Resend** | Signup-alert email to the founders | The email address and free-text note from the interest-signup form. **Nothing else** — no session content, transcript, or score |
| **Sentry** | Error and performance monitoring | Stack traces, performance timings, and an ALLOWLISTED subset of our own operational logs. **No student-authored content** — no answers, transcripts, display names, or email addresses. IP and request headers are not attached (`sendDefaultPii` off). Forwarded lines do carry internal record UUIDs (session, project, account), which are pseudonymous and meaningless without our database. 30-day retention on every stream (free Developer plan). DPA executed 2026-09-19. Enforcement: `summit/v1/lib/ops-log.js`, tested by `tests/unit/ops-log-allowlist.test.js`. Disclosed to CES SOC 2026-09-19, before it collected anything. |
| Product analytics | — | **None.** No GA/gtag, Plausible, PostHog, or Mixpanel. Sentry above is error monitoring, not usage tracking: it records failures, not what a student clicks or how long they stay. |

*Discord (`notifyDiscordSignup`) remains in the codebase and would receive the same two
fields, but its webhook is not configured in production and it sends nothing. Listed here
for completeness rather than as an active subprocessor; if it is ever re-enabled it belongs
in the table above.*

## 4. Retention

| Category | Retention | Deletion trigger |
|---|---|---|
| Account and profile | Life of account + **30 days** after closure | Account deletion request |
| Session transcripts | Life of account; individually removable | Learner deletes the scan, or account closure |
| Uploaded study material | Until the project or account is deleted | Project or account deletion |
| Scores, gap reports, learner memory | Life of account; memory gated on `consent_memory` | **Account closure only.** CORRECTED 2026-09-04: withdrawing research consent flips `profiles.consent_research` and deletes nothing — `db.setConsent` updates the flag and no row is removed. The effect is real (the consent-filtered research views stop returning the rows immediately) but it is NOT deletion, and this table claimed it was. |
| Payment references | 7 years | Statutory period |
| Consent and terms-acceptance records | As long as needed to evidence consent | — |
| Application logs | **30 days** | Rolling expiry at the provider |
| Sentry monitoring data (errors, traces, profiles, forwarded logs) | **30 days**, all streams | Automatic expiry at Sentry. ⚠️ Plan-dependent — error retention becomes **90 days** on Team/Business. Revisit this row and the §3 row if the account is ever upgraded. |
| Usage telemetry (`token_usage`) | **No expiry job exists, and account deletion does not touch it.** CORRECTED 2026-09-04: 18,721 rows back to 2026-05-06. The table has **no foreign key at all** and appears in none of `deleteAccount`'s lists, so rows survive holding a `session_id` that no longer resolves. They carry token counts, latency, `cost_usd` and a model name — no name, email, account id, or content — so the residue is de-identified, not personal. ⚠️ **Adding a `user_id` here (the full-attribution idea) would make an indefinitely-retained table directly user-linked AND would outlive account deletion; wire it into `deleteAccount` in the same change.** | Nothing today |
| Backups | **30-day** rolling window | Overwritten on cycle |
| On Anthropic's side | Per Anthropic's standard retention — **we do not have ZDR**; flagged or held content up to 2 years | — |

## 5. Deletion

- **Session-level:** shipped (`cab07f8`). A learner deletes their own scan from their
  report; owner-scoped, so a non-owner's attempt affects zero rows.
- **Account-level: shipped 2026-08-28** as an operator-run capability, which is what
  §9.1 promises ("by contacting us at support@summitproficiency.com") — not a
  self-service control. `db.deleteAccount()` hard-deletes every table carrying the
  user's content; migration 096 de-identifies the auth row. Procedure:
  `notes/account_deletion_procedure.md`. Deletion is immediate; backups age out on
  the existing 30-day cycle.
  - **The auth row is de-identified, not deleted, and that is deliberate.**
    `credit_grants.user_id` is `ON DELETE CASCADE`, so deleting it would destroy the
    Stripe `payment_intent_id` trail this table retains for 7 years. §8's "delete or
    de-identify" wording covers this; the row survives scrubbed, banned, and
    unable to authenticate. Consequence worth knowing: **no auth.users cascade ever
    fires**, so content tables are deleted EXPLICITLY, keyed
    by name.
  - ⚠ **The "26 tables" figure was never reproducible and has been removed from every
    outbound document (2026-09-04).** The explicit delete lists — `ACCOUNT_USER_SCOPED_DELETES`,
    `ACCOUNT_SESSION_ORPHAN_TABLES`, `ACCOUNT_USER_ORPHAN_TABLES`, `ACCOUNT_EMAIL_KEYED_TABLES`,
    plus the `bypass_codes` unlink — name about **nineteen** tables. The remaining coverage comes
    from database cascades: `messages` and `scores` cascade from `sessions`; `project_gap_state`,
    `project_source_files` and `canonical_nodes` from `projects`. Total coverage is plausibly near
    26, but nobody could reproduce the number from the code, so describe the mechanism instead of
    quoting a count.
  - **Verified** by `tests/unit/account-deletion-db.test.js` — seeds a user across
    every affected table, deletes, asserts each is empty, and asserts the retained
    set survives. Both counter-examples proven red (dropping `learner_style_nodes`,
    dropping `synthesis_retry_diagnostics`).
  - ⚠ **Never yet run against a real account**, and the instructor case needs a
    human: deleting an instructor's `courses` cascades other students' enrollments.
    Both flagged in the procedure.
- **Education records:** requests route through the Institution under FERPA; Summit
  supports the Institution in fulfilling them.

## 6. Anthropic commercial terms

- **No training without permission.** Retained data is never used for model training
  without express permission, under the Commercial API terms.
- **Zero Data Retention: NOT in place.** Available to commercial organizations on
  request; Summit has not arranged it. Worth asking for, but nothing here depends on it.
- **Exceptions.** Content flagged by trust-and-safety systems or under legal hold may be
  retained up to 2 years.
- **DPA.** Anthropic's Data Processing Addendum with Standard Contractual Clauses is
  incorporated into its Commercial Terms; subprocessor list and SOC 2 are on the
  Anthropic Trust Center.

## 7. Incident response

- **Roles.** Incident lead: **Taylor Christensen** (ruled 2026-08-28). Technical responder:
  Taylor. Backup: Scott Harker.
- **Detection.** Existing Discord alerting, provider notifications, and user reports to
  **support@summitproficiency.com**.
- **Response.** Identify and contain, preserve logs, eradicate, recover, document a timeline.
- **Notification.** Affected users and any affected Institution per its DPA, without undue
  delay and within **72 hours** of confirming a breach (ruled 2026-08-28); authorities where
  required.
- **Post-incident.** Root-cause review and a remediation item filed.

## 8. The Tier 3 path, when it is time

1. A FERPA **"school official" designation** for Summit, driven with the department.
2. A **DPA** with the institution.
3. The **security review** — most of whose artifacts are this document.

BYU prohibits FERPA-covered data in GenAI services without that review and an approved
contract, and **Anthropic is not on BYU's conditionally-approved list**. So the ask is
BYU designating *Summit*, with Anthropic addressed through Summit's own DPA posture —
not BYU approving Claude directly.

**Separate and more urgent than any of this:** there is no signed agreement between
Scott and Taylor, and Stripe pays into Scott's personal account. That blocks charging
students regardless of what BYU does, and — because of the reversion clause in the BYU
software assignment — **charging someone before 2027-08-04 is what keeps the LLC's
ownership of Summit.**
