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

## BEFORE FRIDAY 2026-08-28 — meeting Casey (BYU CS)

**This is DISCOVERY, not a demo.** Casey signed up 2026-08-25 off Reynolds'
faculty email and said so plainly: *"Not sure yet whether or not I want or will
use it, but I'm interested in learning."* Taylor has replied. Nobody knows what
Casey teaches yet.

- [x] **What Casey teaches: computer networks and systems programming** (Taylor,
      2026-08-26). **ZERO overlap with the 42-concept bank**, which is entirely
      algorithms — nothing on TCP, congestion control, sockets, concurrency,
      memory management, processes, or caching.

      **What that does and does NOT break.** The probe itself still works on
      Casey's material: the scan, the misconception naming, and the class gap map
      are all driven by the decomposed material, not by the catalog. Only the
      *practice problem* half degrades — cards fall back to belief-only with
      nowhere to send the student next.

      **Do NOT demo the report on a networks PDF.** Uploading Casey's own material
      live would render belief-only cards and read as broken. Demo on the DFS
      material; talk about theirs.

      **The real question for Friday, and it is one Casey can answer and Taylor
      cannot: what does practice look like in a networks course?** If the answer is
      labs, packet traces, and implementation projects rather than discrete
      problems, then the LeetCode model does not port at all and the fix is a
      different problem model — not 42 more authored concepts. Worth knowing before
      building anything.

      **This is now the SECOND request for systems coverage.** Reynolds' CS452 asks
      for scaling, concurrency, race conditions, and auth — the same missing domain.
      Two independent professors pointing at one gap moves a systems concept bank
      from "tier 3 someday" to the most-requested thing Summit does not have. Still
      not before the pilot.
- [ ] **Walk the script before Friday** *(Taylor, ~45 min)* — see the row below.
      Still worth it even for discovery: nobody has watched a live scan, and a
      discovery call usually turns into "can you show me."
- [ ] **Score copy line** *(Taylor, ~10 min)* — it is what a professor sees on the
      arrival screen.
- One known rough edge that could surface live: the **empty-turn path records
  nothing and shows nothing** — `probe-v2.js:1676` refuses to persist an empty
  response without throwing, so it never reaches the catch. If it fires the
  learner pane simply stalls with no error at all. (The shared `#decomposing` box
  problem was closed 2026-08-26, `2de9b0c`.)

**Signup check 2026-08-26: no new real signups** — only Taylor's own test rows
since Casey. The retreat is Thursday, so any surge lands Thursday/Friday.

⚠ **`notified_at` is still NULL on every row in the table.** Nobody who signs up
is contacted by anything. That is what left Reynolds waiting five weeks. If the
retreat produces ten signups into the same silence, it repeats at scale — with an
audience that just heard about Summit from a colleague.

---

## BEFORE THURSDAY 2026-08-27 (the faculty retreat)

Reynolds is discussing Summit with the whole CS faculty at their retreat. He signed
up for a demo on 2026-07-22 and was never contacted.

- [x] **Reply to Reynolds** — sent by Taylor 2026-08-25.
- [x] **Decompose spinner silent death** — DONE 2026-08-25, `df44f5a`. Taylor ruled
      fork A: `watchDecomposing` never stops on time. At six minutes of wall clock it
      pins "This is taking longer than usual — still working" and drops the poll from
      3s to 10s; only ready/published/failed end the watch. Two adjacent defects found
      while testing and fixed in the same commit — the *failed*-probe message had never
      reached the screen either (`loadMaterials()` wiped it every time), and it must not
      talk over a reload that itself failed. Pinned by
      `tests/browser/decompose-spinner.spec.js`, 7 specs, counter-examples proven by
      injection. **Both remaining gaps closed 2026-08-26, `2de9b0c`** — the shared
      `#decomposing` box is no longer blanked by one probe finishing while another is
      still carving, and a refresh mid-carve now shows the indicator immediately. Three
      further rulings landed with it: the wait is dated from the material so a refresh
      cannot restart the six minutes, the notice names its probe only when two are
      building, and a pinned notice outranks a sibling's pass-N message. Spec is 13
      cases, every counter-example proven by injection.
      *(Claude, on ruling)*
