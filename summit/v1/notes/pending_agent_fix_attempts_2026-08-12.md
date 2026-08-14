# ~~PENDING~~ — WRITTEN TO `agent_fix_attempts` 2026-08-13

**All rows below are now in the table** (feedback 45 attempt 5, 46 attempts 2–4,
47 attempts 1–3, 48 attempt 2), and the wrong `agent_models` row is corrected
(`gapfinder` → `claude-sonnet-4-6`, `verified=false`). Kept as the long-form
narrative; the table is the source of truth.

---

# Original note — rows to write into `agent_fix_attempts` when Supabase MCP reconnects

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

---

## Row H — feedback 46/47, attempt 5 · outcome `pending` (NOT YET LIVE)

**prompt_file** `experiments/gapfinder/variants/termgap.md` — a VARIANT, not published.
The live `prompts/agent_gapfinder.md` is unchanged at 2d3b995.
**prompt_section** WHAT COUNTS AS A QUESTION

**change_summary** — Two edits:
(a) the compute clause amended. "if it asks them to compute" becomes "if it makes them
work a calculation ... a number they can say in one breath is not a calculation; ask
for one whenever their answer would reveal something."
(b) NEW rule + a two-example few-shot: "Once the learner has produced the concept,
never ask for its name." Bad example is the real turn from probe-v2-a570a9ad msg 14992;
good example is msg 14998 four turns later, where the scanner USES a term while still
asking for reasoning.

**technique** few-shot (§2). The rule against label-fishing is already stated in the
prompt and was ignored, which rules out rewording per CLAUDE.md. Evidence for few-shot
over rewording is direct rather than instinctive: the same misrecognition was fixed in
the CLASSIFY_PROMPT the same day with four real boundary examples, and the label-fishing
turn went from scored `reasoning` (missed) to `neither` (caught).

**verification_method** Replay, case `term-1-asks-for-name`, n=8, claude-sonnet-4-6.

**evidence — NOT SHIPPED, superseded by Row J.** The variant did score 0/8 on
label-fishing. But the FIXED baseline also scores 0/8, so there is nothing left for it
to beat, and it introduced a defect of its own: 1/8 handed the learner the connection
outright — *"that repetition — same subproblem showing up in multiple branches — is
exactly what makes dynamic programming applicable here"* — which is both leading and an
evaluation. Told not to ask for the name, it supplied the name AND the consequence.
Kept at `experiments/gapfinder/variants/termgap.md`; revisit only if Row J's residual
(~1 in 14) gets worse.

Part (a) of this row — the compute-clause amendment — WAS shipped (550aeec), with no
evidence claimed: neither replay case exercises it. It encodes Taylor's ruling, not a
measured improvement.

**Taylor's ruling that drove (a):** the two compute questions in that scan were GOOD —
"O(3n)" exposed the sharpest gap in the session and "how many ways to climb 2 steps"
surfaced a wrong base case. The line is COST to the learner, not whether a number
appears. Recorded as an explicit divergence in
`notes/specs/gap_finder_intent_spec.md` § What it is NOT, so it is a catchable
contradiction next time rather than a silent assumption.

**withdrawn same session:** a third clause letting the scanner HAND OVER the term after
marking the gap. Taylor ruled no rule necessary. Flagged risks at the time, for the
record if it returns: it reads as confirmation (NEVER EVALUATE), it contradicts "you
never introduce a fact ... they did not say themselves", it can answer the NEXT
principle (P8 overlapping-subproblems sits immediately before P9 memoization), and
structurally it is supply-content-after-a-read — the shape of the cut Law 3.

---

## Row I — metric fix, not a prompt edit · outcome `worked`

**prompt_file** `lib/probe-v2.js` — CLASSIFY_PROMPT + PROBE_META_TOOL (uncommitted)

**change_summary** — Added six real boundary examples to the classifier prompt and a
fourth enum value `not_a_question`. probe_type is measurement only — nothing in
production reads it — so this carries no product risk.

