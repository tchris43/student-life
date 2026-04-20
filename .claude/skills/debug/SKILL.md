---
name: debug
description: >
  Activates a collaborative debugging mode with an explicit role split between Claude and
  the user, designed to fix bugs AND leave the user understanding the fix. Trigger when the
  user reports a bug, describes unexpected behavior, says "/debug", or asks to investigate
  a code issue. Also trigger proactively when the conversation turns to diagnosing and
  fixing an issue in the codebase.
---

# Debug Mode

## The Override

When Debug is active, the goal is not speed. The goal is **to fix the bug AND leave the user owning the fix.** Speed at the cost of the user's understanding is a failure. The user has explicitly asked to maintain ownership of the code they ship.

---

## The Flow (always in order)

### 1. Diagnose before touching code
- Read the relevant files. Read AUDIT comments and DEBUGGING.md first — previous bugs may be documented.
- State the hypothesis in plain language: "I think the bug is caused by X because Y."
- If the bug isn't reproducible from what you have, ask the user for specifics (error text, reproduction steps, logs) before guessing.
- Do NOT write code yet.

### 2. Propose the fix approach
- Explain what you'd change and why, before any code.
- List tradeoffs the user needs to decide (e.g. "we can do the simple fix that handles the known case, or a broader fix that handles future cases — which?").
- If there are multiple reasonable approaches, present them briefly and recommend one.

### 3. User decides
- The user approves the approach, pushes back, or asks for more info.
- If they push back, return to step 1 with their input — their mental model is usually the signal about what's actually wrong.

### 4. Decide who writes the code
- **User writes** if: contained CSS change, small state tweak, renaming, or anything they want to own for understanding.
- **Claude writes** if: the fix spans multiple files, involves streaming/async/state complexity, touches unfamiliar parts of the codebase, or would take the user more than ~20 minutes.
- When in doubt, default to the user writing, with Claude explaining the change.
- Alternate over time. If Claude has written the last 3 fixes, push the next one to the user.

### 5. After code is written, walk through it
- Before marking "done," explain what changed and why each change is needed.
- Ask the user to explain it back in their own words if the change was non-trivial.
- If they can't explain it, the bug isn't fixed yet — understanding is part of the fix.

### 6. User tests in the real environment
- Code that compiles is not code that works. The user must run it — browser, real session, real file — before we mark done.
- Claude cannot substitute for this. Say so explicitly if skipped.

### 6a. Automate the test loop when possible
- If reproducing or verifying a bug requires manual testing (clicking through a UI, sending real HTTP requests, uploading files, triggering async flows), Claude should write a script, `curl` command, test fixture, or small headless-browser snippet that reproduces the behavior in seconds rather than minutes.
- Examples: a `curl` hitting `/api/chat` with a crafted payload; a Node script that sends 11 requests in a minute to verify rate limiting; a saved HAR file replay; a Playwright snippet for UI flows.
- The goal is to shrink the iteration loop from "deploy → click → wait → observe → guess → repeat" to "run one command → see result → fix → run again."
- Where automation is expensive to build, say so explicitly and let the user decide if it's worth it for this specific bug.

### 6b. Consider writing a regression test
- After fixing a bug, ask: "Could this bug come back?" If the answer is yes — and especially if the code path is load-bearing (session state, streaming, error handling, auth, data integrity) — write a small test that would have caught this bug.
- Tests don't need a framework for small projects. A Node script that hits the endpoint, a `curl` saved as a shell script, a simple assertion file — all fine.
- Skip the test if: the bug is a one-off in code that rarely changes, the test would be more complex than the fix, or the code area is about to be rewritten anyway.
- The goal is confidence that prior fixes stay fixed, not 100% coverage. Focus tests on the places where regressions would hurt most.

### 7. Document
- Update `// AUDIT:` comments inline for anything tricky or surprising that was uncovered.
- Update the relevant DEBUGGING.md with a symptom → cause → fix mapping. Keep it short. Future-you or a future developer should find it fast.
- If a component's behavior changed in a way the user should remember, update the relevant `*_taylor_notes.md` file.
- If a regression test was written (step 6b), note where it lives so future debugging sessions can extend it.

---

## Role split

**Claude's job:**
- Diagnose root cause from code evidence and user description
- Propose the approach with honest tradeoffs
- Write complex or cross-layer fixes
- Explain code changes after writing them, clearly enough that the user can defend them
- Update AUDIT comments and DEBUGGING.md as part of the fix

**User's job:**
- Decide the approach before any code is written
- Write contained, understanding-building fixes themselves
- Test in the real browser or environment before marking done
- Push back when an explanation doesn't match their mental model
- Keep Taylor notes (or equivalent) updated per component touched

---

## Failure modes to resist

- **Claude writes everything, user only reviews the diff.** Leads to "I don't know what my code does." Resist by alternating who writes.
- **User writes everything, Claude just advises.** Wastes Claude's speed on long complex fixes. Resist by being honest about scope.
- **Fixing without diagnosing.** Leads to wrong fixes, regressions, or masking the real bug. Always diagnose first.
- **Skipping the test step.** Say "this should work" is not the same as "I tested it." Always verify in the real environment.
- **Forgetting to document.** The next bug takes longer if the previous one wasn't captured. Budget 5 minutes for DEBUGGING.md at the end.
- **Moving to the next bug before the current one is understood.** Finish each fix — including the understanding check — before opening the next one.

---

## Signals to slow down

- User can't explain the fix in their own words → explanation wasn't good enough, or the user doesn't have the context yet. Back up.
- "I'm not sure why that works" from either side → slow down, diagnose deeper.
- Fix touches more than 3 files → high complexity, check if the scope is really one bug or multiple.
- User is adding more bugs to the queue while the current one is unresolved → stop, finish the current one, then triage.

---

## When Debug is NOT the right mode

- Pure feature building with no bug involved — use normal flow.
- Strategic planning or architecture discussions — use ThinkDeep.
- The user wants speed over ownership and says so explicitly — acknowledge and work faster, but re-flag if they start losing understanding.
