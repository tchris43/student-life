# Pilot suite: mutation check (2026-10-05)

**Question:** can these tests catch bugs? For each green flow, one small realistic bug
went into the app code. Then only that test was run. Every change was reverted with
`git checkout` and the test was re-run green. No app-code change was committed.
For each red flow, the failure message was read to see what it actually failed on.

Baseline: `PILOT_WORKERS=4`, code tier, staging DB, mock AI. 8 passed, 12 failed, 0 skipped (4.7 min).
App code = main at `0739fdb`.

## Green flows: injected bug

| Flow | Base | Bug injected (file: one line) | Went red? | Right reason? |
|---|---|---|---|---|
| logged-in student sees the first question | green | `public/probe.html` `begin()`: the `'Begin.'` opener push and `streamTurn()` are commented out, so no first question is ever requested | yes | yes: "what appeared is a question", and the screen showed only the empty chat chrome |
| probe link shows disclosure and asks for name | green | `public/probe.html` `#startDisclosure`: the copy no longer says "your professor will see…" | yes | yes: "the disclosure is shown" |
| student is asked for feedback and a rating | green | `public/probe.html` `showReportRating()`: `after.hidden = false` removed, so the rating box never appears | yes | yes: "the student is asked to rate the experience" |
| AI error tells the student what to do | green | `public/probe.html` `handleSendGateFailure`: the generic error drops "Please try again." | yes | yes: "the student is told whether to wait or what to try" |
| probe keeps going past 20 minutes | green | `public/probe.html` `sendTurn()`: a 20-minute client cap was added that ends the probe | yes | yes: "and asks another question instead of ending" (got "That was a short probe…") |
| an hour of silence continues the probe | green | `public/probe.html` `sendTurn()`: a 60-minute idle guard was added that refuses the send ("session timed out") | yes | yes: "after an hour of silence the answer gets a reply" (null) |
| declining consent creates no account | green | `public/onboarding/signup.html`: Create account is enabled from the start, and the unticked-box guard is bypassed | yes | yes: "logging in with those details fails" (landed on the dashboard) |
| student who quits is left out of Reynolds' report | green | `public/class-gap-map.html` `statusLabel`: an in-progress student is shown as "completed" | **no, stayed green** | **DECORATION:** see below |

**7 of 8 greens proved they can fail.**

### Decoration: "student who quits is left out of Reynolds' report"
The test only checks that the quitter's row shows no score shaped like `NN%` or `NN/100`.
Rows on the class report never show a score for anyone (the Reynolds red proves this:
a finished student's row reads "Name completed"). So the test passes in four cases:
- the quitter is listed;
- the quitter is labelled "completed";
- the class report fails to load;
- the quitter is not found at all (`toHaveCount(0)` is satisfied by no row).

It cannot go red under any realistic bug today. A useful version would first confirm the
report loaded and listed a finished student. Then it would assert what the flow file
says: the quitter is absent (or, until "a few days" can be simulated, never shown as completed).

## Red flows: does each fail on its intended assertion?

| Flow | Fails on | Right reason? |
|---|---|---|
| subscribed student creates project with gaps | "project designer shows the gaps" | yes. The button exists and was clicked. The designer opens on "Let's finish setting up your course" and shows no gaps |
| signed-out student is sent to log in | "a signed-out student is asked to log in" | yes. The probe start page shows no log-in control |
| closing or refreshing mid-scan resumes | "after closing the tab and coming back, the earlier answer is still there" | yes. A refresh resumes (that half passed). Reopening the bare link shows the start screen |
| scoring completes after the tab closes | "reopening the probe shows a finished score" | yes, with a caveat (A). Reopening the bare link shows the start screen |
| report shows scores and gaps on an understandable scale | "a score is shown" | yes per the flow file, with caveat (A) |
| unsubscribed student is offered paid help | "offered a project built from them" | yes. No project button on the report |
| reopening a finished probe points to the dashboard | "reopening shows the report with the score" | yes, with caveat (A). Reopening shows the start screen |
| laptop-to-phone resumes | "on the phone, the laptop answer is there" | yes. The phone gets the start screen |
| Reynolds sees names, scores and a gaps graph | "Reynolds sees student 1 and their score" | yes. The row is "Name completed" with no score |
| first-time signup from a probe link starts at the consent gate | "can choose to sign up" | yes. The probe page has no sign-up link |
| scoring failure tells the student what to do | "told what they can do about the failed scoring" | yes, with a caveat (B). At 90s the page still says "Still working…" |
| closed probe link points to the dashboard | "the student sees the link has been closed" | yes. The deleted probe's link shows the normal start page |

**No red fails for a test reason.** Two caveats mean some reds will stay red after the
product is fixed:

- **(A) Score format.** Three tests need a number like `82%` or `82/100` on the learner's
  report. Those are: report scale, scoring after tab close, and reopening a finished probe.
  The learner report deliberately hides the number and shows only a band name ("SCORE HIDDEN
  FROM THE LEARNER", Taylor 2026-07-29, `public/probe.html`). The flow file (2026-10-02) asks
  for scores, so the tests follow the flow file. But the two rulings conflict. Even after the
  reopen bug is fixed, these three stay red until one of the two rulings changes.
- **(B) Scoring-failure wait.** The page treats a failing `/result` as temporary. It keeps
  polling for 6 minutes (`POLL_BUDGET_MS`) and then says "…taking longer than expected.
  Check again". The test gives up at 90s, and its regex does not match "Check again" either.
  So the red is real: nothing tells the student what to do in 90s. But the slow-poll give-up
  copy as it stands would not turn it green.
