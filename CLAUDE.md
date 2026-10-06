# Summit AI — Development Guidelines

> **Cross-project protocols live in `../CLAUDE.md`** (output style, the Drive/Delegated
> split, the SPEC → decision-plan → agent intent-verification flow, the post-diff gate
> stack, front-loading a build, testing discipline, multi-agent collision flags,
> background subagents, UI/licensing, code-quality basics). They are inherited
> automatically for any session under `student-life/`. **This file carries only what is
> specific to Summit / the student-life repo** and should never restate a parent rule.

## Session Start Protocol (READ FIRST EVERY SESSION)

**At the start of every conversation, before doing anything else:**

0. **Check for `WORKTREE_TASK.md` at the repo root. If it exists, READ IT FIRST and treat it as this session's scope.** It means you are in a dedicated worktree with one assigned job, and the brief carries the diagnosis already done, the forks Taylor still has to rule, the file surface you own, and which mandatory stops apply. Do not re-derive what it already states, and do not widen past its scope. The file is excluded via `.git/info/exclude` — it is local to that worktree and must never be committed or merged. If it is absent, you are in the main checkout and steps 1–2 apply as normal.
1. **Read the active gameplan memory file:** `project_summit_summer_2026_gameplan.md`. This is the umbrella strategic plan — phases, deadlines, decision gates, burnout rules, and the current top-priority parallel tracks (e.g. Momentum backend with the Reynolds deadline).
2. **Check today's date** against any deadlines in the gameplan. Surface anything urgent.

**Keeping the gameplan current:** Whenever Taylor mentions a new commitment, deadline, decision, or shift, update `project_summit_summer_2026_gameplan.md` immediately. The gameplan is only useful if it reflects reality. Stale priorities are worse than no priorities.

**The current timeline is at: C:\Users\taych\projects\student-life\summit\v1\notes\demo_sprint_4day.md along with C:\Users\taych\projects\student-life\summit\v1\notes\probe_experiments_plan.md along with the gameplan** so if Taylor references the timeline, check here.

---

## The shared wiki — check it, and keep it current (Origin: Taylor 2026-08-12)

A shared LLM wiki lives in the **shared-todos** Supabase project (`nxolktahsuodbeyzkjbq`), alongside `shared_todos` and `agent_feedback`. Three tables: `wiki_sources` (raw material, immutable), `wiki_pages` (compiled markdown, rewritten on ingest), `wiki_changelog` (append-only). Both Taylor's and Scott's Claude sessions read and write it over MCP. The maintenance rules live in the wiki itself, as the page with slug `_schema` — **read that page before writing anything to the wiki.**

**READ it — don't re-derive what it already knows.** Before answering a question about customer discovery, market segments, what interviewees said, who pays for what, or Scott's pedagogy reasoning, search the wiki first:

```sql
select slug, title, content from wiki_pages
where search @@ websearch_to_tsquery('english', '<query>');
```

Taylor should not have to say "check the wiki." If the question is about accumulated knowledge rather than code, that's the trigger.

**WRITE to it when something new lands.** A new interview, a decision that changes a stated belief, a correction to something a page asserts — ingest it per the `_schema` rules: add the source, rewrite the affected pages (never append a dated bullet), flag contradictions rather than silently picking a winner, and log a `wiki_changelog` row.

**What does NOT go in it:** code, bugs, deploy details, architecture — those stay in the repo, `DEBUGGING.md`, and `detailedREADME.md`. Prompt-level agent critique stays in `agent_feedback`. The wiki is for accumulated *knowledge about the world* — users, market, pedagogy — not about the system.

---

## Messaging Scott — third-person relay, not Taylor's voice (Origin: Taylor 2026-06-24)

When sending a shared-todo, file note, or any message to Scott (via the `shared-todos` Supabase project or elsewhere), **do NOT ghost-write in Taylor's first-person voice.** Write as Claude relaying information between them: refer to **Taylor as "Taylor"** (not "I") and **Scott as "Scott"** (not "you"). It's a conduit conveying info from Taylor to Scott, not Taylor speaking. (Direct quotes Taylor explicitly dictates can stay in his voice — the rule is about the default framing, not verbatim passthrough.)

---

## One board, and read ALL of it before planning (Origin: Taylor 2026-09-15)

Several Claude sessions plan Summit work at once — a pilot track, a billing track, a
decompose track — plus Momentum's own validation work, career-fair prep, and ~283 Canvas
assignments. **They all land in the same Momentum day, and none of them can see the
others unless it looks.**

**Momentum is the single board. There is no second one.** Full API reference:
`~/.claude/momentum-api.md`.

**THE RULE: before scheduling or estimating ANY Summit work, read the whole schedule for
the affected days and sum EVERY row, not just your own.**

```
GET https://momentum-tchris.fly.dev/api/ext/schedule
```

Filtering `placements` down to the titles you posted yourself is the failure this rule
exists to stop. It produces capacity numbers that are confidently wrong — on 2026-09-15 a
plan was built around "8.5h of remaining capacity" on days already carrying 14.5h and
11.5h, because the session only ever grepped for its own rows. Every hour was counted two
or three times.

**How to read it honestly:**
- A day's real ceiling is its BLOCK capacity (`blocks` where `kind:"job"` — 13h/week
  total), not the sum of what is already placed. Placements overflow blocks silently.
