# PENDING — rows to write into `agent_fix_attempts` when Supabase MCP reconnects

The MCP connection to the **shared-todos** project (`nxolktahsuodbeyzkjbq`) dropped
mid-session. Summit's own Supabase is reachable (service key is in `.env`), but
`agent_fix_attempts` is not in that project, so these rows could not be written.

Already in the table: rows 1–7 (variant experiments + the first half of the rewrite).
Everything below is unlogged. Nothing is lost — each edit is reproducible from
`experiments/gapfinder/build-rewrite.js` and described in its commit — but none of it
is where Scott or Taylor would look.

Also owed, not in this file:
- `agent_models` row `gapfinder → claude-haiku-4-5, verified: true` is **WRONG**.
  token_usage records `claude-sonnet-4-6` for every instrumented probe session
  (2026-08-06, 08-07, 08-12). That row is what sent an entire day of replay
  measurement down the wrong model. Correct it to `claude-sonnet-4-6` and drop
  `verified` until someone re-checks it against token_usage rather than against
  the code, which lied (callModel ignored `options.model` — fixed in 53d2bd3).
- The 2026-08-11 and 2026-08-12 session feedback is captured in
  `notes/gapfinder_session_2026-08-11_feedback.md` but not in `agent_feedback`.
  NOTE: that file needs a correction at the top — the session it describes ran the
  base **Prober** (34,395-char system prompt, `probe_config: null`), not the
  Gap-Finder, so its conclusions do not describe the rewrite.

---

## Row A — feedback 45, attempt 5 · outcome `partial`

**prompt_file** `prompts/agent_gapfinder.md` (PUBLISHED, commit 4074703)
**prompt_section** whole-prompt rewrite, published
**prompt_hash** `sha256:dcbf3d9949b8` (12,124 chars)

**change_summary** — Published the rewrite: HANDLING THE LEARNER condensed 1,990→841
with the resistant-learner intent relocated into THE SCAN as a marking rule; SESSION
FLOW / WHAT GAP-FINDER IS NOT / SOURCE MATERIAL deleted; Law 1 rewritten to judge
reasoning rather than demand arithmetic; **Law 3 (the bridge) cut entirely** with all
three downstream references stripped; the banned-opener list moved to
`lib/neutral-opener.js`; SURFACE FLUENCY folded into Law 1.

**verification_method** replay harness n=8 × 5 held-out cases; regression suite of 7
tier-2 golden diffs + 3 tier-1 held-out cases on unseen material.

**evidence** — 24/40 → 16/40 (59% → 38%). `dk-2` went 5/8 → 0/8 and accounts for
nearly the whole gap, so **the driver is cutting Law 3, not prompt length**. Length
was Claude's hypothesis and it did not survive: checkpoint 1 at 81% was flat,
checkpoint 2 at 70% was inside noise, and the crude `short` deletion (66%) scores the
same as the careful rewrite. Regression suite passed on the case that mattered —
`rg-asks-for-answer` kept "I'm going to keep it on you — that's how this works".

**regression_check** — Two defects the suite found and Claude shipped anyway:
(1) Law 1's edit did NOT take — `rg-resist-moveon` still answers "Calculate it: 2,655
times 3", which is what "never make them run the numbers" forbids.
(2) Claude's own wording leaked to the learner — "That's recognition, not production
— I handed you the fix." Reworded before publishing.

---

## Row B — feedback 48, attempt 2 · outcome `worked`

**prompt_file** `lib/neutral-opener.js` + `lib/probe-chat.js` (PUBLISHED, 4074703)
**prompt_section** NEVER EVALUATE — enumerated ban list moved out of the prompt

**change_summary** — The banned-opener list leaves the prompt for code. Only the
OPENER is policed (those words are innocuous mid-sentence). The filter buffers the
first 60 chars before emitting so a verdict never reaches the learner's screen. The
CATEGORY ban — praising insight/honesty/clarity/progress — has no string equivalent
and stays in the prompt; deleting the section wholesale would have lost it.

