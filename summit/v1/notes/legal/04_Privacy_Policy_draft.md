# Summit AI — Privacy Policy (DRAFT)

**Status:** DRAFT for attorney review. Not legal advice. First pass covering what data Summit collects, how it's used, third parties, and student-data considerations (FERPA-adjacent). Bracketed items need confirmation.

**Effective date:** [TBD]
**Provider:** [Summit AI LLC], a Utah limited liability company.

---

## 1. Scope
This policy covers Summit's AI learning tool and the Momentum app [confirm whether one combined policy or separate]. It explains what we collect, why, who we share it with, and your choices.

## 2. What we collect
- **Account info:** name, email, authentication identifiers.
- **Session content:** the messages you send and Summit's responses (your study transcripts).
- **Uploaded materials:** files you upload for study (PDFs, docx, etc.).
- **Derived data:** your learning score/report and related analytics.
- **Usage/technical data:** log data, device/browser info, timestamps, token-usage metrics.
- **Payment data:** handled by Stripe; we receive limited transaction info, not full card numbers.

## 3. How we use it
- To provide the service (run sessions, generate responses and reports).
- To improve Summit's pedagogy and reliability.
- To handle payments, support, and security.
- To show demo sessions to professors/investors **only with your specific demo consent.**

## 4. 🔴 Third-party AI provider (important disclosure)
Your session content and uploads are sent to **Anthropic** (the Claude AI API) to generate responses. This is essential to how Summit works. Anthropic processes this data under its own terms and data-use policy. [Confirm exact language + whether Anthropic's business/commercial terms mean the data is not used to train their models — verify and state accurately.]

## 5. Other service providers
- **Supabase** — cloud database/storage for accounts, transcripts, scores.
- **Render** [confirm] — application hosting.
- **Stripe** — payment processing.
- **Apple** — for the Momentum app distribution.
Each processes data on our behalf under their terms.

## 6. 🟡 Consent controls
You can control certain uses via toggles in the app:
- Storage, research/improvement, demo, and cross-session memory are **separate consents.**
- [INTERNAL NOTE — not for publication: the memory toggle is not yet fully enforced at the data layer; must be fixed before this policy publishes so we don't misstate our practices. See briefing §4.5.]

## 7. 🟡 Student data & FERPA
- Summit is used by students but is a **third-party tool students choose to use**, not an official institutional system.
- We aim to **minimize identifiable data** (moving toward storing an account ID rather than names alongside transcripts).
- We do **not** provide student-identifiable data to professors or third parties except with the student's explicit consent.
- [Confirm with lawyer whether/when FERPA obligations attach, and what a school data-processing agreement would require if a department becomes the customer.]

## 8. Data retention & deletion
- We retain data as long as needed to provide the service and for the pilot/research purposes you consented to.
- You can request **access to** or **deletion of** your data at [support email — TBD]. We will delete it except records we're legally required to keep (e.g., payment records).
- [Confirm a concrete default retention period.]

## 9. Security
- Data is stored with our cloud providers with encryption at rest [verify on by default in Supabase].
- Access is limited to the founders for product/pedagogy purposes.
- No system is perfectly secure; we can't guarantee against all breaches.

## 10. Children
Summit is for users **18+.** We do not knowingly collect data from anyone under 18. [If this ever changes, add COPPA/parental-consent handling.]

## 11. Your rights
Depending on where you live, you may have rights to access, correct, delete, or restrict use of your data. Contact us to exercise them. [Confirm which state privacy laws (e.g., CCPA/CPRA if any California students) apply given a nationwide student base.]

## 12. Changes
We'll post updates here and notify you of material changes [how — TBD].

## 13. Contact
[support email / mailing address — TBD]

---

## Open questions for the lawyer
1. Do any **state consumer-privacy laws** (CCPA/CPRA, etc.) apply given students may live anywhere?
2. When does **FERPA** attach to us, and what changes at department-pays scale (data-processing agreement)?
3. Exact, accurate language on **Anthropic's data use** (training vs. not) — must be truthful.
4. Required **retention** vs. deletion-on-request — what must we keep?
5. Does the research/improvement use trigger **IRB / human-subjects** considerations?
6. One combined policy for Summit + Momentum, or separate?
