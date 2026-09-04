# CES SOC — Ben Burk reply, 2026-08-31 (received; pasted by Taylor 2026-09-03)

**From:** cessoc-riskmgt@byu.edu (Ben Burk, Info Security Risk Manager, CES SOC)
**To:** Taylor, cc cessoc-assessment@byu.edu
**Re:** Vendor Security Risk Assessment — Summit (small third-party learning tool)

## Verdict: it DOES go through a risk assessment

Not integrated with Canvas or BYU systems, but a third-party SaaS used by a BYU faculty
member and students, processing student accounts, submitted work, tutoring conversations
and AI output. The Claude API "warrants review by the appropriate AI/privacy stakeholders."

## His initial assessment

- Vendor classification: small third-party SaaS/web application
- BYU integration: none reported
- Authentication: vendor-managed email/password; no institutional SSO
- Data involved: student names or aliases, email addresses, lecture materials, student
  responses, diagnostic conversations, and potentially other information students
  voluntarily enter
- Grades or official student records: none reported
- AI component: Anthropic Claude API
- SOC 2: vendor does not have SOC 2
- **Preliminary risk: LOW TO MODERATE**, pending confirmation of data handling and AI controls

## The eight follow-up questions

1. What exact information is collected during account creation?
2. Can students use aliases, or are real names and BYU email addresses required?
3. Is student work or conversation content retained, and for how long?
4. Where is the application and data hosted?
5. Who can access student submissions and conversations?
6. Is there a deletion process for student accounts and submitted content?
7. What happens if students enter sensitive or personally identifiable information?
8. Is the tool intended only for voluntary practice, with no grading or official
   academic-record function?

## Artifacts he asked for

- Proposed data-flow summary or diagram
- Subprocessor list
- Retention/deletion policy
- Incident-response plan
- Anthropic API data-handling terms — **before completing the assessment**

## On SSO

> "Email/password authentication is not automatically disqualifying for a small
> instructional tool, institutional SSO provides stronger account control and easier
> access removal."

Read: a factor, not a gate. No rebuild demanded.

## What he did NOT answer

Taylor asked three questions. Ben answered one (SSO, above) and left two open:

- **The Anthropic / conditionally-approved-GenAI-list reading** — whether Anthropic is
  evaluated as Summit's disclosed subprocessor rather than needing separate approval.
  Switching providers is a rebuild; this is the expensive unknown.
- **The SOC 2 path for a two-person vendor.**