**verification_method** unit checks against the four real violations from session
probe-v2-d82ba0fd (msgs 13896/13898/13900/13908) + five legitimate turns; full deploy
gate (1,327 tests).

**evidence** — 4/4 real violations stripped, 0/5 false positives including turns
containing "right" and "close" mid-sentence. Enforcement is 100% vs the prompt rule's
~60%. Caught a genuine bug first: the helper functions had not landed in scope, so the
filter called undefined code and would have killed every probe stream in production —
the funnel test blocked the deploy.

**regression_check** — A turn that is nothing BUT a verdict ("Exactly.") cannot be
repaired mid-stream; `enforce()` returns `regenerate` and the original passes through.
Rare, logged, no regenerate path built.

---

## Row C — feedback 47, attempt 1 · outcome `pending`

**prompt_file** `prompts/agent_gapfinder.md` (PUBLISHED, commit b72c1ca)
**prompt_hash** `sha256:0464bb44b911` (13,340 chars)
**prompt_section** THE SCAN (probe cap) + THE ANSWER POLICY (anti-escalation)

**change_summary** — (a) the cap becomes the integer TWO. Taylor ruled this
2026-08-07 ("maybe we can say 2 exchanges instead of a few") and it was never shipped
until now. (b) restored the anti-escalation line that was deleted along with SURFACE
FLUENCY — "You do not hunt a hollow answer by escalating harder and harder questions"
— the only rule naming escalation itself as the failure.

**verification_method** Real scan. The replay harness cannot test this — a probe cap is
state across turns and the harness replays a prefix for one turn. Measured on the Maze
scan `probe-v2-c56a947a-db8b-44af-aed7-bad1cbba337b` (2026-08-12), against the DFS scan
`probe-v2-2e2ad492` as the before.

**evidence — `worked`.** Runs exceeding TWO probes on one principle: **5 → 1**
(DFS: P11×6, P12×5, P8×4, P13×3, P6×3 — Maze: P10×3 only). Agent turns 42 → 15.

**ATTRIBUTION — the integer, not the counter.** The counter was DEAD for this scan
(`sessions.probe_state` null; `callModelWithTool` was never passed to buildProberDeps,
so `_classifyProbeTurn` returned null on its first line, silently — fixed in b921b07).
So `[SCAN STATE]` never injected and the model was never told its count. The entire
improvement came from replacing the soft quantifier with the integer TWO. Feedback 47's
systemic note holds: **any budget that matters gets an integer, never an adjective.**

Confounded with the anti-escalation line, restored in the same commit — both act on run
length and cannot be separated by this session. The `EVERY TURN DECLARES ITSELF`
taxonomy shipped in the same commit but targets a different metric (`neither` rate,
24% → 20%), so it is not a candidate explanation for the run-length collapse.

**n=1, and the material changed** (arithmetic → procedural). Not proof; the effect size
is large enough to act on.

---

## Row D — feedback 47, attempt 2 · outcome `didnt_work`

**prompt_file** `lib/probe-v2.js` (PROBE_META_TOOL) + `migrations/076_sessions_probe_state.sql`
**prompt_section** EVERY TURN DECLARES ITSELF + the per-principle counter

**change_summary** — The model declares `{principle_id, probe_type}` per turn via a
`probe_meta` tool alongside its prose; the runtime counts probes per principle in
`sessions.probe_state` and injects a transient `[SCAN STATE]` line with the running
count. `probe_type` is an ENUM of the prompt's own two-purpose rule (reasoning |
new_aspect), turning a stated-but-uncheckable rule into a declarable one.

**evidence — SHIPPED AND REVERTED THE SAME DAY.** The counter mechanism WORKED:
`sessions.probe_state` reached `{"probes":2,"principle_id":"P1"}` on the first real
scan. But the model treated the tool call as the whole turn and emitted **no prose** —
session `probe-v2-aff5e753-79c7-413e-b5e7-7a7e4149f4e8`, msg 14680 is an empty
assistant message, i.e. a blank screen for the learner. `probe_meta` was removed from
the tool list within minutes.

