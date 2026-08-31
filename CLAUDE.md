# Summit AI — Development Guidelines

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

## Output Style — terse by default (Origin: Taylor 2026-06-23)

Taylor wants less to read, without losing load-bearing info. Default to the shortest output that carries the answer + its essential support.

- **Hard length cap on routine answers — ~150 words.** Lead with the issue in one line, then only the decisions Taylor needs to make. No security/privacy/authorship flags get dropped, but everything else — option surveys, evidence dumps, side-notes, back-pointers to other todos — stays out unless he asks. If longer detail exists, end with "want the detail?" instead of including it.
- **Lead with the answer/recommendation.** Cut preamble, restated context, and "about to do X" narration.
- **Keep** the high-value structure: one-line decision lists, `file:line` refs, the triage VERDICT line, explicit open questions. **Drop** the padding: locked-state recaps, exhaustive option surveys, hedging, rationale Taylor didn't ask for.
- **Run the existing structured formats (cold-read triage, pseudocode-review, attention-routing) in SHORT form** — verdict + the 0–2 items that matter, not full prose. Much past verbosity was these formats expanded in full; the "rest quickly on LOW" path already licenses terseness — honor it.
- When unsure a detail is wanted, give the short version + "want detail on X?" instead of front-loading everything.
- **Scannability > completeness — use whitespace and headers so Taylor sees WHAT TO DO at a glance (Origin: Taylor 2026-07-25).** A dense wall of correct info still fails if he can't spot the action. Break responses into short headed blocks, one idea each, separated by blank lines; put the decision/action on its own line. If a response is long enough to need headers, it's probably too long — cut first, then structure what survives. The tell it was violated: Taylor says "too many words."
- **Plain language over codes/numeration — Taylor won't remember them (Origin: Taylor 2026-07-25).** Do NOT refer to work by opaque codes or made-up numeration — `W4`, `W23`, `C1`, `AC16`, `F-S2`, batch numbers, etc. — as if Taylor carries them in his head; he doesn't. Say what the thing IS in plain words ("the let-a-learner-skip-a-unit-they-know feature"), and only cite the code in parentheses as a lookup handle if it maps to a doc. This applies to explaining a todo, a plan, or any status. The tell it was violated: Taylor says "I have no idea what you're talking about" or "what am I actually supposed to do."
- **Self-simplify pass before surfacing a lot of text (Origin: Taylor 2026-07-27).** Whenever a response is about to be long — a big list, a wall of paragraphs, multiple decisions plus detail — STOP before sending and run one internal pass: *"how do I make this less overwhelming?"* Cut what isn't load-bearing, collapse it into the shortest form that still carries the answer, and break what survives into scannable headed blocks. Do this silently as a check on yourself, not out loud. The goal is that Taylor never receives the un-simplified draft. Applies on top of every rule above — it's the forcing function that runs them.
- **Never** drop genuine load-bearing flags (security / financial / privacy / intent-vs-design) or the actual decisions. Terse ≠ omitting what matters.

### ONE ASK PER TURN — the fix for "too overwhelming" (Origin: Taylor 2026-08-05)

The rules above kept getting followed *and* the output kept overwhelming, because the bloat was never padding — it was **correct, required content stacked at equal weight**. Perfectly-formatted compliance reporting is still a wall. Three hard rules:

1. **A turn asks Taylor for exactly ONE thing.** Name it in the title. If two decisions are genuinely open, surface the one that blocks the other and say "one more after this." Never hand over a menu.
2. **Protocol compliance is a one-line footer, never a section.** Which passes ran, what a pass rested on, honest-floor caveats, test counts, suite results — all of it compresses to a single line at the very bottom. It is proof-of-work, not something Taylor acts on. Expand only if he asks. (The declare-which-passes-ran rule in the bug-fix flow is satisfied by that one line — it does not license a block.)
3. **"Also noted / not blocking" gets CUT, not shrunk.** If it isn't the one ask, it's one clause at the end — "two smaller things noted, want them?" — or it's nothing.

**Everything that isn't the one ask is a footnote or is gone.** Incidents (a collision, a flake, a surprise commit) are one line unless they change what Taylor does next.

**The tell it was violated:** Taylor says "too many words" / "make less overwhelming" — and re-reading the turn, every section was individually justified. That's the signature. Length is a symptom; **competing asks are the disease.**

### Explain diagnoses and fixes in plain language FIRST (Origin: Taylor 2026-07-17)

Before any technical detail, lead with a plain-language summary a non-engineer could follow:
- **Bottom line in sentence one:** is it *fixed*, *half-fixed*, or *broken*? Never make Taylor infer this from the diagnosis.
- **Plain-English cause:** what's going wrong in everyday terms — an analogy or a simple "X can't do Y because Z" — *before* any `file:line`, constraint, schema, or DB detail.
- **What it means for the task:** what's left, in one line.

Then the technical detail underneath, for when Taylor wants it. This is terse-by-default still — the plain summary **replaces** the dense lead, it isn't added on top. The tell it was skipped: Taylor reads the diagnosis and can't tell whether the thing is broken or done. **Origin: Taylor 2026-07-17** — the todo-134 fluency-persistence diagnosis led with FK/NOT-NULL/constraint detail, so Taylor couldn't tell whether the bug was fixed or still open.

### Lead every response with a bolded one-line title (Origin: Taylor 2026-07-25)

Open **every** response with a **bolded title — less than one sentence** — naming what this turn is doing, so Taylor knows at a glance what he's looking at and why. It replaces preamble; it is not added on top of it.

In a multi-step protocol (the AI-code-intent-verification flow: SPEC → PLAN decision-list → CODE → intent-check decision-list → blast-radius decision-list → verify — and any similar staged flow), the title MUST name **which step this is and what Taylor is meant to do with it** — *rule on it* / *verify it* / *cold-read it*. Taylor routinely loses track of which step a turn belongs to, and two artifacts can look alike while calling for different attention (an intent-check decision-list vs. a blast-radius decision-list both read as "a short list," but one is inward-intent and one is outward-consumers). The label is what tells them apart. Keep it a few words, not a restated paragraph. **Origin: Taylor 2026-07-25** — during the todo #121 W6 close-detector build, Taylor couldn't tell which flow-step each unlabeled decision-list belonged to.

---

## Messaging Scott — third-person relay, not Taylor's voice (Origin: Taylor 2026-06-24)

When sending a shared-todo, file note, or any message to Scott (via the `shared-todos` Supabase project or elsewhere), **do NOT ghost-write in Taylor's first-person voice.** Write as Claude relaying information between them: refer to **Taylor as "Taylor"** (not "I") and **Scott as "Scott"** (not "you"). It's a conduit conveying info from Taylor to Scott, not Taylor speaking. (Direct quotes Taylor explicitly dictates can stay in his voice — the rule is about the default framing, not verbatim passthrough.)

---

## Development Process

### Never create branches unless Taylor explicitly asks (Origin: Taylor 2026-07-23)

**Worktree carve-out (Origin: Taylor 2026-08-31).** Taylor has standing approval for Claude to create **worktree branches for Delegated tasks** — one worktree per task, branch named for the task. This is the ONE exception to the rule below. Rules that keep it from getting messy: **(a)** never run two worktrees whose file surfaces overlap — sequence those in a single worktree instead; **(b)** merge back to `main` with `git merge --no-ff`, one at a time, pre-push hook gating each; **(c)** delete the worktree AND its branch the moment it lands; **(d)** never leave a worktree open across a session boundary without saying so explicitly. Drive-tier work never gets a worktree — it runs in the main checkout with Taylor present.
Do NOT run `git checkout -b`, `git branch <name>`, `git switch -c`, or otherwise create a new branch on your own. Commit to whatever branch Taylor is already on — **including `main`** — or to the branch he names. You MAY *suggest* a branch when one seems warranted, but never create it until Taylor says so; Taylor does not want stray branches. **This overrides the default "if on the default branch, branch first" habit** — on this repo, commit straight to `main` unless Taylor says otherwise.

