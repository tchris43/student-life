# Fall pilot — the hub

**Created 2026-08-25.** This is the DISPATCHER for the Fall 2026 CS111 pilot with
Prof. Reynolds. It owns the pilot-wide checklist — engineering, legal, payment, and
the Reynolds relationship. Tasks get kicked off in OTHER conversations; this doc is
where they are listed and where they get closed.

**Rules for whoever picks up a row:**
1. **Grep before you build.** This board lags the repo. On 2026-08-24 three of five
   checklist items turned out to be already shipped.
2. **Close the row the same turn the work lands**, with the commit hash.
3. **Probe engineering rows live in `probe_pilot_readiness.md`, not here.** This doc
   points at it. Do not duplicate rows across the two — that is how the board drifts.

---

## What the pilot is testing

Two hypotheses, both ruled by Taylor 2026-08-25:

1. **The probe identifies real gaps.**
2. **Students pay to close them.**

Anything that serves neither is not pilot-blocking, however good an idea it is.

---

## Decisions already ruled — do NOT re-litigate

| Decision | Ruling | Date |
|---|---|---|
| Ground truth for "gaps are real" | Ship on vibes this term. Variance / grounding / "that's not it" all declined. | 08-25 |
| Minimum cohort floor | NOT needed — Reynolds' classes are 30+. Per-concept small-n flagged and declined. | 08-25 |
| Join by code | Cut. The link proves the same thing. | 08-25 |
| Student probe history | Cut. Retention, not either hypothesis. | 08-25 |
| LeetCode check-off | Cut. Taylor called it optional at the outset. | 08-25 |
| Enrollment gate | Ruled out — the link IS the access control. Consequence: probe runs are uncapped per user and per material, no server-side turn ceiling, Prober + Scorer both on Sonnet. | 08-24 |
| Tier for fall | Tier 1 (aggregate, no attribution) + Tier 2 (student-initiated sharing). Tier 3 is not this term. | 08-25 |

---

## BEFORE THURSDAY 2026-08-27 (the faculty retreat)

Reynolds is discussing Summit with the whole CS faculty at their retreat. He signed
up for a demo on 2026-07-22 and was never contacted.

- [ ] **Reply to Reynolds** — propose a demo before the retreat; answer "will it be
      ready this fall" honestly; give him the one-paragraph tiered plan he can repeat
      at the retreat. *(Taylor)*
- [x] **Decompose spinner silent death** — DONE 2026-08-25, `df44f5a`. Taylor ruled
      fork A: `watchDecomposing` never stops on time. At six minutes of wall clock it
      pins "This is taking longer than usual — still working" and drops the poll from
      3s to 10s; only ready/published/failed end the watch. Two adjacent defects found
      while testing and fixed in the same commit — the *failed*-probe message had never
      reached the screen either (`loadMaterials()` wiped it every time), and it must not
      talk over a reload that itself failed. Pinned by
      `tests/browser/decompose-spinner.spec.js`, 7 specs, counter-examples proven by
      injection. **Two things it does NOT cover, both pre-existing and still open:**
      `#decomposing` is ONE shared box, so with two materials carving at once the first
      to finish blanks it for the second; and a watch resumed by a page REFRESH never
      calls `startDz`, so it shows nothing at all until the six-minute notice reveals
      the box. Neither is new, neither was touched.
      *(Claude, on ruling)*
- [x] **Reply to casey@byu.edu** — second BYU professor, signed up 2026-08-25 16:04
      off Reynolds' faculty email. Answered by Taylor 2026-08-25.

---

## BEFORE STUDENTS TOUCH IT

- [ ] **Probe-v2 records nothing on turn failure.** `lib/generation-failures.js` +
      migration 083 are wired into `fluency-drill.js` and `probe-chat.js` but NOT
      `probe-v2`, which is the pilot's path. Also `persist()` sits inside the try (a
      failed turn writes no transcript row), and the client reads `evt.error` while
      the server sends `{type:'error', message}`, so the learner always gets the
      generic "(Something went wrong.)". **With 30 students on Sonnet at once, 429s
      are likely and you would be blind to all of them.** ~15 min. Highest value on
      the board.
- [ ] **Confirm revocation is retroactive** — lowering a student's share level must
      clear the professor's view, not just future reads. `share-level` endpoint +
      `shapeProfReport`.
- [ ] **Walk the pilot script end to end, fixing nothing.** Log every break, then
      sort into blocks-the-walk / ugly-but-walkable / never-hit-it, and fix only the
      blockers. Script is below. **Nobody has watched a live scan** — every probe
      surface shipped since 08-20 says so in its gameplan flag. No agent can do this.
