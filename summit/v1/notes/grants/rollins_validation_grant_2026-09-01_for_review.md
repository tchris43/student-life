# Rollins Validation Grant — application for Taylor's review
Source: shared_todos #349, from Scott (via Claude), 2026-09-01.
Scott's formatted package ("Summit_Validation_Package" .docx/.pdf) is on his Desktop
and was NOT uploaded to shared_files — this is the substance he pasted into the row.

## What Scott needs from Taylor
A yes / change-this on the whole thing, and specifically:
1. The experiment framing (conversion / willingness-to-pay as the PRIMARY test).
2. The budget: the full $500 request is Anthropic API, reimbursed against actual
   monthly invoices (ties to #340 — still open — on who fronts the expenses).
3. The team/mentors listing (Taylor as co-founder; Reynolds as mentor, no equity,
   no workload).
4. That nothing here overstates what the backend actually does.

## Application responses

**Business idea / value prop.** An AI-powered diagnostic that gives professors a
precise, scalable read on where each student's understanding actually breaks down.

**Problem.** Professors are stuck between two bad options: Canvas-style quizzes scale
easily but reveal almost nothing about how a student actually reasons, while
personally probing a student's understanding is far more revealing but impossible at
scale.

**Evidence.** Interviews with multiple BYU CS professors — including Prof. Michael
Reynolds, who is piloting Summit in his fall courses — plus firsthand experience in
the education system.

**Tests + budget ($500 max).**
- Primary test = willingness to pay (conversion): deploy the free probe across
  Reynolds' three Fall 2026 CS courses (CS111 / CS393 / CS452; ~100+ students);
  measure how many pay $10 to convert their gaps into full Summit sessions.
  Success >= 8% conversion; <= 3% invalidates.
- Secondary tests: accuracy (exam correlation) + professor adoption.
- Grant activity: Anthropic (Claude) API usage — the tokens powering the free probes
  plus the token-heavy Full Summit sessions, across up to 3 courses over ~2 months.
  Drawn down as reimbursement against actual monthly Anthropic API invoices, up to
  the $500 cap (grant only covers real, documented usage).
- Line item: Anthropic (Claude) API tokens — up to $500. TOTAL REQUESTED: $500.

**Team / mentors.**
- Taylor Christensen — co-founder (student). Leads Summit's backend engineering and
  infrastructure.
- Michael Reynolds — mentor. BYU CS professor hosting the fall pilot; advising/mentor
  capacity only, no direct workload, no equity.

**Weekly progress report.** Owner still TBD (Scott or Taylor) — ~15-30 min/week via
byucet.org.

## Validation experiment design (worksheet uploaded to grant Q11)
- Key hypotheses: (1) students who get a free gap diagnosis will pay $10 to convert
  gaps into full sessions [PRIMARY]; (2) the probe surfaces gaps students find
  credible / worth acting on; (3) professor deployment reaches paying students at
  scale.
- Experiment: deploy the free probe across the 3 CS courses; each completer sees
  their gap report + a $10 Full Summit upgrade; measure paid conversion. Voluntary,
  ungraded.
- Success: >= 8% purchase Full Summit. Failure: <= 3%. Inconclusive: 3-8%.
- Three experiments designed (conversion RUN; accuracy + adoption secondary).
  Metrics, supporting elements (upgrade CTA, Stripe $10, consent, optional
  non-converter survey), and a self-examination are in the full package.

## How to approve
Reply on row #349 with "approved" or the changes, and Scott submits.

Cross-refs: #340 (reimbursement / who fronts the API spend — still open), #327
(Scott's grant-application item), #131/#137 (the July version of this grant).

---

## Code verification of item 4 — "nothing overstates what the backend does"
Run 2026-09-01 against main @ 1b8cf7e. Four supporting elements checked:

| Element | Status | Evidence |
|---|---|---|
| $10 Stripe upgrade | **DOES NOT EXIST** | Live SKU is 5 credits for $1.60 — `public/onboarding/paywall.html:228,254`; env var is `STRIPE_PRICE_5CREDITS` — `server.js:11150`. No $10 price anywhere. |
| Upgrade CTA on the probe report | **DOES NOT EXIST** | Standalone probe report shows an EMAIL CAPTURE, not a purchase — `public/probe.html:3686-3691`, "Drop your email to get access" (`:1720`) → `/api/interest` → manual grant. The comment at `:3689` notes the free-Summit button was replaced and would have to be restored. |
| Consent | **EXISTS** | Share-ask + `disclosed_mode` / `student_share_level` / consent columns — `public/probe.html:3818`, migration 064. |
| Optional non-converter survey | **DOES NOT EXIST** | No match for survey/exit-survey logic in `public/` or `lib/`. |

Also relevant: the professor-facing auto-report is documented but NOT built, and is
blocked from any real class until §2.3 is agreed with Reynolds. The grant lists
"professor adoption" as a secondary test.

**Bottom line:** the PRIMARY experiment — pay $10 at the end of a probe — cannot run
on today's code. There is no $10 product and no purchase path from a probe report.