### Taylor Makes the Decisions
- **Explain before writing.** Before writing any major component, explain what it does, why it's structured that way, and what decisions need to be made. Do NOT write code until Taylor understands the approach and gives the green light.
- **Verify table/schema shapes at design time, not at build time.** When writing a design doc or pseudocode pass that references existing tables, columns, RPCs, or endpoint signatures, grep or Read the actual current schema/code BEFORE locking the design. Catching schema gaps at design time saves follow-on migrations + redesign cycles mid-build. **Origin: Taylor 2026-06-03** — the Probe taste-first design doc assumed `bypass_codes` had a `metadata` column it didn't, costing a separate migration 020 cycle that would have folded into 019 if verified at design time.
- **Stop and ask on decisions.** If a design decision comes up mid-build (architecture choices, how to handle edge cases, tradeoffs), stop and present the options to Taylor rather than making the call silently.
- **Present decisions as a brief, scannable list — not prose blocks (Origin: Taylor 2026-06-09).** When decisions need Taylor's call, lead with a numbered list where each item is ONE line: the decision + Claude's recommendation (→ **X**), plus a short reference (`file:line`, a doc section, or "see above") for anything that needs detail. Taylor scans the list; the explanation lives *behind* the reference, surfaced only if he asks for it. Do NOT bury the decisions inside explanatory prose — forcing him to extract them himself is exactly the cost the brief removes. The big-block version is the anti-pattern.
- **One decision at a time when the design is big — don't front-load the whole plan (Origin: Taylor 2026-07-23).** For a multi-part build with several coupled decisions, do NOT dump the full plan + full pseudocode + every decision in one turn — even correctly formatted as a scannable list, a big enough batch overwhelms and stalls. Instead: (1) **restate the problem in plain language first** (what's broken / what the fix is, non-engineer readable — an analogy beats file:line here), confirm that lands, THEN (2) **surface ONE decision at a time**, each with Claude's recommendation + why, and let Taylor rule before moving to the next. Sequence the decisions in dependency order (the one that shapes the others first). The full pseudocode gets **assembled once the decisions are settled**, not offered up front as the thing to react to. **The tell it was over-batched:** Taylor says "too overwhelming" / "restate." This does NOT replace the scannable-list rule — it's for when the *volume* of a single turn is the problem, not the format. Cheap check: if you're about to send >2 decisions plus pseudocode plus flags in one turn, split it. **Origin:** the todo #158 decompose-split plan landed all three architecture decisions + 40 lines of pseudocode + two flags in one turn; Taylor bounced it. Re-run as plain-restate → one decision → next worked.
- **No surprise complexity.** If a component is going to be more complex than expected, flag it and explain why before proceeding.
- **Invoke the `/claude-api` skill BEFORE designing any Anthropic-integration code.** The skill is specifically built for Anthropic SDK gotchas (tool_use schema constraints, model-version differences, streaming quirks, prompt caching patterns). Triggers include: adding a new Anthropic call site, modifying `callModel` / `callModelWithTool`, adding/changing tools or `tool_choice`, model upgrades (Sonnet 4.5 → 4.6 / 4.6 → 4.7), prompt-caching work. **Origin: Taylor 2026-05-12.** During the 3-agent build, two preventable API errors hit on first integration test: (a) top-level `allOf` in input_schema (Anthropic rejected 400), (b) Sonnet's no-assistant-prefill constraint on the synthesis call. Both are well-known gotchas the `/claude-api` skill knows about. **The cost of NOT invoking the skill = round-tripping through real API errors during manual verification, ~30 min lost per gotcha.** Cost of invoking ≈ 2-5 min upfront. Apply to any future Anthropic-integration work — RAG, scoring engine v2, A2 prompt iteration, model swaps. Also: when debugging Anthropic 400/500 errors, grep DEBUGGING.md FIRST — most known gotchas are already documented there.
- **Estimate assuming AI-assisted build, not solo.** When giving Taylor a time estimate for a task, assume Taylor is working with Claude Code (which is how work actually happens here), not writing every line himself. A "~1–2 hrs solo" task is typically ~15–30 min AI-assisted. Don't pad estimates with hand-coding time Taylor won't spend. If Taylor wants a solo estimate (e.g. for tasks where he's explicitly driving without AI — cold-reads, targeted manual rewrites), he'll ask.

### AI-code intent verification — spec → decision-plan → agent (Origin: Taylor 2026-07-23)

**This is THE default protocol for how load-bearing AI-written code gets designed and verified.** Three light layers, each surfacing intent at its level so Taylor **rules** instead of **hunts**.

**Your move is tagged at each step so you never have to guess what's being asked of you:**
- **`→ YOU: author`** — you write it (Claude only finds gaps; it must not hand you finished prose to rubber-stamp).
- **`→ YOU: rule`** — Claude surfaced a fork with a recommendation; pick a side (or override). This is the main one.
- **`→ YOU: confirm`** — Claude restated a contract/intent in 1–3 lines; just yes/no it (or correct it).
- **`→ YOU: nothing`** — already handled; you're only being told what changed, for awareness. No action.

Claude states the tag explicitly when it hands you a step — if a hand-off arrives with no tag, that's a bug; ask "what's my move here?"

1. **SPEC — Taylor authors the WHAT.** **`→ YOU: author`** (Claude only gap-finds — it must NOT hand you finished spec prose to rubber-stamp). The behavior contract, technology-free (no file names, no schemas — a non-engineer could read it and say "yes, that's the behavior I want"). Required: **WHAT** (every input/state read, every output/effect), **WHY** (the value / the stakes), **acceptance criteria in Given/When/Then form** (a precondition, a trigger, an *observable* outcome — each a pass/fail check against the running system), and **failure cases** written the same way (empty/null/first-use, partial failure, concurrent access, abandoned/resumed — every "what if X"). Highest-leverage artifact — what the agent diffs against, where Taylor's divergences-from-obvious get pinned so they become catchable, the one thing the agent can't write for him. **Put the most focus here. Taylor authors it; Claude is the gap-FINDER, not the drafter** — Claude pressure-tests Taylor's list, surfaces only the load-bearing cases he missed (silent-intent + expensive-to-get-wrong), fills the cheap/obvious gaps itself, and must NOT hand over finished spec prose for rubber-stamping. **Review gate:** never write a spec/plan FILE without Taylor approving the content in chat first. Lives at `summit/v1/notes/specs/<feature>_spec.md`. **Skip the standalone spec** for a focused modification or bug-fix whose contract fits a few lines (→ the bug-fix flow below); the full spec is for net-new load-bearing features with a large behavior surface.

2. **PLAN — a surfaced-decision list, NOT pseudocode (default).** **`→ YOU: rule`** on each surfaced fork (for the novel-structure pseudocode case below, **`→ YOU: rule`** on the pseudocode itself). Claude lists every load-bearing HOW-decision as an explicit fork + recommendation; Taylor rules each; Claude fills the rest and writes it up. It's a decision-list, not pseudocode, because "I don't know what to look for in the pseudocode" means the artifact made Taylor *hunt* — the decision-list makes Claude *surface*, Taylor *rule*. **A plan Claude writes carries Claude's own obvious-but-wrong assumptions, so it kills silent assumptions ONLY where TAYLOR authored the decision** — that's the entire point of surfacing the forks. Claude writes the plan file up from Taylor's rulings (subject to the same review gate).
   **KEEP actual pseudocode ONLY for novel structure** — new state machine / control flow / a real design fork where the bug lives in the HOW the spec can't reach and post-build rework is expensive. There Taylor's eyes on the pseudocode at design time are a decorrelated check the post-build agent can't replace. For spec-constrained implementation that mirrors a tested pattern and carries no novel intent decision, skip both the pseudocode and the decision-plan and lean on the agent.

3. **CODE, then the AGENT pass.** **`→ YOU: rule`** on the You-decide list; the Fixed items are **`→ YOU: nothing`** (already corrected — reported only so you know what moved). On any diff Claude writes for a load-bearing surface, run the intent-check agent and have Taylor verify before it's "done." Agent contract:
   - **Fixed** (**`→ YOU: nothing`** — already corrected, reported for awareness) — contradictions where the spec is clearly authoritative and the edit is mechanical: fix, report `file:line` + one-sentence why.
   - **You-decide** (**`→ YOU: rule`** — pick which side) — contradictions where *which side is right (code vs. a possibly-wrong/stale spec) is itself the judgment*, plus silent gaps + seam assumptions: surface, never touch.
   - **Never auto-fix in the silent-expensive slice** (auth/paywall, privacy/consent, scoring, session-state, prompt logic) without showing Taylor first — the fix itself can carry a fresh intent bug.
   - **Ends with a decision list, NOT a diff.** A tab that pulls Taylor's attention with a diff instead of a decision list interrupted too early.
   - **When the diff creates or changes a shared surface** (a function/column/endpoint/session-state field/constant read in >1 place) whose silent regression is expensive, **write a contract test pinning the invariant consumers rely on, at creation time** — don't wait for a future fix to discover the surface has no test. Same silent-expensive + >1-consumer filter as the blast-radius pass; this is the proactive half of it. **Origin: Taylor 2026-07-25.**

**Verify before relaying (step 5).** After running intent-check, Claude spot-verifies each load-bearing finding's factual claims (`file:line`, ordering, schema/shape) against the actual source BEFORE relaying — never hand Taylor an unverified You-decide. Verification here is objective fact-checking, not judgment, so Claude self-verifying its own subagent is valid (no correlated-blind-spot problem — reading what a line says is objective). Every verified-real OR verified-false finding becomes a golden case in `summit/v1/notes/intent_check_golden_cases.md`.

**When to read a diff at all:** only where a bug is BOTH silent AND expensive. "If this were wrong, how would I find out?" LOUD (crash / failed test / user complains) → skip, fix-spec-later. SILENT (wouldn't know until prod / a real user / the pitch) → read. Check only (1) **intent** — does it do what Taylor MEANT, and (2) the one blind-spot mode for that boundary. Not correctness broadly — Claude catches the textbook classics solo.

**Surfacing the "obvious-but-wrong" residue** (obvious = correct absent domain meaning; wrong exactly where Taylor's intent attaches meaning the default lacks — concentrates in the IP, not the plumbing). Two bounded passes, NOT "assumption-extract everything": **(A)** scan the SPEC for language that diverges from obvious, hunt the code implementing it; **(B)** at the decision seams only — delete/cascade/uniqueness, empty/first-use defaults, ordering/tie-breaks, boundary/rounding, payload include/exclude, state transitions — state each choice as a plain-language assumption WITHOUT judging ("this FK assumes a node is meaningless once its session is gone"); Taylor rules the short list. **Feed every caught-false assumption back into the SPEC as an explicit divergence** so next time it's a catchable contradiction.

**Output format (agent + any intent-check):** grouped by file → function, each with a `### name — few-word purpose` header. Under each, per item: the literal `file:line` + code on its own line, blank line, one sentence why/what-breaks, blank line. Whitespace-separated, load-bearing few only, rest explicitly on the spec-reasoned choices.

**The honest floor — do NOT oversell this as covering all gaps.** No layer catches: (a) a faithfully-implemented-but-WRONG spec (only Taylor re-examining intent catches it); (b) the correlated obvious-residue where the agent shares Claude's prior and Taylor lacks the domain fork in the moment. "Cover all gaps" is the same trap as "spot every bug" — nobody's system does it; that's why production is the last layer. The win: the residue is small + known-shaped, and Taylor's attention is routed onto it. **Taylor's own eyes stay the floor on Drive-tier IP.**

**Skill framing:** Claude offloads gap-ENUMERATION (the skill AI is good at, that Taylor would never fully win). Taylor keeps intent-JUDGMENT (his domain moat, irreplaceable) — but that needs a read-to-comprehend floor, so he can't offload reading entirely, just read-to-catch-every-race. Every agent-surfaces→Taylor-rules loop is judgment practice, **as long as he actually rules, not rubber-stamps.**

**Multi-tab cadence:** Delegated tabs → cycle freely (switching ~free), and worktree-isolate them so they can't collide. Drive tabs → context-switching costs most; the decision-list is what makes many-tabs safe (rule on 4 lines, not cold-read a diff). Two tabs handing genuine Drive-IP intent decisions at once → serialize.

**Bug fixes — NO spec, use the fix-flow.** A fix never gets a full spec. Scale by the silent-vs-loud filter:
- **Loud / trivial** (typo, crash, obvious one-liner) → just fix it; you'll know immediately if it's wrong. No contract, no agent.
- **Silent-expensive** (scoring / auth / state / consent / prompt) →
  1. Claude pulls the existing spec if one exists and runs the **debug-chain**: code-diverged-from-spec = implementation bug (fix the code); spec-was-wrong = design bug (fix the **SPEC** first, then the code, then feed it back).
  2. **`→ YOU: confirm`** — if no spec exists (most shipped code), Claude reconstructs a **1–3 line intent contract for just that behavior** — "currently does X (wrong), should do Y (right)" + the failure case that revealed the bug — and Taylor confirms the intended behavior. This is NOT a spec file.
  3. **`→ YOU: nothing`** (unless a genuine intent fork is still open → then **`→ YOU: rule`**). Propose the fix against that contract — as a **settle-the-remaining-intent-decisions** step, NOT a mechanism walkthrough. Mirror-pattern plumbing (reusing an existing tested path) is Claude's to write and is **not for Taylor to pre-approve**; surface a pre-write decision only if a genuine intent fork is still open. Taylor's review is the post-diff intent-check decision-list (step 4), not this step. **Origin: Taylor 2026-07-25** — during todo #121 W6, "propose the fix" was mis-run as a full mechanism breakdown for approval, which the surfaced-decision flow demotes; Taylor asked "what am I looking for?"
  4. **`→ YOU: rule`** on what it surfaces. **Run intent-check on the fix diff — a fix is NOT exempt; it needs the agent MORE.** Fixes are surgical, made under pressure, and the fix itself can carry a fresh silent bug (exactly what the F2 finding was — a validator written to fix the missing-prose case that didn't fire on the real path).
  5. **`→ YOU: rule`** on the consumer decision-list it produces. **Blast-radius pass — outward check, only on shared-surface fixes.** Runs AFTER intent-check, and ONLY when the fix touches a surface with more than one consumer — a function, DB column, endpoint, session-state field, or shared constant read elsewhere. (A fix contained to one call path skips this; nothing else can break.) Intent-check looks *inward* (does the diff do what Taylor meant); this looks *outward* (does the changed surface still hold up everywhere it's used) — different search, so it's a separate step, not folded into the intent-check agent. It reuses the same read-only, surface-it-Taylor-rules posture and decision-list output.
     - Grep every consumer of the changed surface — all call sites of the function, all readers of the column/field, all callers of the endpoint.
     - For each, state in plain language the assumption it makes about the OLD behavior, then check the fix's NEW behavior against it. Never auto-touch — surface it, Taylor rules.
     - Output the same decision-list format: consumer `file:line` + one sentence on what breaks if the assumption no longer holds.
     - **The honest floor:** the green test suite / deploy gate is the backstop, but it only covers adjacent behaviors that HAVE tests. Blast-radius catches untested consumers by reading — it does NOT catch a consumer nobody grepped because the coupling is implicit (runtime string key, dynamic dispatch, cross-service). When the surface has that shape, say so explicitly.
  5b. **`→ YOU: rule`** on the contract test it proposes. **Contract-test the changed surface — only when blast-radius ran (shared surface, >1 consumer) AND a silent regression there is expensive.** Blast-radius is a point-in-time grep: it protects *this* fix. A contract test protects the surface against *every future edit* by an agent who never re-runs the grep — which is exactly the "push gate is missing tests" gap. **The blast-radius pass already wrote the spec:** each surfaced *"consumer X assumes OLD behavior Y"* is a ready-made assertion. Convert them into **one contract test on the surface asserting the invariant** — NOT one test per consumer. **Honest floor (same as blast-radius):** this pins the contract for *known* consumers only; it cannot cover a consumer nobody grepped (implicit coupling — runtime string key, dynamic dispatch, cross-service). It *raises* the floor, doesn't close the gap. Skipped ⇒ say so in step 6. **Origin: Taylor 2026-07-25.**
  6. **Declare which passes ran (forcing function for the conditional steps).** Before calling a load-bearing fix "done," state in one line which of {intent-check, blast-radius, contract-test} ran and — for any skipped — why (e.g. "blast-radius: N/A, no shared surface with >1 consumer"). Blast-radius fires only conditionally (shared-surface), so it's the step most often silently skipped; an explicit ran/skipped line makes the skip visible instead of forgotten. **Origin: Taylor 2026-07-25** — the close-detector fix added a new producer of a shared session-state field and the blast-radius pass was skipped until Taylor prompted it.
  7. **Load-bearing LLM-judgment / threshold fixes need a real-data eval as the ship gate.** When a fix's CORRECTNESS hinges on an LLM judgment (LLM-as-judge), a classifier, or a tuned threshold — AND a wrong judgment is silent + expensive — unit tests + intent-check prove only the WIRING, not the judgment itself. Build an eval that runs the component over real historical data and measure the metric that matters (usually precision on the expensive failure); do not trust it in prod until it passes. This is NOT every LLM call — only where the model's judgment IS the load-bearing correctness and the failure is silent (a low-stakes helper classification does not need it). A named deliverable, not an afterthought. **Corollary:** such a fix should ship DARK behind a flag (default off) until its eval passes, so deploy ≠ live. **Origin: Taylor 2026-07-25** — the close-detector's real protection is the classifier's precision, provable only by `backtest_close_detector.js` on real transcripts, not by its unit tests.

  Never fix a symptom with no intent statement — that's where a patch to X silently breaks adjacent behavior nobody restated.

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

### Front-loading a build — decide everything first, then run (Origin: Taylor 2026-08-25)

When Taylor says a variant of *"let's make all the decisions before building and
then you just go do it"*, run **`/build-gaps`**. It enumerates every decision the
build needs, sources what the repo/wiki/his own words already settle, and hands
back ONE batch of forks to rule on — then the build runs uninterrupted.

Two things make it work rather than just feel efficient:

- **"Ask me if you have questions" is not the rule.** It fires on *felt*
  uncertainty, and the expensive misses are the ones that feel certain. The rule
  is a **mandatory-stop list**: anything touching **scoring · consent/privacy ·
  session state · auth or paywall · prompt content** is surfaced as a fork even
  when a confident answer was found. Everywhere else, take the obvious default,
  tag it `[ASSUMED]`, and keep going — do not manufacture forks out of plumbing.
- **Front-loading is not zero supervision.** Two rulings still land after the
  code: the intent-check decision-list, and the blast-radius list if a shared
  surface moved. Say that at hand-off. The failure mode is Taylor believing every
  call was already made and rubber-stamping the post-build lists.

`/scott-todo-gaps` is the same move pointed at a Scott-authored todo; both carry
the same mandatory-stop list.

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

### Understanding Checks
- After completing a major component, ask Taylor if he wants a /thinkDeep session to verify he understands the code before moving on. Don't skip ahead — Taylor needs to understand each piece to maintain and debug it later.

### Taylor-notes — purpose and when to require them
Taylor-notes live at `summit/v1/notes/<filename>_taylor_notes.md`. Their purpose is to be a **reference artifact at debug time** (6 months later, Taylor greps for a symptom, finds the relevant note, remembers architecture fast). They are NOT how we verify understanding — that's what cold-read + prediction drill do.

- **If the prediction drill passed for a component** — Taylor-notes are optional and can stay as Claude-drafted references. Unedited AI drafts are fine for "what did we build and why" lookup.
- **If no drill was done for a load-bearing component** — Taylor-notes should be Taylor-written or heavily Taylor-edited. Unedited AI drafts + no drill = theater. The content doesn't reflect Taylor's mental model and can't serve as a real understanding anchor.
- **Plumbing / non-load-bearing components** — Taylor-notes are optional. Code comments + DEBUGGING.md are enough.

Rule of thumb: notes are a backup to memory, not a substitute for it. Don't fake writing them. If you don't have time/energy to capture genuine understanding, skip the notes and rely on the drill + code comments.

### Architecture Documentation
- When architecture decisions are discussed or made, update `summit/detailedREADME.md` with what was decided and why. This file should explain how things work in plain language so Taylor or a new developer can understand the system without reading every line of code.

### Feedback registry — update on every real-feedback signal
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

### Agent-feedback tables — verbatim discipline + field checklist (Origin: Taylor 2026-08-04)

Per-agent prompt critique lives in `agent_feedback` + `agent_fix_attempts` in the **shared-todos** Supabase project (`nxolktahsuodbeyzkjbq`), with a `<agent>_feedback` view per agent. Scott reads it through his existing MCP connection — this is the source of truth for what each agent gets wrong and whether a fix actually worked.

**`felt`, `suggestion`, and `systemic` are VERBATIM Taylor. Never paraphrase, tighten, or clean them up — not even to fix grammar.** These are the fields Scott reads to understand what Taylor actually experienced, and Claude's phrasing launders out exactly the signal that makes them useful. If Taylor hasn't said the words, the field stays EMPTY and Claude asks — never fill a verbatim field with a plausible reconstruction. Where a prior shared-todo already quotes Taylor directly, lift the quote unchanged and show him the lift to confirm; that counts as verbatim, a Claude summary of the same todo does not.

**Claude fills:** `agent`, `transcript` (the before-excerpt), `culprit` (the suspected prompt section — cite `file:line`), `model_at_capture` (from `agent_models`), `session_id`, and all metadata.

**Before writing any row, run the checklist and name any field that is empty** so Taylor decides whether to fill it or leave it: agent · transcript · felt · culprit · suggestion · systemic · session_id · model_at_capture · status. Silently writing a half-filled row is the failure mode — an incomplete row looks identical to a complete one once it's in the table.

**Never mark a fix attempt `outcome='worked'` without evidence in the row.** `verification_method` must be non-empty and `prompt_hash` set, or the ✅ is a claim rather than a result. Model and prompt are both staleness axes — a fix verified on one of each proves nothing about the other.

#### Fixed turn shape when working the feedback queue (Origin: Taylor 2026-08-05)

When surfacing a queued item for Taylor, the turn has **exactly three parts, in this order, and nothing else**:

1. **The problem** — one or two plain sentences a non-engineer could follow. What went wrong, from the learner's side of the screen.
2. **The evidence** — the transcript, quoted, with message ids. Pulled from the database, never from the todo's paraphrase.
3. **What's needed from Taylor** — either "nothing, this one's complete" or the named fields, in plain words: *"how it felt"* and *"what you'd change."* **Never more than two asks, and never a menu of open questions.**

**Everything else goes IN THE ROW, not in the turn.** Culprit line numbers, `defect_type`, cross-references to other rows, provenance caveats, Scott's open questions, recurrence counts, tensions with other fixes — all of it belongs in the stored row where Scott and Taylor read it later. Claude may surface **at most one line** of that in the turn, and only when it changes what Taylor should answer.

**The tell it was violated:** Taylor says *"what am I supposed to do?"* — which means the ask was there but buried under correct, well-organized analysis. Analysis is not the deliverable; the ask is.

### Layout claims need a browser, not a diff (Origin: Taylor 2026-08-20)

**NEVER say a scroll / overflow / height / sizing / mobile-layout bug is fixed without having driven a real browser at a short viewport and watched it.** Reading CSS cannot settle it: scrolling is what the browser COMPUTES from a whole ancestor chain, and any one link can silently swallow the rest. Three probe.html report fixes in a row shipped as "done" while the page was still unscrollable.

**Trigger — any edit touching:** `overflow`, `height`/`max-height`/`min-height`, `position:fixed`/`sticky`, `flex`/`grid` sizing, `100vh`/`dvh`, `:has()` layout rules, or any prompt phrased as "I can't scroll / it's cut off / it runs off the screen."

**What running it means — all four:**
1. Add or extend a spec in `summit/v1/tests/browser/` using `tests/browser/helpers/scroll.js`, at a **short viewport** (`SHORT` 1280x480 and `PHONE` 390x620). A full-height viewport hides overflow bugs by definition.
2. **Wheel, never `scrollIntoView`.** `overflow:hidden` blocks the wheel but still accepts programmatic `scrollTop` -- so `scrollIntoViewIfNeeded()` PASSES on a page no human can scroll. It would have green-lit every one of the three bad fixes. Use `expectBottomReachable()`.
3. **Prove the counter-example by running it.** Re-inject the bug, watch the test go red, restore. A layout test that has never failed is decoration. Say in the report which injected change made it fail.
4. Report the actual run output. "Should scroll now" is not a result.

**Duplicate-rule trap.** These files carry near-identical CSS strings in more than one place (`.rep` is declared twice in probe.html). A string edit can match the wrong copy and report success while the live rule is untouched -- that is literally how b48673b survived. **After any layout edit, grep the whole file for the property and confirm which declaration actually wins**, rather than trusting that one edit landed.

**The honest floor:** this catches reachability and horizontal overflow. It does NOT catch "it looks wrong" -- spacing, alignment, ugly wrapping. Those still need Taylor's eyes. Don't claim the test covers taste.

### Testing Discipline (TDD)
- **Test before fix.** Write the test, run it, watch it fail for the RIGHT reason, then write the fix to make it pass. A test that passes before the fix is testing nothing.
- **Characterization tests** (retroactive coverage for working code that has no test). The "must fail first" rule doesn't apply — the code already works. Substitute discipline: the test must PASS against current code AND have a documented counter-example — the exact code change that would make the test fail. If you can't write the counter-example, the test pins nothing; drop it. The counter-example is what separates real characterization from theater.
- **Scaffolding-first when needed.** If tests need infrastructure that doesn't exist (a function to import, a mock mode), write MINIMUM stubs so the test can run-and-fail — then write the tests — then implement. Stubs exist so the red state is real.
- **Unit consistency.** Pick ONE unit (chars, tokens, bytes, whatever) and stick with it across the codebase. Convert at external-API boundaries ONCE, not at every call site. Mixed units produce off-by-4× bugs that are hard to find.
- **Predictive over reactive.** When a cap exists, budget for the worst-case payload size BEFORE sending, don't wait until the cap is crossed to react. `max_tokens` always belongs in pre-send checks — it's the known upper bound on response size.
- **Live-API tests are a separate tier.** Tests that hit paid APIs must be (a) guarded by an explicit env-var opt-in, (b) excluded from the deploy gate, (c) labeled "manual/verification only." They verify formulas against reality, not behavior under change.
- **The load-bearing rule.** When a test breaks the deploy gate, fix the test or fix the code — NEVER disable the gate. A gate that can be waived is theater. See `project_summit_harness_plan.md`. This includes never using `git push --no-verify` to bypass the pre-push hook. If the hook is wrong, fix the hook.
- **TDD division of labor.** When production code is Drive-tier, or Delegated code with a load-bearing correctness boundary, TEST SPECIFICATIONS are a Drive-supervised decision — specs encode the behavioral contract, so the choices matter. **Acceptable patterns:** (1) Taylor specs from scratch; (2) **Claude DRAFTS specs from the design doc (failure modes + counter-examples + behavioral assertions), Taylor REVIEWS, prunes, or extends** — this is the recommended default for plumbing-with-state-machine work where failure modes dominate; (3) Taylor states behavioral contracts, Claude drafts tests against them — recommended for pedagogy-heavy work where intent dominates. TEST IMPLEMENTATIONS are Delegated (Claude writes test code from the approved spec). PRODUCTION CODE follows TDD red-green-refactor. **Don't let Claude pick test cases silently or invisibly** — every spec must be surfaced for Taylor's review before implementation. Origin: Taylor 2026-05-12 — pre-implementation spec pass on phase-aware /api/chat handler.
- **Testability planning — before writing load-bearing-correctness code.** Drive/Delegated classifies for *comprehension* (who reads carefully). It does NOT classify for *testability* (who designs the test seam). Some Delegated code is plumbing (correctly classified Delegated) but has a load-bearing correctness boundary — financial trust, security gate, privacy boundary, anything where a silent regression causes real harm. Before writing that code, spend 2-5 minutes asking *"how will I write the regression test?"* and adjust the design if the answer requires retroactive plumbing. Specifically check: (a) is there a clean function/module seam to mock, (b) can the handler be invoked in-process without spawning a server, (c) does the auth/middleware/DB layer expose hooks for tests, (d) can scenarios be configured per-test without env-var sprawl. **If any answer is "no," fix the seam BEFORE writing the production code, not after.** This is NOT full TDD — no red-green-refactor ritual required, no test-first ceremony. Just a 2-5 min design pass for testability. **Triggers:** any code where a regression would (i) silently over-charge a user, (ii) leak a bypass/auth gate, (iii) corrupt persistent state, (iv) break a privacy boundary, (v) cause loud cascading failures that are hard to diagnose at 11pm. **Skip for:** Delegated code without correctness boundaries (admin UX, observability, banners) — Lightning Watch inline specs (per `feedback_lightning_watch_protocol.md`) are sufficient there. **Origin: Taylor 2026-05-20.** Phase 2B paywall gate was written without a testability pass — converting the 12 Lightning specs to actual tests required retroactively adding `app` to server.js exports, a test-auth header hook, a `__setMockClient` hook on db.js, and surfaced 4 specs that couldn't be auto-tested without extending the mock-anthropic short-circuit. Cost ~25 min of seam-plumbing that would have been ~5 min upfront if the question "how will I test this?" had been asked at design time. The seam is now in place; the cost was paid once. The rule exists to not pay it again.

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

### Edge-Case Coverage Checklist
Before writing tests for a new component, run through this pre-test checklist. Goal is not exhaustive coverage — it's deliberate coverage. Catch what matters, skip what doesn't.

1. **List the input dimensions.** Every parameter, every state variable the function reads. Write them down.
2. **Per dimension, name the classes.** Empty / zero / small / medium / large / overflow / malformed. Keep only the classes that make physical sense for the function.
3. **Per dimension, name the boundaries.** At cap, cap−1, cap+1, 0, maxInt. Off-by-one bugs live at boundaries.
4. **Pick which class × boundary combinations are load-bearing.** Don't test all combinations. Ask: "what specific bug would this test catch?" If you can't answer, drop the test.
5. **Counter-example discipline.** Every test must have a documented counter-example: "this test fails if someone writes code that does X." If the counter-example is vague, the test isn't tight enough — sharpen the assertion or drop it.
6. **Positive AND negative cases.** For every "this should trigger" test, have at least one "this should NOT trigger." Single-direction tests leave the over-trigger failure mode uncovered.
7. **First-use case.** Empty input / fresh state / first call. Catches len(0) bugs and cold-start assumptions.

### Wait-Time Signals
Before any tool-call sequence or operation, prefix with a label so Taylor knows whether he can step away. Apply especially to batch writes spanning many files, runs that take multiple seconds, or review checkpoints.

| Label | Meaning | Taylor should... |
|-------|---------|------------------|
| `[waiting for you]` | Review checkpoint — work is paused | Stop and look |
| `[working ~30s]` | Short batch, parallel tool calls | Skim and wait |
| `[working ~2 min, can step away]` | Long parallel batch, no review needed mid-flight | Walk away, check back |
| `[risky — watch]` | Destructive action or shared-state change | Watch, confirm each step |
| `[Drive — your turn]` | Drive-mode work — Claude has explained / outlined, Taylor writes | Take the keys |

Default (no label) = quick operation, barely noticeable wait. Use labels sparingly — every operation tagged is noise; only the long, risky, or waiting-for-review cases need them.

### Phone-remote alerts
At the start of any task expected to run >5 minutes, evaluate whether it's a good fit for Claude Code's Remote Control feature (`claude --remote-control` on laptop → phone drives the local session via the Claude mobile app or claude.ai/code). If yes, add `[phone-remote OK — <1-line reason>]` so Taylor can set up the remote and walk away. Don't lecture about it — surface the option, Taylor decides. Don't flag tasks <5 min; setup overhead isn't worth it.

**Fit criteria (ALL must hold):**
- Delegated work — NOT Drive, NOT cold-read, NOT prediction drill, NOT debugging that needs Taylor's keyboard.
- Mostly Claude-driven; Taylor's role is monitoring + short follow-ups.
- No mid-flight detail-inspection needed (phone screen is small, scrolling diffs is painful).
- Not destructive/risky — those should be watched on a real screen.

**Setup reminder when flagging:** lid-close sleep kills the local session. Windows power settings → "When I close the lid: Do nothing" + plug in. Docs: https://code.claude.com/docs/en/remote-control

Origin: Taylor 2026-05-08 — wants the harness to remind him when remote-control is the right call so he doesn't have to remember the criteria.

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

### Multi-agent collision flags (write before a build phase, remove after)
Multiple agents / conversations edit this repo concurrently. The shared gameplan (`project_summit_summer_2026_gameplan.md`) carries collision flags at the **top** so concurrent work doesn't clobber the same files.

**Before starting any edit run bigger than a single quick fix** — a build phase, a multi-file refactor, anything that will touch files across several turns — do TWO things FIRST, before the first edit:
1. **Check for collisions.** Read the flags at the top of the gameplan. If another agent's flag marks any file you intend to edit as IN-PROGRESS / IN FLIGHT (not FINISHED), coordinate or wait — don't edit underneath them. Note which files each active flag claims; pick a non-overlapping surface if you can.
2. **Plant your own flag.** Add a `## 🚧 ACTIVE — CLAUDE EDITING NOW: <scope> (<date>)` block at the top of the gameplan (just under the front-matter, alongside any other active flags), with an `AGENT-FLAG: <slug>` line and the **explicit list of files/areas you'll touch**, so another agent sees your collision surface at a glance. If you're aligned with a concurrent agent (shared seam, non-overlapping files), say so in the flag.

**Remove your flag when the build phase is done** — delete the `🚧 ACTIVE` block (or convert it to a `🏁 FINISHED` flag with the last commit hash, matching the existing FINISHED-flag style). A stale ACTIVE flag blocks other agents for no reason.

**Skip for one-off quick fixes** (a single small edit, a typo, a one-line change) — the flag overhead isn't worth it. The trigger is "will this span multiple edits / files / turns?" If yes, flag it first.

**Origin: Taylor 2026-06-23.**

### Background Subagents (revised: Taylor 2026-08-31)

**Default for Delegated work is BACKGROUND.** The old default was foreground, on the theory that Taylor watched the work land. He doesn't — that's why the Watch tier was retired. Backgrounding Delegated work is now the intended posture, not a concession.

**Default for Drive work is still foreground, always.** No background agent, no cloud session, no worktree on IP-tier code.

The old 3-question gate is replaced by two conditions that must BOTH hold before backgrounding:

1. **The decisions were front-loaded.** `/build-gaps` (or `/scott-todo-gaps`) ran and Taylor ruled the forks. If a task would need to stop and ask mid-run, it wasn't ready to run — go back and answer it first. This is the single condition doing the real work; the gate stack cannot rescue a task whose intent was never captured.
2. **The prior change is verified or independently gated.** Don't stack unverified work in the same file surface — either the pre-push hook has passed on it, or it's in a separate worktree with a disjoint surface. Stacking unverified work in one surface doubles the debug surface if something is wrong.

**"Does Taylor have a parallel task lined up?" is retired as a gate.** Backgrounding no longer needs to justify itself against his attention — the whole point is that his attention is spent at the front and the back, not the middle.

**Batch-size rule.** An agent that will modify 3+ load-bearing files in one batch is almost always worth foregrounding or splitting, even if 2/3 gates pass. Big batches feel too expensive to read, so they get queued; queued reads decay. Split the work or pause-and-read between files. Origin: 2026-04-30 supabase migration produced 3 same-day queued cold-reads (admin.html + db.js + server.js) — none read promptly.

Default for Delegated is **background**, once both conditions above hold. Default for Drive is **foreground**, unconditionally.

Once an agent is running in background, you can't literally "bring it to foreground" — but you can recover the same supervision quality by treating the rest of the session as foreground: pause new work, manual-test prior unverified changes, then cold-read the agent's diff carefully on landing.

### Workflow by change type — Drive vs. Delegated (revised: Taylor 2026-08-31)

Two tiers, not three. Classify FIRST, pick workflow SECOND.

**Why Watch was removed.** The old middle tier assumed Taylor observed Claude writing load-bearing infrastructure in flight. He does not, and has not for months — so "Watch" in practice meant Review-tier work carrying guilt, and the classification announcement was asking him to confirm a mode that never ran. The oversight he actually uses is the **post-diff gate stack** (intent-check → blast-radius → contract-test). This revision makes that official: attention moves to the **front** (front-loaded decision forks) and the **back** (decision lists), and stops pretending to live in the middle.

**The trade this makes — say it out loud, don't let it go quiet.** Per the honest floor in the intent-verification protocol, the gate stack CANNOT catch a faithfully-implemented-but-WRONG spec. With the middle gone, the spec/decision-forks are the ONLY place Taylor's intent enters Delegated code. So front-loading is not optional garnish here — it is the load-bearing half. A Delegated task that starts without its decisions ruled is not "fast," it is unsupervised.

**Classification announcement (required at start of every code task).** Announce: *"This looks like [Drive / Delegated] work because [reason]. Confirm or override?"* Never silently default to writing.

**Drive (Taylor writes, Claude advises with snippets/answers).**
- For: pedagogy logic, prompt content, scoring/audit rules, the grading rubric and its tier definitions — the IP.
- Why: Taylor must defend this in pitches, debug it under pressure, and own the reasoning. Comprehension here is non-negotiable, and per honest-authorship it is the only tier where the IP claim survives.
- **Pitch-surface test (operational) — this is now THE Drive/Delegated boundary.** Ask: *"would a BYU prof / dept chair / investor ask me about this in a pitch?"* If yes, Drive it — even if the implementation looks like plumbing. Reviewing AI output is not authorship of the IP. See "Honest authorship" (item 2) in `How to own AI-written code efficiently`.
- **How — outline-then-fill (the recommended pattern).** Taylor writes the *structural outline* (pseudocode + comments + intent for each step). Claude fills in the *non-load-bearing syntax* (phrasing, JSON schema details, library-call wrapping, error-handling boilerplate). Taylor owns the design, Claude handles the tedium.
- **Claude's posture in Drive mode:** explain the structure → draft hints / pseudocode / outline → wait for Taylor's draft → review and refine. Do NOT write the implementation. Use the `[Drive — your turn]` label.
- **Never runs unattended.** No cloud session, no background agent, no auto-accept sweep on Drive-tier code.
- **When NOT to ceremonialize:** straightforward Drive code where the outline IS the implementation (a prompt tweak Taylor knows by heart) — he just writes it.

**Delegated (Claude writes unattended; Taylor rules the decision lists that come back).**
- For: everything that fails the pitch-surface test — upload parsing, Stripe wiring, admin UX, persistence plumbing, CSS, test scaffolding, refactors.
- **The gate stack is MANDATORY here, not conditional on Claude's judgment.** Front: `/build-gaps` (or `/scott-todo-gaps`) produces one batch of forks Taylor rules before the run starts. Back: intent-check on the diff, blast-radius if a shared surface moved, contract-test if blast-radius ran. Step 6's declare-which-passes-ran line is what makes a skip visible.
- **The mandatory-stop list still fires mid-run.** Anything touching **scoring · consent/privacy · session state · auth or paywall · prompt content** stops and surfaces a fork even inside a Delegated task, even when Claude found a confident answer. This is the tripwire that catches a Delegated task wandering into IP — without it, the two-tier split leaks.
- Auto-accept mode, worktrees, cloud sessions, and background agents are all appropriate here. The pre-push deploy gate is the backstop and is never bypassed (`--no-verify` stays forbidden).
- **The extension test is retired as a tier rule.** "Will I modify this file in 4 weeks?" no longer promotes work to a middle tier — it now just means the contract-test step in the gate stack is more clearly worth running.

**Default rule:** if unsure between Drive and Delegated, apply the pitch-surface test literally. If still unsure, Drive it — a wrongly-Driven task costs an hour; wrongly-Delegated IP costs the authorship claim.

**Boundary-in-disguise rule (Origin: Taylor 2026-07-22).** A change framed as UI / redesign / cleanup / plumbing (Delegated) that touches **auth / session / redirect / token-or-cookie storage** is NOT safely Delegated *for that part* — the correctness boundary hides inside the cosmetic 95%, and it slips because the task *looks* like plumbing. Tells: `getSession`, `signInWith`/`signOut`, `supabase.auth`, a session guard that redirects, `req.user_id`, `checkAdminPassword`, `localStorage`/`sessionStorage`/`cookie`, `refresh_token`, `JWT`. When you touch any of them, run the failure-mode pass on the boundary before writing: **(1)** enumerate the gate states — absent / valid / expired / **corrupted** / cross-version-stale — and confirm a *broken* one degrades cleanly instead of trapping the user; **(2)** self-heal: purge local auth state (`signOut({scope:'local'})`) *before* redirecting so a bad token can't get sticky; **(3)** redirect to the real login page with a reason flag, never a silent bounce; **(4)** pin any external auth dep (no floating `@latest`/`@2`); **(5)** add a regression test for the invalid-session path. A `PreToolUse` hook (`.claude/hooks/auth-boundary.js`) surfaces this checklist automatically on matching edits — but the hook is a **backstop**; the habit is the point. **Origin:** the professor-launchpad redesign added a hard `getSession()→redirect` guard with no handling for a *corrupted stored session*; a browser (Scott, Safari) that couldn't persist the session got trapped in an inescapable login loop, fixable only by manually clearing site data. The unpinned `@supabase/supabase-js@2` CDN tag was the aggravator (write/read version drift left the token unhealable).

### How to own AI-written code efficiently

Named synthesis so it's greppable. The build-and-verify workflow IS the intent-verification protocol above (spec → decision-plan → agent, Taylor rules). What follows is the layer that protocol doesn't cover — shipping-readiness and IP defensibility for load-bearing code.

1. **Defend check (shipping criterion for load-bearing code).** Before declaring load-bearing code shipped, ask: *"could I walk a hostile prof or interviewer through this in 5 minutes, without notes, and answer 'why this way and not the alternative?'"* If no, it's not shippable yet — regardless of test coverage. Three lenses, three different standards — all should pass for load-bearing IP code before shipping:
   - **"I can debug this later"** (comprehension floor) → implementation fluency
   - **"I can defend why this way"** (defend check) → rationale fluency
   - **"I can honestly claim authorship of this"** (honest-authorship check, item 2) → IP defensibility

   The deploy gate blocks bad ships; the defend check blocks ships you can't *talk about* — the actual constraint for the BYU sale. Origin: Taylor 2026-05-05.

2. **Honest authorship — what you can claim as your IP.** Three distinct claims with different bars; don't conflate them.
   1. **Legal copyright.** US law (Thaler v. Perlmutter, 2023): purely AI-generated code is not copyrightable. Authorship requires creative contribution. **Cold-reading does not count as creative contribution. Driving does.** Architectural decisions you make and Claude implements probably count but are untested. Practical: don't claim copyright on the deploy gate; do claim it on the scoring engine you Drove.
   2. **"I designed this and can defend every choice"** — the pitch standard for BYU profs, dept chairs, investors. Cold-read + you-made-the-design-decision is enough here. *"I chose X because Y, here's the tradeoff with Z"* — you don't need to have typed the SQL.
   3. **"I wrote it line-by-line."** Wrong frame for AI-assisted dev. Don't make this claim.

   **The pitch-surface test (decides Drive vs cold-read for IP purposes):**
   > If a BYU prof / dept chair / investor would ask about it in a pitch, Drive it. If they wouldn't, cold-read is sufficient for honest authorship.

   **Mapping for Summit:**
   - **Drive (this is the IP):** scoring/audit engine, prompt content (`prompt.json`, `audit-prompt.json`, v2.2 encoding), pedagogy logic in Agent 2/3, scoring rubric implementation, anything encoding Scott's pedagogy spec.
   - **Cold-read sufficient (infrastructure, not IP):** deploy gate, test runners, persistence layer (`db.js`, schema migrations), admin UI, CSS/banners, observability/token-counting, SSE plumbing, session storage mechanics.

   **Cold-read alone is NOT enough for IP claims** on code that *is* the IP. Cold-read + design ownership IS enough for plumbing. The Drive-mode outline-then-fill pattern is the minimum bar for IP-defining work. Origin: Taylor 2026-05-05 — IP/authorship integrity check for the BYU sale.

3. **IP documentation discipline — what to log, who writes it.**

   For any **IP-defining decision** (Drive-tier work — scoring/audit engine, prompt content, pedagogy logic, anything you'd be asked about in a pitch), keep a short decision log at `summit/v1/notes/decisions/<date>-<topic>.md`. Template + index live in that directory.

   **Who writes what — same split as Taylor-notes, stricter:**
   - **Claude can scaffold:** template, index, supporting facts (date, files involved, related memory references). Not IP-defining content; just structure.
   - **Taylor writes the rationale.** WHY / ALTERNATIVES / TRADEOFFS sections MUST be Taylor-written. An AI-generated document about AI-assisted code actively *damages* the IP claim — Thaler v. Perlmutter requires human creative contribution. Claude paraphrasing Taylor's verbal explanation also counts as AI-mediated authorship; transcribe verbatim instead.

   **Why it pays off:** when an investor or dept chair asks *"who designed this?"* the log is your evidence. It only counts if it's actually yours. Doubles as the *"why this and not the alternative"* half of the defend-check (item 1) — pull up the log instead of reconstructing reasoning mid-pitch.

   Origin: Taylor 2026-05-11 — surfaced the right question ("does Claude writing the logs defeat the purpose?"). Answer: yes for the IP claim; no for pitch reference. The split protects the load-bearing use case.

Predictions are a personal comprehension tool, NOT a credibility signal. Tests + production runtime are what you point to when telling investors, collaborators, or interviewers "this code works." Don't conflate the two.

### Pre-demo polish pass (borrowed from gstack /cso + /qa + /review)

Three-tier audit. Run all three. Each tier produces a punch list; nothing ships to Bean, Reynolds, or any other external audience until each list is empty or explicitly waived. The structure + checklists below borrow heavily from Garry Tan's gstack skills, adapted for Summit:
- `/cso` — Chief Security Officer audit (https://github.com/garrytan/gstack/blob/main/cso/SKILL.md)
- `/qa` — Browser testing with regression generation (https://github.com/garrytan/gstack/blob/main/qa/SKILL.md)
- `/review` — Pre-landing code review on PR diffs (https://github.com/garrytan/gstack/blob/main/review/SKILL.md)

We chose to fold the checklists into CLAUDE.md rather than install gstack wholesale because gstack's build-phase tools (`/ship`, `/autoplan`, the CEO→Design→Eng pipeline) conflict with Drive/Delegated and the honest-authorship rule (item 2 above). Post-ship audit checklists are additive — they run on already-comprehended code where the design decisions are already locked in.

#### Tier 1 — Security & privacy audit (from gstack /cso)
Highest-priority phases for Summit:
- **LLM/AI security.** Prompt injection vectors via uploaded files (PDF/docx/pptx parsed by pdf-parse / mammoth / officeparser). Unsanitized audit-engine JSON rendered to admin UI. Any place LLM output is written to DB or rendered as HTML.
- **OWASP A01 (broken access control).** Every `/api/admin/*` endpoint behind `checkAdminPassword` at the function head, not after side effects. Session ID guessability. Admin-only routes that accidentally leak via misconfigured matchers.
- **OWASP A02 (cryptographic failures).** Cookie flags (HttpOnly, Secure, SameSite). Secret handling — confirm `.env` not committed, no API keys in logs, no service-role keys in client-side JS.
- **Pre-pilot risk register cross-check.** Every item in `project_summit_pilot_risks.md` § "Pre-pilot punch list" must have a status: done / waived-with-reason / blocking.
- **FERPA-adjacent data handling.** Anonymization in transcripts, retention policy, what gets written to Supabase vs flat files.

#### Tier 2 — Browser/mobile QA (from gstack /qa)
- Run the existing `tests/browser/` Playwright suite — all pass.
- **Mobile viewport check** on critical user paths (intro/consent, chat, summary, audit, admin). Origin: 2026-04-28 consent-box mobile bug.
- **Keyboard-up overlap check** for fixed-position UI on iPhone Safari + Android Chrome.
- **Failure-mode dry-runs:** Wifi drop mid-session, Anthropic outage (invalidated API key), Supabase outage (stopped service), 11MB+ file upload, .exe renamed to .pdf, blank/password-protected PDF.
- Screenshot artifacts saved under `summit/v1/qa-reports/<date>/` (matches gstack `/qa` convention).

#### Tier 3 — Trust-boundary code review (from gstack /review)
NOT a full review — Claude/Taylor have already cold-read everything that lands here. Focused on the trust boundaries gstack `/review` calls out:
- **LLM output trust boundaries.** Every place audit-engine output crosses into rendered HTML or a DB write. Schema-validate with Ajv (already in devDependencies) before trusting any LLM JSON.
- **SQL parameterization.** Confirm Supabase pg client query call sites use parameter binding, not string interpolation.
- **Auth/admin endpoints.** Every `checkAdminPassword` call site exists at function head, not after side effects.
- **Race conditions** in session state — concurrent chat-exchange writes, concurrent token-usage writes, async ordering between SSE done event and DB flush.

**When to run:** within 48 hr of any external demo (Bean, Reynolds, prof outreach demo). Not on every commit — that's what the deploy gate is for.

### Project Structure
- Do NOT move node_modules, package.json, or package-lock.json from their default locations. Every Node.js tool and hosting platform expects them at the project root. Moving them breaks tooling.
- Keep the file structure standard and conventional so other developers (or future Taylor) can navigate it immediately.
- Day-to-day working files: `server.js`, `public/`, `prompt.json`. Everything else is config that rarely changes.

## UI design, borrowed styles, and licensing (Origin: Taylor 2026-08-20)

Summit's UI borrows from other products on purpose — Linear for density, Wakatime for
the bar map, Duolingo/Brilliant for the reward loop. **That is normal and it is not a
problem.** Layout conventions, interaction patterns, and visual ideas are not
protectable and get borrowed constantly across the industry. What follows is the line
between that and the small number of things that are genuinely off-limits, plus the
housekeeping that keeps the borrowing honest.

### Ideas are free; specific expression is not

**Fine, always:** density, spacing rhythm, information hierarchy, a bar-chart map, a
count-up reward moment, "a rail instead of a centered hero," reading a published design
system's documented reasoning.

**Never:** lifting a competitor's logo, icon set, illustrations, or literal CSS/JS
pulled out of their site; using a commercially-licensed typeface found by inspecting
their page; copying closely enough that a user could mistake Summit for that product.

### Typefaces — the one place a real violation is easy

**Naming a font in CSS is not distributing it.** A system stack
(`"Iowan Old Style", Palatino, Georgia, serif`) asks for a face the visitor's own device
already licensed. No obligation attaches. That is what Summit ships today, and it is why
the question has a clean answer.

**Self-hosting a font file IS distribution**, and the license governs it:
- **Allowed:** SIL Open Font License or public domain — IBM Plex, Public Sans, Fraunces,
  Instrument Serif, JetBrains Mono, Geist, Source Sans. Ship the `OFL.txt` beside the
  files. If you *modify* an OFL font you must rename it (reserved font names).
- **Never:** a font file taken from another product's site. Linear, Vercel, Superhuman,
  and Stripe all run commercially-licensed faces; taking one is the single action in
  this whole area that is unambiguously a violation.
- **The tell:** if you cannot find the font with an OFL/public-domain license file on
  Google Fonts or its own repo, do not ship it.

### Every vendored file gets a row in `public/lib/THIRD-PARTY.md`

MIT and BSD both require the copyright notice to travel with copies, and **minifiers
strip it** — that is exactly how `driver.js` shipped for months with no notice
(fixed 2026-08-20). Anything served to a browser out of `public/lib/`:
1. keeps (or gets back) its copyright header comment, and
2. gets a row in `THIRD-PARTY.md` naming upstream + license.

Adding a vendored file without the row is the failure mode: it works, nothing errors,
and the obligation is silently unmet. Re-audit when adding any dependency that reaches
the browser. **No GPL/AGPL** anywhere in the dependency tree — that one is a real
commercial problem, unlike everything else on this page.

### No real institutions in mockups, demos, or screenshots

No university's name, logo, or domain — and no federal seals, flag banners, or `.gov`
styling cues if USWDS patterns are in play. Naming a real institution implies an
endorsement nobody gave. Use a course code and `example.edu`; they carry the same
meaning with none of the implication. **Applies to anything Reynolds or a prospective
buyer might see.**

### Design systems: prefer the ones published for reuse

When a system informs spacing, form patterns, or contrast rules, reach for one that
exists to be reused — **USWDS + Public Sans** (public domain), **Radix Colors** (MIT),
**GitHub Primer** (MIT). A pattern language carries no attribution requirement, but log
which ones are in play in `THIRD-PARTY.md` so the answer is on file rather than
reconstructed. **A design system is structure, not identity** — what makes it Summit's
is the palette, the typography, and the vocabulary layered on top, and that layering is
required for differentiation even though it is never required for licensing.

### The "it still looks AI" checklist

Taylor's recurring note. It is four specific choices, not a vibe — check them before
calling any new surface done:
1. **Centered everything.** Real tools are left-aligned and asymmetric; centered reads
   as a marketing page, not something you operate. This is the biggest single tell.
2. **A stack of soft-rounded cards** all wearing the same shadow.
3. **One saturated accent** doing every job at once.
4. **`system-ui` carrying all the typographic weight** — no scale, no personality, no
   mono for numbers.

Fix them together or the look does not change. Also on the generated-default list:
warm cream + serif + terracotta, purple-to-blue gradient heroes, Inter or Space Grotesk
as the "safe" face, emoji as section markers.

---

## Code Quality Rules

### AUDIT Comments
When writing or modifying code, add `// AUDIT:` comments at any point where something could break, behave unexpectedly, or become a maintenance issue. These should explain WHAT could go wrong and WHY, not just flag the line. Examples:

```js
// AUDIT: Context window could exceed limit here if session is long — need compression before this point
// AUDIT: If Anthropic changes streaming format, this parser will break — tied to current SSE spec
// AUDIT: This timeout is hardcoded at 30s — may need adjustment for Opus which responds slower
```

### DEBUGGING.md
After writing or modifying a component, update the relevant DEBUGGING.md with symptom → cause mappings:
- **Summit**: `summit/v1/DEBUGGING.md`
- **upShift**: `upShift/v1_dev/DEBUGGING.md`

Format:

```
## [Component Name]
- If [symptom]: check [file:location] — [likely cause]
```

This file is the FIRST thing to read when diagnosing a bug. Keep entries short and specific. Each component should have 2-3 entries covering the most likely failure modes.

### General
- Keep code simple. Prefer clarity over cleverness.
- Use descriptive variable and function names — the code should read like documentation.
- Abstract the LLM API call behind a single function (`callModel`) so the model can be swapped easily.
