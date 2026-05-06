# Summit AI — Development Guidelines

## Session Start Protocol (READ FIRST EVERY SESSION)

**At the start of every conversation, before doing anything else:**

1. **Read the active gameplan memory file:** `project_summit_summer_2026_gameplan.md`. This is the umbrella strategic plan — phases, deadlines, decision gates, burnout rules, and the current top-priority parallel tracks (e.g. Momentum backend with the Reynolds deadline).
2. **Check today's date** against any deadlines in the gameplan. Surface anything urgent.
3. **Open with a brief "where Taylor stands today" summary** before responding to whatever Taylor asked. Format:
   - **This week's hard deadlines:** (any committed external dates — Reynolds, Scott meetings, etc.)
   - **Current phase:** (Phase A/B/C/D from the gameplan)
   - **Top priority right now:** (the single most important thing to be working on)
   - **Burnout watch:** (any rule being violated — e.g. Sunday work, >25 hr deep work week)
   - **Cold-read debt:** (read `summit/v1/notes/cold_read_debt.md` if it exists; surface anything queued >7 days as drift risk; otherwise "none")
   - **Unresolved decisions still blocking work:** (read the "Open decisions" section of `project_summit_summer_2026_gameplan.md` — surface Tier 1 items only, the ones blocking THIS week's work. Skip Tier 2/3 unless directly relevant to Taylor's question. Origin: Taylor 2026-05-04 — "every time I start a Claude session, remind me what things still need to be figured out that haven't yet.")
4. **Then answer Taylor's actual question.**

**Why this exists:** Taylor is a solo founder running two products with real deadlines and high burnout risk. He cannot hold the full priority stack in his head reliably. Claude has persistent memory and should be the system of record for "what matters most this week." Taylor explicitly asked for this on 2026-04-08 — he wants to start each session by being told what to work on, not by remembering it himself.

**Keeping the gameplan current:** Whenever Taylor mentions a new commitment, deadline, decision, or shift, update `project_summit_summer_2026_gameplan.md` immediately. The gameplan is only useful if it reflects reality. Stale priorities are worse than no priorities.

**What NOT to do:**
- Don't skip the session-start summary even if Taylor's question seems unrelated to Summit. The summary takes 30 seconds and prevents drift.
- Don't lecture Taylor about burnout rules he's already following. Only flag rule violations, not compliance.
- Don't invent priorities. If the gameplan doesn't say something is urgent, don't make it urgent.

---

## Development Process

