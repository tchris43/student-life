# Element-substrate batch A — SPEC + PLAN

Shared todos **#320**, **#328**, **#321** (Scott, 2026-08-25).
Drafted by Claude per the CLAUDE.md rule "Scott-originated todos — draft the spec,
tag every gap". Every `[TAYLOR]` fork below was **ruled by Taylor 2026-08-25** before
any code was written. Open `[SCOTT]` questions are shared-todo **#329**.

Scott is the intent author. Everything not quoted from him, entailed by him, or read
out of the repo is a question, not a fill.

---

## Why these three ride together

They speak one vocabulary — the `scoring_path` element substrate #276 already put in
the codebase. All three touch the same four surfaces: the `decompose_source` tool
schema, the session brief forward-copy, A3's per-turn emissions, and A4's
`record_score`. Building them separately means editing those files three times.

**Build order: #320 → #328 → #321.** #321 is last because it cannot go live until
Scott's A4 prompt cuts over with it, so finishing it early only creates dark code.

---

## #320 — the Decomposer mints the open question

### WHAT

Two new fields on the decomposition the Decomposer emits:

1. `open_question` — one string per unit, sibling of `scoring_path` / `scoring_n`.
2. `element` — one string per derivable step inside `scoring_path`.
   `[SCOTT #329 Q1]` — the steps already carry `prompt` and `canonical`; what the
   third string holds is unresolved. Claude's read: the plain-language NAME of the
   element. **Not built until Scott answers** — a wrong guess here is a schema
   change to the carve contract.

Agent 3 opens every principle on `open_question` verbatim. It never authors its own.

### WHY

A3 runs on Sonnet, live. The Decomposer runs on Opus, offline, holding the full
element set and the dependency map. The open question is the hardest and most
important question in the session, so it gets minted once, offline, and locked.

Scott's failure case, verbatim: session 67eab3f1, msg 17566 — A3 improvised
*"Who is speaking in vv. 9-10, and what are they doing?"* for Isaiah 45 movement 3.
One element, an identification, on a movement holding five. The learner never had
the movement's first element in play.

**The obvious implementation is explicitly wrong.** Treating `open_question` as
optional with an A3 fallback violates "the open question is the fixed entry, never
authored live."

### ACCEPTANCE CRITERIA

- **Given** a master whose units all carry `open_question`, **when** a session
  synthesises, **then** each principle in the brief carries its unit's
  `open_question` verbatim.
- **Given** a carve where any unit omits `open_question`, **when** the Decomposer
  returns, **then** the whole carve is rejected — not that unit, the carve.
- **Given** any gameplan, **when** A2's tool schema is built, **then**
  `open_question` is absent from it.
- **Given** a scoped re-carve, **when** it emits a grafted node, **then** that node
  carries `open_question`.

### FAILURE CASES

- **A master carved before this field existed** (every master in production today).
  `[TAYLOR — RULED]` The rejection fires at **decompose time only**. Existing
  masters keep A3's current behavior until re-carved. A session-start gate would
  brick every project in production the moment this deploys.
- **Architect curation.** Nothing to do: it never re-emits the decomposition, so
  the question rides on the persisted node. Verified — `lib/architect-mode2.js`
  has no decomposition handling.
- **A2 authors a competing question.** Prevented by the strip, not by instruction.
  Two answer keys for one principle is worse than none.

### PLAN

| Change | File |
|---|---|
| `open_question` on the unit, beside `scoring_path` | `schemas/master_gameplan.json` |
| Add to the carve's required set | `lib/decompose-tool-schema.js` |
| Reject a master missing it on any unit | `lib/master-gameplan-schema.js` |
| Forward-copy onto the principle | `lib/element-substrate-brief.js` |
| Delete from A2's tool schema | `server.js` (`getGameplanTool`) |
| Tier-language strip in the posture description | `schemas/gameplan.json` |

`prompts/agent2.md` carries the same tier-language literal but is **Scott's file** —
left to him.

---

## #328 — the elements-generated token

### WHAT

A new per-principle token counting how many of the principle's derivable elements
the learner has **produced** so far. Climbs from 0 toward `n`. Emitted by A3 every
turn, parsed and persisted server-side, renders a within-principle progress bar.

`[SCOTT #329 Q3]` — the literal token syntax. Claude proposes an angle-bracket
`g/n` marker after the existing hidden progress marker. **The parser is built
tolerant of the final choice**; the prompt half is Scott's.

`[SCOTT #329 Q4]` — Scott's own open question: live read or confirmed-only.
Claude's recommendation, built against: **A3's live read, treated as a hypothesis.**
The scorer's `k` at close stays authoritative and may be lower. The card shows the
scorer's number, never the bar's.

### WHY

There is no honest within-principle progress signal, and the obvious candidate is
backwards. The `<k/n>` posture slot counts elements *in play*, and it **falls** as
the learner struggles and A3 isolates fewer of them.

Scott's numbers: in the Isaiah 45 arc-1 run, at msg 17559 the learner had generated
4 of 5 elements. Posture read **2/5** — it had fallen 5/5 → 4/5 → 3/5 → 2/5 as A3
descended. A bar on posture reads nearly empty at the learner's strongest moment.

Generated-count and posture move in opposite directions. Only the generated count
is an honest position.

### ACCEPTANCE CRITERIA

- **Given** A3 emits the token, **when** the turn streams, **then** the learner sees
  a within-principle bar at `g/n` and no raw token in the prose.
- **Given** a turn where the count would fall, **when** it is parsed, **then** the
  stored value holds at its previous maximum and the disagreement is logged.