- [x] **Reply to casey@byu.edu** — second BYU professor, signed up 2026-08-25 16:04
      off Reynolds' faculty email. Answered by Taylor 2026-08-25.

---

## BEFORE STUDENTS TOUCH IT

- [x] **Probe-v2 records nothing on turn failure.** DONE 2026-08-26, `b4a581a`.
      All three defects closed in `lib/probe-v2.js`'s chat catch. It now writes the
      `generation_failures` row (fire-and-forget, never awaited, `PHASE.STREAM`, the
      same posture as `fluency-drill.js:813` / `probe-chat.js:580`); it writes the
      TURN down, which the old code lost because `await persist(...)` sat inside the
      same try; and it emits `rate_limited` for 429/529/503 instead of collapsing
      every failure into `handler_failed`, so `probe.html` can tell the learner
      "wait a moment, then send that again" rather than "Something went wrong."
      `handler_failed` stays the default code -- this only ADDS one, so nothing that
      already reads it changed. Pinned by `tests/unit/generation-failures.test.js`
      (probe-v2.js added to the calls-the-recorder and does-not-await lists);
      counter-example proven by removing the call and watching it go red. Unit gate
      2227/2227.

      **Scoring gate: RULED and closed.** Taylor ruled 2026-08-26 to exclude the
      failed turns, and `db.countProbeExchanges` now does — it subtracts a second
      count of ASSISTANT rows carrying the marker, so a student who hits three 429s
      and re-sends no longer clears the ">5 exchanges = worth scoring" bar on two
      real answers. The marker moved into `lib/generation-failures.js` so `db.js` and
      `probe-v2.js` share ONE string; two copies would have put failed turns back in
      the count silently. Matching only assistant rows means it cannot be spoofed by
      a learner typing the marker into the chat box, and the exclusion query is
      fail-soft to the raw count — this function decides whether a finished scan is
      scored at all, so a refinement to it must never become a new way for scoring to
      die. Pinned by `tests/unit/probe-v2-db.test.js`, counter-example proven by
      deleting the subtraction.

      **Two things it still does NOT cover:**
      1. **The marker reaches the Scorer**, not only the learner's transcript pane --
         paired with a question that then appears a second time verbatim on retry.
      2. **The empty-turn path still records nothing.** `probe-v2.js:1676` refuses to
         persist an empty response and does not throw, so it never reaches the catch:
         no transcript row, no failure row, no error code. Pre-existing, untouched,
         and now the LAST silent path -- which makes it easy to believe it is covered.
- [x] **Confirm revocation is retroactive — VERIFIED 2026-08-26, no leak found.**
      Re-derived the server path end to end (`/api/probe/v2/material/:id/reports`
      -> `db.getProbeReportsForMaterial` -> `probeV2.shapeProfReport`): the endpoint
      is a straight read-shape-respond with no memoization, and the student's level
      is re-read from `sessions` on every request. The stored `probe_prof_report`
      prose IS pre-rendered, but it reaches the response only inside
      `shapeProfReport`'s `mat >= 3` / `eff >= 3` branch — no path around the ladder,
      and `getProbeReportsForMaterial` is its only reader outside the writer. Pinned
      by a contract test in `tests/unit/probe-v2-prof-report.test.js`, counter-example
      proven red twice: raise the floor, and swap the live level read for the
      write-once snapshot. Landed 7b744bd.
      **Two things the walk turned up — Taylor rules, nothing was changed:**
      (a) `class-gap-map.html` fetches `/reports` ONCE at boot and never refetches,
      and `/reports` sends no `Cache-Control`. A professor holding the tab open
      across a revocation keeps the rendered old view until reload. Bounded (nothing
      persists), but it means "retroactive" is *next read*, not *immediately*.
      (b) The FLOOR: `Math.max(1, student)` means a student can never drop below
      `completion` — the professor always sees that they completed. Deliberate, and
      it belongs in the student-facing disclosure copy; "students can revoke" is not
      the whole truth without it.
      The open AUDIT privacy fork in `shapeProfReport` (told-nothing students stay
      fully invisible vs. the spec read literally) is still unruled.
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

## LEGAL — what the pilot rests on

**Ruled 2026-08-26.** Tier 1 + Tier 2 are lawful this term WITHOUT the BYU FERPA
process for exactly one reason: student use is **voluntary and ungraded**, and
everything above completion is **shared by the student's own choice**. Every row
below exists to keep that true. If use becomes required or graded, the pilot is
Tier 3 and the section at the bottom of this doc applies instead.

