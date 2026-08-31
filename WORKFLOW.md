# Summit Dev Workflow — Async/Parallel Claude Code Setup

Purpose: reduce time lost to babysitting live sessions and work pausing while away from the laptop. Give this to Claude Code alongside the existing CLAUDE.md and ask it to synthesize the two — this doc governs *how* to work, CLAUDE.md governs *what the codebase is*.

---

## Core principle
Decisions happen once, up front, in a spec. Execution happens afterward, unattended. If a task still has open judgment calls when it starts running, it isn't ready to run — go back and answer them first.

## 1. Spec before execution
Before starting any task (including each blocker in PILOT_SCOPE.md), write a short spec that answers every judgment call you can anticipate: edge cases, library/approach choices, naming, error handling, what "done" looks like. Use Plan Mode to draft it, review once, approve, then let it run without interruption. If Claude would need to stop and ask something mid-run, that question belongs in the spec, not the run.

## 2. Permission mode
For well-scoped, lower-risk tasks (tasks with an approved spec, tests, refactors), use auto-accept / auto mode so Claude doesn't pause for permission on things the spec already answered. Reserve manual approval for genuinely ambiguous or high-risk changes (payment flow, data model changes, anything touching Stripe).

## 3. Parallelize with worktrees, not tabs
Each independent task (e.g. each PILOT_SCOPE.md blocker) gets its own session in its own Git worktree — not a second tab in the same working directory. This is now automatic in both the CLI (`claude --worktree`) and the Desktop Code tab (worktree checkbox). No file-lock contention between tasks running at once.

## 4. Background/away-from-laptop execution
For tasks that need to keep running after you close the laptop: use cloud sessions (Desktop Code tab "send to cloud," or `claude --cloud` from the CLI) or scheduled tasks, not a local session tied to an open terminal or IDE window. Cloud sessions persist and can be pulled back with `claude --teleport` or checked from the mobile app. This is the fix for "it doesn't finish until the next day."

## 5. Automated gates over manual review
Tests, linting, and type-checking should run automatically at the end of every task and gate whether it's "done." This narrows manual review to the subset that actually fails or touches something sensitive, instead of reviewing every run start to finish.

## 6. Batch review, don't monitor live
Check in on a batch of finished sessions/PRs at set points (e.g. once when you sit down), rather than watching sessions run in real time. If something needs a live judgment call, that's a sign the spec in step 1 was incomplete — note it and tighten the next spec.

## 7. Interactive vs. background split
- **VS Code extension**: tasks you're actively reviewing change-by-change, or exploratory/ambiguous work where you want to steer live.
- **Desktop Code tab (cloud sessions)**: spec'd, lower-risk, or long-running tasks you want running while away. Same engine, same CLAUDE.md/MCP/hooks/settings — pick per task, not per project.

---
*Give this file to Claude Code with: "Read WORKFLOW.md and CLAUDE.md together and tell me how to reconcile/merge them — flag anything that conflicts."*
