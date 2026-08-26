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

- [ ] **The scoring burst on OUR side: lease contention + ~30 SSE streams on one
      Render process.** Carved out of the rate-limit row above once that row proved
      Anthropic is not the constraint. `runScoringTrigger` holds and refreshes a
      lease -- confirm what happens when ~30 contend, and whether any scan is
      silently left unscored. Separately, check the Render instance size against
      ~30 long-lived SSE streams plus any decompose in flight. Both fail at the
      same moment, the end-of-class burst. Nothing has tested either.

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

- [ ] **LEGAL AGREEMENTS — make the missing ones, verify the existing ones.**
      Split deliberately: some of these do not exist and must be drafted; the rest
      exist but were written before the pilot was designed and may no longer be
      true. **The second half is the dangerous half — a stale policy looks
      identical to a current one.**

      **MUST EXIST (none of these are written):**
      - **Founder agreement** between Scott and Taylor. The LLC exists; there is no
        signed agreement, and payments route to Scott's personal bank. Blocks taking
        student money regardless of what BYU does. *(Scott + Taylor, Monday
        2026-08-31)*
      - **IP assignment** from both founders to the LLC. Without it the company does
        not clearly own the prompts and pedagogy encoding, which is the actual asset.
      - **LLC operating agreement**, if one was never executed at formation.
      - **A written pilot understanding with Reynolds** — one page naming what the
        pilot is, what data is collected, what he will and will not see, and that use
        is voluntary and ungraded. Not a DPA and not a BYU process; it exists so
        tier-1/tier-2 scope is on paper rather than in two people's memory.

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

      ⏰ **LEAD TIME IS THE PROBLEM, not cost.** Engaging counsel and getting redlines
      back is weeks; the pilot is roughly one week out. So this is a FORK for Taylor
      and Scott, not a task to queue and forget:
      (a) start counsel now and accept that the pilot ships before it finishes;
      (b) delay student-facing launch until review lands;
      (c) split it — get the founder agreement + IP assignment reviewed (no deadline
          pressure, highest long-term cost) and ship the student-facing pilot on the
          founders' own judgment with the policies corrected.
      **Recommendation: (c).** The founder documents are the ones that are painful to
      fix retroactively; the policy pages can be corrected the day counsel flags them
      because they bind going forward, not backward. **Raise at Monday's meeting.**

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

      **B — the report misreports what happened.**
      (3) `nothing produced` on a concept the learner did produce (4 rows marked so;
      Taylor: *"it says nothing produced for memoized runtime but I did"*).
      (4) Two gaps in one report were the SAME gap, and one duplicate carried no
      practice problem. (5) A concept went unprobed entirely — *"why was 1 not
      probed?"*

      **C — the professor's numbers and view. ✅ BOTH FIXED 2026-08-26.**
      (6) shipped live — `isNotOwnersOwnSession` in `db.js` drops the owner's own
      session from BOTH counting sites (the completion strip and the roster/gap
      map); 50 such rows across 25 materials exist in prod and simply stop counting,
      nothing deleted. (7) BUILT AND DARK behind `PROF_MISCONCEPTIONS_ENABLED` —
      Taylor ruled the aggregate_gaps rung, label only, minimum 2 students; the
      learner's verbatim quote never crosses. Spec gap in both cases, now written
      down as A11/F10 and A12/F11-13 in `specs/probe_prof_read_spec.md`.
      **⚠ ONE FLAG TO FLIP: `PROF_MISCONCEPTIONS_ENABLED`.**

      (6) Preview-as-student counts as a started session in the professor's
      completion numbers — *"I see one started, but that was me. That shouldn't
      count."* (7) The professor sees principles but never the class's actual
      misconceptions, even when students opted in to share them.

      Re-walk after A/B/C land.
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
