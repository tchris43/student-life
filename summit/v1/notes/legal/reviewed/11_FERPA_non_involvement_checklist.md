# FERPA non-involvement checklist

> **⚠️ REVISED 2026-08-31 — READ BEFORE USING THIS CHECKLIST.**
> Summit now **auto-reports** each completing student's name and gaps to the professor.
> The sharing ladder is gone: no rungs, no end-of-probe ask, no anonymous option, and
> `report_mode` is retired. Every checklist item below that verifies a rung, a level, a
> student choice, or the anonymous path is **superseded** — those behaviors no longer
> exist to verify. See `notes/specs/probe_scoring_report_spec.md` § Consent.
>
> **The position in this document is UNCHANGED and the reasoning below still holds**,
> because it never rested on the ladder. It rests on two facts, both still true:
> **(1)** Summit receives no roster and no record from the institution — students create
> their own accounts and supply their own names; **(2)** use is voluntary, backed by a real
> alternative assignment. zyBooks operates on exactly this footing, reporting names,
> emails, and per-activity scores with no student choice while stating it is **not a
> "School Official"** under FERPA (https://www.zybooks.com/statement-ferpa/).
>
> **What DID get more fragile:** anonymity was one of two routes a student had to avoid
> disclosure. Only §2.3's alternative assignment remains, so trigger (a) — required use
> with no alternative — is now the single thing standing between this pilot and the
> institutional process. Verify §2.3 harder than anything else on this list.
>
> **Retired as a trigger: (d), "the professor sets a sharing level on students' behalf."**
> There is no sharing level for anyone to set. It returns the moment any per-student
> instructor control is built.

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
- [ ] **Exception 2 — small-cohort re-identification.** "2 students missed this
      concept" beside a two-person roster names both. The **5-student cohort gate** is
      the mitigation. **Never lower it.**
- [ ] **The identity itself is student-entered** (2026-08-27). Summit has no roster and
      no student ID; the name on the completion list is free text the student typed, or
      "Anonymous" if they chose that. The start screen will not let them past without
      answering, and nothing is preselected — `normalizeTesterName` (`server.js:9351`)
      turns a blank or whitespace answer into null rather than into a name nobody chose.
      This is what lets §A say Summit never receives an institutional identifier: it
      cannot, because the only identifier in the system is one a student wrote down.
- [ ] **Anonymity is unnamed, not unlinkable — say so, do not oversell it.** An anonymous
      participant is still their own row, so a small section can identify one by
      elimination. Same shape as Exception 2 and mitigated the same way. The product does
      not claim otherwise to students, and the pilot understanding §4 states it to the
      professor. **If Summit ever starts claiming anonymity is absolute, that is a defect
      in the copy, not a feature request for the payload.**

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
6. **A professor regains any control over what his students share.** A per-material
   default, a "recommended" level, a nudge, a bulk setting — any of them is trigger (d)
   of the pilot understanding §2 coming back, whatever it is called in the UI. It will
   be proposed as removing a step for the professor, not as a legal change.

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
| `named_gaps` | The above + which specific ideas **that individual student** found hardest, under the name they entered — or under "Anonymous" if that is what they chose. Sharing detail and being identified are **independent choices**; Summit does not bundle them. |

- [ ] **The learner is told BEFORE the scan starts** — `DISCLOSURE_NOTICE`
      (`probe-v2.js:1843`), rendered on the start screen above the Begin button, not as a
      banner during the scan. If the copy and the payload ever disagree, **the copy is
      the promise and the payload is the bug** — enforced literally: the sentence is
      pinned character-for-character in `lib/probe-v2.js`, in `public/probe.html`, and in
      `tests/unit/probe-disclosure-notice.test.js`, so it cannot drift in one place.
      **ONE string, not one per rung** (2026-08-27). It used to vary by the level the
      professor had configured; he no longer configures one, and at that moment the
      student has not chosen either — so it states the FLOOR, which is what happens
      whatever they pick later, and says the rest is theirs. The rungs are described
      where they are actually chosen: on the report screen, after the scan.
- [ ] **`named_gaps` is the rung that most resembles an education record.** It is
      defensible ONLY because the student chose it themselves. It is not defensible on
      any other ground — do not make it a default, and do not let a professor request it
      on a student's behalf. **As of 2026-08-27 he structurally cannot**: see mechanism 1
      below.

## The five mechanisms that keep this out of FERPA — do not weaken any

- [ ] **1. The professor has no sharing control at all** (2026-08-27). Every
      professor-created material is pinned to `PROF_MATERIAL_REPORT_MODE`
      (`probe-v2.js:1809`), derived as the top of the ladder so his ceiling can never
      bind, and `POST /api/probe/v2/configure` ignores any level a client sends. This is
      trigger (d) of the pilot understanding §2 removed at the source rather than
      promised in prose. **The `report_mode` column and the `Math.min` ceiling below are
      deliberately KEPT** — the mechanism still exists, nothing is wired to it.
      **The residual is CLOSED (2026-08-28):** `PUT /api/probe/v2/material/:id/report-mode`
      and `db.setProbeReportMode` are deleted, and the two professor-facing labels that
      printed the level back at him are gone. There is now NO write path to `report_mode`
      after create — the column is set once and never updated. A contract test in
      `tests/unit/probe-v2-routes.test.js` fails if the route returns anything but 404.
- [ ] **2. The student's own level is the CEILING** (`probe-v2.js:2136`):
      `eff = min(material, max(1, student))`. A professor raising the material level can
      never exceed what the student chose. **This is the load-bearing line in the whole
      feature.**
- [ ] **3. `disclosed_mode` is write-once and retroactive-proof** (`probe-v2.js:2133`). A
      student who probed while the material shared NOTHING stays invisible forever, even
      if the professor later turns sharing on. Keep it write-once.
- [ ] **4. One student = one row** (`_latestPerStudent`). Repeat attempts collapse. Measured
      in prod: one student with nine sessions cleared the 5-person gate alone.
- [ ] **5. Two independent gates on misconceptions**, answering different questions:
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
