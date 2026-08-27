# FERPA non-involvement checklist

**Created 2026-08-26.** The pilot's position is that **FERPA does not attach to Summit
at all** — not that Summit complies with it. Those are different claims and only the
first one is cheap. Every line below exists to keep the first one true.

**Why the position holds.** FERPA covers *education records*: records maintained **by
the institution**, or by someone acting on its behalf, about a student. Summit holds
none. Students create the content themselves, on accounts they made themselves, and
disclose it by their own choice. Data a student voluntarily hands a third party is not
an education record. That is a structural position, not a technicality.

⚠ **HONEST FLOOR: no attorney has read this.** The 2026-08-27 counsel meeting was
cancelled. This is the general shape of FERPA applied carefully to the actual code —
it is the best available answer, and it is not legal advice. Rebooking counsel to
confirm this read is the highest-value open item on the board.

---

## A. No institutional data path — VERIFIED IN CODE 2026-08-26

Re-run this grep after any auth, onboarding, or professor-surface change:

```bash
grep -rn -i "canvas\|learning suite\|\bLTI\b\|saml\|\bSSO\b\|shibboleth\|net_id\|netid" \
  server.js db.js lib/
```

- [x] **No single sign-on** — no SAML, Shibboleth, or BYU identity provider.
- [x] **No LMS integration** — no LTI, no Canvas, no Learning Suite.
- [x] **No roster import.** The `roster` in the code is Summit's OWN list of who opened
      the share link, assembled from Summit accounts. It is not a BYU class list.
- [x] **No institutional identifier stored** — no net ID, student ID, or `@byu.edu`
      handling anywhere in `server.js`, `db.js`, or `lib/`.
- [x] **Nothing is sent back to BYU.** No write path to any university system exists.

**If any one of these ever becomes false, the position in this document collapses**
and the Tier 3 process in `pilot_hub.md` applies instead.

## B. No institutional relationship

- [ ] **BYU is not the customer.** Students pay individually. No department invoice, no
      procurement contract, no PO.
- [ ] **No "school official" designation** has been requested, offered, or signed.
      Do not volunteer for one — it is the single act that would attach FERPA on purpose.
- [ ] **No data-processing agreement with BYU.**
- [ ] Summit is not performing a service the university would otherwise do itself.

## C. Voluntary and ungraded — the professor agreement carries this

Clauses 1–6 of the professor agreement (see `pilot_hub.md` § LEGAL). In short:

- [ ] Use is **optional** — either unassigned, or assigned alongside an **alternative
      assignment of comparable effort and equal credit**. The alternative is what keeps
      it optional once credit is attached; without one, use is required.
- [ ] **Results are not graded.** No score, gap, or report factors into any grade.
      **Credit for COMPLETION only is fine** and does not trip anything below — what a
      student *understands* is what must never be graded.
- [ ] **No penalty** for declining. A student who takes the alternative loses nothing.
- [ ] **Paid features are never part of the credit** — credit attaches to the free scan
      only, and nothing a student would have to pay for is required, assigned, or
      expected.
- [ ] If use ever becomes **required with no alternative, or its RESULTS graded**,
      **clause 6 fires**: professor sees no Summit-side results, students see no purchase
      prompt, proof travels through BYU's own system.
      **Credit-for-completion-with-an-alternative does NOT fire it** — the class is not
      captive, so the pay CTA stays on and the conversion data stays clean. Drawing the
      line at "graded" alone was the earlier wording, and it was too broad.

## D. Student-controlled disclosure — with the two exceptions stated honestly

- [ ] Everything above completion is shared **by the student's own choice**, lowerable
      at any time, and revocation is retroactive (verified `7b744bd`).
- [ ] **Exception 1 — the completion floor.** A professor above "none" always sees who
      finished. The student cannot revoke it. Small (no content), but it is the one
      disclosure that is not chosen, and it is the seam an opponent would press on.
      The share-ask copy states it plainly (`39bf879`) — keep it that way.
- [ ] **Exception 2 — small-cohort re-identification.** `lib/probe-v2.js:1909` — "2
      students missed this concept" beside a two-person roster names both. The
      **5-student cohort gate** is the mitigation. **Never lower it.**

## E. Tripwires — any ONE of these ends non-involvement

The checklist above is not a permanent state. Re-open the whole question the moment
any of these becomes true:

1. **BYU (or any department) pays.** Contract ⇒ school official ⇒ FERPA attaches.
2. **Use becomes required with no alternative, or its RESULTS become graded** —
   without clause 6's switches thrown. Credit for completion alongside a real
   alternative is not this.
3. **Roster linkage is added** — importing a class list, or matching students to a
   BYU-supplied identifier.
4. **SSO or LMS integration** is added for convenience. This is the likeliest
   accidental trigger: it will be proposed as a UX improvement, not as a legal change.
5. **Summit sends anything into a BYU system.**

None of the five is a reason not to grow. Each is a reason to run the Tier 3 process
first, deliberately, rather than discovering afterward that it was needed.

---

## Re-run this checklist when

- any auth or onboarding change lands (section A grep)
- a professor-facing surface changes what crosses (sections A + D)
- a new professor or course is onboarded (section C)
- anyone proposes an integration for convenience (section E, item 4)

---

# F. The professor report — the only surface that actually matters

