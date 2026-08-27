# Probe — fall pilot readiness

**Created 2026-08-24, updated 2026-08-25.** Dispatcher doc: one conversation per
item, close the row the same turn the work lands, commit hash in the note.

**Read this before working any row.** Three of the original checklist's items
turned out to be already shipped when checked against the repo, and one was
half-shipped. The board lags the code badly on Probe. Grep first.

---

## DONE

- **Session resume reachability** — `2d08e1b`, `676a65a`, `1ad9667`. `replaceState`
  stamps the id; `/api/probe/v2/start` resumes before minting, and before the
  publish gate (a professor re-decomposing mid-term used to lock in-flight
  learners out). Privacy invariant held: a resumed session echoes its own locked
  `disclosedMode`. Contract test with a run counter-example at
  `tests/unit/probe-start-resume-contract.test.js`. 31 duplicate (user, material)
  pairs already orphaned in the live DB from before the fix — not cleaned up.
- **Professor completion counts** — `9ec16df`. Started / reached report /
  completed / scored / stuck-in-scoring on the material card.
- **Disclosure notice** — `b1cb10e`. Learner is told what the professor will see
  before the scan starts. Copy for `completion` ruled by Taylor 2026-08-24;
  `aggregate_gaps` and `named_gaps` stand as previously written.

## LEFT — engineering

- **Probe turn failures record nothing.** `lib/generation-failures.js` + migration
  083 are built and wired into `fluency-drill.js` and `probe-chat.js`, but NOT
  into `probe-v2`, which is the pilot's path — its catch logs to console and
  emits a bare SSE error. Also `persist()` sits inside the try, so a failed turn
  writes no transcript row, and the client reads `evt.error` while the server
  sends `{type:'error', message}`, so the learner always gets the generic
  "(Something went wrong.)" instead of the real 429/529 copy. ~15 min.
- **Bare score on the arrival screen.** A count-up "N of 100" with no scale, plus
  a number on every principle row. Back by Taylor's own 2026-08-20 ruling, but the
  AUDIT that ruling reversed requires the "deliberately harder than a school
  grade" framing to return with any numeric display, and it did not. Needs one
  line of copy from Taylor. ~10 min.
- **Stale-build detection + the professor's silent poll timeout.** `<meta
  name="probe-build">` is hand-maintained, stale, and read by nothing; there is no
  `/api/version` and `/api/health` carries no commit. Separately,
  `watchDecomposing` gives up at ~6 min and stops the spinner with no message.
  ~20 min the pair.

## LEFT — not engineering

- **Nobody has watched a live scan.** Every probe surface shipped since 2026-08-20
  carries "NOT run against a live Prober" in its gameplan flag. Highest-value
  remaining check and no agent can do it. Specifically worth walking: close the
  tab mid-scan, re-open the professor's link, confirm you land on the question you
  were on.
- **Scott rulings still open** — #311 (seed coverage rule), the anti-parrot
  recurrence, and the report fields in #207 / #237 / #239.
- **Reynolds yes/no** — do concepts skipped because the student had the harder
  concept above them count as covered in his coverage line?

## RULED OUT

- **Enrollment gate** — Taylor 2026-08-24: not a pilot concern. The link is the
  access control. Shared-todos #31 / #35 stay deferred. Note the consequence:
  probe runs are uncapped per user and per material, Prober and Scorer both on
  Sonnet, no server-side turn ceiling.

## Notes for whoever picks this up

Two agents at a time is the ceiling — `db.js` and `lib/probe-v2.js` are the shared
surfaces and three concurrent agents will collide there. Check `git status` and
the collision flags at the top of the gameplan memory file before dispatching.