### Taylor Makes the Decisions
- **Explain before writing.** Before writing any major component, explain what it does, why it's structured that way, and what decisions need to be made. Do NOT write code until Taylor understands the approach and gives the green light.
- **Stop and ask on decisions.** If a design decision comes up mid-build (architecture choices, how to handle edge cases, tradeoffs), stop and present the options to Taylor rather than making the call silently.
- **No surprise complexity.** If a component is going to be more complex than expected, flag it and explain why before proceeding.
- **Estimate assuming AI-assisted build, not solo.** When giving Taylor a time estimate for a task, assume Taylor is working with Claude Code (which is how work actually happens here), not writing every line himself. A "~1–2 hrs solo" task is typically ~15–30 min AI-assisted. Don't pad estimates with hand-coding time Taylor won't spend. If Taylor wants a solo estimate (e.g. for tasks where he's explicitly driving without AI — cold-reads, targeted manual rewrites), he'll ask.

### Understanding Checks
- After completing a major component, ask Taylor if he wants a /thinkDeep session to verify he understands the code before moving on. Don't skip ahead — Taylor needs to understand each piece to maintain and debug it later.
- **Pre-debugging walkthrough.** After the understanding check, walk through failure modes systematically. What inputs are the function's optional parameters really handling? What edge cases (empty, null, whitespace, wrong type) could trip the code? What environment assumptions could break in production (config, version drift, deployed state)? **For any UI/frontend work, mobile rendering is a required failure mode** — narrow viewport (<600px), portrait orientation, fixed-position elements colliding with the on-screen keyboard or input row, touch-target size, scroll behavior. Don't ship UI changes without checking mobile, even when the change is "just CSS" or "just a button." Origin: 2026-04-28, the consent box covered the chat input on mobile and blocked users from sending messages — a desktop-only check would have missed it. This has TWO outputs, both valuable:
  - **(a) Bug discovery.** Systematic "what could break this?" often surfaces real bugs in the just-written code. Every failure mode you enumerate is a question: "did I handle this case?" If no, that's a bug to fix and test before moving on. Example: the whitespace-summary bug in buildContinuationState was found this way.
  - **(b) Debugging speed.** Recurring symptom→cause mappings get captured in `DEBUGGING.md` so future-Taylor can grep a symptom at 11pm and find the diagnostic steps instantly.
  
  The walkthrough itself is ephemeral — don't save it as a document. Its durable output is (a) bug fixes + new tests, and (b) DEBUGGING.md entries.

  **Test-debt rule:** if a pre-debugging walkthrough surfaces *load-bearing logic* (security boundaries, correctness boundaries, privacy gates, anything where silent regression would cause real harm) that has *no test*, the walkthrough isn't complete until either (a) a regression test is added, or (b) the test debt is explicitly logged to the testing-foundation backlog (`project_summit_harness_plan.md` retroactive-coverage list) with a ship-by date. Don't end a walkthrough with "we found 4 untested boundaries" and no follow-up — that's how silent regressions land. Plumbing surfaced as untested doesn't need this; only the load-bearing pieces.

  **Who drives the walkthrough — depends on the code type. Claude must classify the code and propose a driver mode at the start of every walkthrough; Taylor confirms or overrides.** Don't silently pick a mode — surface the choice so Taylor can override (e.g. "this looks like plumbing — propose Claude-driven, but say so if you want to predict instead").

  - **Load-bearing logic** (cap math, scoring, state transitions, prompt rules, anything with computation Taylor will need to defend) → **Taylor predicts, Claude verifies.** Predicting forces him to confront edge cases himself. This is how the whitespace-summary bug in `buildContinuationState` was caught (2026-04-22). High value, slower.
  - **Plumbing** (process management, wiring, OS-level mechanics, lifecycle hooks) → **Claude analyzes, Taylor cold-reads findings + asks questions on gaps.** Bugs here come from OS/Node primitives Taylor doesn't have intuition for yet. Asking him to predict things he has no basis to predict is theater. Better: Claude shows the failure modes, Taylor learns the primitives + DEBUGGING.md gets seeded.
  - **Hybrid (default for mixed code, or anytime there are >5 scenarios)** — Claude proposes this proactively whenever the file has both load-bearing pieces and plumbing pieces, or whenever an exhaustive walkthrough would have a long tail. Format: *"I count ~N total scenarios. ~M of them are load-bearing or interview-relevant — predict those. I'll cover the rest."* Taylor picks the load-bearing/high-blast-radius/realistic-at-11pm scenarios; Claude fills the long tail. Fast AND comprehensive — prediction muscle on what matters, Claude covers OS-level/wiring quirks Taylor doesn't have intuition for yet.

### Taylor-notes — purpose and when to require them
Taylor-notes live at `summit/v1/notes/<filename>_taylor_notes.md`. Their purpose is to be a **reference artifact at debug time** (6 months later, Taylor greps for a symptom, finds the relevant note, remembers architecture fast). They are NOT how we verify understanding — that's what cold-read + prediction drill do.

- **If the prediction drill passed for a component** — Taylor-notes are optional and can stay as Claude-drafted references. Unedited AI drafts are fine for "what did we build and why" lookup.
- **If no drill was done for a load-bearing component** — Taylor-notes should be Taylor-written or heavily Taylor-edited. Unedited AI drafts + no drill = theater. The content doesn't reflect Taylor's mental model and can't serve as a real understanding anchor.
- **Plumbing / non-load-bearing components** — Taylor-notes are optional. Code comments + DEBUGGING.md are enough.

Rule of thumb: notes are a backup to memory, not a substitute for it. Don't fake writing them. If you don't have time/energy to capture genuine understanding, skip the notes and rely on the drill + code comments.

### Architecture Documentation
- When architecture decisions are discussed or made, update `summit/detailedREADME.md` with what was decided and why. This file should explain how things work in plain language so Taylor or a new developer can understand the system without reading every line of code.

### Testing Discipline (TDD)
- **Test before fix.** Write the test, run it, watch it fail for the RIGHT reason, then write the fix to make it pass. A test that passes before the fix is testing nothing.
- **Characterization tests** (retroactive coverage for working code that has no test). The "must fail first" rule doesn't apply — the code already works. Substitute discipline: the test must PASS against current code AND have a documented counter-example — the exact code change that would make the test fail. If you can't write the counter-example, the test pins nothing; drop it. The counter-example is what separates real characterization from theater.
- **Scaffolding-first when needed.** If tests need infrastructure that doesn't exist (a function to import, a mock mode), write MINIMUM stubs so the test can run-and-fail — then write the tests — then implement. Stubs exist so the red state is real.
- **Unit consistency.** Pick ONE unit (chars, tokens, bytes, whatever) and stick with it across the codebase. Convert at external-API boundaries ONCE, not at every call site. Mixed units produce off-by-4× bugs that are hard to find.
- **Predictive over reactive.** When a cap exists, budget for the worst-case payload size BEFORE sending, don't wait until the cap is crossed to react. `max_tokens` always belongs in pre-send checks — it's the known upper bound on response size.
- **Live-API tests are a separate tier.** Tests that hit paid APIs must be (a) guarded by an explicit env-var opt-in, (b) excluded from the deploy gate, (c) labeled "manual/verification only." They verify formulas against reality, not behavior under change.
- **The load-bearing rule.** When a test breaks the deploy gate, fix the test or fix the code — NEVER disable the gate. A gate that can be waived is theater. See `project_summit_harness_plan.md`. This includes never using `git push --no-verify` to bypass the pre-push hook. If the hook is wrong, fix the hook.

### Understanding Checks — Cold-Read vs Prediction Drill
Two complementary tools for verifying Taylor understands AI-written code. Both optional but at least one is required before declaring a component "done."

- **Cold-read (primary, default)** — Taylor reads the component end-to-end and narrates in his own words what each piece does. Good for broad comprehension; captures structure, error handling, edge cases.
  - **Before reading — name the patterns.** Claude lists the general programming patterns the file uses (e.g. "polling-with-deadline, child-process lifecycle, signal cleanup, buffered logging"). Taylor watches for them as he reads. **Why this matters:** tech interviews don't test "what does this file do" — they test "given problem X, can you reach for pattern Y." Naming patterns in cold-reads builds that retrieval muscle. File-specific knowledge fades; pattern recognition compounds.
  - **What the narration must cover** — a cold-read passes only if Taylor can articulate all four:
    1. **Top-level flow** — what calls what, in what order.
    2. **Each helper's purpose** — what it does AND why it exists separately (not inlined).
    3. **Patterns** — name each pattern and point to where it appears.
    4. **Gaps** — anything Taylor couldn't explain. Gaps are the most valuable output; they get closed before passing.
  - **Pattern quiz (after narration)** — Claude picks ONE pattern from the file and asks Taylor to re-derive it from scratch in a *generic* interview-style problem framing ("if asked to poll a URL until ready with a timeout..."). Pseudocode is fine. Tests transferability — if Taylor can sketch it without referring to the file's specific code, the pattern is internalized. If not, re-walk that pattern before passing.
  - **Taylor-notes structure** — include a `## Patterns` section listing each pattern + where it appears in the file. Becomes a personal pattern library greppable before interviews.
  - **Passes if** Taylor can write taylor-notes (including patterns section) without looking at the code AND sketches the quizzed pattern correctly.
  - **AI code-smell checklist (separate skill from understanding).** As Taylor reads, he should also flag anything that smells like reflexive AI output rather than considered code. Common smells in AI-written code:
    1. **Defensive checks for impossible cases** — e.g. `typeof x === 'string'` when `x` is internally controlled and always a string. Real input validation belongs at boundaries; defensive checks inside trusted paths are noise.
    2. **Over-abstraction** — helper functions called once with names that read like job titles ("ResponseManager"). If it's used once, inline it.
    3. **Verbose try/catch that just rethrows** — wrapping a call in try/catch only to `throw err` adds nothing. If you can't recover, don't catch.
    4. **Made-up error messages for impossible errors** — "Failed to validate input format" when the input came from your own code two lines up.
    5. **Comments that re-state the code** — `// loop through users\nfor (const user of users)`. Comments should explain *why*, not *what*.
    6. **Unused parameters / dead branches** — `function foo(opts = {})` where `opts` is never read. Or `if (false)` blocks left after refactors.
    7. **"Just-in-case" code paths** — fallbacks for cases that can't happen given the actual call sites. Hypothetical robustness.
    8. **Inconsistent units / styles within the same file** — chars in one function, tokens in the next. AI doesn't always notice when it switches conventions mid-file.

    Smells flagged during the cold-read get discussed; we decide together whether to fix or leave. **This is a separate skill from understanding the code or recognizing patterns** — don't try to do all three in the same intensity. For a comprehensive audit-style read on new load-bearing code, all three apply. For shipped/working code, code-smell scan is the highest-leverage one.
- **Prediction drill (optional, diagnostic)** — Claude gives Taylor specific inputs to a function; Taylor predicts the return value WITHOUT running code. Good for verifying Taylor has internalized the actual computation, not just the prose description. Use for formula-heavy functions where off-by-one matters (e.g. cap checks, scoring, state transitions). 3-4 questions is enough; if Taylor misses one, the mental model diverges from code and we align before continuing.

**Which to use:** cold-read (with pattern naming + quiz) for every component. Prediction drill additionally for load-bearing formula functions. Skip prediction for plumbing (require statements, wiring, boilerplate).

### Edge-Case Coverage Checklist
Before writing tests for a new component, run through this pre-test checklist. Goal is not exhaustive coverage — it's deliberate coverage. Catch what matters, skip what doesn't.

1. **List the input dimensions.** Every parameter, every state variable the function reads. Write them down.
2. **Per dimension, name the classes.** Empty / zero / small / medium / large / overflow / malformed. Keep only the classes that make physical sense for the function.
3. **Per dimension, name the boundaries.** At cap, cap−1, cap+1, 0, maxInt. Off-by-one bugs live at boundaries.
4. **Pick which class × boundary combinations are load-bearing.** Don't test all combinations. Ask: "what specific bug would this test catch?" If you can't answer, drop the test.
5. **Counter-example discipline.** Every test must have a documented counter-example: "this test fails if someone writes code that does X." If the counter-example is vague, the test isn't tight enough — sharpen the assertion or drop it.
6. **Positive AND negative cases.** For every "this should trigger" test, have at least one "this should NOT trigger." Single-direction tests leave the over-trigger failure mode uncovered.
7. **First-use case.** Empty input / fresh state / first call. Catches len(0) bugs and cold-start assumptions.

### Oversight Policy When AI Writes Code
Once a design is approved, construction does NOT require line-by-line supervision. Review at BATCH BOUNDARIES, not within them.

- **Trust:** boilerplate, wiring, test plumbing, shell scripting, require/import statements, mock-mode mechanics.
- **Verify (must cold-read at each boundary):**
  - The logic core — the function or code path that is the heart of the change.
  - Test assertions — the "given X expect Y" claims, not the plumbing around them.
  - Taylor-notes for new components.
- **Sign-off standard:** "I understand this well enough to debug it later" — NOT "is the code correct." Correctness is often invisible at review time; comprehension is not.
- **Crumble signal:** if at any review Taylor can't cold-read something, that piece gets rewritten together before continuing. Per the anti-crumble principle in `project_summit_harness_plan.md`.

### Wait-Time Signals
Before any tool-call sequence or operation, prefix with a label so Taylor knows whether he can step away. Apply especially to batch writes spanning many files, runs that take multiple seconds, or review checkpoints.

| Label | Meaning | Taylor should... |
|-------|---------|------------------|
| `[waiting for you]` | Review checkpoint — work is paused | Stop and look |
| `[working ~30s]` | Short batch, parallel tool calls | Skim and wait |
| `[working ~2 min, can step away]` | Long parallel batch, no review needed mid-flight | Walk away, check back |
| `[risky — watch]` | Destructive action or shared-state change | Watch, confirm each step |
| `[Drive — your turn]` | Drive-mode work — Claude has explained / outlined, Taylor writes | Take the keys |

Default (no label) = quick operation, barely noticeable wait. Use labels sparingly — every operation tagged is noise; only the long, risky, or waiting-for-review cases need them.

### Background Subagents
Background agents run async and notify when done. Tempting because they look like parallelism, but the parallel productivity is illusory if there isn't a real second task lined up — backgrounding then just defers Taylor's review without buying anything.

Before backgrounding any agent, run this 3-question gate:

1. **Is the previous change manually verified?** If no → don't stack. Foreground or pause-and-verify first. Stacking unverified work doubles the debug surface if something is wrong.
2. **Does Taylor have a real parallel task lined up?** If no → backgrounding just defers review. Use foreground. (Tell: if Taylor asks "what should I work on while this runs," that's a signal there was no real parallel task and the agent should have been foreground.)
3. **Is this load-bearing for Taylor's mental model?** If yes → strongly consider foreground so Taylor cold-reads at batch boundaries instead of after the diff lands. Per the Oversight Policy, comprehension is the sign-off standard, and watching the work happen makes comprehension easier than reading a finished diff cold.

**Batch-size rule.** An agent that will modify 3+ load-bearing files in one batch is almost always worth foregrounding or splitting, even if 2/3 gates pass. Big batches feel too expensive to read, so they get queued; queued reads decay. Split the work or pause-and-read between files. Origin: 2026-04-30 supabase migration produced 3 same-day queued cold-reads (admin.html + db.js + server.js) — none read promptly.

Default is **foreground**. Use background only when 2/3 pass AND the third isn't load-bearing.

Once an agent is running in background, you can't literally "bring it to foreground" — but you can recover the same supervision quality by treating the rest of the session as foreground: pause new work, manual-test prior unverified changes, then cold-read the agent's diff carefully on landing.

### Workflow by change type
Not all code is created equal. Apply different oversight workflows depending on what kind of change is in front of you. Classify FIRST, pick workflow SECOND.

**Classification announcement (required at start of every code task).** Before writing any code in response to a task, Claude must announce the classification: *"This looks like [Drive / Watch / Review] work because [reason]. Confirm or override?"* Don't silently default to writing — that's the same mistake as silently picking a cold-read mode. Writing without classification skips the deliberate choice about who has the keyboard.

**Drive (Taylor writes, Claude advises with snippets/answers).**
- For: pedagogy logic, prompt content, scoring/audit rules, the actual product surface.
- Why: Taylor must defend this in pitches, debug it under pressure, and own the reasoning. Comprehension here is non-negotiable.
- **How — outline-then-fill (the recommended pattern).** Taylor writes the *structural outline* (pseudocode + comments + intent for each step — the parts that compound for understanding). Claude fills in the *non-load-bearing syntax* (specific phrasing, JSON schema details, library-call wrapping, error handling boilerplate). Taylor owns the design, Claude handles the tedium. Avoids the slowdown of "Taylor writes every line" while preserving the comprehension lockdown of "Taylor decided every load-bearing structure."
- **Claude's posture in Drive mode:** explain the structure → draft hints / pseudocode / outline → wait for Taylor's draft → review and suggest refinements. Do NOT write the implementation. Use the `[Drive — your turn]` wait-time label so it's clear Claude is intentionally hands-off.
- **When NOT to use outline-then-fill:** truly straightforward Drive code (e.g. minor prompt tweaks Taylor knows by heart) where the outline is the implementation. Taylor just writes it directly. Don't ceremonialize.

**Watch (Claude writes in foreground, Taylor observes and asks questions in flight).**
- For: load-bearing infrastructure (deploy gate, session storage architecture, auth, anything Taylor will extend).
- Why: ~80% of the learning at ~50% of the time cost vs. driving. Mid-flight questions catch architectural drift before it's set in stone.
- **Extension test (operational).** Before classifying as Review, ask "will I modify this file in the next 4 weeks?" If yes, treat as Watch even if it looks like plumbing. The 2026-04-30 supabase migration looked Review-tier (CRUD, wiring) but was Watch-tier — score persistence extends exactly that code. Misclassifying load-bearing-but-coming-soon work as Review is the main source of cold-read debt.

**Review (Claude writes — foreground or background — Taylor cold-reads after).**
- For: plumbing (admin UX, cookies, file uploads, CSS, banners, wiring).
- Why: writing this yourself wastes scarce hours on patterns that don't compound. Reviewing working code is fast.

**Default rule:** if unsure between Watch and Review, pick Watch. Cost is small; comprehension upside is real.

**5-min cold-read tax on plumbing.** After every Review-tier batch, spend 5 minutes cold-reading what landed. Not to verify correctness — verification is already done. The point is to absorb the patterns (Express routing, cookie syntax, fetch idioms) so Taylor can diagnose AI-written code when it breaks at 11pm. The most load-bearing technical skill in 2026 is "diagnose AI-written code" — that requires having read enough patterns to recognize bugs. Reading is cheap; not having the muscle when you need it is expensive.

**Post-change cold-read prompt — closing the comprehension loop.** After any Watch- or Review-tier work lands (commit pushed, batch merged, feature shipped), the assistant must explicitly ask: *"Cold-read the diff now (targeted) or queue?"* Do NOT silently move on. The rules above (5-min tax for Review, full audit for Watch on load-bearing) only fire if there's a forcing function — without an explicit prompt, comprehension debt accumulates silently the same way test debt does.

- **Default toward "now"** for load-bearing changes (Watch-tier, anything touching session state, auth, prompts, or correctness boundaries). The diff is fresh and you'll never read it as efficiently again.
- **Queueing is fine for plumbing** (Review-tier — CSS, wiring, admin CRUD). Queue does NOT mean ignore — it means logged for later.
- **When queued:** append a line to `summit/v1/notes/cold_read_debt.md` in the format `<YYYY-MM-DD>: <files or sections> (<commit msg or short description>) — queued`. Surfaced at session-start so anything queued >7 days flags as drift risk.
- **Drive-tier work doesn't trigger this prompt** — Taylor wrote it, comprehension is already locked in.

### How to own AI-written code efficiently

Named synthesis so it's greppable. Four steps, sequenced — this is the workflow for the bulk of Summit's code:

1. **Cold-read the diff** (or full file if recently-AI-written) — comprehension via narration + recognition triggers. Builds durable mental model + transferable pattern recognition. Use `/cold-read`. **Pair with step 3 in the same sitting for load-bearing code** — write the regression tests before closing the file. Reading-then-testing in one pass locks comprehension in; doing them in separate sessions means the second pass usually doesn't happen.
2. **Findings-driven pre-debug** — Claude analyzes for bug surfaces (empty / null / wrong-type / boundary / concurrency / environment) and surfaces ⚠ flags + 🧪 test gaps. Taylor reviews findings, doesn't predict — predict-mode is reserved for interview-relevant code OR domain-context cases (pedagogy, prompt logic, intent verification).
3. **Tests** — write regression tests against the flag list while code is fresh. Each ⚠ becomes a fix + test; each 🧪 becomes a regression test.
4. **Production runtime** — N sessions over M days without bugs is the actual confidence signal you can show others.
5. **Defend check (shipping criterion for load-bearing code).** Before declaring load-bearing code shipped, ask: *"could I walk a hostile prof or interviewer through this in 5 minutes, without notes, and answer 'why this way and not the alternative?'"* If no, it's not shippable yet — regardless of test coverage. Distinct from the Oversight Policy's "I can debug this later" standard: that's about implementation fluency, this is about rationale fluency. The deploy gate blocks bad ships; the defend check blocks ships you can't *talk about* — the actual constraint for the BYU sale. Origin: Taylor 2026-05-05.

Predictions are a personal comprehension tool, NOT a credibility signal. Tests + production runtime are what you point to when telling investors, collaborators, or interviewers "this code works." Don't conflate the two.

### Project Structure
- Do NOT move node_modules, package.json, or package-lock.json from their default locations. Every Node.js tool and hosting platform expects them at the project root. Moving them breaks tooling.
- Keep the file structure standard and conventional so other developers (or future Taylor) can navigate it immediately.
- Day-to-day working files: `server.js`, `public/`, `prompt.json`. Everything else is config that rarely changes.

## Code Quality Rules

### AUDIT Comments
When writing or modifying code, add `// AUDIT:` comments at any point where something could break, behave unexpectedly, or become a maintenance issue. These should explain WHAT could go wrong and WHY, not just flag the line. Examples:

```js
// AUDIT: Context window could exceed limit here if session is long — need compression before this point
// AUDIT: If Anthropic changes streaming format, this parser will break — tied to current SSE spec
// AUDIT: This timeout is hardcoded at 30s — may need adjustment for Opus which responds slower
```

### DEBUGGING.md
After writing or modifying a component, update the relevant DEBUGGING.md with symptom → cause mappings:
- **Summit**: `summit/v1/DEBUGGING.md`
- **upShift**: `upShift/v1_dev/DEBUGGING.md`

Format:

```
## [Component Name]
- If [symptom]: check [file:location] — [likely cause]
```

This file is the FIRST thing to read when diagnosing a bug. Keep entries short and specific. Each component should have 2-3 entries covering the most likely failure modes.

### General
- Keep code simple. Prefer clarity over cleverness.
- Use descriptive variable and function names — the code should read like documentation.
- Abstract the LLM API call behind a single function (`callModel`) so the model can be swapped easily.
