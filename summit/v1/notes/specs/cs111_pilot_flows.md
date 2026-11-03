# CS111 pilot flows

Author: Taylor. Everything below the format block is Taylor's words, except flow names marked † (Claude-named, Taylor-approved). Claude only scaffolds and finds gaps.

Purpose: the flow list for the first objective in `docs/development-plan.md`. A fresh session turns each flow into one black-box test, reading only this file. Scott's manual script comes from this list too.

> "All of these tests are what I want summit to be, not what it currently is" — Taylor

## Format (copy per flow)

```
### <flow name — this becomes the test name>
Given:
When:
Then:
Keep / fix / drop:
```

## Flows

### subscribed student creates project with gaps
Given: a student completed a probe and they have a subscription
When: they click create a project from my gaps
Then: the project designer has the gaps in its context and makes it clear to the user — they should just see the gaps
Keep / fix / drop: fix (seen as a bug)

### signed-out student is sent to log in †
Given: not logged in
When: a student opens a probe link
Then: they are prompted to login
Keep / fix / drop:

### logged-in student sees the first question †
Given: the student is logged in
When: they start the probe
Then: they see the first question
Keep / fix / drop:

### probe link shows disclosure and asks for name †
Given: the student is logged in
When: they enter the probe link
Then: they see the disclosure and are prompted for their name
Keep / fix / drop:

### right answer without reasoning asks for reasoning †
Given: the student is correct
When: they provide an answer missing reasoning
Then: ask for the reasoning
Keep / fix / drop:

### wrong answer without reasoning asks for reasoning †
Given: the student is wrong
When: they provide an answer missing reasoning
Then: ask for the reasoning
Keep / fix / drop:

### right answer with reasoning moves on †
Given: the student is right
When: they provide an answer with correct or incorrect reasoning
Then: move to the next question
Keep / fix / drop:

### wrong answer with reasoning moves on †
Given: the student is wrong
When: they provide an answer with correct or incorrect reasoning
Then: move to the next question
Keep / fix / drop:

### closing or refreshing mid-scan resumes †
Given: someone is mid scan
When: they close the tab, or refresh
Then: they pick up where they left off next time
Keep / fix / drop:

### scoring completes after the tab closes †
Given: someone is scoring
When: they close tab
Then: scoring still completes
Keep / fix / drop:

### report shows scores and gaps on an understandable scale †
Given: someone finishes a probe
When: scoring is done
Then: their scores and gaps are shown with an understandable gradescale
Keep / fix / drop:

### unsubscribed student is offered paid help †
Given: someone is unsubscribed and finished a probe
When: all gaps are shown
Then: they are asked if they want to pay for help
Keep / fix / drop:

### student is asked for feedback and a rating †
Given: someone finishes a probe
When: the scoring finishes and all gaps are shown
Then: they are asked if they have any feedback and how they would rate their experience
Keep / fix / drop:

### reopening a finished probe points to the dashboard †
Given: a student finished a probe
When: they open the probe link again after finishing
Then: they should see "You already completed this probe. Return to dashboard to start a new one?" Then a link back to dashboard
Keep / fix / drop:

### laptop-to-phone resumes †
Given: someone started probe on laptop
When: they open it on phone to continue
Then: they should be able to pickup where they left off
Keep / fix / drop:

### AI error tells the student what to do †
Given: the student is in a probe
When: the AI gets an error response
Then: the student sees a text response telling them whether to wait or try something to fix it
Keep / fix / drop:

### probe finishes once all question types are covered †
Given: the student is in a probe
When: all types of questions from the material have been covered
Then: the probe can finish
Keep / fix / drop:

### Reynolds sees names, scores and a gaps graph †
Given: reynolds published a probe
When: a student finishes
Then: he should see who they are, and what there score was along with an aggregated list of gaps graphed to show distribution — true for every student; the gaps graph waits for 5 students
Keep / fix / drop:

### first-time signup from a probe link starts at the consent gate †
Given: a student signs up for the first time through a probe link
When: they click to sign up
Then: they should first see a consent gate
Keep / fix / drop:

### probe keeps going past 20 minutes until all questions are covered †
Given: not every question has been covered
When: 20 minutes has passed
Then: the probe should continue until all questions are covered
Keep / fix / drop:

### declining consent creates no account †
Given: student is signing up
When: consent denied
Then: account not created
Keep / fix / drop:

### student who quits and never returns is left out of Reynolds' report †
Given: a student begins
When: they quit and never return
Then: reynolds does not see them in the report
Keep / fix / drop:

### scoring failure tells the student what to do †
Given: student finishes probe
When: scoring fails
Then: the student sees a text message telling them what they can do about it
Keep / fix / drop:

### an hour of silence, then an answer, continues the probe †
Given: silent for an hour
When: they answer
Then: the probe continues
Keep / fix / drop:

### off-topic answer is kindly redirected †
Given: taking probe
When: answer is off-topic
Then: the ai kindly redirects them to the material at hand
Keep / fix / drop:

### closed probe link points to the dashboard †
Given: a probe is not open
When: a student opens it
Then: they see the link has been closed and they have a link to go back to dashboard.
Keep / fix / drop:

### student lands on the student home †
Given: a student logs in
When: the page loads
Then: they see the student page (/onboarding/dashboard.html)
Keep / fix / drop: fix (2026-10-06, ruling #123)

### student settings offer no instructor switch †
Given: a student logs in
When: they look at settings
Then: there is no option to switch to instructor
Keep / fix / drop: fix (2026-10-06, ruling #123)

### instructor lands on the page that creates probes †
Given: an instructor logs in
When: the page loads
Then: they see the page that lets them create probes (/professor.html)
Keep / fix / drop: fix (2026-10-06, ruling #123 — instructors were sometimes landing on the student view)

### instructor settings offer no student switch †
Given: an instructor logs in
When: they look at settings
Then: there shouldn't be an option to become a student
Keep / fix / drop: fix (2026-10-06, ruling #123)

### instructor signup does not finish until the instructor role is saved †
Given: someone signs up as an instructor
When: saving their instructor role fails
Then: signup doesn't finish — they see an error and stay on the page to try again; once it saves, their next login lands on the page that creates probes
Keep / fix / drop: fix (2026-10-06, ruling #123)

### a probe the tutor ends too early does not promise a map †
Given: a student is mid-probe with 5 or fewer exchanges
When: the tutor tries to end the probe
Then: the student is not told a map is coming and is shown the "too short" screen
Keep / fix / drop: fix (2026-11-03, found by the vague-answer persona run 20261102-153235)

### finishing a probe too early does not promise a map †
Given: a student is mid-probe at or under the probe's minimum to be scored
When: they press Finish
Then: they get no closing problem, are not told a map is coming, and are shown the "too short" screen
Keep / fix / drop: fix (2026-11-03, intent-check on the tutor-ends-early fix; Taylor approved)

## Constraints

- probe should take about 20 min if the student is engaged the whole time
- decomposer should not exceed a dollar if possible
- decomposer should run under 3 minutes
- scorer should run under 1 minute

