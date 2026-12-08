# Summit risk register

**What this is.** Every way Summit can fail a real user, each mapped to the test that
covers it or marked uncovered. It exists because 196 unit test files and 24 browser specs
currently give no way to tell a covered failure mode from an uncovered one — they look
identical from outside.

**What Taylor does with it.** Fill the `RANK` column. Everything else is already filled.

> **STATUS 2026-09-08.** Ranked by Taylor 2026-09-04. Since then: **M5 and C1 are
> CLOSED**, and **L2 and S1 are named as known gaps** in `tests/unit/oracle-gaps.test.js`
> rather than merely tracked here. Twenty-two new contracts landed across
> `spend-cap-attribution-contract`, `score-meaningfulness` and `consent-boundary-contract`,
> each with its counter-example proven by running it. The properties behind all of this
> live in [notes/specs/oracles_v1.md](specs/oracles_v1.md) — **read that first**: a row
> here says what can break, a property there says what correct means.
>
> ⚠ **Two sessions have worked this register.** If a row looks untouched, check the file
> date and `git log` before building against it.

**Ranking scale** — likelihood × cost, one letter:

| | Meaning |
|---|---|
| **A** | Blocks the pilot. Must be covered or explicitly waived before a real learner touches it. |
| **B** | Fix before the term gets busy. Would embarrass us in front of a professor. |
| **C** | Real, not urgent. Fix when the area is open anyway. |
| **W** | Waived, with the reason written in the notes column. |

**How the coverage column is filled.** `✅` = a named test asserts this behavior. `◐` = an
adjacent behavior is tested but this specific failure is not. `⬜` = nothing found.

> **Honest floor — read this before trusting the coverage column.** Coverage was
> established by test *filename* plus targeted greps, not by reading all 196 test files.
> A `✅` means a test exists whose name and location match the failure mode; it does not
> mean the assertion inside is strong. Anything ranked **A** should have its test opened
> and read once before the row is trusted. A `⬜` is more reliable than a `✅` here.

---

## 1 · The learner's session

