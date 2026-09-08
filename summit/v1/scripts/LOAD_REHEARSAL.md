# Load rehearsal — will Summit survive a real class?

Summit's busiest day in the last 30 was 22 sessions across 3 users. A CS111 section is
100–200 students arriving in the ~48 hours before an exam. This directory holds the tools
that answer what happens then, and what it costs.

Two questions, two tools. **Neither one spends API budget.**

| Question | Tool | Cost |
|---|---|---|
| What does a class cost? | `cost_per_student.js` | $0 — reads history |
| What breaks, and at what N? | `../tests/tools/loadtest/` | $0 — mock mode |

---

# Part 2 — the concurrency ramp

**Answer up front: Summit handles 100 concurrent students cleanly. At 150 it still
finishes every session, but it gets slow *and it silently loses transcript
messages* — and separately, a rate limiter would block a whole class sharing one
campus network long before any of that matters.**

## How to run it

```bash
# 1. local stack (WSL Docker) -- see "The environment" below
bash tests/tools/loadtest/start-server.sh     # separate terminal

# 2. seed, ramp, clean up
node tests/tools/loadtest/seed.js --students=150
node tests/tools/loadtest/loadtest.js --ramp=10,25,50,100,150
node tests/tools/loadtest/cleanup.js
```

Useful flags: `--turns=8`, `--ips=shared|distinct`, `--settle=8000`, `--recovery-wait=20000`.

## Results

Eight turns per student, mock mode, students on distinct IPs.

| N | wall | completed | turn p50 | turn p95 | finish p50 | event loop p95 | integrity |
|---|---|---|---|---|---|---|---|
| 10 | 1.5s | 10/10 | 134ms | 172ms | 215ms | 33ms | clean |
| 25 | 3.2s | 25/25 | 311ms | 373ms | 510ms | 68ms | clean |
| 50 | 5.3s | 50/50 | 500ms | 562ms | 946ms | 117ms | clean |
| 100 | 13.2s | 100/100 | 1149ms | 1596ms | 2042ms | 328ms | clean |
| 150 | 56.2s | 150/150 | **6059ms** | 8682ms | 6069ms | **1517ms** | **42 messages lost** |

### The knee is between 100 and 150

Everything completes at every level — nothing crashes, nothing wedges. But the
curve breaks sharply after 100: wall time goes 13s → 56s for a 1.5× load
increase, and a learner's turn goes from ~1s to ~6s.

### What bends first: the Node event loop, not Postgres

Event-loop lag (measured from outside, as a learner would feel it) climbs
33 → 68 → 117 → 328 → **1517ms p95**, while `/result` — a simple indexed read —
stays under 660ms even at 150. The database is keeping up; **the single Node
process is the constraint.** That points at horizontal scaling (more Render
instances) rather than database tuning, and it is the more useful answer because
it is cheap to act on.

### Corrupt, not just slow — the finding that matters most

At N=150, **42 of 2,400 messages (1.75%) never persisted**, across 14 of 150
sessions (9.3%). `sessions.message_count` counted turns whose `messages` rows do
not exist, and the gap is still there long after the run — this is not a sampling
race.

The cause is visible in the server log: `TypeError: fetch failed` on Supabase
calls under concurrency. Turn persistence is **fire-and-forget**
(`db.recordChatExchange`), so the write fails, nothing retries, nothing alerts,
and the learner's turn returns 200 as though it saved.

This is the same shape as the transcript losses that hit production three times
before (migrations 033 and 047): a silent write failure with no signal. **A
student would finish a scan and be scored on an incomplete transcript, and
nobody would know.** Slow is survivable in a pilot; this is not.

**Honest scope:** the *mechanism* — unretried fire-and-forget writes failing
silently — is architectural and real. The *rate* (1.75%) is specific to this rig,
where the Node process reaches Supabase over a Windows→WSL network hop. Do not
quote 1.75% as a production number; do treat the silent-loss path as real.

### Recovery is genuinely good

Zero sessions stuck in `probe_v2_scoring` at any concurrency, at every level,
before or after the idle window. The scoring lease (`atomic_begin_scoring`) held
under 150 simultaneous finishes with no double-scoring and no wedged claims.
This was the failure most expected going in, and it did not happen.

## The biggest pilot risk is not capacity — it's the rate limiter

`server.js:609` limits `/api/chat` to **30 requests per minute per IP**, and
`server.js:162` sets `trust proxy: 1`, so it keys on the real client address.

- **Students on their own networks** (home wifi, cellular): each has their own
  budget. A scan uses ~11 requests. No problem.
- **Students sharing one address** (campus NAT, one lecture-hall wifi): the
  *entire class* shares 30 requests per minute. A 150-student section doing
  8-turn scans needs ~1,650 requests. At 30/min that is nearly an hour of
  budget — and `express-rate-limit` **rejects**, it does not queue.

Run with `--ips=shared` and every turn past the first few returns 429. That was
the first thing this harness found, before any capacity question.

**Whether this bites depends on a fact nobody has checked: does the target campus
NAT its students behind a small number of public addresses?** That is worth
answering before a pilot, and it is a question for the university's IT, not code.
This is a finding, not a fix — a fix means keying the limiter on user id rather
than IP, which is a scoped change with its own review.

## The environment, and why it looks unusual

Docker Desktop 4.64.0 on this machine crash-loops initializing its Inference
manager (it tries to bind a unix socket at a Windows path) **even with
`EnableInference=false`**. So the stack runs on Docker Engine inside a WSL2
Ubuntu distro, with no Docker Desktop involved. That is why `lib.js` reaches psql
through `wsl → docker exec`, and why `SUPABASE_URL` is written as `http://wsl:54321`
(the WSL address changes on every restart, so it is resolved live).

**Hold the distro open for the duration of a long run.** WSL terminated the distro
mid-run — taking Postgres with it — during a 10-minute window when the harness
made no `wsl` calls. That produced a spectacular fake result (0/150 completed,
613s wall, Postgres unreachable) that was entirely the test rig. Keep a
`wsl -d Ubuntu-24.04 -u root -- sleep 3000` running alongside.

## What this run does NOT cover

- **Mock mode returns instantly.** Every timeout, lease-expiry and queue-depth bug
  that needs a call to actually take seconds is invisible here. The Ollama tier
  (`LLM_PROVIDER=ollama`, also free) is where those live, and it has not been run.
- **`token_usage` is not exercised.** `TEST_MOCK_ANTHROPIC=1` routes those writes
  to CSV (the #227 guard), so the per-insert `trg_token_usage_is_internal`
  trigger — a plausible bottleneck — never fired.
- **Laptop numbers, not Render numbers.** The ordering of what breaks first is
  architectural and transfers; the absolute N does not.
- **No real API calls were made, and nothing touched production.**

## Four rig artifacts caught before they became findings

Recorded because each one initially looked like a real result:

1. **Sessions accumulated across ramp steps**, so later steps re-entered earlier
   sessions (`/start` resumes rather than mints). Fixed with a per-step reset.
2. **Integrity sampled before writes settled**, reporting corruption at one
   concurrency and clean at the next purely on timing. Fixed with a settle window.
3. **Synthetic IPs reused across ramp steps** inside one 60-second rate-limit
   window, producing 429s at N=100/150 that looked exactly like a capacity
   ceiling. Fixed by allocating from `198.18.0.0/15` per request.
4. **WSL terminated the distro mid-run**, described above.

Whenever the harness and the system can both explain a number, assume the
harness first.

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