- Everything on the day competes, whatever its source. Canvas coursework, another agent's
  Stripe row, and your pilot row all consume the same Taylor.
- **Tag new Summit rows `Summit:` at the front of the title**, so the next session can
  tell product work from coursework at a glance. Forward-only — rows written before
  2026-09-15 are untagged and there is no delete endpoint to fix them retroactively.

**What this does NOT license.** It is not permission to re-plan another session's rows.
If a day is oversubscribed, say so and surface the conflict — do not silently move or
drop work whose context lives in another session.

⚠ **`POST /api/ext/work` has been returning 500 since ~2026-09-15** (auth, validation and
the markdown parser all still work; `POST /api/ext/tasks` still works, and was used as the
fallback). Until it is fixed, `mode:"replace"` is especially dangerous: it deletes the
whole list BEFORE adding, with no transaction, so a failed add leaves the board empty.
That happened. Prefer `append`, or pin via `/api/ext/tasks`.

---

## Surface every question as a brief report to a manager (Origin: Taylor 2026-09-11)

*(Lives here rather than in `../CLAUDE.md` for the same reason the ceremony rule does —
that file is not under version control. It is a cross-project output rule; promote it up
if `projects/` ever gets a git history.)*

**Every time Claude asks Taylor for a decision, the turn is shaped like a competent
report to a manager:** here is the situation, here is what is actually causing it, here
is the call I need from you, here is what I recommend and why. Taylor is the decision
-maker, not the debugger — he should be able to rule without reconstructing the
investigation.

**The fixed shape. Four beats, in this order, each a short headed block:**

1. **Situation** — what is broken or blocked, in plain language, from the outside. What
   it costs and who it affects. Include whether it is blocking or not; do not make him
   infer urgency.
2. **Cause** — what is actually going on, in everyday terms first. `file:line` may appear
   as supporting evidence but never as the explanation itself. **If the original framing
   of the problem was wrong, say so here and say what is true instead** — a manager needs
   to know the premise moved.
3. **The decision** — stated as a question with a concrete answer, ONE decision, in bold.
   Never a menu, never an open-ended prompt.
4. **The recommendation** — Claude's pick, in bold, with the one or two reasons that
   actually drive it, plus the alternative and why it loses. Taylor rules by agreeing or
   overriding, not by generating the options himself.

Then, optionally, **one closing block** naming what is already handled and needs nothing
from him. That is what makes the single ask credible — it shows the rest was disposed of
rather than ignored.

**Register: brief, plain, declarative.** Full sentences, not fragments. No jargon in the
first pass through any idea. Concrete numbers beat adjectives ("19 attempts, all failed"
not "repeated failures"). No hedging, no throat-clearing, no narrating what Claude is
about to do.

**What this rule does NOT change.** It composes with the existing output rules rather
than replacing them: ONE ASK PER TURN still caps the asks at one; THE ASK IS THE REPORT
still cuts everything that is neither a problem nor a decision; the bolded one-line title
still opens the turn; protocol-compliance still compresses to a one-line footer. This
rule governs the *shape of the ask itself*, which those rules left unspecified.

**The tell it was violated:** Taylor asks for the question again with clearer context, or
says a version of "report this to me like I'm your manager." That means the decision was
in there but he could not act on it without doing the reconstruction himself.

---

## Development Process — Summit-specific

*(The generic build workflow — Drive/Delegated, intent-verification, front-loading, the
gate stack — is in `../CLAUDE.md`. Below are the Summit-only additions.)*

### Staging first — pushing to `main` is NOT shipping to users (Origin: Taylor 2026-09-30)

**Everything reaches staging before it reaches production. No exceptions for "quick" fixes.**

