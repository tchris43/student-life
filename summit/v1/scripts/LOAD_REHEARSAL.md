# Load rehearsal — will Summit survive a real class?

Summit's busiest day in the last 30 was 22 sessions across 3 users. A CS111 section is
100–200 students arriving in the ~48 hours before an exam. This directory holds the tools
that answer what happens then, and what it costs.

Two questions, two tools. **Neither one spends API budget.**

| Question | Tool | Cost |
|---|---|---|
| What does a class cost? | `cost_per_student.js` | $0 — reads history |
| What breaks, and at what N? | *(harness — in progress)* | $0 — mock mode / Ollama |

---

## `cost_per_student.js` — what a class costs

Derives the per-student bill from the `token_usage` rows already in Supabase. It generates
no load and makes no API calls; the answer was always in the table.

```bash
node scripts/cost_per_student.js                 # 30 days, class of 150
node scripts/cost_per_student.js --days=60 --class=200
node scripts/cost_per_student.js --json          # machine-readable
```

**Strictly read-only.** It issues SELECTs and nothing else, and must never gain a write
path — it reads the table every cost decision rests on.

### The answer, as of 2026-09-01

A 150-student section costs about **$30**. Worst realistic case ~$50, hard ceiling ~$74,
plus ~$1 one-time for the professor's upload.

| | per student | 150 students |
|---|---|---|
| Typical (mean) | $0.19 | **$29.72** |
| Everyone runs long (p95) | $0.32 | $49.62 |
| Ceiling (all at observed max) | $0.49 | $73.73 |

Total real spend across the whole 30-day window was **$54.96**.

### Why it splits probe sessions out from everything else

A probe session — one bound to an uploaded material — is the pilot shape, and it is
**tight**: p50 $0.19, p95 $0.30, max $0.46. A 2.4× spread end to end.

Chat / architect / fluency sessions are a different animal: p50 $0.18 but **p95 $1.11 and
max $3.15**. That is the 65×-the-mean tail the load-rehearsal brief flagged — and it does
not apply to an exam-week probe student, who never opens those surfaces. Mixing the two
populations overstates the class bill several-fold, so the script reports them separately
and projects from the probe population only.

Reassuringly, even that worst session cost $3.15. The tail is long but not expensive.

---

## Three data-quality findings the script surfaces

These are **findings, not fixes** — per the worktree's scope rule, this branch produces a
harness and a report and does not repair what it finds. Each is printed on every run so it
cannot quietly rot.

### 1. A unit test is writing phantom rows into production, right now

`tests/unit/call-model-with-tool-streaming.test.js:28` deletes `TEST_MOCK_ANTHROPIC`, which
disarms the `#227` guard in `token-usage.js`. Local test runs then write the file's mock
fixture — model `claude-haiku-4-5`, usage `{input: 10, output: 20}` — into **production**
`token_usage` with `is_test=false`.

**7,050 such rows as of 2026-09-01 — 75% of the 30-day row count**, and still accumulating
(the count rose by 36 during a single session of writing this script). They carry no real
tokens, so dollar figures are unaffected, but they destroy any calls-per-session, latency,
or throughput read taken off this table. This matters directly for the load harness, whose
whole job is measuring throughput.

The script excludes them by exact fixture signature and reports the count.

### 2. A third of spend is invisible to any per-session query

$18.11 of $54.96 has `session_id = null`. The mechanism is at `server.js:1710`: `endpoint`
and `sessionId` are read from the same options bag, so a call site that omits the label
omits the session too — and `buildUsageRow` then falls back to the **forced tool's name**
for `endpoint`. That is why the unattributed endpoints are all snake_case (`decompose_source`,
`probe_meta`, `triage_leaves`, `concept_tagger`) while attributed ones are kebab-case.

The split is load-bearing for the per-student number:

- **Material-side** ($17.40, 18 carves) runs once per professor upload and amortizes across
  the whole class — **$0.97 per carve**, negligible per student.
- **Learner-side** ($0.72, `probe_meta`) runs per learner turn and belongs in the per-student
  cost even though nothing ties it to a session — **+$0.021/student**, added back explicitly.

Getting this backwards moves the projection by the size of the carve. An endpoint matching
neither list prints a loud `! UNCLASSIFIED` line rather than being folded into a pool on a
guess.

### 3. `calcCost` overstates spend by 92%

`model-prices.json` keys only bare model ids, but `token_usage.model` carries dated ones
(`claude-haiku-4-5-20251001`). `calcCost` does an exact match, misses, and falls through to
`_fallback_model` — Opus 4.6 at $15/$75. Every dated-Haiku row is priced ~15× too high.

Across the window: **`calcCost` reports $105.59 where the true figure is $54.96.** This
script prices by longest-prefix match and prints both, so the gap stays visible.

---

## Caveats on the $30

- **Sample is 34 probe sessions from 14 users** — testers, not 150 strangers under exam
  pressure. Real students may probe longer than Taylor and Scott do.
- **Prices are `model-prices.json` as of 2026-05-04**, unverified against current Anthropic
  pricing. Re-check before funding an org against this number.
- **Caching is upside that is deliberately not banked.** 14.3M cache-read tokens already
  appear in the window, and 150 students hitting the *same* material inside 48 hours should
  cache-hit far harder than this sample did. The real bill is more likely below $30 than
  above it — but that is a prediction, and the harness is where it gets tested.
