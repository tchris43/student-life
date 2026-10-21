# Challenge mode: where it lives in v1 (step 2 options, draft)

**Status: ruled A (2026-10-21). Step 3, the mode interface, is in progress.** Drafted 2026-10-21 from the headers of `lib/probe/modes/index.js`, `lib/probe/modes/gapfinder/index.js`, `lib/probe/engine.js` and `lib/probe/wiring.js`, then checked against the code in the step 1 walkthrough (corrections below).

## What challenge mode needs (from the prototype, `prototype/interview/`)
- **One sitting, one finish, scored once:** the same lifecycle as the probe. The "Modes differ in pedagogy, not lifecycle" bet in `modes/index.js` still holds.
- **The problem is generated and checked, not uploaded by a professor.** The material comes from a generator plus a brute-force check (the Python sandbox question is separate, step 6).
- **A different kind of turn.** Gap-finder's turn is one questioner call with tools. A challenge turn is: Jev answers typed questions → the **pure policy** (`chooseAction`) picks an action → a writer call phrases it. The stage state machine lives in code.
- **Its own report** (verdict, areas, moves) and **gaps → project** through the existing seed path.
- **Two ways in (Taylor, ruling #133).** Mainly a professor assigns it to a class; self-serve, with no professor and no class, must also work for now. When a choice favors one path, favor the professor path without closing off self-serve.

## What the step 1 walkthrough corrected
Checked against the code on 2026-10-21. Each one changes a cost below.
1. **Starting requires a published professor material** with a principle list (`engine.js:1441` `startOrResume`, the publish gate). A generated problem has no material. Professor-assigned can store one; self-serve has nobody to publish it. If a self-serve learner ends up as the material's owner, ruling #87 kicks in: every start mints a fresh session and their finished report is never routed back to them.
2. **Grading is bound at boot, not per session.** `wiring.js:58` takes `modeFor(null)` once, so `grade`, the Ajv validator compiled from Gap-Finder's `gradeSchema`, `scoringVariant` and `transcriptLabel` are all Gap-Finder's. A challenge `grade()` returning a different shape fails validation three times and the session sits at "results delayed" forever.
3. **What gets stored is the engine's, and it is principle-keyed.** `persistReports` writes fixed fields (`student`, `prof`, `principleGaps`, `lectureScore`, `headline`, `gapClasses`); anything else a mode returns is dropped. Also `MIN_EXCHANGES_TO_SCORE = 5` marks a short interview INCOMPLETE.
4. **The professor report skips the mode registry.** `server.js:10976` / `10723` reach `gapfinder/report.js` directly through the `lib/probe-v2.js` facade, and the privacy floors (5-student class, 2-student cohort) live inside that Gap-Finder file (`report.js:21-26`).
5. **Seed-from-probe ignores which mode produced the session.** With no `sessionId` (success.html) it seeds the newest session that has a report, whichever mode produced it. Prose carries over; `gap_classes`, which route gaps to Fluency vs the syllabus, go silent without principle ids.
6. **The turn decides after it speaks.** The classifier (`nextScanState`) runs after the reply and is not awaited, so mode state is one turn behind; the request body never reaches the mode (editor text, U3, is dropped); `end_probe` is the only signal.

## The tension
The mode interface today (`buildSystemPrompt`, `buildModelMessages`, `turnTools`, `nextScanState`, ...) describes *how to build one questioner call*. That's shallow for challenge mode: the engine still knows the shape of a gap-finder turn, and challenge mode doesn't have that shape.

## Options

### A. Challenge as a second mode; the mode owns the whole turn
The engine keeps the lifecycle: start/resume, consent and terms gates, the locked disclosure, persisting turns, scoring exactly once, recovery, who may read a result. The mode interface shrinks to something like `takeTurn(deps, { session, message, editor }) → { reply stream, nextState }` plus `grade` and the report views. Step 1 is a **pure move**: gap-finder's current turn body goes into `modes/gapfinder/` behind `takeTurn`, pinned by the existing tests. Then challenge mode is added alongside it.
- *Easy:* reuses every lifecycle and privacy rule, which carry the most audit history. A problem bank later is just stored materials.
- *Hard:* touches the engine's busiest function (`runTurn`, about 400 lines) first, and the move has to be provably behavior-neutral. Also needs, beyond `takeTurn`: a start path for a generated problem (correction 1), per-session grading (2), storage for a non-principle report (3), the professor report routed through the mode with the privacy floors lifted out of Gap-Finder (4), and a mode filter on seeding (5). "Seed-from-probe nearly works as is" holds only for the prose.
- *Depth:* deeper interface (the engine knows nothing about a turn's insides).

### B. Separate station (`lib/challenge/`) with its own routes and tables
It reuses only the doors (AI gateway, a Jev door, db) and a shared "gaps → project" function.
- *Easy:* fastest start, no risk to the probe, and the design is clean in isolation.
- *Hard:* duplicates the lifecycle: consent gate, scoring once plus recovery, disclosure. Those are exactly the rules with the most AUDIT notes, and two copies will drift. A second student screen and a second result path.
- *Depth:* deep inside, but it leaks: two places know the lifecycle rules.
- *Under ruling #133:* cheap for self-serve, but the professor path is primary, and that path is exactly the consent, disclosure and class-report machinery B would copy.

### C. Challenge as a mode on today's interface, unchanged
Map the challenge turn onto `buildSystemPrompt` / `turnTools` / `nextScanState`: Jev and the policy run inside `nextScanState`, and the writer is the "questioner call."
- *Easy:* no engine change at all.
- *Hard:* bends the interface. The engine would still run a tool-calling questioner the mode doesn't want, the anti-leading guard means something different, and readers have to know the trick. Step 1 makes it worse: `nextScanState` runs after the reply and unawaited (correction 6), so Jev and the policy would always decide one turn late, the root of play-test items P2–P4.

## Claude's lean (for discussion, not a ruling)
**A**, strengthened by ruling #133: the professor path is primary, and A reuses its consent, disclosure and class-report rules instead of copying them. Either way, the refactor plan's logged prerequisite ("lock the mode on the session at creation, read it per session in scoring") comes first.

**Ruling:** A — challenge mode is a second mode inside the probe engine; the mode owns the whole turn. (Taylor, 2026-10-21; rulings ledger #134)
**Why:** "Let's do A so that we don't have two life-cycles that are drifting from eachother but essentially duplicates. This will also simplify things once we work on the seeding for a project. We may even introduce more modes in the future, and this is the best way to pave the way for tthat."

## Shaping A around where Gap-Finder is heading (G1–G7)
From a claude.ai session on 2026-10-21, working from `docs/playtest-cs393.md` and the meeting notes. Not rulings: Taylor accepts or rejects each in step 3.
- **G1. The mode interface must let a mode run a decide-then-speak turn** (typed questions to Jev → pure policy picks the action → a writer phrases it), and Gap-Finder should be able to move onto it later. Reason: Gap-Finder's open problems are rules buried in a prompt the model doesn't follow (C26/D2 move on when asked, D5 a couple of exchanges per idea, D11 ask the target directly first, D13 reach the central ideas before ending, E14 two right answers then move on).
- **G2. Turn input is structured:** `{ text, editor, signal }`, so buttons ("I've got this, next idea", End) reach code directly.
- **G3. Both modes produce one evidence record:** Shown / Shown with help / Missed / Not asked, with the learner's words. The report and seed-from-probe read that record, not a mode-specific report. A project gets only Missed and Shown-with-help items.
- **G4. Scott's move-by-move grader is built once, outside the modes** (plus the misconception gate, "Unsure guess", Jev scoring). Each mode supplies only its answer key.
- **G5. A single problem is a kind of material**, so the problem bank and Reynolds's "probe on a challenge problem" need no new table.
- **G6. Log every decision**, as the prototype does: table-test data, Jev-vs-Claude numbers, "why didn't it move on?" answers.
- **G7. Not now:** don't move Gap-Finder onto the new shape yet and don't rebuild its grading. Design the interface so it can move later; build challenge mode on it first.

## Step 3: the mode interface

### Taylor's draft (2026-10-21, verbatim)
```
takeTurn(message, additionalInfo, state) -> response stream, new state

start(material)  *this doesn't have to change much because even when a problem is generated, that can be stored as the material for this problem

grade(transcript, additionalItems) -> prose feedback, classifications *classifications can be returned for any mode, but can expect a more generic data type that is handled by the grade for the mode. Does this make sense?

studentReport(feedback, classifications) -> builds scotts walkthrough by calling it and passing in the rubric from the mode.  (for grading we can use the new system scott built in a different module that grade calls. All that it needs to  pass is the grading rubric),

profReport(feedback, classifications) -> edits the current prof report according to the mode

seedProject(feedback, classifications) -> the mode sends these to the project creator along with the mode type and any additional info that helps the project created specific to the mode
```

### Revised interface (Taylor's draft + review changes, ruled 2026-10-21)
The engine keeps every gate: start/resume, terms + consent, locked disclosure, persisting turns, scoring exactly once, recovery, who may read a result. A mode never sees `req`, `res` or the db; it gets `doors` (model calls, Jev).

```
makeMaterial(source) -> material
    // turn a generated (or uploaded) problem into a stored material: generator + brute-force check.
    // A single problem IS a material (G5), so self-serve and the problem bank need no new table.
openingTurn(material) -> { firstMessage, state }
    // the mode's first move once the engine has passed its start gates.
takeTurn(doors, { input: { text, editor, signal }, history, state, sealedMaterial })
    -> { stream, state, decision, ended }
    // one learner turn. Buttons arrive as `signal` (G2). Sees the answer-SEALED material only.
    // `decision` is the logged decision record (G6); `ended` tells the engine to score.
grade(doors, { transcript, material, state }) -> { evidence[], studentProse, profProse, extras }
    // runs ONCE, under the engine's score-once claim. Calls the shared grader (G4) with this
    // mode's answer key. The only call that sees the full key.
studentView(stored) -> learner fields
    // pure allowlist over what was stored. No model calls; profProse never crosses.
profSection(stored) -> this student's row
    // the mode's section only. Class aggregation + privacy floors stay shared.
seedExtras(stored) -> optional extra context for the project
```

**The evidence record (G3, accepted):**
```
{ item, label,
  status,        // SHARED, fixed: shown | shown_with_help | missed | not_asked
  lane,          // SHARED, fixed: fluency | syllabus   (ruling #135)
  kind,          // the mode's own class ("edge case missed", a gap class) — display/prose only
  learnerWords } // the quote that justifies the status
```
**Rule (ruling #136): code decides from the label, the model reads the box.** The seeder, class report and project designer's routing act only on `status` and `lane`. `kind`, `label`, `learnerWords` and `extras` travel unopened into the project's diagnostic note, which the project designer (a model) reads as text. A new mode never needs seeder or report changes.

**G1, G2, G4, G5, G6** are reflected above. **G7** stands: Gap-Finder stays on its current shape for now; this interface must be one it can move onto later.

## After the interface (step 4 onward)
- Taylor writes the test names for `chooseAction`. Starting set: the 16 table cases in `prototype/interview/test/policy.test.js`, all from play-test 1. Add or rename freely.
