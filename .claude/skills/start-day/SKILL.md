---
name: start-day
description: Start the working day hands-free. Reads Momentum and the repo's own notes for everything due TODAY, sorts it into what Claude can actually build, carves a worktree per task with a written brief, and launches them all in the background before handing Taylor a single ask. Trigger when Taylor types "/start-day", or says a variant of "find everything due today and get started on it" / "set up today's work" / "kick off the day". Never asks a question before the agents are running.
---

# /start-day

Taylor sends one message and walks away. By the time he reads the reply, the day's
Delegated work is already running in isolated worktrees and the only thing left on
screen is the one decision that genuinely needs him.

**The contract:** no question is asked before the agents are launched. If a fork comes
up during setup, take the obvious default, tag it `[ASSUMED]`, and keep going. The ask
comes at the end, once, or not at all.

---

## Step 1 — Gather what is due today

Run these in parallel. Do not do them one at a time.

1. **Momentum** — the single board. Full reference: `~/.claude/momentum-api.md`
   (the key lives there; **never** write it into this repo — `main` auto-deploys).

   ```
   GET https://momentum-tchris.fly.dev/api/ext/schedule
   ```

   Filter `placements` to today's date. **Read every row on the day, not just rows
   this session wrote** — several Claude sessions and ~283 Canvas assignments land on
   the same day, and grepping only your own rows produces capacity numbers that are
   confidently wrong.

2. **The gameplan memory** — `project_summit_summer_2026_gameplan.md` in the
   student-life memory dir. Deadlines, active collision flags, what is frozen.

3. **The current timeline docs** — `summit/v1/notes/demo_sprint_4day.md`,
   `summit/v1/notes/probe_experiments_plan.md`, `summit/v1/notes/pilot_hub.md`.

4. **`git worktree list`** — what is already open, and whether anything is stranded
   from a previous day.

Check today's date against every deadline you find. Anything inside 48 hours is urgent
whether or not it has a Momentum row.

## Step 2 — Sort the day's rows into three buckets

- **Claude can build it** — a code change, a spec, a read-only audit. These get
  worktrees.
- **Only Taylor can do it** — homework, career fair, recruiting testers, a dress
  rehearsal, a Stripe dashboard step, an email to a human. These are named in one
  line and otherwise left alone.
- **Blocked on a ruling** — the work is real but the first move is a decision that
  exists nowhere but Taylor's head. These become the one ask (or go in a one-clause
  footer if the ask slot is taken).

**Anything on the mandatory-stop list — scoring · consent/privacy · session state ·
auth/paywall · prompt content — can still be a worktree**, but its brief must say that
the stop applies and that the agent surfaces the fork instead of deciding it.

Prompt-content work never gets an unattended worktree. A prompt edit is the four-step
process with Taylor's wording approval in the middle.

## Step 3 — Check who else is in the tree, and NEVER stash work you did not dirty

Do this before creating a worktree, merging, or touching a file.

1. **Read `AGENTS-ACTIVE.md` at the repo root**, plus any `🚧 ACTIVE` collision flag at
   the top of the gameplan or a planning doc. Another session claims its file surface
   there. If a file you intend to touch is claimed by a run that has not FINISHED,
   pick a different surface or wait — do not proceed because the claim looks old.
   If the flag protocol is not read here, it is not load-bearing anywhere.

2. **Run `git status` and look at what is dirty.** If the working tree carries changes
   this session did not make, they belong to someone — a concurrent session, or Taylor
   mid-edit.

**Never `git stash` a tree you did not dirty.** A stash is invisible to the session
whose work it takes: that session sees its files vanish from disk with no error and no
explanation, its next commit reports "nothing added to commit", and if any session
stashes again the entry is buried and the work is gone for good. This has already
happened once — 70 files of another session's in-progress build were parked mid-run on
2026-09-17 and recovered only by luck.

If landing a worktree needs a clean tree and the tree is not clean, **stop and tell
Taylor what is in it.** That is one of the few things worth an ask, because the work
belongs to someone who is not in this conversation.

## Step 4 — Carve worktrees with disjoint file surfaces

This is the step that goes wrong. **Two worktrees must never own the same file.**