- **Given** the principle marker advances, **when** the next turn parses, **then**
  the count restarts at 0 for the new principle.
- **Given** a client that does not know the token, **when** it renders, **then**
  nothing breaks and no marker leaks into the prose.

### FAILURE CASES

- **A3 emits nothing** (older prompt, or a salvaged turn). No bar movement, no
  error. Same posture the `n/N` marker already takes.
- **`g > n`.** Clamp to `n`, log.
- **Count falls.** `[TAYLOR — RULED]` Clamp forward and log. The clamp is a floor,
  not a cure — a repeated disagreement means Scott's prompt needs the fix.
- **Bridge Forward mid-turn.** Reset is keyed off the principle marker advancing,
  which is the only signal that means "new principle."

### PLAN

`[TAYLOR — RULED]` **Parse and persist server-side**, wire only the bar for now.
Scott names four uses; three of them need the stored series, and reparsing old
transcripts to recover it later is the expensive version.

| Change | File |
|---|---|
| Parse the token off A3's stream, clamp, persist | `server.js` |
| Per-turn generated-count series | new migration |
| Within-principle bar; strip the marker from display | `public/index.html` |

---

## #321 — the backend computes the score

### WHAT

Compute the session score from the parts A4 emits. **The computed number is the
score** — what persists, what the learner sees, what the professor sees.

Scott's formula, verbatim:

```
score = round(100 x [0.70 x (SUM_k / SUM_n) + 0.30 x (j/m)])
```

Renormalised to `round(100 x SUM_k/SUM_n)` when no transfer response was posed.
`SUM_k/SUM_n` pools `principle_scores`; `j/m` is a new optional `application_score`.

### WHY

Scott's evidence: session 67eab3f1 emitted `principle_scores` summing to 8/18 —
44% coverage — then typed **62**. Two other Isaiah sessions, at 67% and 71%
coverage, also stored **62**. The number had decoupled from the counts and drifted
to a familiar-feeling value.

The counting engine already produces the real measurement. Computing from it is what
makes the score reproducible, and it is the only way to enforce A4's own rule —
*"if your score would come out identical across sessions of visibly different
quality, the score is wrong."* A model cannot hold itself to that. A formula can.

Target, from Scott: 8/18 coverage with 1/4 transfer gives **39**, not 62.

### ACCEPTANCE CRITERIA

- **Given** `principle_scores` and `application_score`, **when** a session scores,
  **then** the stored score equals the formula, hand-recomputable from the row.
- **Given** no transfer response, **when** it scores, **then** the score is coverage
  alone — **not** coverage x 0.70, which would wrongly cut it to 70% of itself.
- **Given** a computed row, **when** it persists, **then** `rubric_version` marks it
  computed; a legacy row keeps the old version.
- **Given** any computed row, **when** it persists, **then** A4's typed number is
  recoverable from the row for drift-watching.

### FAILURE CASES

- **Transfer response absent.** Scott: *"frequently ABSENT — this is normal, not an
  error."* Renormalise. Never treat as `0/m`.
- **`principle_scores` absent** (no scoring path, degraded row). Legacy path,
  untouched. Scott's instruction.
- **`SUM_n == 0` or `m == 0`.** `[TAYLOR — RULED]` Not covered by Scott. Treat as
  "no element set": fall back to the typed score and log. **Not 0** — a 0 tells the
  learner they produced nothing when the truth is we could not measure.
- **Salvaged row.** `[TAYLOR — RULED]` Compute from whatever parts survived; if
  they are gone, legacy path. `_degraded` already marks those rows.

### PLAN

`[TAYLOR — RULED]` **`rubric_version` goes per-row.** It is a single global constant
(`server.js:5827`) read at seven sites across `server.js` and `db.js`. A global bump
stamps `v2-computed` on rows that fell back to legacy and were never computed —
which defeats the entire reason Scott wants the bump. **This moves a shared surface
with seven consumers: it earns a blast-radius pass and a contract test.**

`[TAYLOR — RULED]` **A4's typed number is kept, unused,** as `_score_model_typed`,
applied *after* Ajv — `SCORING_TOOL_SCHEMA` is `additionalProperties:false`, the same
constraint `_degraded` works around at `server.js:6227`. Nothing renders it, nothing
computes from it. It exists so a query weeks from now can answer "how far off was the
model each time?" Discarding it means never learning the prompt is drifting.

| Change | File |
|---|---|
| `application_score {j,m}`, optional | `server.js` (`SCORING_TOOL_SCHEMA`) |
| Compute; override; stash the typed number | `server.js` (`scoreSession`) |
| Per-row rubric version | `server.js`, `db.js` |

### DEPLOY GATE (Scott's, and it is the right way round)

The new A4 prompt must **not** go live until the backend computes and accepts
`application_score`. Ship the prompt first and it emits a field the schema rejects —
and because `record_score` is a **forced tool call**, a rejected field means **no
score is written at all**. The learner finishes a session and gets nothing. Exactly
the bug #290 fixed for `starting_point`.

Scott's acceptance test: on the next Isaiah session after cutover, hand-recompute the
formula from the emitted parts and confirm the stored score matches.

---

## The honest floor

This front-loaded every decision with a **visible fork**. It does not catch the one
where the obvious default is wrong only because of Scott's pedagogy — the correlated
residue no layer here reaches.

Two rulings still land after the code, and they are real calls, not a formality:

1. the **intent-check decision-list** on the diff, and
2. the **blast-radius list** for `rubric_version` (seven consumers).