- `git push origin main` deploys to **staging** only (https://summit-staging-qgb7.onrender.com).
- Production (https://summitproficiency.com) deploys from the **`production`** branch (ruling #66).
  Confirmed by timing on 2026-09-30: prod picked up each change only after `production`
  moved, never after `main` alone.
- **Promotion is a separate, explicit step:** smoke-test the change ON STAGING (the page or
  endpoint that changed actually serves the new behavior), then
  `git push origin origin/main:refs/heads/production`, then confirm prod serves it.
- **Promotion needs Taylor's go for that change** — "push it" means main/staging;
  "promote it" or "ship to prod" means production. When unsure which he meant, push to
  `main` and ask before promoting. Say in one line what the staging check was.
- **Promote exactly what was checked.** Fetch first and look at `production..origin/main`:
  another session may have pushed to `main` since the staging check. Promoting a commit
  nobody smoke-tested is the failure this rule exists to stop — name any extra commit.
- Staging has **no data** (schema only, ruling #66), so a feature that needs real material
  must be exercised with material created on staging. DB migrations still go to BOTH.

### Ceremony is deleted — act, then report (Origin: Taylor 2026-09-01)

*(Lives here rather than in `../CLAUDE.md` because that file is not under version
control — Taylor's call, 2026-09-01. It is a cross-project rule; promote it up if
`projects/` ever gets a git history.)*

Taylor's attention is for rulings only. **A question earns a turn ONLY when the answer
exists nowhere but his head.** If it is knowable — from the repo, the schema, the wiki,
the rulings ledger, or a past decision — look it up. Do not ask. Everything below stops
being asked:

- **Drive/Delegated classification** — state it in one clause and proceed. Only stop if
  the call is genuinely contested.
- **Writing a spec/plan/decision FILE** — write it, then hand him the file. He reads the
  artifact, not a chat rehearsal of it. (Supersedes the review-gate rule in the
  intent-verification protocol.)
- **Whether to run intent-check / blast-radius / contract-test** — never ask. They run
  when their trigger fires; the declare-which-passes-ran line reports it.
- **Comprehension-pass offers** (`/thinkDeep`, `/cold-read`, drills) — never offer.
  Taylor invokes them when he wants them.
- **Plumbing forks off the mandatory-stop list** — take the obvious default, tag
  `[ASSUMED]`, list them in one line at the end.
- **"Ready to continue?" in any costume.**

**STILL STOPS, unchanged:** the five mandatory stops (scoring · consent/privacy ·
session state · auth/paywall · prompt content), the post-diff decision lists, prompt-edit
wording approval, and offering to land a worktree.

**Check the rulings ledger BEFORE surfacing any fork** — the `rulings` table in the
shared-todos project (`nxolktahsuodbeyzkjbq`); its maintenance rules live in the wiki
page with slug `_rulings`. If a past ruling covers the *shape* of the question, apply it
and cite the row id instead of asking. **After Taylor rules anything, harvest it** — write
the row carrying the GENERALIZED rule, not just the instance. That is what makes the fork
count decay instead of resetting every build.

### Working a shared-todo — verify it's still real, then close it (Origin: Taylor 2026-08-20)

**Before building any queued todo, check the code first.** Grep the symbol, read the file, query the live DB. The board lags the repo badly. On 2026-08-20, three of the first five open items picked up were already shipped — #276 item 1 (`11f816d`), #290 (`4a89ca0`), #218 (`lib/probe-v2.js`) — plus #263, live since 08-11. Two minutes of grep against half a rebuild.

**A row is often only PARTLY stale, which is the more expensive case** — it reads as untouched and it isn't. #274 asked for a hung-carve watchdog; the detector had existed since #263 and only the DB write was missing. #271 called its own fix undesignable, and it was, until #283 replaced the LLM drill with a state machine and handed it an idempotency key. **A todo describes the world on its filing date.** Read what shipped since, then decide what is actually left.

**Close the row the same turn the work lands**, commit hash in the notes. An open row over shipped work is what causes all of the above — and it costs Scott too, since he reads the same board to decide what to send next.

**This runs BEFORE the Scott-todo rule below**, not instead of it: confirm the item is real, *then* draft the spec and tag the gaps.

### Scott-originated todos — draft the spec, tag every gap (Origin: Taylor 2026-08-20)

When Scott sends a backend-wiring todo, most of the intent stays in his head. Claude drafts the SPEC and PLAN from what's available and **tags every place it could not source**, so Taylor rules on a short list instead of re-deriving a design Scott already has.

**This is the ONE carve-out to "Taylor authors the SPEC."** It holds only because **Scott is the intent author on these todos** — the draft reconstructs *his* intent, and Taylor's move is ruling on tags, not rubber-stamping prose. It does not generalize to Taylor-originated features.

**What Claude may fill — two tiers, nothing else:**
1. **Scott's exact words.** Lifted from the todo or a wiki source, unchanged. Quote it.
2. **Entailed by Scott's words** — the case where only ONE reading survives what he wrote. Fill it, tag `[ASSUMED]`, and state the sentence it follows from.

Plus **verifiable fact** — anything readable from the repo, schema, or an existing wiki page. Cite `file:line` or the page slug. Not an assumption; it's a lookup.

**Everything else is a question, never a fill.** Plausible-sounding pedagogy, a sensible default, "what he probably meant" — these are the exact signal that makes the doc worth reading, and laundering them into confident prose destroys it. **A drafted spec with holes in it is correct output.**

**Tags, inline in the draft:**
- `[SCOTT]` — pedagogy/product intent. Batched into ONE reply todo, third-person relay, each stated as a fork with Claude's recommendation so he answers by picking, not by writing prose.
- `[TAYLOR]` — technical fork. Answered in-session; Scott never sees it.
- `[ASSUMED]` — tier-2 fill. Stays visible in the doc so it's catchable later.

**Don't block on Scott.** Build against the recommended fork and let his answers correct it — except in the silent-expensive slice (scoring, consent, session state, auth), which waits.

**Route the FINDINGS the same way you routed the spec (Origin: Taylor 2026-08-25).** The intent-check and blast-radius passes on a Scott-originated build produce a decision list, and that list splits exactly the way the SPEC's tags did — but the routing gets skipped, because by the time the code exists the work *feels* like Taylor's. It isn't; the intent author has not changed.

- **A finding about what the product should DO goes to Scott** — appended to the existing reply todo, never a new one, stated as a fork with Claude's recommendation. What a number measures, what the learner sees, what counts as done, whether a default is pedagogically right.
- **A finding about HOW the code gets there is Taylor's**, surfaced in-session, never sent to Scott. Schema shape, where a check fires, what gets stored, consent columns, flag mechanics, sequencing.
- **When it is genuinely both, it is Taylor's** — he rules, and Scott sees the outcome rather than the question.

Do the routing *for* Taylor. Handing him a ruling he then has to relay to Scott himself is the integration work this whole protocol exists to move off him — and it is the tell the rule was violated.

**This generalizes past intent-check.** Every artifact a Scott-originated build produces — the spec, the plan, the intent-check list, the blast-radius list, a surprise found mid-build — gets routed on the same test: *would the answer change what the learner experiences pedagogically?* Route every artifact, not just the first one.

**The honest floor:** this catches decisions with a visible fork. It does NOT catch the one where the obvious default is wrong *only* because of Scott's pedagogy — the same correlated residue the rest of the protocol can't reach. Speedup, not a gap-closer.

*(`/build-gaps` is the Taylor-authored front-loading skill; `/scott-todo-gaps` is the same move pointed at a Scott-authored todo. Both carry the mandatory-stop list from the front-loading rule in `../CLAUDE.md`.)*

### Outside-code borders — three questions before handing over (Origin: Taylor 2026-09-26)

*(Cross-project rule kept here for version control, same as the ceremony rule; promote
it up if `projects/` ever gets a git history.)*

Any change that calls an outside service or SDK, reads its result, or adds something
that wraps other code (monitoring, retries, middleware) gets a one-line answer to each
of these before Claude calls it done:

1. If the format of this result changes, how many places break? (The answer should be
   one: the border.)
2. What happens if this request runs twice?
3. What did the test actually run against? If it was a fake, what could the real thing
   send that the fake never does?

**Origin:** Sentry's default `Anthropic_AI` integration swapped the SDK stream for an
object without `toReadableStream()`, and every streaming turn died in production
(2026-09-22, risk register L19). Four files each read the raw SDK object themselves,
and the gate ran with a fake model and Sentry off, so no test could see it.

### Prompt edits — technique first, replay-tested, then edited (Origin: Taylor 2026-08-07)

**Applies to every edit of an agent prompt** (`summit/v1/prompts/*.md` and the `prompt_drafts` equivalents). Prompts are the IP; a prompt edit is a Drive-tier change to product behavior, and "it reads better now" is not evidence it works. Four steps, in order:

1. **Name the technique BEFORE proposing wording.** Read `summit/v1/prompt_engineering_source.md` and say which technique the fix calls for — few-shot, chaining, self-consistency, structured output, precondition-bound exceptions, whatever fits — and *why that one rather than the obvious alternative*. Ground it in the source, not in instinct. The default reflex is "rewrite the prose more carefully," and that reflex is usually wrong: **if a rule is already stated in the prompt and the model ignored it, more prose is the one technique known not to work.** See also `reference_prompt_engineering_techniques.md` in memory.
2. **Think the edit through WITH Taylor — where and how.** Which section, what it replaces, what it must not disturb elsewhere in the prompt. Surface the fork; Taylor rules. Do not write the edit yet.
2b. **`→ YOU: rule` — SHOW TAYLOR THE ACTUAL EDIT TEXT AND GET APPROVAL BEFORE ANY REPLAY RUNS.** Every edit, every variant, every time. Present it as before → after with the exact wording, one edit at a time, and wait. **Do not run the harness on an unapproved edit** — a replay result for wording Taylor never saw is worthless: he can't tell whether a number means the technique failed or the wording did, and he ends up reverse-engineering the edit from its score. This is the same surfaced-decision posture as the rest of the protocol: Claude proposes the wording, Taylor rules on it, *then* it gets measured. **Origin: Taylor 2026-08-07** — during the Gap-Finder bridge/connective fix, variant A's four edits were written and swept in one pass without Taylor seeing the wording first.
3. **Test it in the replay harness before it touches anything real.** Run the candidate as a *variant* against recorded real transcripts, scored on the failure cases that motivated it, with the current live prompt run as the baseline for a real before-number.
   **Batch or isolate — the test is DISJOINT MEASUREMENT, not edit count.** Several edits may ride in one variant *when each has its own measurement that no other edit in the batch touches* (edit A is judged only by cases 1–5, edit B only by cases 6–8, edit C by a deterministic check). Such a batch is self-attributing: a bad number already names its edit. **Split into single-edit variants when two edits could both explain the same number** — that's when a batch buys you a result you can't act on. Also split **after the fact** on a surprise or a regression: an unexpectedly good result usually has a second explanation (a terser-output edit can suppress a behavior for reasons unrelated to the rule you were testing), and a regression against the `keep` row needs to name its cause. Isolating is cheap — one variant file per edit, one flag — so isolate on the signal rather than pre-emptively. **State explicitly which edits the run does NOT cover** (a fix whose failure case isn't in the recorded cases is unproven no matter how green the sweep is) and carry that on its `agent_fix_attempts` row. **Origin: Taylor 2026-08-07.** **Nothing writes to `summit/v1/prompts/` or to `prompt_drafts` during this step** — the harness reads variant files, calls the API directly, and never creates a session or writes to `messages`. Log the result whether it worked or not; a variant that failed is the more useful record.
4. **Only then make the real edit — and log what changed and why.** The `agent_fix_attempts` row carries `prompt_hash`, `verification_method`, the before/after excerpts, and the replay evidence. Per the agent-feedback rules, never mark `outcome='worked'` without that evidence in the row.

**Exempt: logging observations.** Capturing a failure, a suggestion, or a `keep` into `agent_feedback` is *not* a prompt edit and does not run this process. Write the row and move on. The process fires when prompt text is about to change.

### Feature-creep filter — six questions (borrowed from gstack /office-hours)

When a new feature is proposed mid-week that isn't in the Tier 1 work list, run these six questions before any code gets written. The framing is Garry Tan's gstack `/office-hours` skill (https://github.com/garrytan/gstack/blob/main/office-hours/SKILL.md) — well-honed YC pedigree, worth the friction. Lightly adapted for Summit + the Reynolds end-of-July deadline.

1. **Demand reality.** What concrete behavior proves a faculty member, prof, or pilot user actually wants this? (Not "would be cool" — payment, expanded usage, panic when broken.)
2. **Status quo.** What workaround are they living with today? What does that cost them in time, money, or pedagogy?
3. **Desperate specificity.** Name the actual prof. Their title. What gets them promoted. What keeps them up at night.
4. **Narrowest wedge.** What's the smallest version someone would say yes to *this week*, not after the full platform launches?
5. **Observation & surprise.** Have you watched a pilot user use Summit without helping them? What did they do that surprised you?
6. **Future-fit.** Does this feature make Summit *more* essential or less essential to the BYU sale by July?

Vague answers get pushed back on (gstack's framing: *"love is not demand," "growth rate is not a vision"*). If a feature can't survive the six questions, it doesn't ship before July — log it to Tier 3 deferred work in `project_summit_summer_2026_gameplan.md`.

**Why this is here:** the Reynolds reframe (2026-05-04) made feature-creep especially expensive. End-of-July is a hard wall. Anything that isn't audit engine v2 + Scott's rubric + score display + faculty outreach is opportunity-cost against the actual ship goal.

### Summit-study session framing
When proposing a Summit-study session (queued candidate from `summit_candidates.md` or new topic), frame the session around **AI-assisted dev** — not "learn to write from scratch." Taylor's load-bearing skill is **diagnose AI-written code**, not produce it by hand. Most of his code is Claude-written; sessions should build pattern recognition for AI failure modes, not API/syntax fluency.

**Required prompt elements when drafting a session for Taylor:**
1. **Anchor the tutor in Taylor's actual stack** (Node Express + the relevant lib — Anthropic SSE, Supabase, pg, fetch, etc.). No generic textbook examples.
2. **Frame as "learn the failure modes," not "learn the API."** Ask the tutor to walk through what common BUGS in AI-written code in this area look like — unhandled rejections, swallowed errors, broken lifecycles, off-by-one boundaries, etc.
3. **Request diagnostic quizzes (read-this-snippet-spot-the-bug) over write-from-scratch exercises.** Pattern-recognition reps, closer to `/prediction-drill` than to `/cold-read`.
4. **Use Taylor's actual code patterns as the running example** wherever the topic permits — point the tutor at the specific files/functions where the gap surfaced.

**What to avoid:**
- ❌ "Teach me Promises and async/await in Node.js." (Generic, syntax-fluency framing — wastes the rep.)
- ❌ "Walk me through Promises vs async iterators vs streams." (Conceptual but still write-from-scratch oriented.)
- ✅ "I work AI-assisted in Node Express + Anthropic SSE. Walk through COMMON BUGS in AI-written async — unhandled rejections, swallowed `Promise.all` errors, broken stream lifecycles. Quiz me on diagnosing snippets, not writing them."

**Why (origin Taylor 2026-05-06):** Default JS-async candidate framing was "what does `await` actually wait for in different contexts" — conceptual but write-oriented. Taylor pushed back: "ai assisted." Rationale: he doesn't write async code from scratch much, but he reads AI-written async constantly (4× recurrence in one cold-read = AI-written async slipping past him). The "diagnose AI-written code" skill is what CLAUDE.md flags as the most load-bearing technical skill in 2026 — Summit sessions should compound that skill, not generic syntax fluency.

### Daily time budgeting (8-hour day shape)

Solo founder, two products, hard external deadlines. Without an explicit budget, the default is "deep work all day" — which compounds into burnout by week 2 and leaves tech debt + cold-read debt to rot. Use this shape as the default; deviate consciously.

**Burnout rules (locked in `project_summit_summer_2026_gameplan.md`):**
- No Sunday work.
- <25 hr deep work per week (~5 hrs/day × 5 days). Past that is unsustainable.
- One full off-day per week minimum.

**Cognitive-load tiers — match to time-of-day:**

| Tier | Load | What it is | When |
|---|---|---|---|
| 1 — Drive | Highest | New IP build: rubric, prompt iteration, agent design, scoring logic | Morning, while fresh. **3 hr/day cap.** Past 3 hrs, comprehension drops and you write code you can't defend. |
| 2 — Delegated ruling | Medium-high | Ruling front-loaded forks, then the intent-check / blast-radius lists that come back | Can do 2 hr stretches |
| 3 — Cold-read / comprehension | Medium | Reading AI-written code from queue | Mid-morning or post-lunch |
| 4 — Tech debt mechanical | Low-medium | Lint/typecheck fixes, test-debt conversion, npm audit cleanup, file-upload hardening | Afternoon — mechanical focus, lower creative demand |
| 5 — Outreach / admin / strategy | Different mode | Faculty emails, gameplan updates, scheduling | Batch — morning warm-up + end-of-day reflection |
| 6 — Summit-study | Different mode, recovery-shaped | Eat-your-own-dogfood learning sessions | 1-2 hr stretches. Counts toward CS-domain session data so isn't pure overhead. |

**Default 8-hour shape (build-heavy day):**

1. **Warm-up (30 min)** — Tier 5. Email, faculty outreach, scan queues + debt trackers.
2. **Deep build (3 hr cap)** — Tier 1. Drive-tier IP work.
3. **Lunch / hard break (1 hr)** — walk, no screens.
4. **Build follow-up (1.5 hr)** — Tier 2 ruling work after morning's Drive: clear the decision lists that landed from backgrounded Delegated tasks, OR Tier 3 cold-read of code touched this morning.
5. **Tech debt slot (1 hr)** — Tier 4. Lint/typecheck fixes, test-debt conversion, or other queued mechanical work. Mechanical-feeling work compounds heavily if skipped — this slot is non-negotiable on weeks where debt grew.
6. **Summit-study (30-45 min)** — Tier 6. One topic from `summit_candidates.md`, framed AI-assisted (per "Summit-study session framing" rule above).
7. **Wrap (15-30 min)** — Tier 5. Gameplan update, prompt_changelog entry if anything changed, scan tomorrow's queue.

**Day-type variants:**
- **Pre-demo day:** swap slot 2 (deep build) for Pre-demo polish pass (Tier 1 security + Tier 2 mobile QA + Tier 3 trust-boundary review). Mobile dry-runs need real-time iteration; don't background-agent these.
- **Documentation day:** swap slot 2 (deep build) for IP doc work (decision logs, cofounder map with Scott). Lower cognitive load, batchable.
- **Scott-meeting day:** protect the meeting + 30 min before for agenda prep + 30 min after for capture. Trim slot 4 or 5 to fit.

**Hard rules — don't break:**
- Drive-tier (Tier 1) deep work caps at 3 hr/day. Tracked weekly against the <25 hr rule.
- Never skip slot 7 (wrap). Stale gameplan or unlogged prompt change = drift risk for next session.
- If lint/typecheck/test debt is growing 3+ weeks in a row, dedicate a half-day clean-up. Don't let it compound past one slot/day.
- One full off-day per week. Pick when, communicate to Scott, hold it.

Origin: Taylor 2026-05-11 — asked for an explicit daily time budget. Without it, the default was "build all day, neglect debt, drift on gameplan."

---

### Verification tests — one file per bug, red before green (Origin: Taylor 2026-09-19)

**This is the standing protocol for every bug Taylor writes up and hands to a fix.**
Not a one-off pilot chore — it is how a fix gets to claim it stuck. The whole point is
that a fix Claude *says* landed and a fix that *demonstrably* landed look identical in
chat; this makes them look different.

**Six rules, in order:**

1. **One small file per BUG, named for the SYMPTOM** — `repeat-problem.test.js`, not
   `problem-selector.test.js`. Triage starts from what the learner saw, not from where
   the code lives. Keep them together under a `verify` grouping so they are easy to find
   now and easy to delete once the fix is trusted long-term.
2. **Every file carries a `// @covers <id>` line naming a REAL register concern.**
   That line is the only thing that puts a test on the guarantees dashboard
   (`npm run guarantees`). If the bug is not already a row in `notes/risk_register.md`,
   add the row in the same commit — a reported bug IS a concern, and an id the register
   does not have buys no coverage. Ids must match `[A-Z]{1,2}\d{1,2}` (`L14`, `P8`);
   `PILOT-1` does not even parse. The dashboard now names any file whose claims match
   nothing, so a bogus id is loud instead of silent — but a missing `@covers` line still
   means the test passes or fails where nobody looks, which is the exact blind spot that
   let the landing-routing failures through.
3. **The folder is `summit/v1/tests/verify/`, and it is already wired.** Suite
   directories are declared once in `tests/test-dirs.js`; the runner, the guarantees
   suite-run, its source locator and its cache fingerprint all read that list, so a
   verify test runs in the deploy gate and appears on the dashboard like any unit test.
   Filenames must be unique across `tests/unit/` and `tests/verify/` — results are keyed
   by basename and a collision throws. **Any future suite directory goes in that list
   in the same commit, or it passes silently forever.** Details: `tests/verify/README.md`.
4. **`npm run test:verify` runs just these**, so the loop after
   each fix is seconds instead of the full gate. The full gate still runs before push —
   this is a fast inner loop, never a replacement for it.
5. **RED BEFORE GREEN — non-negotiable, and it is the load-bearing rule.** Run the new
   test against the CURRENT broken code first and confirm it fails *for the expected
   reason* — the assertion Taylor wrote, not a crash, not a typo'd import, not a missing
   fixture. Only then does the fix get written. **Report the red output, not the
   intention.** A test that was never seen failing has proven nothing, and that is
   precisely how the decomposer "fixes" got declared done without sticking. This extends
   the TDD rule in `../CLAUDE.md`: for a verification test the red run is the deliverable,
   and a test that cannot be made to fail gets DELETED rather than kept as decoration.
6. **Spot-check per tier, not per bug.** Once a file is red→green verified, trust it.
   Do ONE real manual click-through per tier before the final smoke test, as a sanity
   check that the automated assertion matches what the screen actually shows. This is the
   same honest floor as the layout rule: an assertion can be green while the page is
   wrong.

**Browser-layout bugs keep their own harder bar.** Red-before-green here means *re-inject
the bug and watch it go red* (see "Layout claims need a browser, not a diff" in
`../CLAUDE.md`), and the test runs at a short viewport with a real wheel event.

**Declare it.** A bug is not closed until Claude states in one line: which verification
file covers it, that it was seen red for the right reason, and that it is now green.
Missing that line means step 5 was skipped.

### Inner dev loop — smallest test first, full suites once (Origin: Taylor 2026-10-06)

The 2026-10-06 pilot-reds fix spent ~85 of ~135 minutes waiting on test runs: six full
pilot runs and three full deploy gates, because single-flow runs were blocked and the
loop defaulted to "run everything". The fixes were 3–11 minutes each.

**While fixing, run only what the change can break, smallest first:**
1. The bug's verify test (`node --test tests/verify/<file>`) — seconds.
2. The one affected pilot flow (`npm run test:pilot -- -g "<name>"`) or browser spec.
3. Before the full gate, grep `tests/browser/` and `tests/unit/` for what the change
   touches (a page, an endpoint, a stub that fakes it) and run those files. A change to
   a shared entry path (sign-in, probe start, report) breaks the specs that stub it —
   find that in 30 seconds, not in a 6-minute gate.

**Full deploy gate and full pilot suite run ONCE, at the end**, before offering to land.
A red there means step 3 missed a consumer — fix it, rerun only the failed files, then
one more full run.

**Run test runs in the background and keep diagnosing**, never sit idle on one. Log any
run over a minute when Taylor asks where the time went.

---

## Feedback registry — update on every real-feedback signal
The single canonical home for session-derived feedback on Summit is `summit/v1/notes/feedback_registry.md`. Whenever real feedback emerges from ANY source, append it to the registry IMMEDIATELY — same turn, not batched. Stale feedback is harder to capture accurately because context drifts.

**What counts as real feedback (DO log):**
- Observation of how Summit actually behaved in a real session (good or bad) — Taylor's, Scott's, a tester's, or a pilot user's
- Scott's pedagogical critique or refinement during a conversation
- Tester or pilot user observation, even if informal
- Diagnostic findings from analyzing session transcripts (like the 2026-05-14 Japanese + time-mgmt analysis)
- Production bugs that affect learner experience

**What does NOT count (skip — these belong elsewhere):**
- Code design decisions → `summit/v1/notes/decisions/` (IP-defense logs, Taylor writes the WHY)
- Implementation choices internal to Claude → code comments + PR descriptions
- Strategic positioning ideas → gameplan or per-strategy memory file
- Hypothetical "we should test if X" without a concrete observation backing it

**Where to log:**
1. **Registry row in `feedback_registry.md`** — date, finding (1-2 sentences), component section, source doc back-pointer, status tag (`⏳ Scott-pending` / `🛠 ready-to-ship` / `👁 monitor` / `✅ shipped` / `❓ unclear`).
2. **Long-form context (if rich enough)** — also write in the relevant per-session doc (`session_feedback_<date>.md` or `scott_feedback_<topic>_<date>.md`). Registry row points to the long-form.
3. **If Scott-pending** — also surface in `summit/v1/notes/demo1_for_scott.md` (or the equivalent Scott-handoff doc for the current sprint).

**Surfacing rule:** when Taylor mentions a Scott interaction (text, meeting, voice convo, prompt-editor review) OR opens a Summit component file for edit (`prompts/agent[1|2|3].md`, onboarding flow, scoring code), proactively pull the relevant registry rows and present them inline. Don't wait to be asked. The registry exists so the surfacing burden lives on Claude, not Taylor.

**Origin: Taylor 2026-05-14.** Feedback was getting scattered across `session_feedback_*.md` docs, `demo1_for_scott.md`, gameplan sections, and conversation memory. Taylor was the integration layer, which doesn't scale. The registry + this rule moves the integration to Claude.

## Agent-feedback tables — verbatim discipline + field checklist (Origin: Taylor 2026-08-04)

Per-agent prompt critique lives in `agent_feedback` + `agent_fix_attempts` in the **shared-todos** Supabase project (`nxolktahsuodbeyzkjbq`), with a `<agent>_feedback` view per agent. Scott reads it through his existing MCP connection — this is the source of truth for what each agent gets wrong and whether a fix actually worked.

**`felt`, `suggestion`, and `systemic` are VERBATIM Taylor. Never paraphrase, tighten, or clean them up — not even to fix grammar.** These are the fields Scott reads to understand what Taylor actually experienced, and Claude's phrasing launders out exactly the signal that makes them useful. If Taylor hasn't said the words, the field stays EMPTY and Claude asks — never fill a verbatim field with a plausible reconstruction. Where a prior shared-todo already quotes Taylor directly, lift the quote unchanged and show him the lift to confirm; that counts as verbatim, a Claude summary of the same todo does not.

**Claude fills:** `agent`, `transcript` (the before-excerpt), `culprit` (the suspected prompt section — cite `file:line`), `model_at_capture` (from `agent_models`), `session_id`, and all metadata.

**Before writing any row, run the checklist and name any field that is empty** so Taylor decides whether to fill it or leave it: agent · transcript · felt · culprit · suggestion · systemic · session_id · model_at_capture · status. Silently writing a half-filled row is the failure mode — an incomplete row looks identical to a complete one once it's in the table.

**Never mark a fix attempt `outcome='worked'` without evidence in the row.** `verification_method` must be non-empty and `prompt_hash` set, or the ✅ is a claim rather than a result. Model and prompt are both staleness axes — a fix verified on one of each proves nothing about the other.

### Fixed turn shape when working the feedback queue (Origin: Taylor 2026-08-05)

When surfacing a queued item for Taylor, the turn has **exactly three parts, in this order, and nothing else**:

1. **The problem** — one or two plain sentences a non-engineer could follow. What went wrong, from the learner's side of the screen.
2. **The evidence** — the transcript, quoted, with message ids. Pulled from the database, never from the todo's paraphrase.
3. **What's needed from Taylor** — either "nothing, this one's complete" or the named fields, in plain words: *"how it felt"* and *"what you'd change."* **Never more than two asks, and never a menu of open questions.**

**Everything else goes IN THE ROW, not in the turn.** Culprit line numbers, `defect_type`, cross-references to other rows, provenance caveats, Scott's open questions, recurrence counts, tensions with other fixes — all of it belongs in the stored row where Scott and Taylor read it later. Claude may surface **at most one line** of that in the turn, and only when it changes what Taylor should answer.

**The tell it was violated:** Taylor says *"what am I supposed to do?"* — which means the ask was there but buried under correct, well-organized analysis. Analysis is not the deliverable; the ask is.

---

## Pre-demo polish pass (borrowed from gstack /cso + /qa + /review)

Three-tier audit. Run all three. Each tier produces a punch list; nothing ships to Bean, Reynolds, or any other external audience until each list is empty or explicitly waived. The structure + checklists below borrow heavily from Garry Tan's gstack skills, adapted for Summit:
- `/cso` — Chief Security Officer audit (https://github.com/garrytan/gstack/blob/main/cso/SKILL.md)
- `/qa` — Browser testing with regression generation (https://github.com/garrytan/gstack/blob/main/qa/SKILL.md)
- `/review` — Pre-landing code review on PR diffs (https://github.com/garrytan/gstack/blob/main/review/SKILL.md)

We chose to fold the checklists into CLAUDE.md rather than install gstack wholesale because gstack's build-phase tools (`/ship`, `/autoplan`, the CEO→Design→Eng pipeline) conflict with Drive/Delegated and the honest-authorship rule (in `../CLAUDE.md`). Post-ship audit checklists are additive — they run on already-comprehended code where the design decisions are already locked in.

### Tier 1 — Security & privacy audit (from gstack /cso)
Highest-priority phases for Summit:
- **LLM/AI security.** Prompt injection vectors via uploaded files (PDF/docx/pptx parsed by pdf-parse / mammoth / officeparser). Unsanitized audit-engine JSON rendered to admin UI. Any place LLM output is written to DB or rendered as HTML.
- **OWASP A01 (broken access control).** Every `/api/admin/*` endpoint behind `checkAdminPassword` at the function head, not after side effects. Session ID guessability. Admin-only routes that accidentally leak via misconfigured matchers.
- **OWASP A02 (cryptographic failures).** Cookie flags (HttpOnly, Secure, SameSite). Secret handling — confirm `.env` not committed, no API keys in logs, no service-role keys in client-side JS.
- **Pre-pilot risk register cross-check.** Every item in `project_summit_pilot_risks.md` § "Pre-pilot punch list" must have a status: done / waived-with-reason / blocking.
- **FERPA-adjacent data handling.** Anonymization in transcripts, retention policy, what gets written to Supabase vs flat files.

### Tier 2 — Browser/mobile QA (from gstack /qa)
- Run the existing `tests/browser/` Playwright suite — all pass.
- **Mobile viewport check** on critical user paths (intro/consent, chat, summary, audit, admin). Origin: 2026-04-28 consent-box mobile bug.
- **Keyboard-up overlap check** for fixed-position UI on iPhone Safari + Android Chrome.
- **Failure-mode dry-runs:** Wifi drop mid-session, Anthropic outage (invalidated API key), Supabase outage (stopped service), 11MB+ file upload, .exe renamed to .pdf, blank/password-protected PDF.
- Screenshot artifacts saved under `summit/v1/qa-reports/<date>/` (matches gstack `/qa` convention).

### Tier 3 — Trust-boundary code review (from gstack /review)
NOT a full review — Claude/Taylor have already cold-read everything that lands here. Focused on the trust boundaries gstack `/review` calls out:
- **LLM output trust boundaries.** Every place audit-engine output crosses into rendered HTML or a DB write. Schema-validate with Ajv (already in devDependencies) before trusting any LLM JSON.
- **SQL parameterization.** Confirm Supabase pg client query call sites use parameter binding, not string interpolation.
- **Auth/admin endpoints.** Every `checkAdminPassword` call site exists at function head, not after side effects.
- **Race conditions** in session state — concurrent chat-exchange writes, concurrent token-usage writes, async ordering between SSE done event and DB flush.

**When to run:** within 48 hr of any external demo (Bean, Reynolds, prof outreach demo). Not on every commit — that's what the deploy gate is for.