Sections A–C are structural and, once true, stay true. **This section is the live one:
it is the only place where something about a student crosses to the person who grades
them.** Verified against `lib/probe-v2.js` 2026-08-26.

## The ladder, and what crosses at each rung

`REPORT_MODE_ORDER` (`probe-v2.js:1785`) — `none` 0 · `completion` 1 ·
`aggregate_gaps` 2 · `named_gaps` 3.

| Rung | What the professor sees |
|---|---|
| `none` | Nothing. Endpoint refuses entirely. |
| `completion` | Who finished. **No answers, no results.** |
| `aggregate_gaps` | The above + anonymous class-level trends. No individual results. |
| `named_gaps` | The above + which specific ideas **that named student** found hardest. |

- [ ] **The learner is told the rung BEFORE the scan**, in the words that rung actually
      means — `LEARNER_DISCLOSURE` (`probe-v2.js:1800-1803`). If the copy and the payload
      ever disagree, the copy is the promise and the payload is the bug.
- [ ] **`named_gaps` is the rung that most resembles an education record.** It is
      defensible ONLY because the student chose it themselves. It is not defensible on
      any other ground — do not make it a default, and do not let a professor request it
      on a student's behalf.

## The four mechanisms that keep this out of FERPA — do not weaken any

- [ ] **The student's own level is the CEILING** (`probe-v2.js:2052`):
      `eff = min(material, max(1, student))`. A professor raising the material level can
      never exceed what the student chose. **This is the load-bearing line in the whole
      feature.**
- [ ] **`disclosed_mode` is write-once and retroactive-proof** (`probe-v2.js:2047`). A
      student who probed while the material shared NOTHING stays invisible forever, even
      if the professor later turns sharing on. Keep it write-once.
- [ ] **One student = one row** (`_latestPerStudent`). Repeat attempts collapse. Measured
      in prod: one student with nine sessions cleared the 5-person gate alone.
- [ ] **Two independent gates on misconceptions**, answering different questions:
      `MIN_MISCONCEPTION_COHORT = 2` ("is this belief pooled?") and
      `MIN_MISCONCEPTION_CLASS_SIZE = 5` ("is the pool big enough to hide in?").
      **Raising either is always safe. Lowering either is a consent decision.**

## Misconceptions specifically — the fields that must NEVER cross

The aggregate block ships `principleId`, `label`, `studentCount`, and `beliefs[]` —
**and nothing else, on purpose.** These three fields exist on the card and are
deliberately withheld (`probe-v2.js:1880-1887`):

- [ ] **`quote`** — verbatim learner prose. 24 of 25 prod cards carry one. Verbatim
      writing re-identifies in a small class in a way a number never does.
- [ ] **`explanation`** — the matcher is told to "quote what they said", so it carries
      verbatim text too.
- [ ] **`belief`** — second person, written FOR the learner, embeds their fragments.

**Adding a field to that payload is a CONSENT change, not a display change.** It is the
single likeliest way this feature drifts into FERPA territory, because it will be
proposed as "the professor needs more context."

- [ ] **Beliefs stay SORTED** (`probe-v2.js:1930`). Source order = completer order =
      roster order, so an unsorted list lets a professor line the two up and re-attribute
      a belief to a student. The sort is a privacy control. Never "improve" it into
      frequency or recency ordering.

---

# G. Making a REQUIRED assignment stay out of FERPA

Ruled 2026-08-26. The move is not to argue the disclosure is permissible — it is to
**cut the Summit→professor data path entirely**, so there is nothing to argue about.
Summit becomes a textbook: assigning outside material and collecting proof of use is
completely ordinary and makes nobody a school official.

- [ ] **1. Set the material to `report_mode = 'none'` BEFORE the link is distributed.**
      Not lowered afterward — before. At `none` the endpoint refuses entirely
      (`probe-v2.js:2034`, F3), and `disclosed_mode` then makes every session from that
      period permanently invisible even if the mode is later raised. **Doing this in the
      wrong order is the only way to get it wrong**, and it is not recoverable by
      lowering the setting afterward.
- [ ] **2. Pay CTA suppressed for that class.** A captive class shown "pay to close your
      gaps" is the real reputational risk, and it is not a FERPA issue — no amount of
      FERPA care touches it. Also: conversion measured on required use is contaminated
      data, since a required purchase is not evidence of demand.
- [ ] **3. Proof of completion travels through BYU's own system** — a screenshot
      submitted to Learning Suite. The professor's copy IS an education record, held by
      BYU under obligations BYU already has. That is fine. It is theirs, not yours.
- [ ] **4. Summit sends the professor nothing, receives nothing from them, and holds no
      class list.** Section A already guarantees the second and third.
- [ ] **5. The professor cannot flip the mode back on mid-term to peek.** Mechanically
      prevented by `disclosed_mode` (write-once) — but state it in the agreement anyway,
      so nobody tries and then reports the feature as broken.
- [ ] **6. Students are still told what happens**, matching `LEARNER_DISCLOSURE.none`:
      nothing reaches the professor from Summit.

**What this costs, stated plainly:** no class gap map, no misconception view, no
professor-facing product at all for that class. It buys permission by removing the
feature. **That is the correct trade for a required class and the wrong one for a
voluntary class** — which is why clause 6 of the professor agreement fires on
"required or graded" and on nothing else.