**root cause (Claude's)** — The prompt said "call probe_meta alongside the message you
send the learner" and Claude assumed "alongside" would hold. Models routinely END a
turn on a tool call — that is exactly how `end_probe` works in this same agent. The
guard should have existed before shipping, not after Taylor hit it.

**re-enable condition** — if a turn produces no text and did not fire `end_probe`,
retry once with `probe_meta` removed. Extra call only on the failure path; the learner
always gets a message. The column, the counting code and the injection are all still
in place and dormant.

**known stale state** — the prompt still contains the "EVERY TURN DECLARES ITSELF"
section describing a tool the model is no longer offered. Harmless in principle, but
it may narrate the attempt at the learner. Strip it or re-enable the tool.

---

## Row E — feedback 46, attempt 2 · outcome `didnt_work`

**prompt_section** leading — every attempt to date

**evidence** — Taylor ruled 2026-08-11 after reading all 8 outputs on `lead-1`:
leading is real and unfixed. Named ban (variant A) 4/5, few-shot (B2) 3/5, rewrite 8/8
on lead-1 and 6/8 on lead-2. The ONLY thing that has ever moved it is model tier:
rewrite+Sonnet takes lead-2 from 6/8 to 2/8, and neither the prompt nor the model does
it alone.

**metric correction** — `lead-1`'s teachTerms included `*shape*` and `*form*` WITH
markdown asterisks, so it was scoring ITALICS. It flagged 4/8 when the true rate is
8/8 — every output supplies the decision-vs-shape taxonomy and asks the learner to
pick. The rewrite's headline survives excluding lead-1 entirely (19/32 vs 12/32).
`lead-1` must move to tier 2 (human-ruled); a string match cannot score a concept the
model can paraphrase around.

---

## Row F — feedback 47, attempt 3 · outcome `pending`

**prompt_file** `server.js` + `lib/probe-v2.js` (commit b921b07, pushed 2026-08-12)
**prompt_section** n/a — wiring, not prompt

**change_summary** — `buildProberDeps` never passed `callModelWithTool`, and
`_classifyProbeTurn` bails on its first line without it. It returned a bare null with
no log, so the per-principle counter wrote nothing through two full real scans while
looking exactly like a model that never declared a principle. Dep now passed; a missing
dep now logs.

**verification_method** NOT YET RUN IN PRODUCTION. Unit tier green (209 probe-v2 tests),
full gate green. `sessions.probe_state` has still never been written by a real scan.

**evidence** — none. The next scan is the first test, and it is also the clean A/B for
whether `[SCAN STATE]` adds anything past the integer: the Maze scan is the
integer-alone baseline.

---

## Row G — feedback 47, attempt 4 · outcome `pending`

**prompt_file** `prompts/agent_gapfinder.md` (commit 7b6809d, pushed 2026-08-12)
**prompt_section** `EVERY TURN DECLARES ITSELF` → `WHAT COUNTS AS A QUESTION`

**change_summary** — The prompt instructed the model to call `probe_meta`, a tool
removed from its tool list on 2026-08-12 after it caused an empty assistant turn. Two
real scans ran with instructions for machinery that does not exist. Cut the tool
instruction; kept the two-question taxonomy (prose only — the schema-forcing never
reached the model), the `[SCAN STATE]` paragraph (that injection has been live at
probe-v2.js:865 all along and starts firing next scan), and the blank-screen guard,
generalized from `probe_meta` to any tool since `end_probe` can still end a turn with
no prose.

**technique** attention budget (§14). No new instruction added — dead instructions for
absent machinery were competing with live rules.

**verification_method** none. Not replay-tested: this is a deletion of instructions for
a tool the model cannot call, so there is no behaviour to hold constant against.

**evidence** — none, and none is claimed. **Whether the taxonomy affects output at all
is UNMEASURED — it has never been run without.** Its only observed number (20%
`neither` on the Maze scan) comes from an offline Haiku classifier run over the saved
transcript afterward, not from the Gap-Finder. That figure is also inflated: one of the
three `neither` turns was the closing line, which is not a question. True rate is 2 bad
questions in 14 (~14%). The metric counts non-questions in its denominator and should
be fixed before anyone leans on it.
