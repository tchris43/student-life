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
> `[verify]` or `[set]` for Taylor; **eight are now resolved** from decisions taken
> 2026-08-25 through 2026-08-28. The four still open are marked ⬜ and are the only
> things standing between this packet and being sendable.

---

## Resolution log — what changed from Scott's draft

| Scott's tag | Status | Answer |
|---|---|---|
| Analytics provider | ✅ | **None.** Verified in code — no GA/gtag, Plausible, PostHog, or Mixpanel anywhere. The only cookie is the admin-only `summit_draft_optin`; auth rides Supabase local storage. |
| Email sender | ✅ | **Supabase** (magic link and transactional). No separate provider. |
| Retention numbers | ✅ | **30 days** after deletion request or account closure; **30-day** rolling backup window. Now published in the live privacy policy §8. |
| Zero Data Retention | ✅ | **Not available to us.** It requires a commercial arrangement with Anthropic that Summit does not have. The published privacy policy §4.3 says so affirmatively rather than promising a discard we cannot deliver. Scott's draft recommended requesting it — worth an email, but do not build a claim on it. |
| Session deletion scope | ✅ | **Owner-scoped, shipped `cab07f8`.** "Delete this scan" on the learner's own report; a non-owner's delete flips zero rows. |
| Security contact | ✅ | **support@summitproficiency.com**, forwarding to both founders. Live 2026-08-27. |
| Unscrubbed upload contents | ✅ | Confirmed real (`server.js:3466`). **In the pilot the uploader is the PROFESSOR**, uploading his own course material — students do not upload. A scrub step is a **prerequisite before any student-upload flow**, not before this pilot. |
| Consent record | ✅ | **Migration 095 `terms_acceptances`** now records which version of the Terms and Privacy Policy each user accepted, append-only. Did not exist when Scott drafted this. |
| ⬜ Account-level deletion | **OPEN** | Session-level deletion exists; a full account-deletion path is **unverified**. The privacy policy §8 already promises it. **This is the one place the published policy may currently outrun the code.** |
| ⬜ Incident lead | **OPEN** | Scott or Taylor — name one. |
| ⬜ Breach notification window | **OPEN** | 72 hours is the conventional answer and matches GDPR; pick it or pick another, but pick. |
| ⬜ Monitoring / error tooling | **OPEN** | Discord alerting exists. Confirm whether it receives anything that counts as personal data. |

---

## 1. Product and the three-tier data model

| Tier | What the instructor sees | School process required |
|---|---|---|
| **Tier 1** | Aggregate, class-level — which concepts the class is collectively weak on. No individual attribution. | **None.** This is the fall pilot. |
| **Tier 2** | An individual student's results, **only because that student chose to share them** — revocable in both directions (migration 064). | **None.** Student-initiated disclosure. |
| **Tier 3** | Roster-linked dashboard identifying students by default, **or** required/graded use. | **FERPA designation + DPA + security review.** Not built, not this fall. |

The fall pilot with Prof. Reynolds runs at **Tier 1–2 only**. The governing idea:
**Summit is not a university vendor here — it is a tool students choose to use, that
happens to let them show results to their professor.** So long as that holds, the
student is the discloser and no institutional record changes hands.

**Four things end that**, each requiring the school process first: required use with no
alternative · grading *results* rather than completion · a roster arriving · the
professor setting sharing on students' behalf.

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
| Analytics | — | **None. There is no analytics vendor.** |

## 4. Retention

| Category | Retention | Deletion trigger |
|---|---|---|
| Account and profile | Life of account + **30 days** after closure | Account deletion request |
| Session transcripts | Life of account; individually removable | Learner deletes the scan, or account closure |
| Uploaded study material | Until the project or account is deleted | Project or account deletion |
| Scores, gap reports, learner memory | Life of account; memory gated on `consent_memory` | Consent withdrawal or closure |
| Payment references | 7 years | Statutory period |
| Consent and terms-acceptance records | As long as needed to evidence consent | — |
| Logs and telemetry | **30 days** | Rolling expiry |
| Backups | **30-day** rolling window | Overwritten on cycle |
| On Anthropic's side | Per Anthropic's standard retention — **we do not have ZDR**; flagged or held content up to 2 years | — |

## 5. Deletion

- **Session-level:** shipped (`cab07f8`). A learner deletes their own scan from their
  report; owner-scoped, so a non-owner's attempt affects zero rows.
- ⬜ **Account-level: UNVERIFIED.** The published privacy policy §8 promises deletion
  within 30 days of a request. Whether a working path exists has not been confirmed.
  **Treat this as a live gap, not a documentation task** — a promise in a published
  policy that the code cannot keep is worse than no promise.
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

- **Roles.** Incident lead: ⬜ **[Scott or Taylor — name one]**. Technical responder: Taylor.
- **Detection.** Existing Discord alerting, provider notifications, and user reports to
  **support@summitproficiency.com**.
- **Response.** Identify and contain, preserve logs, eradicate, recover, document a timeline.
- **Notification.** Affected users and any affected Institution per its DPA, without undue
  delay and within ⬜ **[72 hours — confirm]** of confirming a breach; authorities where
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