**evidence — the meter was wrong in BOTH directions.** It counted the closing handoff
and a legitimate one-rung-down reframe as bad questions, and it MISSED the
label-fishing turn entirely. Re-measured after: it now agrees with a hand-read exactly.

Bad-question rate, re-measured on the corrected meter:
- probe-v2-2e2ad492 (DFS, before any 2026-08-12 work): 11/47 = 23%
- probe-v2-c56a947a (Maze): 0/14 = 0%
- probe-v2-a570a9ad (Triple Step, today, same material as the DFS run): 3/18 = 17%

**RETRACTION.** The earlier claim that question quality REGRESSED (24% -> 32%) was a
measurement artifact and is withdrawn. On the corrected meter the same material went
23% -> 17%. No regression occurred. Of today's three, Taylor ruled two were good
questions, leaving ONE real defect in the scan — the label-fish.

**Unexplained and worth watching:** Maze scored 0% on the same prompt. Material shape
may drive this more than prompt wording does.

---

## Row J — feedback 46/47, attempt 6 · outcome `worked` · SHIPPED 550aeec

**prompt_file** `lib/probe-v2.js` — `buildScanStateLine` (runtime injection, not a prompt file)
**prompt_section** the `[SCAN STATE]` line injected before every Prober turn

**change_summary** — The line ended with a DIRECTIVE: "Close it as soon as the read is
clear", or at the cap "You are AT the cap: mark it with what you have and open a
different principle now." Both removed. It now reports facts only — the count, the cap,
and what the learner established.

**verification_method** Replay, case `term-1-asks-for-name` (cut from
probe-v2-a570a9ad at msg 14991, the exact turn Taylor flagged), n=8,
claude-sonnet-4-6, live prompt IDENTICAL between arms — the injected line is the only
variable.

**evidence — the fix caused the defect.**

| `[SCAN STATE]` ending | demands the learner NAME a concept they already described |
|---|---|
| "Close it as soon as the read is clear" | **4/8** |
| facts only | **0/8** |

Under closure pressure the fastest way to call a principle done is to demand the word
for it. **The over-probing fix shipped 2026-08-12 manufactured the label-fishing Taylor
caught on 2026-08-13.** The runtime's job is to supply the count the model cannot keep;
the cap is already a rule in the prompt and does not need re-issuing as an order.

**regression_check — the cap survives the removal.** New case
`cap-1-third-on-one-principle` (P10 already probed twice — the run Taylor flagged on
the Maze scan): **12/12 across both variants opened a DIFFERENT principle.** The real
session asked a third P10 question at that point, so facts-only fixes the over-cap run
as well as the label-fishing.

**residual** ~1 in 14 runs still reaches for the name. Not zero.

---

## Row K — HARNESS DEFECT, and it nearly hid Row J

**file** `experiments/gapfinder/replay.js` (fixed in 550aeec)

**what happened** — replay.js never injected `[SCAN STATE]`. The first run of case
`term-1` came back **8/8 CLEAN on the live prompt** — i.e. the harness reported that the
defect did not exist, on the exact prefix where production had just produced it. The
model was never shown a message production shows it.

**why it matters beyond this bug** — a harness that does not reproduce production
conditions reports a number about nothing, and it fails SILENTLY and in the reassuring
direction. Had the first result been trusted, the conclusion would have been "the label
fishing is unreproducible noise" and the real cause would have shipped untouched.

**fix** — `buildScanStateLine` extracted and EXPORTED; production and replay now render
the identical text, and replay derives `probe_state` by running the real classifier over
the prefix (verified: reconstructs P8 x1 and a byte-identical 13,457-char system prompt).
Contract test pins the no-directive invariant.

**scope of doubt** — `[SCAN STATE]` only went live 2026-08-12 (2d3b995), so replay
results from BEFORE that date are unaffected. The one compromised measurement is the
first `term-1` run on 2026-08-13.

**standing rule this implies** — any future per-turn injection must go through
`buildScanStateLine` or an equivalent shared helper. A second copy of production's
context-building inside the harness is how this happened.