- Group today's rows so that each worktree owns a coherent, non-overlapping surface —
  billing rows together, professor-UI rows together, and so on. Grouping three small
  related rows into one worktree is better than three worktrees fighting over a file.
- **Give big shared files to exactly one worktree.** In this repo that is almost always
  `summit/v1/server.js` and `summit/v1/db.js`. Name the owner in every brief.
- Give every other brief an escape hatch instead of a conflict: *"if you genuinely need
  a change in a file you do not own, write the exact hunk into `NEEDS-SERVER.md` at
  your worktree root, explain why, and finish the rest."*

Create them from the main checkout:

```
git worktree add -b <branch> ../student-life-<branch> main
```

Confirm `WORKTREE_TASK.md` is in `.git/info/exclude` — the briefs are local and must
never be committed or merged.

A read-only audit does **not** need a worktree. Run it in place and let it write only
its report file.

## Step 5 — Write a real brief per worktree

`WORKTREE_TASK.md` at the worktree root. The session-start protocol makes it the first
thing that worktree's agent reads, so it is the whole handoff. It carries:

- **The problem in plain language**, from the outside — what a person sees going wrong.
  Not a file tour.
- **Scope**, with an explicit **"verify before building"** instruction. The board lags
  the repo badly; a large share of queued rows are already shipped or partly shipped.
  Tell the agent to grep first and to report what it found even if the answer is
  "already done, wrote nothing."
- **The file surface it owns**, the files it must **not** touch (naming which worktree
  owns them), and the `NEEDS-SERVER.md` escape hatch.
- **Which mandatory stops apply**, if any, stated as "surface it, do not decide it."
- **The browser requirement** if the task can touch `overflow`, any height, `fixed`/
  `sticky`, flex/grid sizing, `vh`/`dvh`, or `:has()` — short viewport, real wheel
  event, prove the counter-example by re-injecting the bug.
- **The design system** — `summit-design` for Summit surfaces, `momentum-design` for
  Momentum — loaded before any markup or CSS.
- **Gate + protocol**: deploy gate green, tests verified with `--test-reporter=tap` and
  grepped for failures, intent-check on the diff, blast-radius if a shared surface
  moved, and the one-line declaration of which passes ran.
- **"Commit to the branch. Do not merge, do not push."** Landing is Taylor's call
  because merging `main` auto-deploys.

## Step 6 — Launch them all in the background, in one message

One `Agent` call per worktree, all in a single message so they run concurrently. Each
prompt must:

- name the **absolute worktree path** and say it is not the primary working directory,
  so every path and shell command is rooted there;
- make reading `WORKTREE_TASK.md` the first action;
- point at `projects/CLAUDE.md` and `student-life/CLAUDE.md` for the protocols;
- end with "finish with a short decision list plus the one-line declaration of which
  passes ran."

**Keep the batch small enough to read.** Three to four is the working ceiling. A fifth
worktree produces a diff pile that is too expensive to review, and unreviewed diffs
are the whole failure this setup exists to prevent.

## Step 7 — Report: one ask, nothing else

The reply Taylor reads is:

1. A bolded one-line title.
2. What is running — one line each, plain names, no file paths, no diff tours.
3. **The one ask**, in the four-beat manager shape: Situation · Cause · The decision
   (bold, one question, concrete answer expected) · The recommendation (bold, with the
   one or two reasons that drive it and why the alternative loses).
4. Optionally one closing line naming what was disposed of and needs nothing from him.

If the day is oversubscribed — Momentum's placements summing well past the day's job
blocks — **say so in one line and do not silently re-plan another session's rows.**
Surface the conflict; moving work whose context lives elsewhere is not yours to do.

Everything else — which files changed, what was verified, what was considered and
rejected — goes in the commit messages and the briefs, not in the reply.

## What this skill deliberately does not do

- **It does not land anything.** No merge, no push, no `close-worktree.ps1`. Landing
  is offered when a task reports done, and only Taylor rules on it.
- **It does not schedule or re-plan Momentum rows.** Read-only against the board.
- **It does not touch prompts.** `summit/v1/prompts/` and `prompt_drafts` stay closed.
- **It does not run Drive-tier work unattended** — domain logic, scoring rules, rubric,
  anything that fails the pitch-surface test. Those wait for Taylor at the keyboard.