| # | Failure mode | What the learner experiences | Silent? | Coverage | RANK |
|---|---|---|---|---|---|
| L1 | Upload succeeds but the carve fails, session blocked | Can't start; the gate holds them | Loud | ✅ `decompose-gate.test.js`, `decompose-reliability-contract.test.js` | **A** |
| L2 | Carve fails ~1 in 3 on identical input and blames the learner | Told their material is bad when the system broke | Loud but misattributed | ◐ **RE-SCOPED 2026-09-19.** The “1 in 3” was measured on the PROJECT carve in August and had been generalized to both paths. On the PROBE path, three plumbing gaps were found and closed instead — `probe-carve-reliability.test.js`, 9 contracts red→green: a DECLINED carve was never retried (it fell silently to the legacy decomposer after one attempt), the model was never required to use the tool, and a decline left no durable record. Migration 106 `probe_carve_outcomes` now gives a failure rate by reason plus `source_chars`, so the rate is measurable for the first time. **STILL OPEN:** none of this improves the model's draw quality, and the true probe-path flake rate is still unmeasured — a week of real uploads is what closes this row. Split design in `notes/specs/probe_carve_split_design.md` | **A** |
| L3 | Carve retries burn spend without a ceiling | Nothing; cost lands on us | Silent | ✅ `decompose-retry-ceiling.test.js` | **C** |
| L4 | Large source silently truncated | Taught from a fraction of their material, never told | **Silent** | ◐ `source-truncate.test.js`, `decompose-split-*` — untested on a real large source | **A** |
| L5 | Password-protected / blank / image-only PDF | Depends — may look like an empty source | Half-silent | ◐ `extract-text.test.js`, `ocr.test.js` | **B** |
| L6 | `.exe` renamed `.pdf`, or a >10MB file | Refused, with a sentence naming the fix | Loud | ✅ `upload-hardening-l6.test.js` (boundary), `binary-upload-guard.test.js` (the 20% non-text floor) | **A** |
| L7 | Prompt injection via uploaded file text | Agent follows instructions inside the learner's own document | **Silent** | ◐ `upload-hardening-l7-injection.test.js` characterizes what reaches the prompt; NO fix (prompt content = mandatory stop) | **A ⚠** |
| L8 | Session state lost on refresh mid-close | Dropped back into the scan, closing problem gone | Loud | ✅ `session-resume.test.js`, `probe-start-resume-contract.test.js`, `close-response-persist.test.js` | **A** |
| L9 | Context overflow auto-continue loses depth | Long sessions restart their gates | Silent | ✅ `should-auto-continue.test.js`; ruling #11 | **A** |
| L10 | A3 returns an empty turn, conversation dead-stops | Screen just stops | Loud | ✅ `empty-a3-turn.test.js` | **A** |
| L11 | SSE stream dies mid-answer (wifi drop) | Half a message, no recovery cue | Loud | ◐ `sse-heartbeat.test.js` | **A** |
| L12 | Anthropic outage or sustained 429s | Session unusable | Loud | ◐ `generation-failures.test.js` covers recording, not the user path | **A** |
| L13 | Supabase outage | Unknown — may present as a wrong answer rather than an error | Half-silent | ⬜ nothing found | **A** |
| L14 | The close re-poses a problem the learner already saw and got wrong, calling it new | Told "here's a problem you haven't seen", hands back the one they just failed | **Silent** | ✅ `repeat-problem.test.js` — 16 contracts, red→green 2026-09-19, incl. the REAL production session that produced the bug (`tests/fixtures/real-gapfinder-close.json`). Matches on the seed's CODE BLOCK, because the agent paraphrases prose and reproduces code exactly. Residual: a seed with NO code is prose-only and a heavy paraphrase still reads as unseen | **A** |
| L15 | The carve reproduces an exam question from the source verbatim | Handed the assessment item itself; the professor sees their own exam come back out | **Silent** | ✅ `decompose-no-verbatim-copy.test.js` — detector + pipeline wiring, red→green 2026-09-19 (counter-example run). Runs in `runDecomposeCore` before the store; **observes, never blocks** — logs `[verbatim-guard]` and records `diag.verbatim` on the run row. **Probe path added 2026-09-19** — `probe-carve-verbatim-copy.test.js`, red→green; same guard in `runDecomposeJob` before the store, log line only (no `diag` row on this path). **Blocking is still unruled on BOTH paths** — a flagged carve is stored and served | **A** |
| L16 | The rail names the closing problem for the whole scan, so the last step looks reached from turn one | Reads as “nearly done” three questions in; on a resumed session it never updates at all | Loud-ish | ✅ `closing-problem-label.test.js` — 9 contracts, RED 9/9 → green 2026-09-19. `shapeSessionSpine` accepted `onTransfer` and discarded it; it now returns it, and the rail draws the closing-problem row only once the problem is posed. Server is the authority so a RESUMED session reads correctly. Residual: no browser spec asserts the row is actually hidden — the tests pin the flag, not the render | **B** |
| L17 | Score-report rows are titled with the MISCONCEPTION, not the concept | Reads a list of wrong beliefs where they expected a list of areas; the belief is then repeated as the note | Loud-ish | ✅ `score-report-titles.test.js` — RED 2/7 → green 2026-09-19. `arrRows` (probe.html) read `c.label` (the belief) before `c.principle` (the concept); precedence swapped, with `label` kept late in the chain because a kind:’gap’ card writes `principle: null` and has nothing better. 5 tests pin the fallbacks a naive swap would break. The test LIFTS the function out of probe.html source, so a rename fails loudly rather than testing a stale copy | **B** |
| L18 | A project seeded from a probe is built from the learner's NEWEST probe, not the one on screen | A real, correct project about the WRONG TOPIC — nothing errors, nothing logs, and it only shows when they start reading | **Silent** | ✅ `seed-from-wrong-probe.test.js` — optional ownership-checked `sessionId` on `POST /api/projects/seed-from-probe`, red 3/5 → green 5/5 2026-09-19. W3 pins the dangerous direction: a not-owned id refuses rather than falling back to most-recent | **A** |
| L19 | A monitoring tool wraps the Anthropic SDK and changes the stream's shape | Every streaming turn dies before a word appears — 'Something went wrong' | Loud in `generation_failures`, invisible to the gate | ✅ `streaming-turn-dies-under-sentry.test.js` — RED 1/4 → green 2026-09-24. Sentry's default `Anthropic_AI` integration (tracing on) swaps the SDK stream for a for-await-only generator; every reader here calls `toReadableStream()`. `instrument.js` now filters it out. Residual: the gate still runs with Sentry OFF and a mock model, so any OTHER wrapper that changes an SDK object's shape stays invisible to it. The structural fix is HALF built (2026-09-26, branch model-stream-border, stage 1): `lib/model-stream.js` is the one reader of Anthropic's stream, checks `toReadableStream()` on every call and fails with a sentence naming the cause; probe-chat, probe-v2, fluency-drill, curriculum-designer and probe-design-chat read Summit events through it. Contract: `tests/contracts/model-stream-border.test.js` (real recorded fixture). Real-SDK check: `ALLOW_LIVE_TESTS=1 node tests/live_model_stream.js` (passed 2026-09-26). Still open: `/api/chat` reads the raw stream until stage 2 | **A** |
| L20 | The browser signs in to a different Supabase project than the server checks tokens against | Sign-in "works", then every action says "please sign in" — on staging, and on any future second environment | Loud on staging, invisible to the gate (the gate never runs a non-prod project) | ✅ `staging-signin-wrong-project.test.js` — 26 pages carried production's URL + anon key typed in (found 2026-09-29 on the first staging smoke test). Pages now read `window.SUMMIT_SUPABASE` from `GET /supabase-config.js`, built from the server's own `SUPABASE_URL` (`lib/supabase-public-config.js`). A non-prod URL with no `SUPABASE_ANON_KEY` is an error, never a fallback to prod's key. Residual: the gate runs the prod-fallback branch only — the staging branch is proven by unit test and the staging smoke test, not a browser | **A** |
| L21 | The probe rail reads only the legacy `principle_hierarchy` payload, so new-shape carves (`decomposition[]`) show no concepts and quote the house 7–10 range | A learner on a six-concept probe is told most probes cover 7–10 and sees an empty concept list | Silent | ✅ `concept-count-note.test.js` — RED 3/3 → green 2026-09-30 (todo #366). `hierarchyRows` reads both shapes; the spine now returns `total` and the header states the real count when it is under the range. Residual: other readers of `principle_hierarchy` (lib/probe-v2.js) not audited for the new shape; no browser spec on the rendered note | **B** |
| L22 | The Prober is handed the stored payload raw; on new-shape carves (`decomposition[]`) it sees no principles and no seed problems, only `depth_target` | Gap-Finder and Pre-Test invent their own, easier questions and cover only part of the material — every new-shape probe since the #344 cutover | Silent | ✅ `probe-invents-its-own-questions.test.js` — RED 5/5 → green 2026-09-30. `payloadForProber` (lib/probe-legacy-view.js) converts with forProber:true + the confirmed scan order; the chat path's getPayload calls it. Scorer's getPayload stays raw on purpose. Residual: whether the model then USES the seeds well is prompt behavior, proven only by a real session | **A** |
| L23 | The professor report builds topic names from `principle_hierarchy` only | On new-shape carves every student shows 0 of 0 topics and no scores; the stored scores are fine | Silent | ✅ `prof-report-shows-no-scores.test.js` — RED on the old db.js line → green 2026-09-30. `principleLabelsFor` labels a new carve by its nodes (6 of 6, not 6 of 43). Past sessions' scores reappear with no backfill | **A** |
| L24 | A project made from a probe ("create a project from these gaps") carries none of the probe's gaps | Session 1 opens "what are you here to learn?" and the plan is designed blind — hit by a real BYU professor 2026-09-30 | **Silent** | ✅ `seeded-project-forgets-probe-gaps.test.js` — red 2/6 → green 6/6 2026-09-30. Seed now writes the same `Probe diagnostic findings:` memory the course path writes (lib/seed-carry.js), once, and names the project from the material TITLE — never its text (usually another account's exam). Residual: the Intake only gets `diagnostic_present`, which Scott's intake prompt does not read yet | **A** |
| L25 | Re-opening the professor's probe link (`?materialId=`, no `?sessionId`) always shows the fresh start screen | Unfinished: re-types their name to get back in. Finished with a report: Begin hands them a SECOND attempt and their report is unreachable from the link — confirmed on staging 2026-10-05 | **Silent** | ✅ `probe-link-starts-over.test.js` — RED 8/10 → green 10/10 2026-10-05. `db.getOwnProbeSessionForMaterial` now returns newest unfinished, else newest `probe_v2_report` (incomplete still re-mints; rulings #75/#84/#85); `/start` resumes either, and probe.html asks the new read-only `GET /api/probe/v2/my-session` on load and routes into `enterResumedSession`. Residual: no 'start over' escape, so a finished student (or a professor previewing their own probe) can never take a second attempt; signed-out link behaviour unchanged (separate bug) | **A** |
| L26 | A student sees a score NUMBER on their probe report (batch C4 2026-11-18: the PROJECT score card shows its number again, on purpose) | Batch C1 (Taylor 2026-11-17): "I want students to trust the gap list, not the number" — supersedes ruling #116's "82 · Core". The Scorer's student_report prose also states the RAW score ("**Overall Score: 52 / 100**", 7 of 74 stored reports) | Silent | ✅ `student-sees-no-score-number.test.js` — RED 4/6 → green 6/6 2026-11-17. probe.html: no dial, no score line, area cells say Gap/Shaky/Solid, `stripScoreLines` removes the Scorer's score phrases; index.html `renderScoreCard`: no number, dots, "starting from", or reasoning toggle. Prof views + stored scores untouched. Residual: a NEW Scorer phrasing ("you scored 52") slips past `stripScoreLines`; demo/session.html (public demo) and challenge.html (practice interview) still show numbers | **B** |
| L27 | The questioner (Prober / Gap-Finder / Pre-Test) is handed answer-key content — a seed or extension `answer`, a scoring-path `canonical`, a leaf `canonical_text`, or (Gap-Finder only) the rubric | The scan leads them to the answer, and their report credits understanding the questioner supplied | **Silent** | ✅ `probe-engine-turn.test.js` (every mode × both carve shapes, through the real server wiring), `probe-invents-its-own-questions.test.js`, `probe-v2-prober.test.js`. Pinned 2026-10-06 before the probe-engine move (refactor step 2) | **A** |
| L28 | A probe session asks the MATERIAL which pedagogy to run on every turn, so a professor switching a material's mode moves every in-flight student onto the other interviewer and grader | Half their scan is one interview, half another, graded by only one | **Silent** | ✅ `probe-mode-switches-mid-scan.test.js` — RED 5/5 → green 2026-10-26 (CM-03, ruling #141). `sessions.pedagogy` stamped at mint + intake conversion (migration 111). Residual: nothing READS it to pick the mode until CM-04; harmless while only Gap-Finder exists | **B** |
| L29 | The tutor (or the Finish button) can end a scan at or under the scorer's minimum, and the learner is told results are coming before the scorer refuses it | Hears "putting your map together", sees the scoring loader, then "too short"; if the new length check itself fails mid-close, the turn errors with the answer already saved and the scan still open | **Silent** | ⏳ `pilot-flows.spec.js` "a probe the tutor ends too early does not promise a map" — RED → green 2026-11-03; Finish-button twin RED 2026-11-03; `probe-end-check-hiccup.test.js` RED 2026-11-03. Found by the vague-answer persona run | **A** |
| L30 | The professor's pooled challenge view keeps each student's LATEST finished attempt, and since #172 a one-message retake is a finished attempt | A student's full interview is replaced in the class verdict counts and area averages by a one-message poke; nothing errors | **Silent** | ⏳ `short-retake-replaces-full-interview.test.js` RED 1/3 2026-11-09 + `probe-v2-db.test.js` message count RED; ruling #173 (fuller attempt wins, ties to the latest; one-message attempts still count toward the 5-student floor) | **A** |
| L31 | challenge.html sent the interviewer's greeting as the first turn of the history, and /api/chat refuses a history that does not start with the student | Every new coding interview's first message fails ("That message did not go through."), resends fail the same way, only a reload recovers | **Loud** | ✅ `challenge-first-message-fails.spec.js` — RED → green 2026-11-10. Greeting is shown, never pushed into `convo`. Found by the challenge good-student persona run. The test forwards to the real server's history check | **A** |
| L32 | A generated challenge problem's examples were the model's own typing, shown verbatim; the verifier checks the reference on the TESTS, never the examples | The student reads a wrong expected output beside the generator's scratch work ("...wait let me recalculate"); the interviewer and grader read it too | **Silent** | ✅ `challenge-example-shows-wrong-output.test.js` — RED 2/3 → green 2026-11-10. Example outputs are computed by running the verified reference; an explanation whose output disagreed is dropped. Residual: problems generated before the fix keep their typed examples; scratch text inside an explanation whose output happened to match is not caught | **A** |
| L33 | A student with a course join code has nowhere to type it: the dashboard's only box reads every code as a probe id, and an enrolled course never appears on the home screen | Types RRVAY9, lands on probe.html?materialId=RRVAY9 -> "Could not start"; one who joined at signup sees no course anywhere | **Loud** to the student, silent to us | ✅ `tests/browser/dashboard-course-access.spec.js` — RED 5/8 → green 2026-11-11. Bare short codes go to the course join; uuids and links still open the probe; enrolled courses list probe then projects on home. Residual: a short dashless probe slug would be read as a course code | **A** |
| L34 | A course's projects hit the paywall for the students it was built for: the session-start gate knows only bypass / subscription / credits | An unpaid enrolled student presses Start on a course project and is sent to the paywall | **Loud** | ✅ `tests/verify/course-project-paywalled.test.js` — RED 3/4 → green 2026-11-11. A course copy whose student is still enrolled (re-checked every start) gets access_mode 'course', stamped bypass so no decrement fires. Residual: fails closed — a DB read error gives an enrolled student the paywall | **A** |
| L35 | A student's copy of a course project doesn't inherit the template's carve, so every student re-decomposes the professor's material (paid per student, different unit keys, so the shared canonical layer can never link); the copy's page also shows developer text | Starts Trees, waits on "Preparing your material…" while a fresh carve runs; the page says "A2", "Master gameplan", offers Upload and Delete | **Silent** (cost, unlinkable word bank) | ✅ `tests/verify/course-copy-recarves.test.js` RED 1/2 → green 2026-11-11 (the copy takes master_decomposition, links, decomposed source and status 'ready' only when the template's carve is ready); `tests/browser/course-copy-dev-text.spec.js` RED → green. Residual: a copy made while the template is still carving gets its own carve, as before | **A** |
| L36 | The probe page's "Shown earlier" pin copied every answered question that contained code back on screen | In a CS course every question quotes code, so each old question reappears above the new one and the tutor looks like it is repeating itself | **Loud** to the student | ✅ `tests/browser/probe-shown-earlier-repeats.spec.js` RED → green 2026-11-11: the pin keeps only diagrams/images/tables. Residual: a question that refers back to earlier code relies on the history toggle | **B** |
| L37 | The tutor's internal header "[Agent 3 — <date> — Core Loop — <phase> — k/n — <Archetype>]" reached students on every turn (display strip switched off 2026-08-10 for live watching) | Every tutor message opens with a line of internal state | **Loud** | ✅ `tests/verify/tutor-header-shown.test.js` RED → green 2026-11-11 (runs the page's own stripCoreLoopTag; STRIP_CORE_LOOP_TAG back on). Server transcript keeps the raw tag. Also ⟦n/N⟧ progress markers: stripLoopMarker removed only the FIRST, and A3 writes two on a Bridge Forward turn (prod msg 24117) — `tests/verify/tutor-marker-shown.test.js` RED → green (now /g). Residual: a header variant without "Core Loop" inside the brackets is not stripped | **B** |
| L38 | Model-written report text outside the Markdown write-up (principle names, gap list, chips, the misconception card) went through gvEsc, so inline code showed as raw backticks | The learner reads "`ba555`" with the backticks | **Loud** | ✅ `tests/browser/report-inline-code.spec.js` RED → green 2026-11-11: gvCode escapes everything, then renders only `code` spans; HTML inside backticks stays text (pinned). The learner's own quoted words stay plain | **B** |
| L39 | Internal labels reached students: the tutor named units by plan id ("U1 is closed. On to u2", prod 24191 — the Linked Lists plan's ids are bare u1..u4), and the score card said "Ask Agent 3" | The student reads internal codes and agent names | **Loud** | ✅ `tests/verify/tutor-unit-ids-shown.test.js` RED → green 2026-11-12: swapUnitIds swaps THIS session's unit ids for unit names on both render paths (code spans untouched); page copy says "your tutor". Prompt-side rule still pending Taylor's wording |
| L40 | The project grader (A4) never saw the course plan — only the transcript, A3's own closing problem and the answer — so it graded by its own reading of the task ("longest sublist" = most minutes, scores 9d4b136d; CS 111 means most acts, which the plan says) and suggested next work outside the course (doubly-linked lists, scores 4d2437e1) | Wrong closing-problem grade; off-syllabus next-session advice | **Silent** — reads as a confident grade | ✅ `tests/verify/grader-ignores-course-plan.test.js` RED → green 2026-11-12: A4's message carries the plan's scope + each unit's name and opening question (fail-soft). Whether A4 USES it is a model behavior — replay pending |
| L41 | Chat send box ignores Enter and the Send click while console sendMessage() works (Taylor, start of session 2 right after session 1 closed, 2026-11-11; persisted across a reload; #userInput and Send NOT disabled; possibly his automated browser) | Student types and nothing sends | **Loud** to the student, but unreproduced | ⏳ OPEN, not a launch blocker. Ruled out: lockSessionEndedUI (disables both; reload clears it). Next suspects: the visible box is CodeComposer's .cmp-line editor, not #userInput — Enter only fires inside a .cmp-line (public/lib/code-composer.js:186-201), so text placed straight into #userInput by automation would send via console but not via keys; check what the Send click reads. Reproduce by hand before fixing |
| L42 | A course copy skips the intake, so nothing asked the student what they are into and the tutor's world could never use it | Every course student gets the same generic story | **Silent** | ✅ `tests/verify/course-session-skips-interest.test.js` RED → green 2026-11-12: session 1 of a course copy opens with a fixed server-sent interest question (lib/course-interest.js); prompt section THE LEARNER'S INTEREST replayed (agent_fix_attempts #31). ✅ `tests/verify/course-interest-kept.test.js` RED → green 2026-11-12: the answer is stored on the copy (`projects.learner_interest`, migration 118 — '' = skipped, first answer wins, fail-soft write) and session 2+ get a LEARNER'S INTEREST block in the tutor context; never asked again once stored. Migration 118 NOT yet applied to staging/prod |
| L43 | No always-available way to send feedback: the tutoring chat, project page and course page had none; the probe page's link sat only beside the answer box and on the report. Also: on a phone in a project session the chat header ran off the right edge (Settings unreachable) | A student who hits a problem has nowhere to say so | **Loud** | ✅ `tests/browser/feedback-always-reachable.spec.js` RED → green 2026-11-12 at 390×620: a header Feedback button on all four pages opens the feedback box; the chat header wraps on phones and Dashboard/Settings stay in view (counter-example run: button removed → red) |
| L44 | A carve's answer key states an output its own code does not produce (two CS 111 carves shipped 12; staging d565367a, prod 958f3109) | A student who answers correctly is scored as having a gap | **Silent** | ◐ `tests/verify/answer-key-wrong-output.test.js` RED 3/5 → green 2026-11-13 on the first carve's real wrong keys; `answer-key-known-errors.test.js` RED 9/9 → green 2026-11-13 on the 11-11 list (cases 2, 6–11; first-carve cases 1, 3–5 have no surviving code, case 12 is not detectable). Flags self-correcting keys, two-output keys, undefined calls; Link print forms count as equal. `node tools/check-answer-keys.js <material_id> --env prod` runs every seed/extension it can in CPython and flags mismatches. **Manual only**: extensions described in words need a hand-written programs file (`materials/checks/`), else UNCHECKED. Not run after decompose (separate conversation) | **A** |
| L45 | The Scorer tells a student they have a gap the answer key contradicts, or blames a question never asked (prod probe-v2-49dda7be u6; persona runs 2026-11-18). The false claim is written twice: student_report prose AND principle_gaps[i].blurb, which becomes the card note and the matcher's named belief | A student is told they are wrong when they were right; a false misconception card | **Silent** | ◐ `tests/verify/false-gap-in-report.test.js` (batch C5) RED 2/8 2026-11-18 — gap check not built yet; scores never change (Taylor 09:08) ; ◐ `tests/verify/probe-scorer-model.test.js` RED 1/3 → green 2026-11-18 — PROBE_SCORER_MODEL (Opus 5) shipped as the fix: replay removed 4/6 false gaps, kept every real gap; the gap checker (false-gap-in-report.test.js) is PARKED, uncommitted |
| L46 | The probe page rolled the whole multi-part question (code + parts) into history the moment the student sent an answer to part 1; the tutor's short follow-up ("And the other three?") was all that stayed on screen | Students can't answer parts they can no longer see; 11 pilot messages "I can't see the rest" (Nov 18-21), one student quit | **Loud** to the student, invisible to us | ✅ `tests/browser/question-gone-after-partial-answer.spec.js` RED ("part 4 is off screen", phone + 1280x600) → green 2026-11-24: the current problem (code block or 2+ numbered parts) stays in the current turn until a new problem or new area lands. Counter-example run: roll everything on send → red. L36 test changed from "old question off screen" to "old question appears once". Residual: a prose-only problem still rolls; many follow-ups can push it off again | **B** |
| L47 | On WebKit (Safari, every iPhone browser) a new line in the answer box is a nested <div>/<br>, and the shared composer read lines with textContent, which drops them: "1. 13" + new line + "2. CS111" was sent as "1. 132. CS111" (Noah, session 8f7f3ae0 msg 25178, scored 132) | Multi-part answers merged; graded on numbers the student never wrote. Probe AND main tutor chat (same composer) | **Silent** — the saved text looks like the student typed it | ✅ `tests/browser/answer-line-breaks-lost.spec.js` RED on WebKit ("1. 132. CS1113. x") → green 2026-11-24 in WebKit + Chromium: blockText() reads <br> and block children as line breaks. Counter-example run: textContent back → red. Enter/Shift+Enter behavior change (#393 item 2b) is separate | **A** |
| L48 | Enter did three different things: sent on most turns, only added a line on the closing problem (probe + tutor chat), and was silently swallowed in the probe while Summit was replying. Phones have no Shift key, so Enter-sends left no way to type a second line | Half-sent or merged multi-part answers; a key that "does nothing" | **Loud** to the student | ✅ `tests/browser/enter-key-send-and-newline.spec.js` RED 4/5 → green 2026-11-24 (5th, tutor closing problem, proven by counter-example: old close rule back → red "my final answer" not sent). Rule (Taylor 2026-11-24): Enter sends, Shift+Enter adds a line, everywhere; during a reply Enter adds the line + "Wait for the reply" note; hint under both boxes. [ASSUMED] phones: Enter adds a line, Send sends. Accepted risk: a reflex Enter submits a half-written graded closing answer | **B** |
| L49 | Text sent to TypeSafe's Jev could carry a learner's name, email, student id or account id (learners type them; the door copied fields as-is) | Identifying student text leaves Summit for a vendor whose retention terms are unconfirmed (ruling #153) | **Silent** — nothing on screen changes | ✅ `tests/unit/jev-deidentify.test.js` RED 5/6 on a pass-through stub → green 2026-11-24: lib/jev.js de-identifies every field it sends (emails, UUIDs, 9-digit ids, known names, "my name is X"); answers ("13", "12:30", regexes, code) pinned as untouched. Counter-example run: door sends fields as-is → red. Residual: a classmate's name, an unknown name with no "my name is", phone numbers, addresses | **A** |
| L50 | The coding review reads a student's code recording wrong: a replay that drifts from what they typed, the computer username in the recorder's file path leaking into anything stored or shown, or a broken / wrong recording reviewed as if it were fine | The review cites code the student never wrote, or exposes their username | **Silent** — a slightly-wrong snapshot looks like a real one | ✅ `tests/unit/code-recording.test.js` RED 10/10 on a stub → green 2026-11-27: lib/code-recording.js rebuilds Taylor's real 13-min sample (696 edits) character for character, keeps only the file name, refuses not-gzip / unreadable line / no edits / mismatched edit / two files with one name. Counter-example run: stripping \r from the rebuild → red. 2026-11-27 (later): the professor's starter file seeds the replay (a recording that began inside starter code is refused, with a message naming it, when no starter is given); upload route stores only for the session owner on a codereview session (`tests/unit/coding-review-route.test.js`, counter-example: drop the owner check → red); the page shows code as text only (`tests/browser/code-upload.spec.js`, counter-example: innerHTML → red). Residual: PyCharm recordings, other recorder versions, and whether the recorder logs starter text itself — all unseen | **A** |
| L51 | The coding review shows a code "snapshot" for a moment the recording does not have (the AI made it up, or wrote a malformed [moment m:ss]), or shows its own wording as if it were the student's code | The student is told they wrote something they never wrote; the review stops being checkable | **Silent** — a made-up moment looks exactly like a real one | ✅ `tests/unit/coding-review-moments.test.js` RED 4/4 on a stub → green 2026-11-27: lib/coding-review/moments.js inserts the real code at each [moment m:ss], returns facts and the AI's "why" as different kinds of part, and rejects any moment past the recording's end or malformed. Counter-example run: clamp a late moment instead of rejecting → red. Residual: a real moment cited for the wrong reason (needs a claim check, like #394's follow-up) | **A** |
| L52 | The coding-review design talk's questions give the answer away or refer to things the student never said or was shown (the questioner holds the carve's labels and step prompts, which state the answers) | The talk measures whether the student can echo the interviewer, not whether they can plan; credit is awarded for terms the interviewer supplied | **Silent** — a leaked term reads as a natural follow-up | 🔴 `tests/verify/question-gives-answer-away.test.js` RED 6/6 on current code (2026-12-01, staging walk, session probe-v2-b3b8a245). Fix not built yet — waiting on Taylor's ruling. Scoring only partly catches it: it marked the "dict" keying as supplied and lowered the score, but nothing flags the interviewer's error | **A** |
| L53 | Project tutor chat: the answer box grows upward as the student types and the message list shrinks without moving, so the last parts of a multi-part question slide under the box (reproduced 2026-12-04 at 390x700 and 1280x620: five lines cover parts 3-4). Same complaint as L46, on the page students now land on | Students answer parts they can no longer see; pilot: "I can't see 2, 3 and 4" | **Loud** to the student, invisible to us | ✅ `tests/browser/question-covered-while-typing.spec.js` RED ("part 4 is covered by the answer box", phone + short laptop) → green 2026-12-04: the chat follows its bottom when it shrinks, only if the student was already at the bottom (third test pins "no jump while re-reading") |  |
| L54 | A project session opened without its world script (projects.next_episode): missing because Mode 2 never ran or failed, or left over from the previous session. On 2026-12-04 no live or staging project had ever had one (Mode 2 prompt unpublished) | Agent 3 teaches without the authored world, or on the previous session's world, with only a log line | **Silent** | ✅ `tests/verify/session-opens-without-world-script.test.js` RED 5/6 (sessions opened) → green 2026-12-04: lib/episode-gate.js blocks the opening turn, writes the script (one write per project), page retries; "could not prepare" when the writer cannot run or fails 3 times. Scott #308 q1; Taylor "build it live" 2026-12-04 — every project session refuses until the Mode 2 prompt is published |  |
| L55 | A new project lesson could start while an earlier one was still open (only the project page's button steered back to it) | The same lesson runs twice with no close behind it; the arc's score, memory and next world script never happen | **Silent** | ✅ `tests/verify/new-session-while-one-unfinished.test.js` RED (second session created) → green 2026-12-04: /api/chat refuses with session_unfinished and the page reopens the open lesson. Scott #308 q2 |  |
| L56 | A project turn's draft is rejected by the Jev check and the learner sees the draft, "Wait, let me try that again." and a canned template in one message (Scott #401, 2026-12-07; 9 of 9 drafts rejected) | Learner replies "what?" or "im confused"; the template can quote words they never wrote | Loud to the learner, invisible to the gate (the test mock skipped Jev) | ✅ `tests/verify/project-turn-draft-wait-template.test.js` plus `project-turn-blank-reply.test.js` and `project-turn-coach-closes-session.test.js`, which drive the real chat route with a scripted tutor and Jev (`helpers/project-chat-harness.js`). Switch: `PROJECT_COACH_GATE=0` (Taylor 2026-12-08). Residual: the scripts are the fakes; the real tutor and Jev are only checked by the staging smoke | **A** |
---

## 2 · Scoring — the expensive half

| # | Failure mode | What the learner experiences | Silent? | Coverage | RANK |
|---|---|---|---|---|---|
| S1 | Session finishes, tab closes, never gets scored | Finished and got nothing back | **Silent** | ✅ **closed 2026-09-15** — sweep in `server.js` (boot + 5-min timer, production only) re-fires scoring for sessions quiet 15 min, independent of the learner. Oracle T-4 `held`, `probe-stranded-scoring-sweep.test.js` | **A** |
| S2 | Close detector arms too early | Session ends mid-lesson | Loud | ✅ `close-detector.test.js`, `close-net-gate.test.js`; rulings #8–11 | **A** |
| S3 | Close detector never arms on a variant with no progress marker | Session never closes itself | Silent | ✅ `close-net-gate.test.js`; ruling #10 | **B** |
| S4 | Failed turns inflate the exchange count, scoring a thin session | Gets a score built on two real answers | **Silent** | ✅ `probe-v2-db.test.js`, `probe-v2-failed-turn.test.js`; ruling #15 | **B** |
| S5 | Score exceeds its cap or goes negative | An impossible number in the report | Loud-ish | ✅ `score-clamp.test.js`, `computed-score.test.js` | **A** |
| S6 | Scorer degrades silently instead of failing | A quietly worse score, no signal | **Silent** | ◐ query `score->'_degraded'`; no assertion found | **A** |
| S7 | Concurrent scoring stampede double-charges or double-writes | Duplicate or conflicting results | Silent | ✅ `probe-scoring-stampede.test.js` | **A** |
| S8 | Rubric version drifts from the prompt that produced it | Scores incomparable across time | **Silent** | ✅ `rubric-version-contract.test.js` | **B** |
| S9 | Gap-Finder burns the whole scan budget on ground the learner owns | Long session, little value | Silent | ⬜ no stopping-rule-for-success test | **A** |
| S10 | The Prober moves past a wrong answer without a follow-up, and the Scorer then credits it | The report says they understood something they got wrong — seen on a real CS111 pilot student 2026-10-01 (summed list printed as the indexed values; report credited it) | **Silent** | ⬜ no assertion; feedback registry 10-01. Prober is Scott's prompt; Scorer is a placeholder | **A** |

---

## 3 · What the professor sees

| # | Failure mode | What the professor experiences | Silent? | Coverage | RANK |
|---|---|---|---|---|---|
| P1 | Their own preview counts as a student session | "I see one started — that was me" | Loud | ✅ `probe-completion-strip.test.js`; ruling #14 | **A** |
| ~~P2~~ | ~~One student's repeat attempts weight the class mean N×~~ | — | **Silent** | ✅ **DONE** — `_latestPerStudent` (`cd8696e`) + 6 dedupe tests in `probe-v2-prof-report.test.js`; ruling #14 applied | **A** |
| P3 | A concept scored on 2 of 30 tops the gap map | Chases a problem the class doesn't have | **Silent** | ✅ `class-gap-map-ordering.spec.js`; ruling #14 | **B** |
| P4 | Principles render as `P1..P9` with no names | Unreadable report | Loud | ✅ `probe-report-rows.test.js`, `report-outcomes.spec.js` | **A** |
| P5 | Misconception payload widens past label-only | Privacy boundary crossed | **Silent** | ✅ `class-misconceptions.spec.js`, `misconception-cards.test.js` — gate is min-2-students | **A** |
| P6 | Report page unscrollable on a laptop | Can't read past the fold | Loud | ✅ `scroll-reachability.spec.js`, `report-fallback-layout.spec.js` | **A** |
| P7 | Learner not told what reaches the professor | Consent breach by omission | **Silent** | ✅ **CORRECTED — this IS built.** Auto-report shipped 2026-09-01; notice pinned character-for-character by `probe-disclosure-notice.test.js` + `probe-disclosure.spec.js` | **A** |
| P8 | Per-student click-through in the gap map widens past that student’s own scores | A professor promised scores reads a grader-facing paragraph about a named learner | **Silent** | ✅ `gap-map-student-scope.test.js` — RED 5/12 → green 2026-09-19, against the NARROWED contract Taylor ruled the same day (“just the student scores… maybe a small tag about misconception”). The prof-facing prose no longer crosses, each concept row carries the matcher’s short tag and nothing else off the card, and coverage ships as `{scanned, total}` rather than a sentence glued to the deleted prose. `_withCoverage` had no other caller and is gone. A NARROWING, so no new consent question; the anonymous pooled block’s cohort gate is separate and pinned untouched. Residual: no browser spec on the rendered panel | **A** |
| P9 | The professor's "Preview as student" / "Take it as a student" is pinned to their first finished preview | Every later preview opens that old report, under the disclosure it was locked to, even after the report mode changes — found by review 2026-10-05 | Loud-ish | ✅ `prof-preview-stuck-on-old-report.test.js` — RED 2/4 → green 4/4 2026-10-05. `getOwnProbeSessionForMaterial` returns null for the material OWNER when their newest row is a report (ruling #87); an owner preview in progress still resumes. Owner read failing throws → Begin refuses (no mint) | **B** |
| P10 | The class concept chart shows from the first completer, while the misconceptions list waits for five | In a class of two or three, the class picture points at particular students (ruling #81: both wait for 5) | **Silent** | ✅ `class-chart-shows-before-five.test.js` — RED 3/5 → green 2026-10-06. Gate is server-side in shapeProfReport, same constant/count/withheld shape as the misconceptions gate | **A** |

---

## 4 · Money

| # | Failure mode | What happens | Silent? | Coverage | RANK |
|---|---|---|---|---|---|
| M1 | Unpaid user gets a full session | Revenue loss, no error anywhere | **Silent** | ✅ `paywall-gate.test.js`, `db-paywall.test.js`, `paywall.spec.js` | **A** |
| M2 | Curriculum Designer runs before the paywall gate | ~$0.20/design spend on credit-less users | **Silent** | ✅ pinned, accepted — `design-credit-leak.test.js`; ruling #23 | **W** |
| M3 | Stripe webhook double-credits or drops a purchase | Wrong balance | **Silent** | ✅ `stripe-webhook.test.js`, `subscription-period.test.js` | **A** |
| M4 | Refund path contradicts the Terms | Chargeback exposure | Loud eventually | ✅ `stripe-refund-contract.test.js`; ruling #18 | **A** |
| M5 | A subscriber's spend exceeds their cap and nobody finds out | Margin inverts silently; nothing self-limits under a subscription | **Silent** | ✅ **CLOSED 2026-09-08.** Cap is **$10/period** (ruled 2026-09-01, shipped `3f6e338`); `59d7095`/migration 100 made it count session-less spend; `spend-cap-attribution-contract.test.js` now pins the LEFT JOIN and both attribution paths. Re-measured: $0.5188 attributed vs $0.0201 not. See the M5 section below | **A ✅** |
| M6 | OCR spend unbounded on a scanned upload | Cost spike | Silent | ✅ `ocr-spend.test.js` | **A** |
| M7 | A free account is shown the paid menu (Fluency, Projects, FAQ) | Clicks into a paid surface and bounces off a 402; nothing leaks, but the menu promised it | Loud to the learner | ✅ `menu-gating.test.js` — decision + `/api/me/menu` + all three menu pages wired (dashboard, faq, professor), red→green 2026-09-19. Includes a structural test that a page cannot silently forget the gate. Residual: proves wiring, not rendering — no browser spec yet | **A** |
| M8 | A paying subscriber is shown the $7.99 Subscribe card on a standalone probe report, and a probe's gaps have no path into a project | Asked to buy what they already pay for, on the screen meant to be the payoff; and the gap map is a dead end for everyone | Loud to the learner, silent as lost value | ✅ `subscribed-still-sold.test.js` — `chooseReportCta` now branches on access, red 2/5 → green 5/5 2026-09-19. Root cause was one missing branch: the CTA asked whether the probe belonged to a project, never whether the viewer had access. `POST /api/projects/seed-from-probe` had existed with ZERO callers, so no paying learner had ever received a seeded project either. Residual: the endpoint itself is still soft-gated (no entitlement check) — surfaced to Taylor | **A** |
| M9 | `seed-from-probe` has no entitlement check, so any signed-in account can mint projects with a free session-1 stub | Nothing visible; the paywall holds only for people who do not open the network tab | **Silent** | ✅ `free-account-mints-projects.test.js` — gated on `subscriptionAccess.resolveAccess`, red 1/5 → green 5/5 2026-09-19 (Taylor ruled the gate the same day). Gated on `mode`, not `allowed`: a subscriber at the spend cap is still a paying account (G4). The post-checkout soft gate survives — G2 pins a 0-credit subscriber passing. Pre-existing since the Seeded Session work; the probe-report button gave it its first caller | **A** |
| M10 | A school running Summit on its OWN AI key gets usage rows identical to Summit-paid usage (ruling #117) | Anything billing or capping on token_usage charges for spend that landed on the school's account | **Silent** | ✅ `tests/verify/school-key-usage-billed-as-summit.test.js` — RED 3/3 → green 3/3 2026-10-06. Rows flagged `school_own_key` (migration 109, WRITTEN NOT APPLIED). Residual: billing itself not built; school-key rows EXCLUDED from the learner spend cap by migration 110 (ruling #122), WRITTEN NOT APPLIED Cost dashboard (`aggregate`) and `scripts/cost_per_student.js` leave school-key rows out of Summit spend and never price them — pinned with the cap SQL by `tests/contracts/school-key-not-summit-spend.test.js`. The classifier + card judge stay OFF the cap (routing identity only, ownerless rows): `classifier-judge-newly-on-spend-cap.test.js`, RED 2/2 → green | **A** |

---

## 5 · Auth, session, and access

| # | Failure mode | What the user experiences | Silent? | Coverage | RANK |
|---|---|---|---|---|---|
| A1 | Corrupted stored session traps the user in a login loop | Cannot get in, cannot recover | Loud, unrecoverable | ✅ `auth-middleware.test.js`, `signin-landing-contract.test.js`, `account-success-auth.spec.js` | **A** |
| A2 | One learner reads another's session or project | Privacy breach | **Silent** | ✅ `chat-ownership.test.js`, `chat-project-ownership.test.js` | **A** |
| A3 | Admin endpoint reachable without the password check | Full data exposure | **Silent** | ◐ `prompt-draft-auth.test.js`; no sweep asserting every `/api/admin/*` is gated | **A** |
| A4 | Terms re-acceptance gate bypassed after a legal edit | Unaccepted terms in force | Silent | ✅ `legal-reacceptance.test.js`, `terms-acceptance-write-contract.test.js` | **A** |
| A5 | Terms gate OVER-fires — a user already current is walled at /legal/accept.html | Cannot get in; reads as a login loop. The converse of A4, fails in the opposite direction | Loud, unrecoverable | ✅ `legal-gate-already-agreed.test.js` — characterization, GREEN 2026-09-19; the 2026-09-18 re-ask was the intended MINIMUM bump (`7bd5f8d`) | **A** |
| A6 | The money-path rate limit is per IP, and a classroom on campus wifi shares one IP | Thirty students taking the probe together share 30 requests a minute; the class stalls on "Too many requests" — found by the pilot suite 2026-10-05 | Loud | ✅ `classroom-shares-one-rate-limit.test.js` — RED 0/2 → green 2/2 2026-10-05. `apiLimiter` keys by `req.user_id` (verified JWT), IP via `ipKeyGenerator` only when signed out; still 30/min (ruling #91). Residual: signed-out traffic from one campus IP still shares one budget | **A** |
| A8 | An instructor's role never reaches the server at signup (fire-and-forget write), so sign-in routes them to the student home | A professor sees only probes to join, nothing to create; the only way out was a confusing Settings toggle, now removed (ruling #123) | **Silent** | ✅ `tests/browser/instructor-lands-as-student.spec.js` — RED 4/7 → green 2026-10-06; pilot flows in `tests/pilot/code/pilot-flows.spec.js` | **A** |
| A7 | accept.html's `?next=` return path is an open redirect | A crafted probe link sends a student off-site right after they accept the terms — `/<TAB>/evil.example` passed the old string check and browsers strip the tab | **Silent** | ✅ `accept-next-open-redirect.spec.js` — RED 4/9 → green 9/9 2026-10-05. `safeNext` parses with `new URL(n, origin)` and keeps only same-origin pathname+search+hash (ruling #97); tab, newline, CR, backslash, `//host`, absolute and `javascript:` all fall back to the normal landing | **A** |
| A8 | A signed-out visitor on a probe link gets the probe's start screen, with no Log in / Sign up and no way back to the link | Finds out they need an account only when Begin fails; a first-timer never sees the signup (consent) form | Loud-ish | ✅ `signed-out-probe-link-opens-start.test.js` (absent / throwing / errored session → the account card, purged first) + `signin-next-off-origin.test.js` (signin/signup honour a same-origin ?next= only, via the one shared `/safe-next.js`) — RED → green 2026-10-06, ruling #124 | **A** |

---

## 6 · Privacy and consent

| # | Failure mode | What happens | Silent? | Coverage | RANK |
|---|---|---|---|---|---|
| C1 | Non-consenting learner's data reaches the research view | Consent boundary crossed, unrecoverable | **Silent** | ✅ **CLOSED 2026-09-08.** `consent-boundary-contract.test.js` — 10 contracts: the `setConsent` write path (6) and all three `consenting_*` views filtering on `consent_research`, joined live not snapshotted (4). Counter-examples proven for both halves. Residual: nothing proves the DEPLOYED db matches the migrations | **A ✅** |
| C2 | Account deletion misses a table | Data survives a deletion request | **Silent** | ✅ `account-deletion-db.test.js`; ruling #16 — 26 tables from a name-keyed list | **A** |
| C3 | A newly added table isn't added to the deletion list | Same as C2, arrives later | **Silent** | ⬜ no drift check on the table list | **A** |
| C5 | A surface writes a consent flag from a local default instead of the account column | Their consent answer is not what gets recorded | **Silent** | ✅ `fluency-drill.test.js` — four behavioral tests, fails closed on a read error; ruling #39. **Settings (2026-10-05, ruling #95):** the privacy toggles wrote localStorage only and said "Saved"; now they POST /api/me/consent, say Saved only on success, revert + error on failure, and load the account's values on open — `settings-consent-only-in-browser.spec.js`, RED 3/3 → green 3/3 | **A** |
| C4 | Learner's verbatim quote crosses into a professor view | Consent breach | **Silent** | ✅ `class-misconceptions.spec.js`; ruling #14 | **A** |
| C6 | Signup finishes even when the terms-acceptance or consent write fails | An account exists with no terms_acceptances row and no consent record; the student never knows — found by the pilot suite 2026-10-05 | **Silent** | ✅ `signup-finishes-without-consent.spec.js` (browser) — RED 3/4 → green 4/4 2026-10-05. signup.html now checks `res.ok`, retries twice (0.4s, 1.2s), and on failure stays on the page with an error; the retry click redoes only the unsaved write (ruling #92). Residual: the confirm-email path still defers the terms write to signin.html (`summit_pending_terms`), unchanged | **A** |
| C7 | A probe starts for a student with no terms acceptance or no consent on record | Their name and gaps go to a professor under agreements they never recorded — 47 of 67 live accounts had no terms row on 2026-10-05 | **Silent** | ✅ `probe-starts-without-consent.test.js` (server, RED 3/5 → green 5/5) + `probe-starts-without-consent.spec.js` (page, RED 3/4 → green 4/4) 2026-10-05. `/api/probe/v2/start` refuses a FRESH probe with 403 `agreements_required` + `missing` (ruling #94); missing terms → `/legal/accept.html?next=` back to the link. Residuals: [ASSUMED] resuming an existing probe is not blocked; consent-only missing now goes to accept.html too, which records signup's consent when `consent_seen_at` is null (ruling #96, `accept-records-missing-consent.spec.js`, RED 4/5 → green 5/5); the probe-first door now runs the same check (ruling #103, `course-probe-starts-without-consent.test.js`, RED 3/5 → green 6/6 incl. the index.html redirect pin); the legacy end_intake fork is checked on that session's FIRST turn, before anything is created or charged (ruling #104, `intake-probe-starts-without-consent.test.js`, RED 3/8 → green 8/8; plain tutoring sessions not gated), and at the hand-off itself a missing record now SKIPS the conversion and the session stays tutoring (ruling #106, `intake-handoff-skips-probe-without-consent.test.js`); both doors share one predicate (ruling #108, `tests/contracts/intake-probe-fork-predicate.test.js`) | **A** |
| C8 | A school's own AI API key reaches a log line, an error the browser sees, or a token_usage row (ruling #117) | Key exposure; logs go to Sentry | **Silent** | ✅ `tests/verify/school-api-key-leaks.test.js` — RED 2/2 → green 2/2 2026-10-06. Keys live in the host's env (the setting names the variable); a literal key in the setting is refused. Residual: a self-serve key-entry screen would need encryption/vault — open fork | **A** |

---

## 7 · The pipeline behind it

| # | Failure mode | What happens | Silent? | Coverage | RANK |
|---|---|---|---|---|---|
| X1 | Agent-check drift loses transcripts | Session history gone | **Silent** | ⬜ boot-time drift check still awaiting a ruling — has recurred 3× | **A** |
| X2 | A prompt edit ships without replay evidence | Behavior changes, nobody knows which way | **Silent** | ◐ replay harness exists; nothing enforces its use | **A** |
| X3 | A dark flag gets flipped before its dependencies | Breaks every carve | Loud | ✅ `feature-flags.test.js`; two Element flags deliberately off | **A** |
| X4 | A shared surface changes and a consumer isn't grepped | Silent regression in an untested consumer | **Silent** | ⬜ structural — blast-radius pass covers known consumers only | **A** |
| X5 | New Supabase table missing its GRANT | 42501 on first real use | Loud | ⬜ no migration lint | **A** |
| X6 | An unpublished dev-draft prompt runs for a real learner (the 2026-08-03 probe-pipeline bug) | Untested pedagogy reaches students, no signal | **Silent** | ✅ `prompt-draft-gating.test.js`, `prompt-registry-border.test.js` | **A** |
| X7 | A school that chose its own AI vendor is served by Summit's AI — the setting is ignored, or the school's vendor fails and the call is retried on Summit's account (ruling #117) | Student data goes to a vendor the school did not choose | **Silent** | ✅ `tests/verify/school-ai-falls-back-to-summit.test.js` — RED 4/5 → green 5/5 2026-10-06 (test 1 is the production-unchanged guard, green both sides); test 6 (status-less mid-stream failure, from intent-check) RED → green the same day. Test 7 (lookup error with the switch on fails closed, ruling #122) RED → green 2026-10-06 Learner paths (A4 scoring, summaries, fluency drill + judge, curriculum designer, legacy probe chat, Gap-Finder classifier) now pass the learner's identity — `school-learner-paths-on-summit-ai.test.js`, RED 9/9 → green 9/9 2026-10-06 (ruling #122). /api/chat routed in its own commit | **A** |

---

## Ranked 2026-09-04 — what the A's actually cost

Taylor ranked **34 of 42 rows A**. That is not over-ranking: most A rows are already `✅`,
so ranking them A costs nothing and correctly says *"this must stay true."* **A only
becomes work where the row is `◐` or `⬜`.** That subset is the real list:

| Row | Gap | Shape of the work |
|---|---|---|
| L2 | Carve flakiness itself untested | Plumbing closed 2026-09-19 (retry / forced tool / migration 106). What remains is MEASUREMENT: read `probe_carve_outcomes` after a week of real uploads, then decide if the two-phase split is worth building |
| L4 | Split/truncation untested on a real large source | One real run (Isaiah 36–66 smoke test) |
| L7 ⚠ | ~~No prompt-injection test~~ — characterized 2026-09-09; the forged-delimiter finding is unfixed | Drive-tier prompt edit, four-step |
| L11 | SSE death mid-answer | Failure-mode dry-run |
| L12 | Anthropic outage — user path untested | Failure-mode dry-run |
| L13 | Supabase outage — nothing found | Failure-mode dry-run |
| S1 | Closed tab stays unscored | Design decision, then code |
| S6 | Scorer degrades silently, no assertion | Assert on `score->'_degraded'` — **still open.** NOT the same as oracle S-6 (score meaningfulness), which IS now pinned by `score-meaningfulness.test.js`. Two different things with confusingly similar names |
| S9 | No stopping rule for success | Prompt work — Drive tier |
| ~~P2~~ | ~~`shapeProfReport` dedupe still open~~ | ✅ **DONE** — shipped in `cd8696e`, ruling #14 applied |
| ~~M5~~ | ~~Nothing joins spend to subscription price~~ | ✅ **DONE** — migration 100 + `spend-cap-attribution-contract.test.js` |
| A3 | No sweep asserting every `/api/admin/*` is gated | One contract test over the route table |
| ~~C1~~ | ~~`consent_research` read in 3 modules, asserted in none~~ | ✅ **DONE** — `consent-boundary-contract.test.js`, 10 contracts |
| C3 | Deletion table list has no drift check | Schema-diff test |
| X1 | Agent-check drift — recurred 3× | Awaiting a ruling, not code |
| X2 | Nothing enforces replay evidence on a prompt edit | Process or a gate hook |
| X4 | Implicit consumers never grepped | Structural — cannot be fully closed |
| X5 | No GRANT lint on new tables | Migration lint |

**Nineteen rows.** That is the pilot-readiness list, and it is a list rather than a feeling.

**L6 CLOSED 2026-09-09.** Characterized, then fixed: a binary renamed `.txt` is now refused by a
20%-non-text-character floor in `unusableSourceReason`. Taylor ruled the threshold. Known limit,
asserted rather than assumed: a binary under 32 characters still passes, which is the price of
keeping legitimately tiny `.txt` files working.

⚠ **L7 was not in Taylor's ranking.** It was `⬜`, and it is on the upload path —
the only place an outsider's bytes enter Summit — and everything around them was ranked A.
Marked `A ⚠` on the assumption it was an oversight; say so if it wasn't. L6 is now `A`/✅; L7 stays
`A ⚠` and `◐` — its fix is a prompt edit, which is a mandatory stop.

### Two corrections to the register as first built

**P7 was wrong — the auto-report disclosure IS built.** Taylor was right to push back. It
shipped 2026-09-01: `probe.html:1523` carries the notice before the name field,
`probe-v2.js:2513` documents the surviving rule, `setStudentShareLevel` and the
`share-level` endpoint are deleted, and the notice text is pinned character-for-character
by `probe-disclosure-notice.test.js`. The row now reads `✅`. The error came from a stale
memory note, not from the repo.

**M5 changed shape under the subscription model.** The row was written about a $10 credit
pack, which is self-limiting — a pack caps its own exposure. Migration 099 added
`subscription | credits | bypass`, and `subscription-access.test.js`,
`subscription-gate.test.js` and `subscription-period.test.js` cover **access**: who may
start a session. None of them cover **spend**: what a heavy subscriber costs across a
month. `token-usage*.test.js` records the spend but never joins it to the price.
**Taylor's "we're fine with this" was a ruling on the pack version and does not carry
over** — under a subscription the exposure is unbounded rather than capped.

---

## M5 — mostly BUILT, and carrying a live defect (corrected 2026-09-04)

**The row as first written was wrong.** Commit `3f6e338` (2026-09-03) shipped
`billing: $7.99/mo subscription with a soft spend cap, replacing credit packs`, from
Taylor's rulings of 2026-09-01. Migration 099 added `token_usage.cost_usd` computed **at
write time** by `token-usage.js`, a `subscriptions` mirror table, `sessions.access_mode`,
and `subscription_period_spend()` — the exact join-and-aggregate the cap reads. Claude's
"not measurable today" finding came from grepping `cost_usd` when the code says `costUsd`.

**What is already true:** cap is **$10 of model spend per billing period** against a
**$7.99/mo** price — a deliberate ~$2 subsidy at the ceiling, sized from measured data
(a project session costs ~$1.04 median, p90 $2.31, max $3.85; break-even near 7 sessions).
Soft block, not a cut-off: finish the session you are in, then wait for reset.

### The live defect

**218 of the 228 `token_usage` rows written since that deploy still have `cost_usd = NULL`.**

| Model | Endpoint | Rows | Priced |
|---|---|---|---|
| claude-haiku-4-5 | decompose_source | 100 | **0** |
| claude-sonnet-4-6 | chat | 42 | **0** |
| claude-haiku-4-5-20251001 | close-detect | 39 | **0** |
| claude-sonnet-4-6 | architect | 17 | 9 |
| claude-haiku-4-5 | decompose-runner | 10 | **0** |
| claude-haiku-4-5 | synthesis | 10 | **0** |
| claude-opus-5 | decompose-runner | 2 | 1 |

Per migration 099's own AUDIT, NULL must never be coerced to zero when summing spend — so
the cap is reading a ledger that is empty for 96% of the calls it is meant to meter. A
subscriber could run well past $10 and the gate would not see it.

**Not a pricing-lookup failure.** `calcCost` falls back by longest prefix then
`_fallback_model`, and both `claude-haiku-4-5` and `claude-sonnet-4-6` are in
`model-prices.json`. The same model+endpoint pair (`sonnet` / `architect`) is priced on 9
rows and NULL on 8, and priced rows only begin 2026-09-04 13:49 while unpriced ones
continue past 14:57 — which reads like **two processes on different builds** (web service
vs. background worker), not a code branch. Needs a real diagnosis, not a guess.

### The threshold conflict

Taylor said **$20/month** on 2026-09-04. The shipped cap is **$10**, and it is a cap
rather than an alert. The $20 was given without the existing cap in view, so it is
probably a fresh guess rather than a revision. Recorded as ruling #27 with the conflict
flagged; **not acted on**.

### What is genuinely still open

- **Per-user attribution beyond the session join.** $53.21 of $68.66 lifetime real spend
  carries `session_id = NULL` — the carve, OCR, tagging and synthesis endpoints. The cap
  reads through `subscription_period_spend()`, so anything anonymous is invisible to it.
- **All of it is dogfooding.** Taylor and Scott are the only users to date. The numbers
  bound the plumbing; they are evidence about nothing regarding real subscribers.

---

## RE-AUDIT 2026-09-08 — the 19 gaps, four days on

Checked against the working tree at `781b5d6`, same method as the original (filename
match plus targeted greps), plus the five oracle properties in
[specs/oracles_v1.md](specs/oracles_v1.md).

**Two of the nineteen closed, one half-closed. Fifteen open, one of them structural.**

### Closed

| Row | What closed it |
|---|---|
| **M5** Spend cap sees only part of the spend | Migration 100 (`59d7095`) LEFT JOINs and counts a row naming the user directly; `spend-cap-attribution-contract.test.js` (09-08) pins the SQL. Re-measured: $0.5188 attributed, $0.0201 not. |
| **C1** Consent read in 3 modules, asserted in none | `consent-boundary-contract.test.js` pins the JS write path (counter-example proven), and all three `consenting_*` views are now asserted to carry `consent_research IS TRUE`. Both halves. |

### Half-closed — S6, corrected 2026-09-08 after a peer session pushed back

The register row asked for an assertion on `score->'_degraded'` and said none existed.
**One does**, and predates the register: `score-clamp.test.js` D1 asserts a clamped
score persists the marker naming the field, D1b asserts a clean score carries no marker
at all. The original `◐` came from a filename grep that could not see inside
`score-clamp`.

**But the row is about degrading *silently*, and that half is still open.** `_degraded`
is written at `server.js:6800` and read by **nothing** — no query, no alert, no
professor-facing or operator-facing surface. Grepped 2026-09-08: the only non-test
matches in the repo are the four comment lines around the write itself. So a degraded
score is now *recorded* and *pinned*, and still nobody would find out. The remaining
work is a read, not a test.

⚠ **Two different things share a name.** Register row **S6** (the scorer degrades
without signalling) is NOT oracle **S-6** (two sessions of different quality must not
score the same). S-6 is pinned by `score-meaningfulness.test.js`; S6 is the row above.
Flagged by the session that built the register, after this re-audit conflated them.

### Still open

| Row | Status today | Shape |
|---|---|---|
| **L2** Carve flakiness | Reduced, not closed. `decompose-reliability-contract.test.js` pins the *bucketing* so a transient failure retries instead of blaming the learner. The flakiness itself (oracle **D-5**) is still `violated`. | Characterization |
| **L4** Large source | No Isaiah 36–66 smoke run in `qa-reports/`. | One real run |
| **L6** Upload hardening | The 10MB limit exists (`server.js:735`); nothing tests it, and type is decided by **filename extension** (`server.js:10756`). | → worktree `upload-hardening` |
| **L7** Prompt injection | Nothing. | → worktree `upload-hardening` (characterize only) |
| **L11** SSE death mid-answer | Unchanged. | Dry-run |
| **L12** Anthropic outage user path | Unchanged. | Dry-run |
| **L13** Supabase outage | Unchanged. | Dry-run |
| ~~**S1**~~ Closed tab stays unscored | **Closed 2026-09-15.** Unawaited sweep in `server.js` — boot + every 5 min, production only — re-fires scoring for sessions quiet 15 min (Taylor's ruling), reusing the `/result` recovery path and its `MAX_RECOVERY_ATTEMPTS` ceiling. A session whose Scorer already failed (null lease stamp) is swept on sight instead, matching the `/result` poll. 15 tests in `probe-stranded-scoring-sweep.test.js`; six counter-examples run. Oracle **T-4** now `held`. | ✅ Closed |
| **S6** Scorer degrades silently | Half-closed. The marker is written and pinned; **nothing reads it**. | A read — query, alert, or operator surface |
| **S9** No stopping rule for success | Unchanged. | Prompt work — Drive |
| ~~**P2**~~ `shapeProfReport` dedupe | **Row was stale.** Shipped in `cd8696e`: `_latestPerStudent` collapses a student's attempts before the roster, the mean denominator, and the misconception cohort gate. 6 dedupe tests; counter-example run 2026-09-09 (bypass the collapse → 6 fail). | ✅ Closed |
| **A3** Admin route sweep | Nothing enumerates the route table. | → worktree `register-gap-tests` |
| **C3** Deletion-list drift | Nothing. | → worktree `register-gap-tests` |
| **X1** Agent-check drift | Awaiting a ruling, not code. Recurred 3×. | Ruling |
| **X2** Replay evidence on a prompt edit | Nothing enforces it. | Process or a gate hook |
| **X5** GRANT lint | Nothing. | → worktree `register-gap-tests` |
| **X4** Implicit consumers | Structural — cannot be fully closed. | — |

### One new violation, found by writing the oracles down — and CLOSED the same day

**C-2** — `lib/fluency-drill.js` defaulted `consent` to `false` instead of sourcing it
from `profiles.consent_research`. The default was the safe direction so nothing leaked,
but a second surface was deciding consent for itself, which is exactly how C-1 stops
being true.

✅ **Fixed 2026-09-08.** Taylor ruled the drill reads the real column (rulings ledger
**#39**, carrying the generalized rule: *a hardcoded consent value is a bug even when
the hardcoded value is the safe one*). The handler now reads the profile before opening
SSE and still fails closed on a read error. Four behavioral tests in
`fluency-drill.test.js` pin it; the counter-example was run. **Forward-only** — drill
rows written before today keep `consent = false` and were not backfilled.

Now a row under §6, coverage `✅`.

### What the re-audit does NOT change

Nothing here touches the two facts that sit outside the register: **no human has
watched a live scan end to end**, and the BYU CES SOC assessment plus the BYU → LLC
software assignment are both open and not Summit's to close.

---

## How this register was built

Worth stating, because the method sets the trust level of every row.

1. **Enumerated the paths, not the files.** The learner's session end to end, the
   professor's view, money, auth, consent, and the pipeline behind them. Failure modes
   came from asking *"what can go wrong here that a user would feel?"* per stage — not
   from reading code and writing down what it does.
2. **Pulled the known-broken list from the project's own records.** Several rows are not
   speculation: they are open items already written down in memory notes, spec docs and
   the `rulings` ledger — the decomposer flakiness, the stranded-scoring gap, agent-check
   drift, the two dark Element flags.
3. **Mapped coverage by filename plus targeted greps.** 196 unit test files and 24 browser
   specs were listed, then matched by name against each failure mode, with greps used to
   settle specific questions — is there an upload size limit, does anything assert on
   `consent_research`, do any browser specs run a short viewport.
4. **Marked three states rather than two.** `✅` a named test matches, `◐` something
   adjacent is tested but not this, `⬜` nothing found. The `◐` state is where most of the
   real risk sits and a two-state register would have hidden it.
5. **Clustered the gaps before reporting them.** Nine uncovered rows turned out to be
   three shapes, which is what makes them addressable rather than a backlog.

**What this method cannot tell you.** It never opened a test and read its assertions — so
a `✅` means *a test with the right name exists*, not *the assertion is strong*. It cannot
see a failure mode nobody has thought of yet, which is the category that actually bites in
a pilot. And it says nothing about whether a covered behavior is the RIGHT behavior — a
test can faithfully pin a wrong decision. `⬜` is the trustworthy symbol here; `✅` is a
lead, not a proof.

---

## Maintenance

- A new failure mode gets a row **when it is discovered**, not at review time.
- A row moves to `✅` only when a named test is written, and the row records that name.
- Before any pilot session with a real learner, every **A** row is covered or waived.
- When a row is waived, the reason goes in the row — a `W` with no reason is an unranked
  row wearing a decision's clothes (ruling #23).

*Built 2026-09-04. Ranked by Taylor the same day. Coverage established against the working
tree at that date.*