- [ ] **Bare score on the arrival screen** — needs one line of copy from Taylor. The
      2026-08-20 ruling that restored the number requires the "deliberately harder
      than a school grade" framing to come back with it, and it did not. ~10 min.
- [ ] **Clean the 31 orphaned duplicate (user, material) pairs** in prod, left from
      before the resume fix. They will inflate pilot completion counts.

---

## BEFORE ANYONE IS CHARGED

- [ ] **Founder agreement.** The LLC exists; there is no signed agreement between
      Scott and Taylor, and payments route to Scott's personal bank. This blocks
      taking student money regardless of what BYU does. *(Scott + Taylor, Monday
      2026-08-31)*
- [ ] **Price and SKU** for the gap-closing course — decide what a student actually
      buys and for how much. Stripe checkout, webhook, credits, and the free-taste
      entitlement are all already built.
- [ ] **Pay CTA on the probe report**, seeded from THAT probe. The route exists
      (`server.js:7175`) but nothing in `probe.html` or `index.html` calls it, and it
      seeds from `getMostRecentProbeWithGaps` — the newest probe, not the one on
      screen. Breaks the moment a student has two.
- [ ] **Funnel view** — started / finished / reached report / clicked pay / paid.
      Without it, hypothesis 2 produces no number. `token_usage` already covers cost.

---

## TIER 3 — after the pilot, not now

Required or graded use, and any roster-linked professor dashboard, need the BYU
process. Reynolds' CS452 idea ("I'd literally make using Summit the assignment") is
required use and lands here.

- [ ] FERPA "school official" designation, driven with Reynolds' department
- [ ] DPA with BYU + confirmation of what Anthropic's terms already give on retention
      and training
- [ ] Security-review artifacts: data-flow diagram, subprocessor list, retention
      schedule, incident-response plan, deletion mechanism
- [ ] **CS452 concept coverage.** The problem bank is 42 ALGORITHMS concepts. Scaling,
      concurrency, race conditions, auth/authz have ZERO coverage, so every CS452
      probe degrades to belief-only cards with no practice problems. This is a content
      build, and it is the real reason CS452 is not this term — not the legal tier.

Legal picture relayed to Scott as shared-todo **#330** (informational).

---

## The pilot walk script

Rule: **fix nothing during the walk.** Log and keep moving.

**Professor lane**

1. Sign in, land on the professor page
2. Upload the DFS PDF
3. Text comes back readable; trim to the portion you want; accept
4. Decompose runs to completion without a hang
5. Review screen — right concepts, right depth, spot-check two problems and keys
6. Publish
7. Copy the link

**Student lane — clean browser, second account**

8. Open the link, sign in
9. Disclosure notice appears before the scan (`b1cb10e`)
10. Scan runs — questions land, no dead ends, refresh mid-scan resumes
11. Reach the closing problem, submit
12. Report appears: named misconceptions + LeetCode links that match them
13. Click through to pay — *known blocker, see above*
14. Land in a course built from THIS probe — *known blocker, see above*

**Back to professor**

15. Class gap map shows the aggregate
16. Completion strip counts them

**Measurement**

17. Answer "how many started / finished / paid" — *known blocker, see above*

---

## Reynolds — what he actually asked for

From his interest-form message (`mtr26@byu.edu`, 2026-07-22) and his 2026-08-25 email:

- **CS111** — recursion; and knowing what students get and don't get across topics.
  Well covered by the concept bank.
- **CS393** — BigO runtime and memory efficiency "at a deep level"; DFS, BFS, DP;
  where they are before the final. Well covered. Closest adjacent win — practice on
  CS393 material next.
- **CS452** — scaling, concurrency and race conditions, auth/authz. Wants to make
  Summit the assignment because AI has broken build-it-yourself as a mastery signal.
  Zero concept coverage + Tier 3. Strongest signal in his message; not this term.

**His stated primary need is Tier 1.** He works semester over semester and adjusts the
following term's activities, assignments, and policies — he says he cannot pivot
mid-semester because attendance is the problem. He does not need individual
attribution to get value this fall.

**Open question for him:** do concepts skipped because the student held the harder
concept above them count as covered in his coverage line?

---

## Pointers

- Probe engineering rows — `probe_pilot_readiness.md`
- Scott's legal FYI — shared-todo #330
- Collision flags before any multi-file run — the gameplan memory file
- Ceiling is TWO agents at a time; `db.js` and `lib/probe-v2.js` are the shared
  surfaces and three concurrent agents will collide there.
