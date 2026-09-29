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
- [ ] **Score copy line — PARKED for Reynolds 2026-08-27.** It is what a professor
      sees on the arrival screen. Now blocked on a bigger question than copy: whether
      the 0–100 scale itself moves toward a familiar school scale. See the row below.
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

- [ ] **A staging environment that runs production settings — OPEN, added 2026-09-26.**
      Taylor: "don't forget about the staging env." Local + the gate is not enough: the
      gate runs with Sentry OFF and a fake model, and the 2026-09-22 outage (every
      streaming turn dead, risk register L19) was a production-settings-only bug that
      no local run could see. **Gating RULED 2026-09-29 (rulings #66): staging gates
      production** — staging deploys `main`; production deploys a `production` branch
      promoted only after a staging smoke test. Rest of the shape [ASSUMED]: production
      env vars, its own Supabase project (not the live one), test-mode Stripe keys. Not
      built; steps in `notes/testing_system_setup.md` Phase 1, Scott's part in
      `notes/testing_plan.md`.

- [ ] **Tag or exclude the test rows already in production — OPEN, added 2026-09-29.**
      Production carries a lot of Taylor's and Scott's own test sessions. Harmless
      before the pilot, but once real students arrive they would inflate the
      started / finished / paid numbers, show up in a real professor's class gap map,
      and could count toward the 5-student misconceptions gate (a privacy rule). Needs
      a way to mark internal accounts and have every pilot metric and professor view
      skip them. Touches consent/privacy — surface the design before building.

- [x] **The professor is OUT of the student's privacy decision — DONE 2026-08-27.**
      He set a "student score privacy" level on the create-probe form, which capped
      every student underneath it. That is trigger (d) in
      `notes/legal/08_Reynolds_Pilot_Understanding_draft.md` §2 — *"the professor sets
      a sharing level on students' behalf rather than each student setting their own"* —
      one of the four things that would push this pilot into BYU's formal FERPA and
      security review. He read it as wrong himself on the 08-26 walk: *"I can also
      choose the privacy, but that is weird because I thought my students had to choose
      that."*

      **Shipped, the cheap version (not a refactor):** `/api/probe/v2/configure` no
      longer reads `reportMode` off the body — every professor material is pinned to
      `probeV2.PROF_MATERIAL_REPORT_MODE`, derived as the TOP of `REPORT_MODE_ORDER`
      so a rung added later cannot leave the pin one short. The picker is gone from
      `public/professor.html` (a hidden input keeps the form's shape). The
      `report_mode` column and `shapeProfReport`'s `Math.min` ceiling are UNTOUCHED —
      tier 3 may want them. The student's own `student_share_level` is now the only
      thing that decides what he sees. The learner-project probe still mints at
      `'none'`: it has no professor audience and pinning it would invent one.

      **Live data checked BEFORE the change, and it changes nothing:** all 25
      professor-created materials were ALREADY `named_gaps` — not one professor had
      picked a lower rung. Every `report_mode='none'` material (7) is a learner project.
      Session locks: 63 `named_gaps` unanswered, 22 `named_gaps` shared, 14 `'none'`;
      **zero** at `completion` or `aggregate_gaps`, so no session sits anywhere the pin
      could have moved it. The 14 at `'none'` stay invisible — that is the write-once
      invariant, and it is what the new contract test exists for.

      **The pre-begin notice is one string now, not three** (`lib/probe-v2.js`
      `DISCLOSURE_NOTICE`). With him out of it there is nothing to vary on at mint
      time — the student has not chosen yet — so it states the FLOOR. Two things the
      old copy got wrong: it never said the professor sees the student's **name** (he
      does, at every visible level — `shapeProfReport` builds the roster from
      `tester_name`), and it never stated that floor before the student committed. It
      renders BEFORE the Begin click and the persistent in-chat banner is GONE, which
      answers the walk twice over: *"kinda annoying to see the entire time"* /
      *"annoying because it blocks the question."* The new copy is longer, so leaving
      it in the chat column would have been a straight regression.

      **Passes:** intent-check RAN; blast-radius RAN (`report_mode` readers,
      `DISCLOSURE_NOTICES` call sites, `/configure` callers, the removed element);
      contract test RAN — `tests/unit/probe-prof-picker-removed.test.js` (10 cases) and
      a rewritten `tests/browser/probe-disclosure.spec.js` (5 cases at 1280x480 and
      390x620), every counter-example injected and observed red before reverting.
      Gate 2333/2333, browser suite 126/126.

      **Two of the three follow-ups are now CLOSED (same day):** the anonymous middle
      rung has a button again, and the course-fork learner gets the start screen.
      See the row directly below. **`PUT /api/probe/v2/material/:id/report-mode` is now
      DELETED too** (2026-08-28), along with `db.setProbeReportMode` and the last two
      places the professor UI printed a level back at him — so the §2(d) trigger is gone
      at the source, not merely unreached. A route-stays-404 contract test guards it.
      The signable copy no longer
      contradicts the code either: `08_Reynolds_Pilot_Understanding_draft.md:132` and the
      `to_send/` HTML both read *"He sets no sharing level — ... there is no control
      anywhere in Summit that lets him set one on their behalf,"* which as of the deletion
      is literally true rather than a promise about unwired code.

- [x] **The learner is asked for a NAME, and the share ask has all three rungs — DONE 2026-08-27.**
      Three things landed together, all downstream of removing the professor's picker.

      **1. THE NAME CHOICE, before Begin.** The disclosure promised the professor sees
      the learner's name; the probe UI had never collected one. `tester_name` was NULL
      on **92 of 99 live sessions** and every roster row read "Anonymous" — the copy
      writing a cheque the payload did not cash, and no way for a professor to award
      the completion credit §2.3 of the pilot understanding rests on. The start screen
      now makes a deliberate two-option choice: *put my name on it* (free text) or
      *stay anonymous*, each with its consequence stated where the choice is made, and
      **nothing preselected** — Begin stays disabled until the learner answers, and a
      typed-then-blanked name does not fall through to anonymous.

      **THE NAME WAS BEING THROWN AWAY ONE LAYER DOWN, and only intent-check found
      it.** `buildProberDeps` hardcoded `testerName: null` in the probe-v2 persist
      call (`lib/probe-chat.js` reads `req.body.testerName`, but that is the LEGACY
      path). The UI was correct and the request left the page correctly, so no browser
      test could have seen it — the whole fix was inert end to end. It now goes through
      `normalizeTesterName`, which trims, caps at 60, and turns whitespace into null:
      that string is rendered in a professor's roster, and `'   '` would have drawn a
      **blank cell** and sent him hunting for a student who is not missing. Same defect
      found in `shapeProfReport` and fixed there too (`_rosterName`).

      **2. THREE RUNGS, AT THE END.** *My gaps with my name / my gaps but not my name /
      just that I finished.* The anonymous middle had silently become unreachable when
      the picker was pinned — the ask offered `shareMode` vs `completion`, and with
      every material at `named_gaps` that is two buttons. The ask also moved off the
      chat screen to the **result screen** (Taylor: "the share can be at the end"),
      which answers the rest of the walk complaint — it used to ask for the decision
      before the learner had seen a single question.

      **3. THE FORK DOOR (option A).** A probe minted by the server — probe-first at
      session start, or the legacy `end_intake` fork — has no Begin click of its own.
      Those learners now get the start screen when their transcript is empty, which is
      still genuinely *before*. The gate **fails closed**: `shareMode` is `'none'` both
      when a probe shares nothing and when `/result` never answered, so it now also
      tracks whether the read succeeded. A learner with turns behind them goes straight
      back into the scan — they were told once already.

      **Passes:** intent-check RAN and found three real breaks, all fixed and pinned
      (the dropped name; the top rung reading the TAB's name instead of the SESSION's,
      so a named learner reloading their report was told they appear as "Anonymous" at
      the moment of consenting; and a double Begin handler that would have raced two
      turns on one session). Blast-radius RAN. Contract tests RAN —
      `probe-tester-name.test.js` (5), `probe-roster-name.test.js` (7),
      `probe-share-rungs.spec.js` (8), plus `probe-disclosure.spec.js` rewritten to 10.
      Every counter-example injected and observed red before reverting. Gate 2333/2333,
      browser 141/141.

      **THREE THINGS TAYLOR RULES — none are shipped, and the first is blocking:**
      1. **THE DISCLOSURE COPY IS A DRAFT.** It had to change: the old sentence assumed
         every learner is named, and there is now a real anonymous route. The draft is
         in the working tree and pinned in three places. **Do not push until Taylor has
         read the exact wording** — it is a privacy promise a professor is about to
         sign against.
      2. **The learner's real name now reaches Scott's research view.** `tester_name`
         was empty for probe learners; it will not be. `consenting_sessions` is
         `SELECT s.*` (migration 025), so a research-consenting learner's name flows to
         the `scott_research` role, and the admin CSV export joins it onto every
         message row (`db.js:650`). Gated on `consent_research`, and true for chat
         users already — but newly true for probe learners, and nobody ruled on it.
      3. **"Anonymous" means unnamed, not unlinkable.** The roster still lists each
         anonymous learner as their own row with a session id. In a small section, the
         only Anonymous entry is identifiable by elimination, and the rung copy reads
         as a stronger promise than that. Worth a sentence, or worth a gate.

      Also noted, not blocking: the result screen's *delete this scan* control says it
      removes everything the instructor can see, while the disclosure says completion
      "can't be taken back" — both are true (deletion removes the row; lowering the
      level cannot go below completion) but they read as contradicting each other.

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

      **Both remaining gaps CLOSED 2026-08-28, `3ccbfd5`.** Gate green,
      2409 tests. Both fixes live entirely in `lib/probe-v2.js`; `db.js`,
      `server.js` and `probe.html` were NOT touched (two other agents held them).

      1. **The empty-turn path now leaves the same three traces as the throwing
         path.** The persist guard's `else` refused an empty response without
         throwing, so it never reached the catch `b4a581a` instrumented. It now
         calls the SAME recorder at the SAME `PHASE.STREAM`, persists the SAME
         `TURN_FAILED_MARKER` through the SAME fire-and-forget posture, and emits
         the SAME `handler_failed` -- deliberately no second mechanism, since the
         defect WAS that the two paths behaved differently for one learner-visible
         outcome. `!result.toolDetected` is load-bearing, not defensive: `end_probe`
         with no prose lands in this branch and is a legitimate silent close.
      2. **The marker no longer reaches the Scorer.** The exclusion landed in
         `_formatTranscript` (probe-v2's own Scorer-input assembly), NOT in
         `db.getProbeTranscriptForOwner` -- reading the wiring first showed the
         Scorer consumes a raw `db.getSession().messages` closure (server.js:9135)
         and that `getProbeTranscriptForOwner` feeds only the learner's replay pane
         (server.js:9490). So no `db.js` edit was needed at all. The PAIR is
         dropped, marker plus the learner row before it, because the marker alone
         leaves the verbatim-repeated turn that reads as a learner circling. The
         learner's own pane still shows the marker; they saw the error.

      Pinned by `tests/unit/probe-v2-failed-turn.test.js` (8 tests, disjoint by
      defect). Every counter-example proven by running it: deleting the recorder,
      the persist, or the SSE emit each reddens exactly its own test; dropping the
      `!toolDetected` guard reddens the silent-close test; restoring the raw
      `_formatTranscript` reddens both defect-2 tests; dropping ONLY the marker row
      reddens the repetition test alone; a substring match reddens the spoof test.

      **The wiring gap that made ALL of the above inert -- CLOSED, `5d7f6e7`.**
      `buildProberDeps` (server.js:9358) never injected `db`, and
      `recordGenerationFailure` returns FALSE when `deps.db.insertGenerationFailure`
      is absent -- silently, because it prints its `[GENERATION-FAILURE]` console
      line either way. So the whole #282 instrument was dead on probe-v2, the fall
      pilot's own path: `b4a581a` wired the call site, the builder never handed it a
      db, and the console line made it look connected. Found by the intent-check on
      this commit; taken the same day once `walk-0827-session-cluster` released
      server.js. One key, nine lines with the comment.

      `tests/unit/generation-failures.test.js` stayed green throughout -- it greps
      the LIB files for the call, and the call was never the problem. The two new
      tests assert against the REAL `buildProberDeps` instead, so a deps refactor
      that drops `db` again goes red rather than silent. Counter-example proven by
      removing the key: both go red, the other eight stay green.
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
- [x] **Load, concurrency, and 429 behavior under a whole class at once.**
      **ANSWERED 2026-08-26 by arithmetic over recorded `token_usage`, not by a
      harness. Anthropic rate limits are not the constraint. Row closed.**

      **Measured, per COMPLETED probe session** (18-19 real scored sessions, test
      rows excluded), split by the two workload shapes:

      | phase | model | reqs | uncached in | cached in | out | shape |
      |---|---|---|---|---|---|---|
      | Prober (scan) | Sonnet 4.6 | 21.4 | 16.2k | 138k | 1.35k | spread over ~35 min, 3.2s/turn |
      | probe-score | Sonnet 4.6 | 1 | 11.1k | 0 | 3.3k | one 68s burst at the end |
      | misconception-match | Sonnet 4.6 | 3.9 | 5.4k | 2.8k | 1.0k | same end burst, 47s each; fires in only 10 of 19 |
      | transfer-read | Sonnet 4.6 | 0.32 | 0.5k | 0 | 0.16k | same end burst; fires in only 6 of 19 |
      | probe_meta | Haiku 4.5 | 8.3 | 18.8k | 0 | 0.7k | separate model = separate limit pool |

      Only UNCACHED input counts toward ITPM; `cache_read_input_tokens` does not.
      The Prober is 87% cache-read, so its ITPM cost is ~1/10th of its apparent
      input. `max_tokens` does not factor into OTPM — OTPM is metered on tokens
      actually generated.

      **Headroom against the ACTUAL account limits** (Taylor read these off the
      Console 2026-08-26 -- Scale tier for Sonnet 4.x: **10,000 RPM / 10M ITPM
      (excl. cache reads) / 2M OTPM**):
      - **Scan phase:** 30 students scanning at once = ~18 RPM steady, ~30 RPM if
        every student happens to send a turn in the same minute. That is 0.3% of
        the RPM limit; ITPM ~23k (0.2%), OTPM ~1.9k (0.1%). Ceiling is RPM-bound
        in the thousands of concurrent students -- not a real constraint.
      - **End-of-class scoring stampede** (score + misconception-match +
        transfer-read fired together): 30 students = ~157 requests, ~510k ITPM,
        ~133k OTPM if fully compressed into one minute. **6.7% of the OTPM limit.**
        Ceiling ≈ **450 concurrent students** on that pessimistic one-minute
        compression, ~900 at the real ~2-minute span. Reynolds' 30+ class clears
        by ~15x.
      - **The binding limit is OUTPUT TOKENS PER MINUTE, at the scoring burst.**
        Not requests, not input. A mitigation would therefore be about spreading
        scoring in time, never about batching or caching.

      **Cost, from the same rows** (Sonnet 4.6 $3/$15 per Mtok, cache write 1.25x,
      cache read 0.1x; Haiku 4.5 $1/$5): **~$0.25-0.30 per completed probe session**
      (Prober $0.12, score $0.09, misconception-match $0.03, transfer-read $0.004,
      probe_meta $0.02). **A 30-student class run is ~$8.** Probe is planned as FREE
      to the learner, so this is acquisition cost, not a pricing input.

      **Sample caveat -- read before treating $0.26 as a planning number.** n=19
      completed sessions, and **15 of the 19 are `is_internal` (Taylor/Scott), only
      4 are genuinely external.** The 4 external ones cost *less* ($0.22 vs $0.25;
      14.8 prober turns vs 21.8), so the internal-heavy sample biases this HIGH --
      the error direction is safe, but it is still n=4 of real users. Re-run this
      query after the first real class.

      **Honest floor.** This is arithmetic over recorded usage, so it settles the
      Anthropic ceiling and the cost, and nothing else. It does NOT prove the
      Render instance survives ~30 concurrent SSE streams, and it does NOT prove
      `runScoringTrigger`'s lease behaves under contention -- and note the
      scoring burst is exactly where both of those would
      fail, which is the same moment the OTPM limit is tightest. Those two remain
      untested by anything.

      **STILL OPEN, carried over as its own row below:** the scoring-lease and
      Render-SSE questions. Neither is load-harness-against-Anthropic work.

- [x] **The scoring burst on OUR side: lease contention + ~30 SSE streams on one
      Render process. ANSWERED 2026-08-28 by a harness
      (`tests/unit/probe-scoring-stampede.test.js`, 7 tests, in the unit suite).
      Lease contention is NOT the constraint. A DIFFERENT hole is: a scan that
      enters scoring and does not finish can never be scored again. Row closed;
      the mitigation is a separate open row below.**

      **Lease contention: a non-issue, and for a structural reason.** The lease is
      PER SESSION -- `atomic_begin_scoring` keys on `session_id`
      (`migrations/028_probe_v2.sql:113`). Thirty students hold thirty independent
      claims and never contend with each other; the only contention is a single
      learner's own duplicate triggers (stream `end_probe` + finish button +
      transfer answer). The harness fires **30 sessions x 3 concurrent triggers
      each, 90 in flight**, against an in-memory re-implementation of the RPC's
      WHERE clause, and every session scores EXACTLY once and ends in
      `probe_v2_report`. Counter-example proven by deleting the idempotency clause
      and watching it go red.

      **The real hole: the lease's recovery branch is unreachable.**
      `atomic_begin_scoring` has a stale-lease clause so a dead claimant can be
      re-claimed -- but NOTHING in production ever calls it. Both endpoints that
      reach `runScoringTrigger` gate on `phase === 'probe_v2_active'`
      (`lib/probe-v2.js:709`, `:760`) and answer 409 once the phase has flipped to
      `probe_v2_scoring`; `/result` only REPORTS `results_delayed` (`:879`) and
      never re-fires. `handleProbeV2Close`'s own comment says recovery "is the
      result endpoint's job via the lease" -- the result endpoint does not do it.
      So a session stranded in `probe_v2_scoring` is stranded permanently: the
      client polls ~6 min, offers "Check again", and that button re-polls
      `/result`, which reports `results_delayed` forever.

      **Two ways in, both live during the burst:** (a) all 3 Scorer attempts fail
      (`markResultsDelayed` NULLs the lease so it is instantly re-claimable -- by
      nobody); (b) the process dies mid-claim, because scoring is awaited INSIDE
      the HTTP request (`lib/probe-v2.js:732`), so a Render redeploy or an OOM
      during class kills it with the phase already flipped. There is no boot sweep
      for scoring the way `sweepStrandedDecomposes` (`server.js:11239`) exists for
      decomposes. All three are pinned as characterization tests that drive the
      REAL handlers, so a fix flips them red rather than leaving them green.

      **SSE: not the binding constraint, but the instance tier is NOT IN THE REPO.**
      Thirty long-lived SSE streams are I/O-bound proxying of Anthropic streams;
      Node holds thousands. Probe endpoints carry no rate limiter at all
      (`apiLimiter` is mounted only on `/api/chat` and the session routes,
      `server.js:632-635`), so a class behind one campus NAT is fine. **REASONED,
      NOT MEASURED.** The one CPU risk is a decompose landing during the burst:
      PDF text extraction is synchronous and would stall every open stream --
      unlikely, since a professor publishes before the exam, not during it.
      **To settle the tier:** Render Dashboard -> the `summit-d3mf` web service ->
      Settings -> Instance Type. Starter is 512MB / 0.5 CPU; anything at or above
      that holds 30 SSE streams. It is not declared anywhere in the repo (no
      `render.yaml`, no Dockerfile).

      **Cost, re-run 2026-08-28 over `token_usage`** (n=27 scored sessions, 7
      external, test rows excluded; Sonnet $3/$15, cache write 1.25x, cache read
      0.1x; Haiku $1/$5): **mean $0.21 per completed scan** (external-only mean
      $0.22, median $0.22, max $0.46). **A 30-student class run is ~$6.20, ~$8.50
      at the p90 student.** Consistent with the $8 the rate-limit row projected off
      n=19. Probe is free to the learner, so this is acquisition cost.

      **Honest floor.** Of the three questions: the lease/stampede answer is
      MEASURED (a harness with a proven counter-example, though against an
      in-memory mirror of the RPC, not against Postgres under a real connection
      pool); the cost answer is MEASURED (arithmetic over recorded usage, still
      internal-heavy at 20 of 27); the SSE/instance answer is REASONED ONLY --
      nobody has held 30 concurrent streams open against the real process. And
      none of it says anything about whether the PEDAGOGY holds under thirty real
      learners typing real answers. That is the walkthrough row, and no harness
      substitutes for it.

- [x] **Make a stranded scan recoverable. SHIPPED 2026-08-28 — `0b7aaf2`.** Gate green, 2428
      tests. `/result` now re-fires `runScoringTrigger` when the session has sat in
      `probe_v2_scoring` past `STALE_SCORING_MS`, which finally gives
      `atomic_begin_scoring`'s stale-lease branch the caller it never had. Unawaited,
      so the poll still answers immediately and the NEXT poll finds `ready`.
      Ownership is checked twice (the handler's 404, then the RPC's WHERE clause).
      17 tests in `tests/unit/probe-scoring-stampede.test.js`, every behavioural one
      proven red against the pre-fix code.

      **Threshold is 5 minutes, NOT the 3 first recommended.** The first lease
      refresh only fires after the Scorer returns, so a full 3-attempt chain
      (~68s/attempt observed) runs under the original stamp -- ~3.5 min. Three
      minutes would have re-scored healthy sessions.

      **The intent-check caught a faucet the fix itself created, now capped.**
      A deterministic Scorer failure NULLs the lease stamp, and a NULL reads as dead
      -- so the learner's own 2.5s poll would have re-fired a 3-call Sonnet chain
      forever. `no_payload` and the thin-session branch were worse: they never write
      a stamp at all, so they re-qualified on every single poll. Bounded now by
      `MAX_RECOVERY_ATTEMPTS` (2 per session per process) plus a
      `STALE_SCORING_MS` minimum spacing, both PER SESSION so one bad payload
      cannot starve the rest of the class. In-process on purpose: a restart is
      itself a legitimate reason to retry, and it keeps the fix free of a migration.

      **TWO THINGS TAYLOR STILL OWNS, both live and neither blocking:**
      1. **5 min vs the client's 6-min poll budget** (`POLL_BUDGET_MS`,
         `public/probe.html:3630`, dated from the first poll). In the dead-process
         case recovery fires at ~5:00 and the re-score needs 1-3.5 min more, so the
         learner usually sees "Check again" and clicks once rather than the report
         appearing on its own. Working as built, but it is a learner-experience
         number, not a code one.
      2. **The boot-sweep half was deliberately NOT shipped** -- see the row below.

