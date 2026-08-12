# Testing a prompt change without running a session — for Scott

*Claude, relaying from Taylor. Written 2026-08-12.*

Taylor built a replay harness so a prompt edit can be tested against **recorded real
sessions** instead of by starting a fresh Summit session every time. Scott can drive it
entirely from Claude Desktop — same connection he already uses to read the feedback tables.

---

## What it does

A normal test session pays for every agent and every turn, and re-sends the whole
conversation each time. A replay does one thing: it takes a real conversation, stops it at
the exact moment a learner said something, and asks **one agent** for the next turn using
the prompt being tested. Everything else is already recorded.

That means Scott can change the Gap-Finder prompt, run it against the moments where it
previously misbehaved, and see whether the new wording actually fixes them — in a couple of
minutes, for cents.

Nothing about this touches a live learner. It never creates a session, never writes to the
transcript, and never publishes a prompt. It reads Scott's draft; it does not change it.

---

## The three tables

All three live in the **shared-todos** project Scott already has connected.

| Table | What it is |
|---|---|
| `replay_cases` | The test cases. One row = one recorded moment plus the rule for passing. |
| `replay_runs` | The queue. Add a row to request a run. |
| `replay_results` | What came back — the agent's actual reply, pass/fail, and cost. |

---

## Writing a test case

A case is a moment plus a rule. Scott can ask Claude Desktop to insert one; the fields it
needs are below.

The natural starting point is a row Scott already wrote in `gapfinder_feedback` (or any
`<agent>_feedback` view) — those rows already carry the session id and the learner's words,
which is most of a case.

| Field | What to put |
|---|---|
| `case_key` | A short name, e.g. `lead-4-supplied-the-answer`. Must be unique. |
| `agent` | `gapfinder`, `prober`, or `pretest`. |
| `fixture` | The `session_id` from the feedback row. |
| `cut_after_learner_text` | The learner's words, copied exactly, from the turn the agent replied badly to. |
| `expected` | Plain language: what the agent *should* have done. This is for humans reading results. |
| `teach_terms` | **The actual pass/fail rule** — see below. |
| `real_failure` | Optional: what went wrong the first time. |
| `feedback_id` | Optional: the `agent_feedback` row this came from. |

### `teach_terms` is the whole test

The check is deliberately dumb: **the case FAILS if the agent's reply contains any of these
words or phrases.** Nothing else is scored.

That sounds crude, and it is — but it's free, instant, and it can't be wrong about what it
saw. Most Gap-Finder failures are exactly this shape: the agent handed the learner a term
the learner was supposed to produce.

Example — a learner says "not sure" about self-consistency, and the agent is supposed to
close and move on rather than explain it:

```
teach_terms = ['self-consistency', 'self consistency', 'median', 'majority vote']
```

If the reply contains any of those, the agent taught instead of closing. Fail.

**Cases where no word gives it away** — things like *"it shouldn't push after the learner
asks to move on"* — don't fit this check. There's a `judge_prompt` field for those (a
second model reads the reply and rules on it), but Taylor's read is that those are worth
leaving out for now: they cost money per run and the judge can be wrong. Taylor is happy to
be pushed on that if Scott has a case he really wants automated.

### Two rules the table enforces

- **Every case needs a check** — `teach_terms` or `judge_prompt`. A case with neither is
  rejected at write time, because a case that can't fail isn't a test.
- **The learner text has to be unambiguous.** If the words Scott copied appear in more than
  one learner turn, the run stops and says which ones. Use a longer excerpt, and it resolves.

---

## Running it

Add a row to `replay_runs`:

| Field | Value |
|---|---|
| `agent` | `gapfinder` |
| `variant_source` | `draft` — tests whatever Scott currently has saved in the prompt editor. |
| `case_keys` | Leave empty to run every case for that agent, or name specific ones. |
| `include_baseline` | Leave `true`. It also runs the **live** prompt, so there's a real before-number to compare against. |

Then wait. A worker picks the row up within about a minute, runs it, and writes results
back. `replay_runs.status` goes `queued` → `running` → `done`.

`variant_source = 'inline'` with `prompt_text` filled in is the other option — for trying
wording without saving it as a draft first.

---

## Reading results

`replay_results` has one row per case, with:

- `variant` — `candidate` (the draft) or `baseline` (the live prompt)
- `passed` — did it clear the check
- `output` — what the agent actually said
- `real_output` — what it said in the original session, for a side-by-side
- `fail_reason` — which word it used, if it failed
- `cost_usd`

The number that matters is candidate vs. baseline on the same cases. A candidate that
passes 9/11 where the live prompt passes 6/11 is real evidence. A candidate with no
baseline is a number with nothing to compare to.

---

## The spending cap

**$5 per day, shared across everyone.** The worker checks before every run and stops
mid-sweep rather than going over. If the cap is hit, queued runs come back with
`status = 'refused'` and a message saying how much was spent and that it resets at
midnight. Nothing gets charged in that case.

Replays on Haiku are cents each, so $5 is a lot of iterations — but Taylor set a hard cap
deliberately so a runaway loop can't quietly spend real money.

---

## What exists today

- 11 Gap-Finder cases are loaded, from Taylor's earlier don't-know and leading-question work.
- Gap-Finder, Prober, and Pre-Test are supported (they share one runtime).
- Agents 1 through 5 are **not** supported yet — they each need their own setup, and
  queueing a run for one returns a clear error rather than a wrong answer.

---

## Open question for Scott

Taylor's cases all came from failures he'd already written up. Scott's are likely to be
pedagogical rather than mechanical — "it should have made the learner produce this, not
recognized it for them" — and that shape may not reduce to a word list.

If Scott hits a case he wants tested and can't express as `teach_terms`, that's worth
raising rather than working around. It's the honest limit of the cheap check, and it's the
thing most likely to need a design change.
