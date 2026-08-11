# Decompose gate — spec / hand-off

**Shared-todo:** #263 (Scott, open)
**Date:** 2026-08-11
**Author:** Taylor (every ruling below) / Claude (relay + failure enumeration)
**Status:** rulings settled, unbuilt

> This document records Taylor's rulings from the 2026-08-11 session. It does not
> invent intent. Where something was NOT ruled it says so explicitly rather than
> filling the gap.

---

## Why this exists

As of commit `30cffb7` (#256) the Master-Decomposer runs in the **background** the
moment a source file lands on a project — debounced 15s, headless, no learner
conversation in scope. Nothing on screen tells the learner it is happening.

#263 asked for a visible "decomposing" state. Investigating it surfaced two facts
that turned a UI ticket into a behavior change:

1. **The browser has no signal.** `db.getProject` selects `master_gameplan` but not
   `master_decomposition` (`db.js:1811`), and `GET /api/projects/:id`
   (`server.js:6647-6678`) adds probe status and completion but nothing about the
   carve. A page cannot distinguish *decomposing* from *done* from *dead*.
2. **A failed carve is invisible.** `runProjectDecompose` logs and returns
   `{ ran: false, reason }` without writing anything
   (`lib/decompose-runner.js:190-206`). Only success writes. So "no
   `master_decomposition` yet" means in-flight *or* dead, indistinguishably,
   forever.

**Taylor ruled 2026-08-11: gate the session on a successful carve.** This reverses
the warm-start posture in the runner's own header
(`lib/decompose-runner.js:19-23` — "if this background run never happens, dies
mid-way, or loses its process to a deploy, the Architect stage still decomposes on
demand"). That fallback is what made a failure cheap. Gating makes it expensive, so
retry and failure-reporting are **part of this spec, not follow-ups**.

---

## WHAT

### The gate

No session may start on a project until its carve has succeeded.

Enforced **server-side** in the `/api/chat` dispatch — not merely hidden in the UI.
A hidden-button-only gate is not a gate.

**Scope of the gate (Claude's assumption, Taylor flagged it as correct):** it applies
only to projects with **no `master_gameplan` yet**. Every project created before #256
has no `master_decomposition`, so a blanket gate would lock every existing learner out
of their own course on deploy.

### Failure recording

The runner must record every terminal outcome. Today it records only success.

| field | meaning |
|---|---|
| `decompose_status` | see state list below |
| `decompose_reason` | the runner's own `reason` string, verbatim |
| `decompose_attempts` | incremented per run, including auto-retries |
| `decompose_updated_at` | so a stale `running` row is detectable as process loss |

A run that **starts** sets `running`. This is what makes process loss visible: a
`running` row whose `decompose_updated_at` is far in the past lost its process and
nobody will ever finish it.

### Retry

- **Transient bucket:** the server auto-retries **twice, with backoff**, before the
  learner ever sees a failure. A 429 retried at ~30s almost always clears.
- **After that:** `POST /api/projects/:id/decompose/retry`, learner-triggered.
- **Actionable and internal buckets never auto-retry.**

**A retry is always a full restart from chunk 0.** There is no mid-run persistence —
`accumulated[]` is an in-memory array (`lib/decompose-runner.js:133`). On a long
source that is the entire Opus cost again, per attempt. This is a known cost, not an
oversight; it is the reason the transient auto-retry is capped at two.

### The three buckets

Taylor ruled the sort 2026-08-11.

**Transient — retry, learner sees "try again":**
`model_failed` · process loss (no reason recorded — a stale `running` row) ·
`precheck_read_error` · `source_read_error` · `store_failed` · `no_tool_call` ·
`empty_decompose`

**Actionable — the learner must change something:**
`truncated` · `decomposition_invalid`

Both mean the material is too large or too tangled for one carve. Message should say
so plainly and point at splitting the material or removing a file. Nothing else in
the runner's vocabulary is the learner's fault.

**Internal — our config bug; MUST NOT show a retry button:**
`no_prompt` · `validator_unwired` · `flag_off` · `context_failed`

Retrying these loops forever. They should read as "something is wrong on our end"
and alert us. Taylor called this the bucket he most wanted right: it is the
difference between a learner clicking retry twice and clicking it thirty times.

---

## The contract the frontend codes against

On `GET /api/projects/:id`:

```
decompose: {
  state:     'not_started' | 'running' | 'ready'
           | 'failed_retryable' | 'failed_actionable' | 'failed_internal',
  reason:    string | null,   // the runner's raw reason, for our debugging
  attempts:  number,
  canRetry:  boolean          // false for actionable+internal; the UI never
                              // renders a retry button on false
}
```

**The field being absent means the frontend renders nothing.** This is load-bearing
for deploy ordering: the `public/` half can ship before the server half without
showing a learner a state that does not exist.

---

## Acceptance criteria

**AC1** — Given a project with a source and no successful carve, when the learner
tries to start a session, then the server refuses and the UI shows the blocked state.

**AC2** — Given a project created before #256 (has `master_gameplan`, no
`master_decomposition`), when the learner starts a session, then it starts normally.
The gate does not apply.

**AC3** — Given a carve that fails with `model_failed`, when it is the first or
second attempt, then the server retries after a backoff and the learner sees only
"still working."

**AC4** — Given a carve that fails with `model_failed` three times, when the learner
loads the project, then they see a retry button and a plain-language message.

**AC5** — Given a carve that fails with `truncated`, when the learner loads the
project, then they see what to change about their material — and no retry button,
because retrying will not help.

**AC6** — Given a carve that fails with `validator_unwired`, when the learner loads
the project, then they see an our-end message and no retry button, and we are
alerted.

**AC7** — Given a carve whose process died mid-run, when the learner loads the
project, then a stale `running` row is reported as `failed_retryable` — not as a
spinner that never resolves.

**AC8** — Given the server half is not yet deployed, when the frontend loads a
project, then the `decompose` field is absent and no decompose UI renders at all.

---

## Failure cases NOT ruled

Carried forward honestly rather than decided by Claude:

- ~~**A second source uploaded to a project mid-carve.**~~ **RULED 2026-08-11: re-carve.**
  The debounce only coalesces uploads until the carve *starts*; a file landing after
  that hit `already_in_flight` and was dropped, so the run finished, wrote `ready` for
  the old source alone, and the gate opened on a course silently built from half the
  learner's material. The finishing run now checks a pending-re-carve marker and goes
  again (bounded at two extra passes, since each is a full-cost re-run).
  Taylor's framing: **uploading everything up front is the intended flow** — this is
  the safety net for when it isn't, not a workflow to encourage. A future UX pass
  should say so at the upload point.
  *Known limit:* the marker is in-process, so on a multi-instance deploy an upload
  taken by a different instance than the one carving is still missed.
- **Two browser tabs both pressing retry.** `_inFlight` is an in-process Set and
  explicitly not a distributed lock; on a multi-instance deploy both can run.
- **What "alert us" means** for the internal bucket — no channel was named.
- **Cost ceiling.** Nothing caps total spend across repeated learner-pressed
  retries on a large source.

---

## File surfaces

**Server half:** `lib/decompose-runner.js` (status writes, auto-retry), `db.js`
(status accessors, `getProject` select list), `server.js` (the `/api/chat` gate, the
retry endpoint, the `decompose` field on the project GET), a migration for the four
columns.

**Frontend half:** `public/` only — the blocked state, mirroring the existing
`pollProbeReady` wait-and-poll pattern in
`public/onboarding/dashboard.html:1207`.

> ⚠ **Check for an existing loader before building one.** `public/index.html`
> already carries a decompose loader wired to the `decompose_progress` SSE event
> (2026-08-05, `AGENT-FLAG: decompose-progress-ui`). That one covers the *in-handler*
> decompose during the design chat, not this background run — but it is the same
> visual language and should be reused, not duplicated.