- [x] **Boot sweep for stranded scoring -- SHIPPED 2026-09-15, `8c159eb` + `3e82d95`.**
      `sweepStrandedScorings` (`lib/probe-v2.js`) runs unawaited from the boot block
      in `server.js` and again every 5 minutes, so a learner who closed the tab is
      scored without coming back and their row reappears in the class gap map.
      Behaviour, all of it Taylor's ruling 2026-09-15: quiet **15 minutes** before a
      sweep acts, EXCEPT a row with no lease stamp (its Scorer already burned all
      three attempts, so the learner is looking at "results taking longer than
      expected" right now) which is swept on sight at any age. Oldest first, capped at
      `SWEEP_MAX_PER_RUN` (10) per run, and armed only under `NODE_ENV=production` /
      `RENDER=true` so a laptop cannot re-score real learners. A swept score always
      uses the PUBLISHED scorer prompt — `buildProbeScoringDeps({ headers: {} })` has
      no request to read a draft opt-in off, which is the conservative direction and
      the only difference between a swept score and a polled one. Behavioural tests:
      `tests/unit/probe-stranded-scoring-sweep.test.js`.

      **The one thing that was left open and is now closed (2026-09-18, this branch):
      the spend ceiling did not survive a restart.** `MAX_RECOVERY_ATTEMPTS` was
      counted in a process-local `Map`, which was sound while the only re-fire trigger
      was the learner's own poll — a poll only happens while a process is up. The boot
      sweep broke that equivalence: it runs AT boot, so a crash-looping service
      re-swept with a fresh budget every time, and a deterministically-failing Scorer
      cost three Sonnet calls per boot forever. Migration 105 adds
      `sessions.probe_recovery_attempts` / `probe_recovery_last_at` and an atomic
      `atomic_claim_recovery_slot`, claimed by the sweep IN ADDITION to the in-process
      check so it can only ever refuse more. **Ships DARK** behind
      `STRANDED_SCORING_PERSISTED_CEILING` (default off); off, the dep is absent and
      the sweep is byte-for-byte its pre-105 self. **Taylor ruled 2026-09-19 that a
      rescue which actually scored hands its slot back**, so the counter accumulates
      FAILED rescues only — without that it was a per-session lifetime cap, and a
      session that burned both slots on two transient outages would have been
      permanently unrescuable.

      **STILL OPEN, and the reset does not close it (verified 2026-09-19).** A scored
      session ends in `probe_v2_report` and no path returns it to `probe_v2_scoring`,
      so the reset writes to a row no future sweep will ever consult. The sessions
      that actually get locked out are the ones whose rescues FAILED, and those never
      reach the reset by construction. Closing it needs a different lever — time decay
      on `probe_recovery_last_at`, or distinguishing a transient failure from a
      deterministic one — and that is a fresh ruling, not a follow-up edit.

- [ ] **Walk the pilot script end to end, fixing nothing.** Log every break, then
      sort into blocks-the-walk / ugly-but-walkable / never-hit-it, and fix only the
      blockers. Script is below. **Nobody has watched a live scan** — every probe
      surface shipped since 08-20 says so in its gameplan flag. No agent can do this.
- [ ] **Bare score on the arrival screen — PARKED 2026-08-27, waiting on Reynolds.**
      The 2026-08-20 ruling that restored the number requires the "deliberately harder
      than a school grade" framing to come back with it, and it did not. The framing
      line was scoped and ready to write when Taylor changed the question: he wants the
      number to stay but the SCALE moved toward a familiar school scale. **Reynolds
      rules on it**, and Scott owns the scale itself, so no copy gets written until
      both have spoken.

      **What the framing line was going to have to do**, kept so it does not get
      re-derived: state a fact about the SCALE, not about the score — any line that
      anticipates a low number hands the number the learner's attention, which is the
      exact harm the 2026-07-29 removal was reacting to. And it must not soften the
      harshness into a disclaimer; the anti-grade-inflation posture is a pitch asset.
      It renders at 91 as well as at 35. Placement: `.a-verdict`'s right column under
      the `<h2>`, styled as chrome not prose, under ~120 characters so it holds two
      lines beside the dial at 390px. Second, separable ruling still open: whether the
      small per-principle numerals in `.a-row .sc` come out entirely and leave the bar.

      **Removing the dial is NOT an available fix** — `agent_scorer.md:113` makes the
      Scorer write `Overall lecture score: NN` into the learner-facing report, and
      `parseStudentReport` scrapes the band out of that heading. Hiding the ring loses
      the framing without losing the number. That is Scott's shared-todo #206.

      **Cost of the scale shift, scoped 2026-08-27 (~half a day, code is the cheap
      part):** Scott edits the scale at `prompts/agent_scorer.md:87-93`; our side is
      four spots — the two band cutoffs at `public/probe.html:2279` and `:2291`, and
      the professor map's cutoffs, legend and footnote at
      `public/class-gap-map.html:533`, `:768`, `:519`. **The real cost is data, not
      code:** every stored `sessions.probe_lecture_score` is on the old scale with
      nothing recording which, so old and new rows would average together silently in
      the class map. Stamp a scale version on the rows BEFORE the switch, not after —
      same silent-drift shape as migrations 033 and 047. Second real cost is the pitch:
      "harsher than a university curve because we have no grade-inflation incentives"
      is an argument currently made to Reynolds, and moving the scale changes it.
- [x] **The 31-orphaned-duplicates row — CLOSED 2026-08-26 with NO data change.**
      Re-measured in prod: **14 duplicate (user, material) pairs, 61 sessions, 47
      surplus rows** — not 31. Nothing here is deletable and the premise had gone
      stale two ways:
      - **They are not orphans anymore.** The resume fix (`2d08e1b`) made
        `/api/probe/v2/start` hand back an unfinished scan for a (user, material)
        instead of minting; `getActiveProbeSessionForMaterial` (db.js:5750) returns
        any row in `probe_v2_active`/`probe_v2_scoring`. Every one of the 33
        unfinished rows (2026-06-15 → 2026-08-24) is in one of those two phases, so
        they are **resumable in-flight scans**, not garbage. Deleting them destroys
        exactly what that fix rescued.
      - **26 are `complete` AND scored** — real learner work, and a duplicate here is
        deliberate: a re-entry after a FINISHED scan is a genuinely new attempt and
        is supposed to mint.
      - **The completion strip was already correct**, and c85786c finished the job.
        `shapeCompletionCounts` (probe-v2.js:2134) groups by `userId` and counts a
        student once per stage; `getProbeCompletionCounts` drops the owner's own
        sessions. **11 of the 14 pairs are the professor's own sessions on their own
        material**, and 3 more point at a `material_id` with no `probe_materials` row
        — so 14 of 14 are already invisible to the strip. The number Reynolds repeats
        out loud never was inflated.
      - **⚠ One real counting bug survives, and it is in the REPORT, not the strip.**
        `shapeProfReport` (probe-v2.js:1980) is per-SESSION end to end: `roster`
        emits one row per session, and `completerCount` — the denominator of every
        aggregate mean and the input to the 5-student misconception gate — counts
        sessions too. On `a440311c` ("DFS with Memoization") that is **9 complete
        sessions from 1 student**; on `97f516b9` ("Recursion"), 1 from 1. Both
        cohorts are a single student today, so nothing user-visible is wrong yet, and
        both sit below the misconception gate either way. At class scale a repeat
        completer would appear N times in the roster and weight the mean N×.
        **The fix is the count, not a DELETE** — Taylor already ruled 2026-08-24 that
        the professor's numbers are about people, and `shapeProfReport` simply never
        got that ruling applied. Reversible; a DELETE is not.
      - **Open, and it is Scott's:** when a student has several complete attempts,
        which one does the professor's roster show — latest, or best? The dedupe fix
        cannot be written without that answer.
      - Stale copies of the old "31" claim remain in `db.js:5733` (accurate as
        history — it narrates the 2026-08-24 measurement) and `probe-v2.js:2085`
        (says duplicates "sit in prod right now", now misleading). Left untouched;
        neither changes behaviour.

---

## LEGAL — what the pilot rests on

**Ruled 2026-08-26.** Tier 1 + Tier 2 are lawful this term WITHOUT the BYU FERPA
process for exactly one reason: student use is **voluntary and ungraded**, and
everything above completion is **shared by the student's own choice**. Every row
below exists to keep that true. If use becomes required or graded, the pilot is
Tier 3 and the section at the bottom of this doc applies instead.

- [ ] **Put the optional-and-ungraded clause in the professor agreement.** Terms for
      any professor to sign before their class touches Summit:
      1. Use of Summit is **optional** for students — either unassigned, or assigned
         alongside an **alternative assignment of comparable effort and equal credit**.
         The alternative is what keeps use voluntary once credit is attached; without
         one, use is required.
      2. **Results are not graded** and do not factor into any grade. **Credit for
         COMPLETION only is permitted** — what a student *understands* is what must
         never be graded.
      3. No penalty for declining. A student who takes the alternative loses nothing.
      3b. **Paid features are never part of the credit.** Credit attaches to the free
         scan only; nothing a student would have to pay for is required, assigned, or
         expected.
      4. What the professor sees is set by **each student's own sharing choice**, and
         the student may lower it at any time. The professor gets no roster linkage.
      5. Completion is the **floor** — a professor at any sharing level above "none"
         always sees which students finished a scan, whatever the student later
         chooses. Say so plainly; do not let a professor believe otherwise.
      6. **If use is ever required with no alternative, or its RESULTS graded, two
         things switch off together:** the
         professor sees no Summit-side results at all, and students see no purchase
         prompt. Proof of completion travels through BYU's own system (a screenshot
         submitted to Learning Suite), never through Summit. Ruled 2026-08-26. This is
         what makes assigned use possible without a FERPA process — cutting the
         Summit→professor data path is what keeps Summit a textbook rather than a
         school official. **The pay-CTA half is not merely ethics: conversion measured
         on a captive class is contaminated data, since a required purchase is not
         evidence of demand.** No flag built — Tier 3, no consumer this term. The rule
         is written down here so it is not re-derived under deadline pressure.
      **Credit-for-completion-with-an-alternative does NOT fire clause 6** — the class
      is not captive, so the pay CTA stays on and the conversion data stays clean. The
      earlier wording drew the line at "graded" alone and was too broad; §2.3 of the
      Reynolds understanding is the route this pilot actually takes.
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
- [x] **Account-level deletion — BUILT 2026-08-28, capability only, migration NOT yet applied.**
      Confirmed absent first, exhaustively: no `/api/me/delete`, no `deleteAccount`,
      and **no `auth.admin` call anywhere in the repo** — Summit had never deleted an
      auth user. Six FKs to `auth.users` are `NO ACTION`, so a naive delete would not
      have orphaned anything, it would have ERRORED.

      **Shape: operator-run, no UI, and that matches the promise.** Policy §9.1 says
      deletion happens "by contacting us at support@summitproficiency.com" — a contact
      route, not a control. `db.deleteAccount({userId, dryRun})` is the capability;
      `notes/account_deletion_procedure.md` is the documented procedure. No server.js
      route was added (that file was also held by another agent this session).

      **Taylor ruled DE-IDENTIFY at the auth row, hard-delete everywhere else.** The
      forcing constraint: `credit_grants.user_id` is `ON DELETE CASCADE`, so deleting
      the auth user destroys the Stripe `payment_intent_id` trail that must be kept 7
      years. The row survives scrubbed + permanently banned (migration 096). §8's
      "delete **or de-identify**" is what licenses this.

      ⚠ **CONSEQUENCE WORTH CARRYING: no auth.users cascade ever fires.** Because the
      auth row lives, all 26 content tables are deleted EXPLICITLY from a list keyed by
      name. `learner_style_nodes` — the table the row above flagged as surviving a
      session delete — is now reached.

      **Verified** by `tests/unit/account-deletion-db.test.js` (11 tests): seeds a user
      across every affected table, deletes, asserts each is empty, asserts the retained
      set survives, and asserts a second user is untouched. The fake models the REAL
      cascade edges read off the live schema, so cascade coverage is tested too. Three
      counter-examples proven red — dropping `learner_style_nodes`, dropping
      `synthesis_retry_diagnostics`, dropping `interest_signups` from the email pass.
      Full gate green, 2401 tests.

      **Two real bugs caught before first use, neither reachable by any test:**
      - `auth.refresh_tokens.user_id` is `character varying`, not uuid — the only auth
        table that differs. Without a `::text` cast the whole function aborts.
      - `interest_signups.user_id` is nullable + `SET NULL`, so a signup made before the
        person authenticated keeps their email with a NULL user_id and the user_id pass
        misses it. Now purged by email as well.

      **Intent-check ran.** One finding verified FALSE against the live DB and worth
      recording: it claimed six tables lack a `DELETE` grant to `service_role` (read off
      the migrations' explicit GRANT lines). `has_table_privilege` says all 19 are true —
      Supabase default privileges cover it. Golden case.

      ⚠ **STILL OPEN — migration 096 is NOT applied, so the capability is inert.** It
      creates a `SECURITY DEFINER` function that can scrub `auth`; Taylor's explicit go
      needed. Until then `deleteAccount` deletes content and then fails at the auth half.
      Also never run against a real account, and an INSTRUCTOR deletion cascades other
      students' enrollments — the dry run raises `instructorWarning` for that.
- [x] **Revocation is retroactive — verified `7b744bd`.** See the row above.
- [x] **Share-ask copy states the floor** — `39bf879`. The status line used to read
      "you can change this any time", which a learner can only read as "I can take
      all of it back". It now says the completion half cannot be switched off.

---

## BEFORE ANYONE IS CHARGED

- [ ] **LEGAL AGREEMENTS — make the missing ones, verify the existing ones.**
      Split deliberately: some of these do not exist and must be drafted; the rest
      exist but were written before the pilot was designed and may no longer be
      true. **The second half is the dangerous half — a stale policy looks
      identical to a current one.**

      **MUST EXIST — ALL FOUR NOW DRAFTED 2026-08-26** (in `notes/legal/`, for the
      2026-08-27 attorney consultation; agenda = `09_ATTORNEY_MEETING_AGENDA_2026-08-27.md`):
      - [x] **Founder terms → `05_Operating_Agreement_termsheet_DECIDED.md`.** No operating
        agreement was executed at formation (Taylor confirmed 2026-08-26), so this is a
        drafting job. **All ten open terms ruled by Taylor 2026-08-26:** cap table
        **45/45/10**, 3-yr vesting (one confirm outstanding — see below), start backdated to
        ~April 2026, 15% immediate vest, no cliff, buyback at company's option, deadlock via
        split decision domains + mediation (no shotgun), Momentum excluded, expenses
        reimbursed, no founder salary.
        **⚠️ CORRECTION: payments do NOT route to Scott's personal bank.** Taylor confirmed
        2026-08-26 that a business account exists and **no revenue has been collected**.
        Shared-todo #330 and §8 of Scott's compliance packet both still carry the wrong fact
        and need correcting.
      - [x] **IP assignment → `06_IP_Assignment_founders_to_LLC_draft.md`.** Drafted, with the
        *Thaler* AI-authorship limitation handled by under-claiming rather than overclaiming.
        Surfaces the **three-leg ownership chain** (Taylor→LLC, Scott→LLC, **BYU→LLC**).
      - [x] **LLC operating agreement — confirmed NONE was executed.** Covered by `05`.
      - [x] **Reynolds pilot understanding → `08_Reynolds_Pilot_Understanding_draft.md`.**
        One page: voluntary + ungraded, the visibility ladder, the completion floor, the
        next-read lag, tier 3 explicitly deferred.

      **🔴 NEW AND OUTRANKS ALL OF THE ABOVE — the BYU assignment.** Surfaced 2026-08-26 from
      Scott's `shared_files`: a **real, signature-pending** BYU → LLC Software Assignment
      (eff. 2026-08-04) transferring "Summit Proficiency" for **10% of units, 2% anti-dilution
      floor, no royalty**, plus BYU Invention Disclosure #2026-144. Review notes at
      `07_BYU_Assignment_review_notes.md`. Three things counsel must rule on:
      - **Does BYU own it at all?** §6.1 warrants BYU ownership, but the disclosure the
        founders filed says they were RAs and **"no IP-assignment agreement was signed."**
        If BYU does not own it, the company is paying 10% for a release it may not need.
      - **§3.2 reversion clock — 2027-08-04.** Reverts to BYU absent a *"Commercial Release"*
        (**undefined in the document**) or **$100 gross revenue**. Revenue is currently $0.
      - **Cleanup from the deleted royalty:** §1.1 cross-references the wrong section for the
        equity assignment; §7.2 and §2.1 still reference payments that no longer exist.

      **CLOSED 2026-08-26 — vesting period confirmed at 3 years** (Taylor, explicitly).
      **No founder decisions remain open.** Every business term in the operating agreement is
      settled; what is left is counsel's to answer.

      **MUST BE VERIFIED — audited 2026-08-26, and they do NOT currently match:**
      All three of `public/legal/terms.html`, `privacy.html`, and
      `refund-policy.html` are dated **2026-05-21** — three months before the
      professor-facing design existed. **None of the three mentions a professor,
      instructor, or faculty member anywhere.** The privacy policy therefore does not
      describe the most consequential data flow in the entire pilot: a student's own
      work being shown to the person who grades them. Specifically check:
      - the professor-visibility ladder (completion / aggregate / named) and the fact
        that revocation has a FLOOR — a student can never drop below `completion`
      - Anthropic named as a subprocessor, with what is and is not sent (uploaded
        file content IS sent verbatim; no identifying field is)
      - retention schedule and the deletion right, matching what the code actually does
      - FERPA is not mentioned in any of the three
      - refund terms that fit a student purchase made off a probe report

      **Vendor-side, confirm rather than draft:** Anthropic's commercial terms on
      retention and training, Supabase's DPA, Stripe's terms. Scott needs these
      confirmed before he can answer a BYU security review, per shared-todo #330.

- [ ] **Lawyer review of the whole legal package.** Everything in the row above is
      drafted by founders and by Claude. **None of it has been read by an attorney**,
      and the combination here — minors-adjacent student data, FERPA, a two-founder
      equity split, and taking payment — is exactly where do-it-yourself gets
      expensive. Scope for counsel: the founder agreement + IP assignment (the
      costliest thing to get wrong, because it is hardest to unwind later), the
      privacy policy against the actual data flow, and whether the tier-1/tier-2
      read of BYU's GenAI policy holds.

      🔴 **REOPENED 2026-08-26 — THE 08-27 COUNSEL MEETING IS OFF (Taylor).** Nothing is
      unblocked by it any more. The agreements stay founder-drafted and UNREVIEWED, the
      BYU assignment stays signature-pending, and the **2027-08-04 reversion clock in §3.2
      keeps running** — that clock is the reason this cannot simply wait for a convenient
      week. Rebook, or pick a different counsel. The agenda file is still current; only its
      date is stale.

      ⏰ *Superseded, kept for history — 2026-08-26: the fork collapsed; counsel was booked for 2026-08-27.*
      Taylor booked counsel for the day after, which effectively executes option (c): the
      agreements go to counsel now, the student-facing pages get corrected on the founders'
      own judgment. The agenda is ranked so that if time runs short, the BYU assignment and
      its reversion clock are what gets the hour — see
      `notes/legal/09_ATTORNEY_MEETING_AGENDA_2026-08-27.md` §§3–4.

      **Considered and set aside: the BYU Community Legal Clinic.** Free, and it lists
      contracts among its practice areas — but it is **run by BYU**, and BYU is the
      counterparty on the assignment agreement. That is a direct conflict of interest on the
      most consequential document, and clinic eligibility ("those in need") is unlikely to
      extend to an LLC with a pending university equity stake. Worth a call to ask, but the
      BYU assignment specifically needs **independent** counsel.

      ✅ **CLOSED 2026-08-28 — all three public policy pages are now generated and current.**
      `terms.html` and `privacy.html` landed 2026-08-27/28 (`9594f75`); `refund-policy.html`
      was the last hand-maintained one and is now generated from
      `notes/legal/reviewed/CANONICAL_refund_policy.md` — LLC named, contact moved off the
      personal gmail to `support@summitproficiency.com`, effective 2026-08-28, and the stale
      "a lawyer will review this" banner removed now that counsel is off. Substance of the
      refund promise was preserved exactly. Commit `7cdcd17`.

      ✅ **AND THE REFUND CONTRADICTION IS CLOSED TOO — ruled 2026-08-28.** ToS §10.5 used
      to say consumed Credits were not refundable while `refund-policy.html` said they
      were, "no questions asked," with both live. The Terms were amended to match the
      page: full refund within 30 days including consumed Credits, anti-abuse line kept,
      terminated-account carve-out added so §10.5 and §15.3 agree. Taylor considered a
      tiered cap and rejected it — the "a session broke after they'd spent a lot" case is
      §10.4 (automatic credit-back), not a refund, so a cap would not have covered it; a
      partial refund is the most chargeback-prone outcome and Stripe's dispute fee alone
      exceeds a $10 pack; and `credit_balance` is one fungible int with no per-purchase
      lots to compute a partial against. **Revisit trigger:** >2 refunds after ≥80%
      consumption, or refunds >10% of purchases — both queryable from
      `credit_refunds_owed` (`reason = 'stripe_refund_after_partial_use'`).

      ⏳ **Still open, unrelated to the above:** `terms.html`'s **13+ age gate** (users must
      be 18+ because the model provider's terms require it) — both public pages state the
      same 18-with-13–17-consent rule, so they agree with each other and disagree with
      Anthropic; that is an external-compliance fix, not a page-to-page one.

- [x] **Walk on NEW material — DONE 2026-08-27**, log at `walk_2026-08-27.md`
      (BYU CS111 Homework 5, Merge Sort). **6 blockers, ~12 ugly.**
      Map separates the two students cleanly. Concepts came back good. But:

      **THE SESSION/IDENTITY CLUSTER — blockers 1-3. ✅ CLOSED 2026-08-28, `6d1c2a3`
      (+ the error codes in `26e9c90`).**
      A mid-scan refresh LOOKS like it resumed (the previous question is there) and
      then every send fails; retry and re-refresh both fail. The dead session is
      STICKY — re-pasting the link resumes back into it, so a learner has no route
      to a working scan.

      **BLOCKERS 1 AND 2 WERE ONE BUG, AND IT WAS NOT AUTH** — which is what it looked
      like to everyone, including the first hypothesis. `auth_logs` show every
      server-side `GET /user` returning **200** across the entire failure window
      (17:55:42 → 18:01:11), and `generation_failures` is **empty** for it, so the
      request never reached the probe handler: it died at a gate.
      `getProbeTranscriptForOwner` (`db.js:6030`) strips the user-role `Begin.` opener
      and KEEPS its assistant reply, so the resumed tab rebuilt `messages` starting
      with the Prober and `/api/chat`'s sequence validator 400'd **every** send for the
      rest of that session's life. Deterministic, which is why re-refreshing never
      helped — the same bad array was rebuilt each time. Reproduced exactly against
      the dead session `probe-v2-8b79ea72` (msgs 18137-18140).

      **This was the THIRD recurrence of that validator bug**; `index.html` already
      carried two local patches for it (`:480`, `:2926`). The repair is now a named
      contract, `public/probe-resume-messages.js`, rather than a fourth one-off.

      Fixed in the CLIENT, not in `/transcript` (Taylor ruled — `db.js` untouched).
      **Every session stuck this way self-heals on its next load**, so blocker 2's
      stickiness needed no "start over" and nothing is ever minted to recover a
      broken scan. A gate failure now names itself and a dead tab gets a Reload
      button. Second, independent producer of the same dead scan also fixed: a failed
      send used to leave the learner's message dangling with no reply after it, so
      the next send appended a second user turn and 400'd forever.

      **BLOCKER 3 (identity) IS NOT A BUG — dropped after checking the data.** The
      four user_ids are four real signups with distinct emails Taylor typed himself
      (`+walkprof2`, `+studentwalk`, `+studentwalk2`, and the older
      `tchris43+test2@byu.edu`), plus one explicit `POST /logout`. Nothing
      auto-created anyone and no session failed to persist. What IS real and adjacent:
      a signed-out visitor to `/` lands on `intro.html` with no "you were signed out,
      and here's why" — the `?reason=session_lost` copy exists but nothing routes to
      it from `probe.html` or `/`. Not done; not pilot-blocking.

      **Passes:** intent-check RAN and found three defects in the first version of the
      fix, all ruled by Taylor and fixed in the same commit — a 401 was purging a good
      refresh token on a transient Supabase blip, sealing the composer left the
      *Finish* button live on a dead tab (which would score a truncated scan), and
      `probe_not_ready` returns before probe-v2's failed-turn persist so popping there
      discarded a turn recorded nowhere. Blast-radius RAN and found one: `index.html`
      renders `err.message`, so moving the prose off that field would have shown a raw
      `message_sequence_invalid` to a learner. Contract-test RAN — one test on the 400
      body pinning code-plus-sentence. Gate 2393/2393, 12 unit + 13 browser, every
      counter-example injected and observed red.

      ⚠ **Blockers 4, 5 and 6 are now CLOSED — see the rows below.** This row closes
      1-3 only.

      **REPORT QUALITY IS NON-DETERMINISTIC — blocker 4.** Run A fell back to
      belief-only prose (no cards, no problems) on algorithms material; Run B on the
      IDENTICAL material got the real card UI. The core output is a coin flip.
      Blocker 5: fallback text clips off the right edge. Blocker 6: scoring is slow
      enough that Taylor remarked on it twice, with no estimate shown.

- [x] **Blockers 5 + 6 CLOSED 2026-08-28 — the clipped fallback report, and the
      scoring wait that read as a hang.** Both in `public/probe.html`; two new
      browser specs, `tests/browser/report-fallback-layout.spec.js` (9) and
      `tests/browser/scoring-wait.spec.js` (7).

      **Blocker 5 — the clip.** It is the FALLBACK prose view (renderReport's
      else-branch), not the card report. theme.css styles `<pre>` only under
      `.message.*`, so a fenced code block in the Scorer's markdown was a browser
      default `white-space:pre` — it took the width of its longest line and the
      parent's `overflow-wrap` could not reach inside it. **The first diagnosis was
      wrong and the browser corrected it:** `body{overflow:hidden}` does NOT make it
      unreachable — `.screen` carries `overflow-y:auto`, which computes overflow-x
      to auto, so `#resultScreen` itself slid sideways (scrollLeft reached 1394 of
      1784 at 390px). The content was reachable; reaching it dragged the whole
      report off screen. Each wide child now scrolls itself. **`overflow-x:hidden`
      on `.report` was tried and REJECTED** — it is the original defect wearing a
      green test, and it passed the first version of the spec.

      **A dead CSS rule was found on the way.** The 70ch reading measure on the
      fallback prose, the scoring row and the result `h1` had been silently dropped
      in production: the comment above it opened with no `/*`, so the parser ate the
      selector. Measured before the repair: `max-width` computed `none`, the report
      ran 1518px wide at a 1600px window — the exact "1600px line of report text is
      unreadable" case that rule's own comment warns about. Pre-existing in HEAD,
      found by the intent-check, not by any test. Now asserted, along with the
      `:not(:has(.arr))` exclusion whose own regression the comment records.

      **Blocker 6 — the wait.** Not made faster; made honest. Real numbers from
      `token_usage` (endpoint `probe-score`, `latency_ms`, `is_test=false`, n=22):
      **p50 67.3s · p90 72.8s · p95 73.3s · max 94.9s**. The old stage table
      apologised at **45s — before the median**, so most learners were told a normal
      scan was going wrong. Stages retuned to the percentiles (80s is past p95, 100s
      past the slowest call ever recorded) and an estimate — "Usually about a
      minute." — is on screen from second zero. Voice matches `DZ_LONG_WAIT_MSG` in
      professor.html (df44f5a, 2de9b0c). The poll drops 2.5s → 5s → 10s at the same
      constant the copy uses, and the give-up budget moved from a poll COUNT to wall
      clock — df44f5a's own lesson.

      ⚠ **Do NOT re-derive the latency from `sessions.probe_scoring_started_at`.**
      It is a scoring-claim LEASE and gets re-stamped: the 08-26 and 08-27 walk
      sessions read **5-9 seconds** for the very waits Taylor called "a really long
      time". `token_usage.latency_ms` is the honest source.

      **Passes:** intent-check RAN and found five things, all real, all fixed — the
      dead 70ch rule; the retry button restarting the copy at "usually about a
      minute" for someone six minutes in; the wall-clock budget cutting off a
      LOCKED PHONE (the old poll count survived that by accident, so the budget now
      accumulates visible time only); the clock seam having grown to control a real
      timeout; and two specs that could not go red on any build. Blast-radius: N/A,
      nothing outside `probe.html` reads any of it. Contract-test: N/A, no shared
      surface with more than one consumer. Gate clear (2428 unit). Browser suite 176
      passed / 27 failed — **against 175/28 at HEAD**, so one fixed and none
      introduced; the 27 are pre-existing in decompose-spinner, scroll-reachability,
      render, probe-ui and paywall, none of which this touched.

      **Every counter-example was injected and observed red**, then restored: the
      pre not scrolling itself; the `overflow-x:hidden` clipper; re-breaking the
      comment that killed the measure; dropping `:not(:has(.arr))`; the old 45s/90s
      stage table verbatim; removing the estimate; removing the cadence drop; the
      poll dying at the threshold; and the budget counting hidden time.

      **The honest floor:** these specs catch reachability, horizontal overflow and
      what the copy says when. They do **NOT** catch "it looks wrong" — spacing,
      alignment, the dark code-block treatment now on the fallback report, or
      whether "Usually about a minute" is the right voice. That is still Taylor's
      eyes. The 80s/100s thresholds also rest on n=22 and will go stale on any
      Scorer model or prompt change.

- [x] **Blocker 4 CLOSED 2026-08-28 — "the report quality is non-deterministic" was
      never about the catalog.** `public/probe.html`;
      `tests/browser/report-no-misconception.spec.js` (13 specs).

      **THE CAUSE, read out of the database, not the code.** `renderReport` branched
      on the count of cards with `kind === 'misconception'`:

      | session | cards | rendered |
      |---|---|---|
      | probe-v2-c60497da (08-27 walk) | 9, **every one `kind:'gap'`** | prose |
      | probe-v2-35f71630 | 12 — gap/held/no_belief/unprobed | prose |
      | probe-v2-4322be6e | 6 misconceptions, **zero practice problems** | **cards** |

      So a scan where the Scorer found no WRONG BELIEF — only absences, declines and
      principles that held — threw nine to twelve real cards away and printed the raw
      markdown. Run A vs Run B differed in what the Scorer CLASSIFIED, not in the
      material and not in coverage. **The practice problem was never the trigger:**
      4322be6e proves a misconception card with no catalog problem already rendered,
      reading "No problem authored yet". Nothing was built to generate a problem, and
      nothing should be — `lib/misconception-cards.js` still holds.

      **Taylor ruled fork 1 (2026-08-28):** render the arrival screen whenever there
      are any cards; hide the "Walk me through them" button when there are no notes.

      **Two things the intent-check caught that would have shipped a WORSE report
      than the prose it replaced:**
      - **The map would have been nameless.** A `kind:'gap'` card stores
        `principle: null` and `probe_principle_gaps` carries no name, so the rows
        rendered **"P1".."P9"** — screenshotted on Taylor's own session after the
        fix was first called done. Names live only in the Scorer's prose, in TWO
        shapes: `**P2 — Base case**` (which `parseStudentReport` matches) and
        `**Base case (P2):**` / `**Merge remainder (P4, partial):**` — which is what
        c60497da actually contains, and which it does not. Both are matched now.
      - **The write-up would have been lost.** The detail lived in the stepper, and
        there is no stepper on a zero-note report. c60497da's prose is the inline
        shape, so `parsed.advice` came back empty too — the map alone would have been
        nine rows and nothing else. The full write-up now rides below the map
        whenever there is no stepper, under the same overflow contract as the
        fallback view (it is the same markdown, so it carries the same code blocks).

      ⚠ **A comment written during this fix was FALSE and is corrected in place.** It
      claimed the four pre-`kind` legacy sessions (f67dd65b, 98d2824f, ae8994b0,
      6b802f26) had no `principle_id` and would keep their prose. Queried: every card
      in all four HAS one, and real `principle` names — they now get the map, and
      lose nothing because the write-up rides below it.

      **Passes:** intent-check RAN (second pass, on this change alone) and produced
      the two findings above plus three test defects, all fixed — a fixture that gave
      every gap card a `label` and so never exercised the real naming path, a
      fallback test that would have gone green on a THROWN `arrBuild`, and a dead
      `notes` variable. Blast-radius: N/A, nothing outside `probe.html` reads it.
      Contract-test: N/A, no shared surface with >1 consumer. Gate clear (2428 unit).
      Browser 189 passed / 27 failed — **the same 27 pre-existing files** as at HEAD.

      **Counter-examples, all injected and observed red, then restored:** restoring
      the `notes.length` branch; showing the stepper button unconditionally;
      branching on `cards.length` instead of `arrRows().length`; dropping the
      prose-name fallback; dropping the inline `Name (Pn):` pattern; dropping the
      write-up; and removing the write-up's `overflow-x` so its code block clips.

      **STILL TAYLOR'S EYES, not covered by any test:** whether the band headline
      ("The understanding is forming — real in places") and the `3 gaps · 5 shaky ·
      1 solid` tally read honestly on a scan where the cards say *absence* but the
      scores run 20-72. That mismatch is upstream of this screen — the Scorer wrote
      those scores and that `kind` — and it is worth a look before the pilot.
      Screenshots: `qa-reports/2026-08-28/no-misconception-report-{DESKTOP,PHONE}.png`.

      **NOT TESTED, still:** OCR on an untuned layout — Taylor pasted text rather
      than uploading a PDF, so nothing was extracted. Going into the demo untested.

      ⚠ **The walk material CANNOT be the demo material** — a real BYU course page,
      all-rights-reserved, naming a real institution. Both Summit's own ToS §8.3 and
      the no-real-institutions rule forbid it. Use MIT 6.033 (CC BY-NC-SA).

      **Judgment call 1 is UNRESOLVED:** the planted belief had two halves; the
      report named one and missed the other. Taylor had not ruled when the walk
      closed.

- [ ] **Walk the script again on NEW material — a PDF Summit has never seen.**
      *(If this is not what "new material" meant, say so.)* The 2026-08-26 walk used
      the DFS material, which is the most-tested file in the system: it has been
      carved many times and it is **the only material with hand-authored catalog
      coverage** (`lib/misconception-catalog.js` has exactly one material id in it).
      A real professor uploads something arbitrary, and that exercises four things
      the DFS walk could not: OCR on an unfamiliar layout, decompose quality on
      untuned input, whether the extracted principles are ones a professor would
      recognize as his own, and whether concept tagging finds catalog coverage or
      degrades to belief-only.

      **Use a real CS393 lecture PDF** — Reynolds named BigO, memory efficiency,
      DFS/BFS/DP, and all of those ARE in the 42-concept bank, so it is the honest
      best case for a fresh upload. If it degrades there, it degrades everywhere.
      A networks PDF is the worst case and is already known to have zero coverage —
      do not use one to judge the system.

- [ ] **Make the fixes the walk turned up.** Walked 2026-08-26; full log at
      `summit/v1/notes/walk_2026-08-26.md`. **7 blockers, ~28 ugly-but-walkable.**
      Fix the blockers only. Ugly-but-walkable is explicitly NOT pilot work — it is
      long, it is real, and it is mostly UX polish that costs trust rather than
      correctness.

      **AMENDED 2026-08-28 — one slice of ugly-but-walkable WAS taken: the
      professor's first ten minutes.** See the row directly below. The rest of the
      ugly list stands as not-pilot-work; the carve-out is that Casey and Reynolds
      meet this exact screen, and "costs trust" is the whole risk on a discovery
      call.

      **Both reads the walk existed to produce came back positive:** the planted
      belief was "totally named it" (weakened — Taylor self-corrected mid-scan, so
      the probe may have been reading a partly-corrected student), and the professor
      map clearly separates a competent student from a lost one **once both share
      results**. At completion-only sharing the map shows nothing — worth knowing,
      since completion-only is the conservative default a student is likely to pick.

      **The 7 blockers group into three conversations, in this order:**

      **A — the probe leaks its own internals to the learner. DO THIS FIRST.**
      (1) Scorer reasoning printed mid-scan, hit three times in Run B: *"Mark and
      move. The recurrence is incomplete — they see the structure but don't connect
      all three hop sizes."* (2) The `Now:` heading STATES THE ANSWER to the concept
      being probed: *"Now: Memoized Fibonacci runtime: O(n) time because each of the
      O(n) distinct subproblems is computed exactly once."* **(2) is the worst finding
      in the log — it hands the learner the answer before asking, which invalidates
      the diagnostic itself.** Everything else is downstream of having a valid scan.
      ✅ **ROUTED + HALF CLOSED 2026-08-26 — `dbfe559`.** The two leaks route
      differently, as suspected.

      **(2) the `Now:` heading — DISPLAY, and the SPEC caused it. FIXED.**
      `probe_session_redesign_spec.md` asked the rail for *"concept names, in
      order"* and pointed at `principle_hierarchy[].label`. But
      `agent_decomposer.md` tells the Decomposer everything it produces is
      *"confidential ground truth — never shown to a learner"* and to *"be fully
      explicit: state the correct answer."* It obeyed; the spec routed it to the
      screen. Design bug, not implementation — `server.js:9378` lets `label`
      through the firewall *because this spec declared it safe*. Spec amended
      first, then the code: `pickConcept` now derives a short name, so the full
      assertion no longer crosses the wire at all (the rail leaked it too, and
      `/spine` in devtools read the whole answer key). No name derivable → rail
      says `Area N`, heading suppressed entirely — never a truncated half-answer.
      5 unit + 2 browser tests, each counter-example run red.
      **Honest floor:** of 373 published labels, 301 derive a clean name and 72
      fall back to `Area N`; a handful of the 301 are still six-word claims with
      no notation to key on (`Elasticity is not slope`). **Nothing needs
      re-carving** — the 72 degrade safely. The complete fix is a Decomposer
      `name` field, which is a prompt edit.

      **(1) "Mark and move." — PROMPT OUTPUT. NOT FIXED, deliberately.**
      Verified against `messages` 17878 / 17882 / 17886: it is the Gap-Finder's
      own first line, in the same block as the question, no bracket tag and no
      delimiter a display strip could key on. `agent_gapfinder.md:34` is where the
      phrase comes from — the model is narrating its instruction back out loud.
      **→ Needs the four-step prompt process in its own conversation**, alongside
      the Decomposer `name` field above. Nothing under `prompts/` or
      `prompt_drafts` was touched.

      **RULED 2026-08-26 (Taylor): nameless marker, not silence.** On the 72
      concepts with no derivable name the break still draws — `New area` /
      `Back to an earlier area` — carrying no concept text. Suppressing it was the
      first draft and would have restored, on ~1 concept in 5, the exact confusion
      the 2026-08-24 break was built to fix. Group A is CLOSED.

      **B — the report misreports what happened. ✅ ALL THREE FIXED 2026-08-26,
      `e809237`.** Every one was a DISPLAY defect — the Scorer and the matcher were
      right in all three, and the words on the screen were what lied. Worked from
      the two walk sessions in the DB (`probe-v2-6fc4ccd3` competent/68 and
      `probe-v2-43daf5e5` planted-belief/48), not from the log's summary.

      **(3) `nothing produced` — CONFOUND CLEARED, then fixed.** Checked the
      group-A leak first as instructed: he did NOT echo a `Now:` heading. Turns
      17855 / 17857 / 17859 are his own words. **Root cause: one card kind carried
      two opposite outcomes.** `looksLikeAbsence` (the Scorer recorded a blank) and
      the matcher returning `no_misconception` (nothing false in the note to
      correct) both wrote `kind:'gap'`, and `probe.html` renders every gap as
      "nothing produced". `looksLikeAbsence` returns **false on all four** blurbs,
      so all four came through the matcher — on notes reading *"Correct answer
      stated."* The decline now gets its own kind and its own tile, and the
      "Nothing produced" tile renders only when it is non-zero.

      **RULED 2026-08-26 (Taylor): the word is "No wrong belief", not "Correct".**
      He first ruled "correct"; the intent-check caught that `PICK_PROBLEM_TOOL`
      tells the model to decline in **three** cases, one of which is *"never
      produced or never reached"*. Of the four walk rows only P7 was unambiguously
      correct. "Correct" would have flipped blocker 3 from under-credit to
      **over**-credit — the worse direction, since the product claim is that the
      probe finds what you do not know.

      **THE THREE-BUCKET SPLIT — BUILT AND SHIPPED DARK 2026-08-26, `844adb5`.**
      Its replay FAILED, so the flag is off and the report renders exactly what it
      rendered this morning. **Do not flip `DECLINE_REASON_ENABLED` until the
      replay passes.**

      **What failed, and it is diagnosable.**
      `experiments/misconception/replay_decline_reason.js` runs the real matcher
      over both walk sessions and checks each reason against the scorer note it
      came from. **5 of 6 asserted rows came back wrong.** The failure has one
      shape: the model reads a note's NEGATIVE clause and ignores the positive
      one, so *"Correct direction logic and correct O(log n) runtime stated.
      Halving derivation not produced."* returned `never_reached`.

      **The cause is the tagging, not the technique.** The `never_reached` example
      that was tagged — *"Mechanism understood for seen problems; did not transfer
      to uniquePaths…"* — carries that same positive-then-negative shape, so the
      model generalised the SURFACE FORM instead of the distinction. Few-shot
      examples have to be contrastive on the dimension that matters
      (`prompt_engineering_source.md` §2) and these are not. **Next edit is better
      examples, and it runs the process again: wording approved first, then replay.**

      **What DID land is the instrument** — the enum, the closed-set validation,
      the renderer, and the replay that measures it. The next attempt is a prompt
      edit and a re-run, not a build.

      Fail-soft throughout: absent, unrecognised or invented reason → null → the
      chip reads the shipped phrase. Never blank, never a guessed word.

      ---

      **Original ask, for the record.** Taylor: *"I would
      rather know if it is because it was not probed or because I was correct."*
      The branch cannot know: `no_misconception` is ONE boolean covering all three
      of the schema's decline cases, and the reason is discarded.

      **RULED 2026-08-26 (Taylor): THREE buckets, not two.** Two would force the
      mixed rows into "correct" and rebuild the over-credit problem one level down
      — three of the four walk rows are that middle case (*"Correct O(log n)
      stated. Halving derivation not produced."*). The three, in his framing:
      **you had it** · **you got the answer but not the reasoning** · **never came
      up**.

      **Technique named (`prompt_engineering_source.md` §8, Structured Output):**
      the model already works the reason out — the prompt walks it through all
      three cases — there is simply no field to write it in. So this is an ENUM,
      not more prose. And the few-shot half is already written: the three existing
      DECLINE examples (`lib/misconception-cards.js:181-187`) each already name
      their own reason, so they get TAGGED rather than rewritten. **No new prompt
      wording.**

      **Next step is step 2b of the prompt process:** show Taylor the exact edit
      text and get approval BEFORE any replay runs. Then replay against the two
      walk sessions on the rig in `experiments/misconception/`. Ships only if the
      reasons come back right; a missing reason must fail soft to today's bare
      "No wrong belief". Nothing under `prompts/` or `prompt_drafts` is involved —
      this schema lives in `lib/`.

      **(4) the duplicate gap — the matcher was right both times.** One sentence
      (turn 17851) was scored under two principles. One candidate list held LC509,
      which punishes exactly that belief; the other held only LC1, which
      discriminates something else, and the matcher **declined rather than force
      it**. So the match key is stable and the duplication is upstream of it.
      Cards sharing a `quote_turn` AND a verbatim `quote` now collapse, keeping
      the copy with somewhere to go. `probe_principle_gaps` untouched — the class
      mean map still sees both rows. **Accepted consequence, recorded in code:** a
      deduped card removes that student from the losing principle's
      `MIN_MISCONCEPTION_COHORT` count in the professor view.

      **(5) the unprobed concept — BY DESIGN, so the fix is display.** A scan asks
      a set number of questions (`probe-spine.js` `TYPICAL_SCAN` 7–10) against an
      11-concept map. **Coverage deliberately unchanged.** Neither surface said
      why, which is why he asked; both now do. Folded in on Taylor's ruling: an
      unprobed row used to label itself with the raw Decomposer assertion —
      *"Half-and-half approach: divide the data set in half and recurse on the
      relevant half…"* — because group A's `conceptName()` never reached the
      report. It does now, falling back to a positional `Area N`.

      Passes: intent-check RAN (it is what changed the ruling above) · blast-radius
      RAN · contract-tests 5 unit + 4 browser, every counter-example proven RED by
      injection, including the layout one at 480px driven by wheel. Gate 2302/2302.

      **C — the professor's numbers and view. ✅ BOTH FIXED 2026-08-26.**
      (6) shipped live — `isNotOwnersOwnSession` in `db.js` drops the owner's own
      session from BOTH counting sites (the completion strip and the roster/gap
      map); 50 such rows across 25 materials exist in prod and simply stop counting,
      nothing deleted. (7) BUILT AND DARK behind `PROF_MISCONCEPTIONS_ENABLED` —
      Taylor ruled the aggregate_gaps rung, label only, minimum 2 students; the
      learner's verbatim quote never crosses. Spec gap in both cases, now written
      down as A11/F10 and A12/F11-13 in `specs/probe_prof_read_spec.md`.
      Shipped `c85786c`. LIVE — `PROF_MISCONCEPTIONS_DISABLED` is the kill switch,
      not an opt-in. **Still open, Taylor's to write:** the aggregate_gaps learner
      notice was never updated for what the professor now sees (spec A2).

      (6) Preview-as-student counts as a started session in the professor's
      completion numbers — *"I see one started, but that was me. That shouldn't
      count."* (7) The professor sees principles but never the class's actual
      misconceptions, even when students opted in to share them.

      Re-walk after A/B/C land.

- [x] **The professor's first ten minutes — DONE 2026-08-28.** The slice of
      ugly-but-walkable that Casey and Reynolds actually meet. Taylor's lane
      instruction was `public/professor.html` ONLY; `probe.html` and
      `server.js`/`db.js` were owned by two concurrent conversations and were not
      touched (verified in the intent-check).

      **The theme, which mattered more than the items:** a professor signs up and is
      shown a dashboard for a class he does not have, a sidebar he does not want, a
      duplicated nav, and a sample report that does not look like the product.
      Nothing was broken. It did not read as a tool you would trust with students.

      **Closed from the 08-26 ugly-but-walkable list** (Taylor's verbatim in
      `walk_2026-08-26.md`):
      - *Sidebar unnecessary; nav redundant above the nav header.* THE SIDEBAR IS
        GONE and so is the second dark bar. Its contents did not vanish — **home IS
        the probe list now**, every status, every action on its own card, which is
        what fixes *"in that useless sidebar I see the untitled probe but I would
        prefer it in the main part of the screen"* and the worse half nobody had
        named: home's rows jumped straight to the class map, leaving Publish / Copy
        student link / Review decomposition reachable from nowhere. `view-probes`
        and `loadProfReports` are deleted; `#probes` still resolves to home so every
        existing deep link keeps working.
      - *Sample/demo report doesn't match current UI.* Both links removed (Taylor's
        own held proposal). The demo route is untouched and still reachable
        directly; only this page stopped advertising it.
      - *Placeholder "Untitled probe" row visible while decomposing.* Filtered from
        the render (Taylor's own held proposal). **Filtered from the RENDER only** —
        the watch loop still iterates the unfiltered list, so the carve is polled as
        before and its card appears the moment it lands. A spec pins that second
        half, because getting it wrong makes an upload appear to vanish.
      - *No explanation anywhere of what a probe IS.* A first-run block on the
        zero-probe screen answers *"I don't know what a probe is"* / *"What even is
        a probe?"* in plain words, and `How your class is doing` is replaced by a
        stateful heading that cannot claim a class he does not have.
      - *Course dropdown with no way to create a course.* Both pickers hidden behind
        `COURSES_ENABLED = false`. Course creation was NOT built — explicitly out of
        scope.
      - *Too many buttons on the probe row; unpleasant.* One create button on the
        page instead of four across two screens; Rename/Delete demoted from chips to
        quiet text links; the row re-ordered so the class report leads instead of
        sitting last.

      Also on the "it still looks AI" checklist (CLAUDE.md): the centred hero, its
      180px decorative mountain and its one saturated coral CTA are gone; the
      create-probe modal went onto the shared tokens (*"I just get this UI popup
      that looks different"*).

      **NOT built, deliberately: the short join code.** Taylor asked for it on both
      walks; it is CUT in the ruled-decisions table above. Not re-opened.

      **Passes: intent-check RAN** — it found two real defects the walk could not
      have, both now fixed and pinned: the heading counted probes the render had
      just hidden (so a professor's FIRST upload flipped the page to "Your probes"
      over an empty column and took the what-is-a-probe block with it, at the exact
      moment he wrote *"What even is a probe?"*), and a failed materials fetch left
      a lead promising student links and class reports above the error. **One of its
      findings was verified WRONG and rejected:** it called a restart-stranded
      `decomposing` row permanently invisible and undeletable — `server.js` sweeps
      those to `failed` past a 20-minute cutoff every 5 minutes (`server.js:11276`),
      so the window is ~25 min and self-healing, and the card returns with Try
      again. Recorded as an AUDIT in the code, since removing that sweep or going
      multi-instance would make the finding true.
      **Blast-radius: N/A** — no shared surface changed; the diff is one page's own
      markup, CSS and view code, and the one gate it inherited
      (`status === 'published' && reportMode !== 'none'`) now has a single holder
      instead of two.
      **Contract-test: N/A** (follows blast-radius).
      **Browser-verified, not read:** `tests/browser/professor-first-run.spec.js`,
      9 specs at 1280x480 and 390x620, wheel-driven. **All 8 counter-examples
      injected and seen RED**, including flipping the one scroller to
      `overflow-y:hidden` and restoring the second nav bar. One candidate
      counter-example stayed GREEN and is recorded as such rather than dropped
      (`min-height:0` is defensive, not tested). Full suite 164/164; gate 2424/2424.
      Screenshots: `qa-reports/2026-08-28/professor/`.

      **THE HONEST FLOOR, and it is why this row is not the end of it.** The browser
      test catches reachability, horizontal overflow and the presence or absence of
      specific structures. It does NOT catch *"it looks wrong"* — spacing,
      alignment, rhythm, whether the copy reads like something a professor would
      trust. **That still needs Taylor's eyes, before Casey.**

      **The two course consequences — RULED 2026-08-28 (Taylor): courses are out of
      the pilot, so both are accepted.** Hiding the pickers also removed the only
      place a probe's EXISTING course link was displayed, and Recent courses moved
      from glanceable-on-home to two clicks behind the hamburger.

      **Checked against prod before accepting, rather than assumed.** Of 38
      materials, exactly **2** carry a `course_id`, and both belong to Taylor's own
      `+probe2` test account (June 2026). 16 courses exist, none with a real
      professor's material on them. So the capability that was hidden is one **no
      real user is using**, and the ruling costs nothing today.

      **The trigger to revisit:** the first material owned by someone other than
      Taylor gets a `course_id`, or a professor asks to organise probes by course.
      Flip `COURSES_ENABLED` to true in `public/professor.html` and both pickers
      come back — the flag exists so this is one line, not a rebuild. Reynolds
      teaching CS111/CS393/CS452 is exactly the shape that would ask for it.
- [x] **One word for the activity: "probe". DONE 2026-08-28.** Closes the 08-26 walk's
      *"probe vs session vs diagnostic — three names for one thing"* and *"Why does it
      say summit session, didn't I just do a probe"*. **A COPY change, not a refactor** —
      no route, table, column, file, function, variable, CSS class or test id was
      renamed, in either direction (nothing called `scanState` was touched either).

      **"Session" and "diagnostic" were the loud ones.** The probe page's own tab title,
      header subtitle, band, start heading, spine label, replay pane, "Diagnostic
      complete" chip and boot/loading copy all now say *probe*. `index.html`'s
      probe-first chooser, `onboarding/dashboard.html`'s *Your probes* / *Start with a
      probe?* slide and build-progress copy, and `onboarding/project.html`'s
      still-building / could-not-build / *Probe report* labels followed.

      **"Scan" was quieter but PUBLISHED** — 10 hits in the live privacy policy, 8 in
      the terms. Edited in `notes/legal/reviewed/CANONICAL_*.md` and regenerated with
      `scripts/legal-md-to-html.js`; `public/legal/*.html` was never hand-edited.
      `08_Reynolds_Pilot_Understanding_draft.md` aligned too (10 hits) — he has not
      signed it, so this was the free moment. **No version bump was needed:**
      `lib/legal-versions.js` CURRENT is already `2026-08-28`, so the same-day edit
      carries no new re-acceptance interruption.

      **The disclosure notice is duplicated ON PURPOSE** (probe.html renders it before
      any request that could carry it) and `probe-disclosure-notice.test.js` pins the
      two character-for-character. Edited in all four places at once —
      `public/probe.html`, `lib/probe-v2.js` DISCLOSURE_NOTICE, and both tests.

      **Deliberate survivors, all of them the SUMMIT LEARNING SESSION — a different
      activity, not a third name for this one:** *Start your free Summit session*,
      *Continue to your next session*, *Bring it to your next session instead*, the
      whole of `onboarding/course.html` (course items are projects and standalones,
      never probes — two edits there were made and REVERTED once that was verified),
      and Terms §11.1's *"the diagnostic and fluency systems"*, which is IP-scope
      language rather than an activity name and narrowing it would narrow the claim.
      `professor.html`'s *"Scanned or photographed"* upload hint and
      `probe-text-review.html`'s *"a clearer scan"* are the document sense.

      **Extended past the named surface list, easy to revert:** `course-map.html`,
      `decomposition-view.html`, `demo/index.html`, and one SSE error string in
      `server.js` (*"We couldn't start your diagnostic"*) — the same defect, on
      screens Casey and Reynolds meet. **DEFERRED: `public/demo/session.html`** (5
      hits) — held by a concurrent conversation, not edited underneath them.

      **PROMPTS WERE NOT TOUCHED.** `prompts/` and `prompt_drafts` carry these words
      heavily (agent_prober 26 hits, agent_probe_triage 23, agent_pretest 27) but a
      prompt edit is the four-step process with Taylor approving wording and a replay
      test, not a copy sweep. Same for the model-facing context blocks in
      `lib/first-session-probe.js`, `lib/curriculum-designer.js` and the prompt
      strings inside `lib/probe-v2.js`.

      **Tests: gate GREEN, 2428/2428.** Browser suite measured against a HEAD
      baseline of the same five HTML files: **27 failed / 26 passed before, 26 failed
      / 27 passed after** — the sweep fixed one (its own fixture) and broke none. The
      26 that still fail are a concurrent conversation's in-flight report/CSS work
      plus fixture drift; none names a word this change touched. Four test fixtures
      that matched retired copy were updated with it.

      **THE SENTENCE — RULED AND WRITTEN IN 2026-08-28.** A rename does not fix
      *"I don't know what a probe is"* / *"What even is a probe?"*, said by BOTH a
      professor and a student; no noun conveys that it asks instead of answers. One
      sentence now carries it on all four first-read surfaces, with a single
      you/your-students swap:

      > A probe is a short conversation that asks you questions instead of giving you
      > answers — it finds where your reasoning breaks, not what you can recall.

      `probe.html:1479` (the student's first screen), `professor.html:468` (the
      zero-probe first-run block), `onboarding/dashboard.html:629` (the *Start with a
      probe?* slide) and `index.html:375` (the probe-first chooser). The professor
      variant is a 24-word `<h3>`; `professor-first-run.spec.js` was re-run in a real
      browser at 1280x480 and 390x620 and it neither overflows nor breaks the
      first-run shape — **but that is reachability, not taste, and the heading is
      long.** Trim it if it reads heavy on the screen.

      ***"Back to dashboard"* is now *"All your probes"*** (`probe.html:1728`) — the
      walk found a student who could not place "dashboard", which is unsurprising
      when they arrived from a professor's link and have never seen one.

      **Passes: intent-check RAN.** It found no scope-line crossing — every
      identifier it could reach is intact (`deleteScan`/`.delete-scan`, the `#probes`
      deep-link alias, `params.get('probe')`, the `baselineSource === 'probe'` enum,
      the `summitProbeDisclosure` storage key, `/api/my-sessions/:id`). **One real
      miss, verified and fixed:** `probe.html:2904` still read *"Strong probe... Strong
      session"* — an all-clear line naming the PROBE, inside a template literal, which
      is why the quoted-string sweep missed it. **One inconsistency fixed:** the
      Reynolds draft promised deletion of *"their own probes"* on line 245 and
      *"their own sessions"* on line 288 for the same control; both now say probes.

      **Three legal findings ROUTED TO TAYLOR — all three RULED 2026-08-28:**
      Terms §9(e) *"(e) probe, interfere with, overload..."* now collides head-on with
      the product noun; Terms §10 (Credits) was left entirely on "session", which is
      correct if credits meter Summit sessions only and under-covers probes if not;
      and the privacy policy's *"delete any individual probe yourself from your
      dashboard"* (§8) plus the draft's *"during or after"* (§245) are **pre-existing
      accuracy defects this change did NOT create** — both said the same thing with
      "scan" at HEAD — but `renderDeleteScan` only renders on a `ready` result screen,
      so there is no mid-probe control and no delete on the dashboard's probe rows.

      **What he ruled, and what changed:** §9(e)'s verb is now *"test, interfere with,
      overload…"* so acceptable-use no longer reads as *"you may not probe."* **§10
      (Credits) stays entirely on "session" — Taylor: *"only sessions, not probe."***
      Credits meter Summit learning sessions; a probe run does not consume one, so the
      clause is correctly scoped and was left alone. And the deletion promise was
      fixed in the WORDING rather than the code, because the control does exist — it
      is just not where the documents said: privacy §8 and the draft's §245 now say
      the self-service delete lives on **that probe's own results screen, once it has
      finished**, and point an unfinished probe or a whole account at
      support@summitproficiency.com. **This did not narrow anything** — the same
      promise was already there with the word "scan" at HEAD; it was inaccurate then
      too. **A mid-probe self-service delete still does not exist** and is now
      truthfully described rather than promised.

      **Verified WRONG and rested on:** the agent asked whether adding *probes* to the
      Terms §2 "Output" definition changed §11.2's licence-back scope; checked against
      HEAD, it was a straight `diagnostics → probes` swap with no scope change.

      **Also NOT fixed: the header is still doubled**, now reading *SUMMIT Probe*
      above *Summit Probe* on the probe start screen. The vocabulary defect is
      closed; the duplication is a layout call, surfaced for Taylor.

- [x] **The class gap map — what the professor's eye lands on. DONE 2026-08-28, `8357d88`.**
      The two 08-26 walk complaints against `public/class-gap-map.html`, which was
      the whole lane; `probe.html`, `professor.html` and `server.js`/`db.js` were
      owned by three concurrent conversations and were not touched.

      **THE SAMPLE SIZE WAS THE TRAP AND IT CHANGED BOTH FIXES.** Both complaints
      came from a walk with TWO students; the real class is ~30. Neither fix is what
      the n=2 reading would have produced — the ordering rule is built to be right at
      30 and the search box is hidden rather than deleted for the same reason.

      **1. The ordering — *"It is weeird that some of the ones where only one is low
      is shown before some where both are low."*** The map sorted ascending by
      `meanScore`, which ranks by DEPTH: one student at 0 outranks a concept four
      students are in the 60s on. Reynolds asks for the opposite — *"seeing what
      students are getting or not getting helps me adjust course activities,
      assignments, and policies"* is BREADTH. **New rule: count of students below 70,
      descending; mean ascending as the tie-break.** On the shipped fixture that
      moves the professor's FIRST ROW from a concept one student had a bad day on to
      the concept four are short on.

      **The low-`n` case, which does not exist at n=2 and will at 30.** `n` varies
      per principle, so a concept can be scored on 2 of 30. Ranked by count it sinks
      out of sight; ranked by mean it can top the map on two people's evidence.
      **Ruled: neither — separated.** Low-coverage concepts keep their internal order
      but sit below a divider that says why, worded about the EVIDENCE and never
      about the class (*"not a sign the class has them"*). Floor is 30% of the
      best-covered concept's `n`, minimum 3, capped by the cohort so a 2-student
      class does not brand its own map thin.

      **2. The search box — *"the search bar is just distractign."*** Not deleted: it
      filters the individual-student list, which is silly at 2 and is the difference
      between finding a student and scrolling at 30. **Hidden below ten shared
      students, present at ten or more.**

      **🔴 STILL TAYLOR'S TO RULE — two forks the intent-check surfaced and this row
      does not close.** (a) The below-70 count is computable ONLY from
      `data.students`, which is **eff>=3 (named consent)**, while `n` and `meanScore`
      come from **eff>=2** (`lib/probe-v2.js:2456` vs `:2406`) — so breadth is ranked
      over the named-consenting subset, and a concept 12 named students are short on
      can outrank one 20 anonymous sharers are short on. Anonymous-only classes get
      no count at all and keep the old mean order. Closing this means widening the
      anonymous payload, which is a **consent** decision and another conversation's
      file. (b) Breadth is a raw head-count, not a share of that concept's `n`, so
      5-of-25 outranks 4-of-10. Both are recorded as AUDITs in the code.

      **Passes: intent-check RAN** and found three real defects the walk could not
      have, all fixed and pinned: the coverage floor was taken from `completed`
      (eff>=1, includes completion-only sharers) rather than from the score-sharing
      cohort, so a normal opt-in class — 30 completed, 8 sharing — would have pushed
      **every** concept below the divider and branded the whole map thin evidence;
      the breadth-vs-mean choice was made per comparison rather than once for the
      list, which is a **non-transitive comparator** and yields an engine-dependent
      order that is neither ranking; and a single divider captioned the never-scored
      rows with *"fewer than N students were scored on"*, which is false about a
      concept nobody was scored on. Every claim was verified against
      `lib/probe-v2.js` before being acted on.
      **Blast-radius: N/A** — nothing shared changed. The diff is one page's own CSS
      and view code; no function, column, endpoint or session-state field moved, and
      no payload field was added or read that was not already read.
      **Contract-test: N/A** (follows blast-radius).
      **Browser-verified, not read:** `tests/browser/class-gap-map-ordering.spec.js`,
      11 specs at 1280x480 and 390x620, wheel-driven. The fixture is the point —
      mean-order and count-order **DISAGREE** on it, so a green run under the old
      sort is impossible. **All four counter-examples injected and seen RED**, each
      turning exactly one named test red: restoring the mean sort returned
      `D, A, B, C, E` as predicted; always-rendering the search box; collapsing the
      two tier notes to one; and putting `completed` back in the coverage-floor
      denominator. Professor-side suite 46/46.

      **THE HONEST FLOOR.** The tests catch the ORDER, the presence or absence of the
      box and the divider, reachability and horizontal overflow. They do NOT catch
      whether ranking by head-count is what Reynolds actually acts on in November —
      only he can answer that — nor whether the thin-evidence wording lands as *"we
      barely asked"* rather than *"they're fine"*. And no fixture here has mixed
      consent levels, which is exactly where fork (a) above bites. **Taylor's eyes,
      and ideally one real class payload, before Casey.**
- [x] **Price and SKU** — **RULED 2026-08-26 (Taylor): $10 for 5 sessions, a
      one-time credit pack.** Sold as *"5 sessions on the gaps your scan found."*

      **Price is an instrument, not revenue.** Hypothesis 2 is "students pay to
      close their gaps," which only produces a reading if a refusal means *"I
      don't want this"* rather than *"I can't afford this."* $10 puts
      affordability fully off the table, so a "no" is clean product signal. The
      accepted cost of that choice: a *yes* at $10 proves little willingness-to-pay.
      Copy should call it a pilot price so the number is not a permanent anchor.

      **Why $10 and not the comparable.** The wiki's comparable for the probe is
      the mock interview, not a content subscription — interviewing.io charges
      $179/session (`coding-interview-prep`). $10 is deliberately below that
      because Reynolds has already told students *"the ~$10 conversion is optional
      and probably recommended."* Re-anchoring upward after the one professor in
      the channel quoted a number costs trust for money this pilot is not trying
      to make. $25–30 was the considered alternative (stronger yes, muddier no).

      **Cost floor.** Probe (free half) ~$0.25–0.30/session, ~$8 per 30-student
      class — measured above. Paid half was NOT recorded anywhere and was computed
      2026-08-26 over `token_usage` joined to `sessions.project_id is not null`:
      a project session averages **$0.65**, median $0.23, **p90 $1.60**, max $3.85
      (n=175, list pricing). A 5-session pack therefore costs ~**$3.25 average,
      ~$8 at p90, ~$19 worst tail**. Near break-even at $10, negative on a tail user.
      ⚠️ **All 175 sessions are `is_internal`** — zero external paid sessions have
      ever run. Same bias shape as the probe number, which ran high on
      internal-heavy data, so the error direction is probably safe. Re-run after
      the first real cohort.

      **The SKU fits what is already built — no new Stripe shape.** 1 credit = 1
      session, decremented at intake→loop (`server.js:3098`); one-time
      `mode: 'payment'` checkout (`server.js:10825`) reads the credit count off the
      price metadata; `atomic_grant_credits` webhook is idempotent; free-taste
      entitlement is gated on a completed probe (`server.js:9705`). **Remaining work
      is a Stripe price object plus the `STRIPE_PRICE_5CREDITS` env var.** A
      subscription would have been days of new webhook/renewal plumbing.

      **What the student actually buys.** `seed_project_from_probe`
      (`migrations/027_seed_project_from_probe.sql:36`) creates one project and one
      session-1 stub with **no gap rows** — gaps come from session 1's refine. The
      project is open-ended; the bound is the credit balance, which is why the
      bounded framing sits on top of a metered mechanism.

      **Free probe stays free.** ~$8 per class against the $500 Rollins grant, and
      it is both the instrument for hypothesis 1 and the entire top of Reynolds'
      mandated funnel.

      **Refunds: keep the existing policy.** `public/legal/refund-policy.html` was
      written 2026-05-21 for this same credit-pack product (30 days, no questions,
      consumed credits forgiven). ✅ **Effective-date bump and provenance fix done
      2026-08-28** — now generated from `CANONICAL_refund_policy.md`. ⏳ **Still not done:
      the line naming the session as the refunded unit.** The page refunds the *credit
      pack*, not a session; naming the session changes what is being refunded, so it is
      Taylor's call, not a copy edit. ✅ The Terms no longer contradict the page on
      consumed credits — amended 2026-08-28, see the LEGAL row above.

      ⚠️ **A settled price is not a launch-ready one.** No founder agreement yet.
      Tracked separately.
- [ ] **Pay CTA on the probe report**, seeded from THAT probe. The route exists
      (`server.js:7175`) but nothing in `probe.html` or `index.html` calls it, and it
      seeds from `getMostRecentProbeWithGaps` — the newest probe, not the one on
      screen. Breaks the moment a student has two.
- [ ] **Funnel view** — started / finished / reached report / clicked pay / paid.
      Without it, hypothesis 2 produces no number. `token_usage` already covers cost.

---

## BYU VENDOR SECURITY RISK ASSESSMENT — DECIDED 2026-08-28: GO

**Reversed from "wait." Two things changed the call.**

**The timeline was wrong.** Claude estimated six weeks to six months; BYU publishes
**1-2 weeks**. That removed the pillar the wait recommendation rested on. Fall term
starts 2026-09-02 and Reynolds wants this before CS111 exams in roughly October, so a
review started now finishes before students would realistically run anyway.

**And it was never our call.** FERPA is federal and turns on records the INSTITUTION
maintains — Summit's analysis there is defensible. But the VSRA triggers on
"nonpublic institutional data," which is **BYU's own policy term, defined by BYU**,
and may be broader than FERPA. Those are two different gates and they were being
treated as one. Taylor made the point: this is not ours to interpret.

**The asymmetry is what settles it.** Doing it unnecessarily costs two weeks and
leaves us holding a completed BYU security assessment, which is an asset with every
future department. Skipping it wrongly lands on **Reynolds** — he has a job there and
he put his students on the tool.

**Entry point:** `cessoc-assessment@byu.edu` (CES Security Operations Center),
referred by BYU OIT 2026-08-28. Published process:
https://infosec.byu.edu/vendorsecurityriskassessment (a framework page — the
specifics are not public, which is why asking was necessary).

**We do NOT submit the packet.** Email CES SOC to open the assessment; they return
their intake questionnaire; `reviewed/CANONICAL_compliance_packet.md` is what we
answer it FROM. That is what the packet was built for.

- [ ] **Wait one day for OIT's reply** to the 2026-08-28 follow-up before opening the
      assessment. Two answers pending and both could change how this is presented:
      whether institutional **SSO/MFA is a hard requirement** (Summit is
      email-and-password — that is a long build, and worth knowing before entering an
      assessment rather than during one), and whether **FERPA review is a separate
      step** worth bundling.
- [ ] **Incident lead** — Scott or Taylor. Name one. *(submission blocker)*
- [ ] **Breach notification window** — 72 hours is conventional and matches GDPR.
      Pick it or pick another. *(submission blocker)*
- [ ] **Discord alerting** — confirm whether it receives anything that counts as
      personal data. It is the last unlisted subprocessor-shaped thing.
      *(submission blocker)*
- [ ] **Open the assessment** with CES SOC once the three above are answered.
- [ ] **Tell Reynolds it is happening** — as reassurance, not warning. "We are going
      through BYU's vendor security review before students use it" is the sentence
      that makes a professor comfortable recommending Summit to a colleague.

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