- [ ] **Put the optional-and-ungraded clause in the professor agreement.** Terms for
      any professor to sign before their class touches Summit:
      1. Use of Summit is **optional** for students. Not required, not assigned.
      2. Results are **not graded** and do not factor into any grade.
      3. No penalty, and no participation credit, for declining.
      4. What the professor sees is set by **each student's own sharing choice**, and
         the student may lower it at any time. The professor gets no roster linkage.
      5. Completion is the **floor** — a professor at any sharing level above "none"
         always sees which students finished a scan, whatever the student later
         chooses. Say so plainly; do not let a professor believe otherwise.
      This is the load-bearing document. Reynolds' CS452 idea ("I'd literally make
      using Summit the assignment") violates clause 1 and is why CS452 is Tier 3.
- [x] **Student privacy statement — Scott wrote it.** Not yet linked from any Summit
      surface; `public/` has no `privacy.html`. **Open: where does it live, and which
      screens link to it?** The probe consent surfaces are the ones that need it.
- [x] **Student-facing deletion path — BUILT `cab07f8`.** "Delete this scan" on the
      probe result screen, under the share ask. Two clicks (the second one arms
      nothing back — there is no undo server-side). Reuses the owner-scoped
      `DELETE /api/my-sessions/:id` that already existed; the work was reach, not
      mechanism. Wording is bounded by the audit below and by the privacy policy
      draft §9.1 ("request access to, correction of, or deletion of your personal
      information").

      **DELETION AUDIT — run against the LIVE schema 2026-08-26, not the migrations.**
      Re-run this query before changing what the button claims:
      ```sql
      select c.conrelid::regclass::text as child_table, a.attname as child_col,
             case c.confdeltype when 'c' then 'CASCADE' when 'n' then 'SET NULL'
                  when 'a' then 'NO ACTION' end as on_delete
      from pg_constraint c
      join unnest(c.conkey) with ordinality k(attnum, ord) on true
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
      where c.contype='f' and c.confrelid='public.sessions'::regclass;
      ```
      - **CASCADES (gone automatically):** `messages`, `scores`, `learner_memories`,
        `fluency_node_traces`. This is the transcript, the scores, and the memories
        drawn from the session — the substance of the promise.
      - **NO FK AT ALL (nothing would have deleted them):** `generation_failures`,
        `principle_generation`, `synthesis_retry_diagnostics`. Each carries the
        learner's `user_id` or a fragment of what the model saw.
        `deleteMySession` now purges these explicitly, AFTER the ownership-scoped
        session delete — they have no `user_id` to scope on, so purging first would
        let anyone erase another learner's rows by guessing a session id. Pinned by
        SDB6/SDB7/SDB8 in `tests/unit/sessions-crud-db.test.js`, all three
        counter-examples proven red.
      - **DELIBERATELY KEPT:** `token_usage` (metering, no content, no user_id, and
        it is the pilot's cost number), `credit_refunds_owed` (financial audit),
        `empty_turn_diagnostics` + `experiment_events` (already SET NULL; the first
        holds no learner text, the second is cohort telemetry with its own user_id).
      - **⚠ SURVIVES, AND THE BUTTON DOES NOT CLAIM OTHERWISE:** `learner_style_nodes`
        SET NULLs its `source_session_id` but the NODE REMAINS, holding style
        inferences drawn from the learner. **This is why the copy says "your
        conversation, your results, and everything your instructor can see" and NOT
        "every trace."** An account-level delete has to reach it. Taylor's call
        whether that is pilot-scope.
      - **The honest floor:** the orphan list is keyed BY NAME in `db.js`, so a new
        table with a `session_id` and no FK joins the leak silently. Re-run the query
        when adding one.
- [ ] **Account-level deletion** — packet §5 marks it "[verify this path exists /
      build if not]". It does not exist. Per-session delete is the only path today.
- [x] **Revocation is retroactive — verified `7b744bd`.** See the row above.
- [x] **Share-ask copy states the floor** — `39bf879`. The status line used to read
      "you can change this any time", which a learner can only read as "I can take
      all of it back". It now says the completion half cannot be switched off.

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
