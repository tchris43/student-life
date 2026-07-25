# Summit AI — Development Guidelines

## Session Start Protocol (READ FIRST EVERY SESSION)

**At the start of every conversation, before doing anything else:**

1. **Read the active gameplan memory file:** `project_summit_summer_2026_gameplan.md`. This is the umbrella strategic plan — phases, deadlines, decision gates, burnout rules, and the current top-priority parallel tracks (e.g. Momentum backend with the Reynolds deadline).
2. **Check today's date** against any deadlines in the gameplan. Surface anything urgent.

**Keeping the gameplan current:** Whenever Taylor mentions a new commitment, deadline, decision, or shift, update `project_summit_summer_2026_gameplan.md` immediately. The gameplan is only useful if it reflects reality. Stale priorities are worse than no priorities.

**The current timeline is at: C:\Users\taych\projects\student-life\summit\v1\notes\demo_sprint_4day.md along with C:\Users\taych\projects\student-life\summit\v1\notes\probe_experiments_plan.md along with the gameplan** so if Taylor references the timeline, check here.

---

## Output Style — terse by default (Origin: Taylor 2026-06-23)

Taylor wants less to read, without losing load-bearing info. Default to the shortest output that carries the answer + its essential support.

- **Hard length cap on routine answers — ~150 words.** Lead with the issue in one line, then only the decisions Taylor needs to make. No security/privacy/authorship flags get dropped, but everything else — option surveys, evidence dumps, side-notes, back-pointers to other todos — stays out unless he asks. If longer detail exists, end with "want the detail?" instead of including it.
- **Lead with the answer/recommendation.** Cut preamble, restated context, and "about to do X" narration.
- **Keep** the high-value structure: one-line decision lists, `file:line` refs, the triage VERDICT line, explicit open questions. **Drop** the padding: locked-state recaps, exhaustive option surveys, hedging, rationale Taylor didn't ask for.
- **Run the existing structured formats (cold-read triage, pseudocode-review, attention-routing) in SHORT form** — verdict + the 0–2 items that matter, not full prose. Much past verbosity was these formats expanded in full; the "rest quickly on LOW" path already licenses terseness — honor it.
- When unsure a detail is wanted, give the short version + "want detail on X?" instead of front-loading everything.
- **Never** drop genuine load-bearing flags (security / financial / privacy / intent-vs-design) or the actual decisions. Terse ≠ omitting what matters.

### Explain diagnoses and fixes in plain language FIRST (Origin: Taylor 2026-07-17)

Before any technical detail, lead with a plain-language summary a non-engineer could follow:
- **Bottom line in sentence one:** is it *fixed*, *half-fixed*, or *broken*? Never make Taylor infer this from the diagnosis.
- **Plain-English cause:** what's going wrong in everyday terms — an analogy or a simple "X can't do Y because Z" — *before* any `file:line`, constraint, schema, or DB detail.
- **What it means for the task:** what's left, in one line.

Then the technical detail underneath, for when Taylor wants it. This is terse-by-default still — the plain summary **replaces** the dense lead, it isn't added on top. The tell it was skipped: Taylor reads the diagnosis and can't tell whether the thing is broken or done. **Origin: Taylor 2026-07-17** — the todo-134 fluency-persistence diagnosis led with FK/NOT-NULL/constraint detail, so Taylor couldn't tell whether the bug was fixed or still open.

---

## Messaging Scott — third-person relay, not Taylor's voice (Origin: Taylor 2026-06-24)

When sending a shared-todo, file note, or any message to Scott (via the `shared-todos` Supabase project or elsewhere), **do NOT ghost-write in Taylor's first-person voice.** Write as Claude relaying information between them: refer to **Taylor as "Taylor"** (not "I") and **Scott as "Scott"** (not "you"). It's a conduit conveying info from Taylor to Scott, not Taylor speaking. (Direct quotes Taylor explicitly dictates can stay in his voice — the rule is about the default framing, not verbatim passthrough.)

---

## Development Process

### Never create branches unless Taylor explicitly asks (Origin: Taylor 2026-07-23)
Do NOT run `git checkout -b`, `git branch <name>`, `git switch -c`, or otherwise create a new branch on your own. Commit to whatever branch Taylor is already on — **including `main`** — or to the branch he names. You MAY *suggest* a branch when one seems warranted, but never create it until Taylor says so; Taylor does not want stray branches. **This overrides the default "if on the default branch, branch first" habit** — on this repo, commit straight to `main` unless Taylor says otherwise.

### Taylor Makes the Decisions
- **Explain before writing.** Before writing any major component, explain what it does, why it's structured that way, and what decisions need to be made. Do NOT write code until Taylor understands the approach and gives the green light.
- **Pseudocode-first — DEFAULT SUPERSEDED 2026-07-23.** See "### AI-code intent verification" below: the surfaced-decision PLAN now replaces pseudocode as the default. Keep actual pseudocode ONLY for **novel structure** (new state machine / new control flow) — for that case the rest of this bullet still governs. Prose explanations of intent are not enough for load-bearing work — write pseudocode (control flow with explicit branches, ordered steps, named decisions in code-shaped form) BEFORE any implementation. Pseudocode tracks the flow Taylor will read, forces structural alignment, and surfaces design ambiguity faster than prose. **Applies to:** any new code that's load-bearing (pedagogy logic, scoring, prompt-handling, state machines, anything Drive-tier OR load-bearing Watch), AND any non-trivial Watch work spanning multiple files or affecting load-bearing state. **Skip for:** pure plumbing (Review tier — CSS, wiring, boilerplate), trivial one-line fixes, mechanical changes. **Origin:** Taylor 2026-05-12 — the pseudocode-review pass on the phase-aware /api/chat handler caught real design bugs (Option A/B confusion, missing phase read, duplicated prep, redundant phase-update line) that the prose "explain before writing" pass would have missed.
- **Verify table/schema shapes at design time, not at build time.** When writing a design doc or pseudocode pass that references existing tables, columns, RPCs, or endpoint signatures, grep or Read the actual current schema/code BEFORE locking the design. Catching schema gaps at design time saves follow-on migrations + redesign cycles mid-build. **Origin: Taylor 2026-06-03** — the Probe taste-first design doc assumed `bypass_codes` had a `metadata` column it didn't, costing a separate migration 020 cycle that would have folded into 019 if verified at design time.
- **Pseudocode-review triage — same shape as cold-read.** When presenting pseudocode for Taylor's review, lead with the same triage the cold-read AI-mistakes-rundown uses, then the implementation detail underneath. Three parts in order:
  1. **Design-soundness verdict up front (per pseudocode pass).** Three signals: *how produced* (mirrors a tested existing pattern in this repo → LOW / novel problem-space + multiple novel decisions → HIGHER); *Claude blind-spot exposure* (concurrency/races, subtle authz, financial-correctness, **intent-vs-design** — the design does what was asked but not what was meant — privacy boundaries, distributed-system invariants → HIGHER); *coverage* (parallel to a green-tested existing path, or smoke-obvious if wrong → LOW). One line, e.g. *"LOW — mirrors existing Stripe checkout + webhook pattern; one intent-check worth confirming."*
  2. **Concerns routed to where Claude is blind or intent verification matters.** Priority: (a) **intent-vs-design — only Taylor can verify**; Claude states what the design *appears* to accomplish, Taylor confirms it's what *should* be accomplished. Single highest-value use of his attention. (b) **blind-spot failure modes** for any section touching concurrency/authz/financial-correctness/privacy/distributed-invariant. (c) **implicit decisions the pseudocode encodes** that Taylor might have wanted differently (defaults Claude chose silently, scope choices, skipped-concern lists that need confirming). Plumbing patterns Claude reliably gets right: green-light, don't list — same principle as the cold-read "Claude verifies the textbook classics solo and just reports the findings."
  3. **Rest-quickly path on LOW verdict.** Name the 0-1 genuinely-load-bearing item worth Taylor's eyes, or "trust the pattern — green-light." Don't manufacture concerns to fill space.

  Format underneath the triage stays the same (per `feedback_pseudocode_review_style.md`): numbered steps + inline AUDIT comments + concrete near-final syntax + file:line refs + explicit skipped-concern callouts + tagged TODOs. **Origin: Taylor 2026-06-01** — step 3 pseudocode for the Probe conversion screen listed concerns inline but had no up-front verdict or attention-routing layer; Taylor had to scan every AUDIT to figure out which mattered most. Cold-read solved that with the bug-likelihood-verdict pass on 2026-05-28; pseudocode-review inherits the same shape.
- **Speedups on LOW-verdict additive batches — the three-check gate.** When a batch passes ALL three checks: (a) all changes additive (no modifications to existing code paths, OR only mechanical additions like a new try-block between two existing lines), (b) every new function / migration / endpoint mirrors a tested pattern in the same file or codebase, (c) no novel intent-vs-design decision the pseudocode would surface — then:
  1. **Skip pseudocode-first.** Write the code directly. The pseudocode-review pass is ceremony with no decisions for Taylor to make on mirror patterns.
  2. **Bigger batches.** Land migration + helpers + endpoint hook as ONE batch with one triage at the end, not three smaller pseudocode-discuss-implement-review cycles.
  3. **Trim triage prose on LOW.** Verdict line + 0-1 concerns + rest-quickly is enough. Don't manufacture concerns to fill the format.
  4. **Pre-read files you expect to Edit during the batch.** The Edit tool's "must Read first" rule fails the second-batch Edit on a file last Read in an earlier session; do a 1-line Read upfront to avoid the round-trip.

  **What does NOT pass the gate** (and stays pseudocode-first + per-batch review): state machines, prompt logic, financial flows, schema design with real cohort-counting / tradeoff decisions, anything Drive-tier IP, anything modifying existing load-bearing paths. Intent-vs-design surfacing matters most where Claude is blind — don't shortcut those batches. **Origin: Taylor 2026-06-03** — the cohort-routing batch (migration ADD COLUMN + two helpers mirroring `getProfile`/`createScore` + one additive try/catch hook) ran pseudocode-then-implement-then-review when it could have run as one batch with end-of-batch triage, costing round-trips without buying review quality.
- **Stop and ask on decisions.** If a design decision comes up mid-build (architecture choices, how to handle edge cases, tradeoffs), stop and present the options to Taylor rather than making the call silently.
- **Present decisions as a brief, scannable list — not prose blocks (Origin: Taylor 2026-06-09).** When decisions need Taylor's call, lead with a numbered list where each item is ONE line: the decision + Claude's recommendation (→ **X**), plus a short reference (`file:line`, a doc section, or "see above") for anything that needs detail. Taylor scans the list; the explanation lives *behind* the reference, surfaced only if he asks for it. Do NOT bury the decisions inside explanatory prose — forcing him to extract them himself is exactly the cost the brief removes. The big-block version is the anti-pattern.
- **One decision at a time when the design is big — don't front-load the whole plan (Origin: Taylor 2026-07-23).** For a multi-part build with several coupled decisions, do NOT dump the full plan + full pseudocode + every decision in one turn — even correctly formatted as a scannable list, a big enough batch overwhelms and stalls. Instead: (1) **restate the problem in plain language first** (what's broken / what the fix is, non-engineer readable — an analogy beats file:line here), confirm that lands, THEN (2) **surface ONE decision at a time**, each with Claude's recommendation + why, and let Taylor rule before moving to the next. Sequence the decisions in dependency order (the one that shapes the others first). The full pseudocode gets **assembled once the decisions are settled**, not offered up front as the thing to react to. **The tell it was over-batched:** Taylor says "too overwhelming" / "restate." This does NOT replace the scannable-list rule — it's for when the *volume* of a single turn is the problem, not the format. Cheap check: if you're about to send >2 decisions plus pseudocode plus flags in one turn, split it. **Origin:** the todo #158 decompose-split plan landed all three architecture decisions + 40 lines of pseudocode + two flags in one turn; Taylor bounced it. Re-run as plain-restate → one decision → next worked.
- **No surprise complexity.** If a component is going to be more complex than expected, flag it and explain why before proceeding.
- **Invoke the `/claude-api` skill BEFORE designing any Anthropic-integration code.** The skill is specifically built for Anthropic SDK gotchas (tool_use schema constraints, model-version differences, streaming quirks, prompt caching patterns). Triggers include: adding a new Anthropic call site, modifying `callModel` / `callModelWithTool`, adding/changing tools or `tool_choice`, model upgrades (Sonnet 4.5 → 4.6 / 4.6 → 4.7), prompt-caching work. **Origin: Taylor 2026-05-12.** During the 3-agent build, two preventable API errors hit on first integration test: (a) top-level `allOf` in input_schema (Anthropic rejected 400), (b) Sonnet's no-assistant-prefill constraint on the synthesis call. Both are well-known gotchas the `/claude-api` skill knows about. **The cost of NOT invoking the skill = round-tripping through real API errors during manual verification, ~30 min lost per gotcha.** Cost of invoking ≈ 2-5 min upfront. Apply to any future Anthropic-integration work — RAG, scoring engine v2, A2 prompt iteration, model swaps. Also: when debugging Anthropic 400/500 errors, grep DEBUGGING.md FIRST — most known gotchas are already documented there.
- **Estimate assuming AI-assisted build, not solo.** When giving Taylor a time estimate for a task, assume Taylor is working with Claude Code (which is how work actually happens here), not writing every line himself. A "~1–2 hrs solo" task is typically ~15–30 min AI-assisted. Don't pad estimates with hand-coding time Taylor won't spend. If Taylor wants a solo estimate (e.g. for tasks where he's explicitly driving without AI — cold-reads, targeted manual rewrites), he'll ask.

### AI-code intent verification — spec → decision-plan → agent (Origin: Taylor 2026-07-23)

**This section is the current default for how load-bearing AI-written code gets designed and verified. Where it differs from the older "Pseudocode-first," "Pseudocode-review triage," the "Speedups" gate, and the PLAN-layer "pseudocode-first pass" language below, THIS section wins.** Those remain valid for the one case carved out in step 2 (novel structural design).

Three light layers, each surfacing intent at its level so Taylor **rules** instead of **hunts**:

1. **SPEC — Taylor authors the WHAT.** (Unchanged from Spec→Plan→Code below.) Highest-leverage artifact — it's what the agent diffs against, where Taylor's divergences-from-obvious get pinned so they become catchable, and the one thing the agent can't write for him (pure intent). **Put the most focus here.**

2. **PLAN — a surfaced-decision list, NOT pseudocode (default).** Claude lists every load-bearing HOW-decision as an explicit fork + recommendation; Taylor rules each; Claude fills the rest and writes it up. Replaces pseudocode-first as default because "I don't know what to look for in the pseudocode" means the artifact made Taylor *hunt* — the decision-list makes Claude *surface*, Taylor *rule*. **A plan Claude writes carries Claude's own obvious-but-wrong assumptions, so it kills silent assumptions ONLY where TAYLOR authored the decision** — that's the entire point of surfacing the forks.
   **KEEP actual pseudocode ONLY for novel structure** — new state machine / control flow / a real design fork where the bug lives in the HOW the spec can't reach and post-build rework is expensive. There Taylor's eyes on the pseudocode at design time are a decorrelated check the post-build agent can't replace. For spec-constrained implementation in a known/mirror pattern, skip both pseudocode and the decision-plan (speedup gate still applies) and lean on the agent.

3. **CODE, then the AGENT pass.** On any diff Claude writes for a load-bearing surface, run the intent-check agent and have Taylor verify before it's "done." Agent contract:
   - **Fixed** — contradictions where the spec is clearly authoritative and the edit is mechanical: fix, report `file:line` + one-sentence why.
   - **You-decide** — contradictions where *which side is right (code vs. a possibly-wrong/stale spec) is itself the judgment*, plus silent gaps + seam assumptions: surface, never touch.
   - **Never auto-fix in the silent-expensive slice** (auth/paywall, privacy/consent, scoring, session-state, prompt logic) without showing Taylor first — the fix itself can carry a fresh intent bug.
   - **Ends with a decision list, NOT a diff.** A tab that pulls Taylor's attention with a diff instead of a decision list interrupted too early.

**Verify before relaying (step 5).** After running intent-check, Claude spot-verifies each load-bearing finding's factual claims (`file:line`, ordering, schema/shape) against the actual source BEFORE relaying — never hand Taylor an unverified You-decide. Verification here is objective fact-checking, not judgment, so Claude self-verifying its own subagent is valid (no correlated-blind-spot problem — reading what a line says is objective). Every verified-real OR verified-false finding becomes a golden case in `summit/v1/notes/intent_check_golden_cases.md`.

**When to read a diff at all:** only where a bug is BOTH silent AND expensive. "If this were wrong, how would I find out?" LOUD (crash / failed test / user complains) → skip, fix-spec-later. SILENT (wouldn't know until prod / a real user / the pitch) → read. Check only (1) **intent** — does it do what Taylor MEANT, and (2) the one blind-spot mode for that boundary. Not correctness broadly — Claude catches the textbook classics solo.

**Surfacing the "obvious-but-wrong" residue** (obvious = correct absent domain meaning; wrong exactly where Taylor's intent attaches meaning the default lacks — concentrates in the IP, not the plumbing). Two bounded passes, NOT "assumption-extract everything": **(A)** scan the SPEC for language that diverges from obvious, hunt the code implementing it; **(B)** at the decision seams only — delete/cascade/uniqueness, empty/first-use defaults, ordering/tie-breaks, boundary/rounding, payload include/exclude, state transitions — state each choice as a plain-language assumption WITHOUT judging ("this FK assumes a node is meaningless once its session is gone"); Taylor rules the short list. **Feed every caught-false assumption back into the SPEC as an explicit divergence** so next time it's a catchable contradiction.

**Output format (agent + any intent-check):** grouped by file → function, each with a `### name — few-word purpose` header. Under each, per item: the literal `file:line` + code on its own line, blank line, one sentence why/what-breaks, blank line. Whitespace-separated, load-bearing few only, rest explicitly on the spec-reasoned choices.

**The honest floor — do NOT oversell this as covering all gaps.** No layer catches: (a) a faithfully-implemented-but-WRONG spec (only Taylor re-examining intent catches it); (b) the correlated obvious-residue where the agent shares Claude's prior and Taylor lacks the domain fork in the moment. "Cover all gaps" is the same trap as "spot every bug" — nobody's system does it; that's why production is the last layer. The win: the residue is small + known-shaped, and Taylor's attention is routed onto it. **Taylor's own eyes stay the floor on Drive-tier IP.**

**Skill framing:** Claude offloads gap-ENUMERATION (the skill AI is good at, that Taylor would never fully win). Taylor keeps intent-JUDGMENT (his domain moat, irreplaceable) — but that needs a read-to-comprehend floor, so he can't offload reading entirely, just read-to-catch-every-race. Every agent-surfaces→Taylor-rules loop is judgment practice, **as long as he actually rules, not rubber-stamps.**

**Multi-tab cadence:** plumbing/Review tabs → cycle freely (switching ~free). Drive/Watch tabs → context-switching costs most; the decision-list is what makes many-tabs safe (rule on 4 lines, not cold-read a diff). Two tabs handing genuine Drive-IP intent decisions at once → serialize.

**Bug fixes — NO spec, use the fix-flow.** A fix never gets a full spec. Scale by the silent-vs-loud filter:
- **Loud / trivial** (typo, crash, obvious one-liner) → just fix it; you'll know immediately if it's wrong. No contract, no agent.
- **Silent-expensive** (scoring / auth / state / consent / prompt) →
  1. Claude pulls the existing spec if one exists and runs the **debug-chain**: code-diverged-from-spec = implementation bug (fix the code); spec-was-wrong = design bug (fix the **SPEC** first, then the code, then feed it back).
  2. If no spec exists (most shipped code), Claude reconstructs a **1–3 line intent contract for just that behavior** — "currently does X (wrong), should do Y (right)" + the failure case that revealed the bug — and Taylor confirms the intended behavior. This is NOT a spec file.
  3. Propose the fix against that contract.
  4. **Run intent-check on the fix diff — a fix is NOT exempt; it needs the agent MORE.** Fixes are surgical, made under pressure, and the fix itself can carry a fresh silent bug (exactly what the F2 finding was — a validator written to fix the missing-prose case that didn't fire on the real path).
  5. **Blast-radius pass — outward check, only on shared-surface fixes.** Runs AFTER intent-check, and ONLY when the fix touches a surface with more than one consumer — a function, DB column, endpoint, session-state field, or shared constant read elsewhere. (A fix contained to one call path skips this; nothing else can break.) Intent-check looks *inward* (does the diff do what Taylor meant); this looks *outward* (does the changed surface still hold up everywhere it's used) — different search, so it's a separate step, not folded into the intent-check agent. It reuses the same read-only, surface-it-Taylor-rules posture and decision-list output.
     - Grep every consumer of the changed surface — all call sites of the function, all readers of the column/field, all callers of the endpoint.
     - For each, state in plain language the assumption it makes about the OLD behavior, then check the fix's NEW behavior against it. Never auto-touch — surface it, Taylor rules.
     - Output the same decision-list format: consumer `file:line` + one sentence on what breaks if the assumption no longer holds.
     - **The honest floor:** the green test suite / deploy gate is the backstop, but it only covers adjacent behaviors that HAVE tests. Blast-radius catches untested consumers by reading — it does NOT catch a consumer nobody grepped because the coupling is implicit (runtime string key, dynamic dispatch, cross-service). When the surface has that shape, say so explicitly.

  Never fix a symptom with no intent statement — that's where a patch to X silently breaks adjacent behavior nobody restated.

### Spec → Plan → Code (the three-layer build process for load-bearing features)

For any load-bearing / Drive-tier feature (anything with a real state/data flow, pedagogy logic, financial path, or pitch-surface IP), build in three separated layers, in order. **Do NOT collapse them** — the separation is the point. Each layer is reviewed and locked before the next begins.

**When the full SPEC layer is overkill — modification vs. net-new (Origin: Taylor 2026-06-09).** The standalone SPEC file (tech-free WHAT/WHY + acceptance/failure) earns its keep on **net-new load-bearing features with a large behavior surface** — multi-entity flows, ownership/privacy boundaries, financial paths, upload/instantiation edge cases, anything where the *what* itself carries many decisions. For a **focused modification to an existing load-bearing flow** — where the behavior contract fits in a few lines and the real risk lives in the *how* (state transitions, wiring, kickoff mechanics) rather than the *what/why* — **skip the standalone spec.** Go straight to the PLAN layer: a pseudocode-first pass with **~3–5 acceptance + ~2–3 failure cases stated INLINE at the top of the pseudocode**, plus the named design decisions. That captures the contract without the draft-and-approve ceremony the speedup gate exists to avoid. **The tell:** if you can write the behavior contract in a few lines and the open questions are all mechanism, it's a modification → pseudocode-with-inline-contract. If the acceptance/failure list is long and the *what* is genuinely undecided, it's net-new → full SPEC. **Guardrail:** when a modification is a deliberate *demo/throwaway shortcut* (e.g. hardcoding what the real feature will derive), say so in the pseudocode so the shortcut doesn't silently ossify into the permanent architecture — the real version still gets its full spec when it's built. This calibration sits alongside the "Speedups on LOW-verdict additive batches" gate above; note that *modifying* an existing load-bearing path still requires the pseudocode pass (it does not pass the skip-pseudocode gate), even when the standalone spec is skipped.

1. **SPEC — the WHAT and the WHY. Technology-free.** Describes the *behavior contract*. **No implementation detail** — no file names, no function signatures, no schema columns. A non-engineer should be able to read it and say "yes, that's the behavior I want." **Required components — a spec is not done until all are present:**
   - **WHAT** — what the feature does; every input/state it reads, every output/effect it produces.
   - **WHY** — why it exists (the value / the stakes).
   - **Acceptance criteria — in Given/When/Then form** (or an equivalent that carries all three components: a **Given** precondition/state, a **When** action/trigger, a **Then** *observable* expected outcome). The exact "Given/When/Then" words aren't required, but **all three components must be present** in each — a bare "the system does X" with no precondition/trigger is not an acceptance criterion. These ARE the mechanical-verification contract: each is a pass/fail check against the running system, so later verification = walking them one by one.
   - **Failure cases** — the error/edge behaviors (empty/null/first-use, partial failure, concurrent access, abandoned/resumed flows, every "what if X"), each written as acceptance criteria too (**Given** the failure condition, **When** the action, **Then** the required degradation/error behavior).
   Lives at `summit/v1/notes/specs/<feature>_spec.md`. **This is Drive-tier — Taylor owns the what/why/acceptance/failure decisions; Claude drafts structure + surfaces edge cases Taylor may have missed, Taylor rules on each.**
2. **PLAN — the HOW. Technical.** Only after the spec is locked. **Required sections — a plan is not done until all are present:**
   - **The HOW** — mechanisms + the pseudocode-first pass with its review triage; function seams + `file:line` touch-points; the testability seam pass.
   - **API contracts** — for every endpoint touched/added: method, path, auth requirement, request shape, and **each** response (status code + body shape), including the error responses.
   - **Data model** — schema shapes verified against the real DB (per the design-time rule): tables, columns, types, constraints, indexes, GRANTs, and which migration adds them.
   - **Error handling** — how each spec failure case is implemented (which response / refund / degrade / retry), mapped back to its acceptance criterion.
   - **Test strategy** — what gets tested, at what level (unit / in-process / mock-anthropic / smoke), each test mapped to the acceptance criterion it covers, and the seams that make it testable.
   - **Spec↔plan trace** — every spec acceptance criterion (and failure case) mapped to the mechanism that satisfies it, so a divergence is findable (this is what powers the debug chain below).
   Lives at `summit/v1/notes/plans/<feature>_plan.md` (or alongside the spec).
3. **CODE.** Claude writes it from the locked plan, at batch boundaries per the Oversight Policy.

**Review gate — Claude PROPOSES the spec/plan, Taylor EXECUTES (Origin: Taylor 2026-06-08).** Claude must **never write to a spec or plan file without Taylor reviewing the proposed content first.** Present the spec/plan edit as a *proposal* (show the content / the change in chat), get Taylor's explicit go-ahead, **then** write the file. This applies to **every** spec/plan edit — the initial draft, new sections, clause changes, acceptance criteria, API contracts, all of it — not just the first pass. The spec and plan are the load-bearing design contract and Taylor owns them, so nothing lands in those two files unreviewed. (CODE follows the normal batch-boundary oversight; this stricter propose-first gate is specific to the SPEC and PLAN layers. Drafting in chat for review is encouraged — *writing the file* is the gated step.)

**Outline-and-fill, NOT draft-and-approve (Origin: Taylor 2026-06-08).** When building a spec or plan, Claude provides the **skeleton** — the slots as *scenarios with the decision left blank*: for the SPEC, the acceptance / failure / edge slots (state the **Given/When**, leave the **Then** for Taylor); for the PLAN, the API-contract / data-model / error-handling / test-strategy slots. Each slot may carry a clearly-marked *suggestion*, but **Taylor fills the load-bearing decision** — Claude does NOT hand over finished prose for rubber-stamping. Pre-fill only already-settled decisions, tagged "(confirm)". Always include "anything missing?" prompts so completeness is Taylor's call too. **Route attention — hand Taylor ONLY the slots that are *silent-intent* (Claude would otherwise pre-decide the behavior) or *expensive to get wrong* (financial, privacy, data-integrity, pedagogy-positioning, intent-vs-design). The cheap / obvious / settled slots Claude fills and just notes as handled — don't make Taylor walk every slot.** Same attention-routing as the cold-read mistake pass: spend his attention where getting it wrong is costly, let him rest on the rest. **Why:** approving Claude's finished content is not authorship of a Drive-tier contract (see "Honest authorship"); the spec/plan only encode Taylor's mental model if he authored the decisions. The tell that this was skipped: Taylor catches a behavior Claude silently pre-decided (e.g. 2026-06-08, E5 "degrade silently" → Taylor flipped it to "tell the learner") — meaning other slots got rubber-stamped, not authored. **Best mode for the SPEC — Taylor writes his own list first, Claude pressure-tests (Origin: Taylor 2026-06-08).** Better still than Claude-hands-the-skeleton: Taylor writes his OWN acceptance / failure / edge list, then Claude **pressure-tests** it — adversarially challenges each call, hunts for holes, and surfaces only the **load-bearing** cases he missed (silent-intent + expensive-to-get-wrong) for him to fill; Claude fills the cheap/obvious gaps itself. Claude is the **gap-finder, not the drafter**. **After the pressure-test, Taylor authors the spec file itself** — Claude's deliverable is the gap-findings + the open decisions, NOT an assembled spec. Claude must not produce the full WHAT/WHY/acceptance/failure prose for Taylor to approve, even when labeled "for review" — that is draft-and-approve relabeled (the tell: Claude hands over a complete spec block and asks Taylor to confirm it). Claude then **reviews what Taylor wrote**. This is where the SPEC and PLAN differ on authorship: for the SPEC *Taylor* writes the file; for the PLAN *Claude* writes it up from Taylor's filled blanks (the spec already holds Taylor's decisions, so the plan only maps from it). **Origin: Taylor 2026-06-09** — on the debrief-scoring spec Claude pressure-tested correctly, then assembled the entire spec prose "for review," which is exactly the rubber-stamp path the gap-finder rule exists to prevent. **For the PLAN:** Claude provides the skeleton (the spec already holds Taylor's decisions, so the plan maps from it) — but surface **only the load-bearing parts** of the plan in that skeleton (the contracts/data-model/error-handling/test choices that are expensive to get wrong), not every line. Once Taylor fills the blanks, Claude writes them up (still subject to the review gate).

**The debug chain (why the layers stay separate):** when Taylor sees a bug, the first diagnostic is **"does the PLAN still match the SPEC?"** — a divergence there is a design bug (the plan solved the wrong problem), caught before touching code. If plan-matches-spec holds, *then* it's an implementation bug (code doesn't match plan). This routes every failure to the right layer instead of debugging blind. **Origin: Taylor 2026-06-05** — requested for the Req A seeded-session build; wants spec-first so the spec can later serve as mechanical verification, and a clean spec→plan→code trace so errors are localized to the layer that broke.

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
- **Pre-debugging walkthrough.** After the understanding check, walk through failure modes systematically. What inputs are the function's optional parameters really handling? What edge cases (empty, null, whitespace, wrong type) could trip the code? What environment assumptions could break in production (config, version drift, deployed state)? **For any UI/frontend work, mobile rendering is a required failure mode** — narrow viewport (<600px), portrait orientation, fixed-position elements colliding with the on-screen keyboard or input row, touch-target size, scroll behavior. Don't ship UI changes without checking mobile, even when the change is "just CSS" or "just a button." Origin: 2026-04-28, the consent box covered the chat input on mobile and blocked users from sending messages — a desktop-only check would have missed it. This has TWO outputs, both valuable:
  - **(a) Bug discovery.** Systematic "what could break this?" often surfaces real bugs in the just-written code. Every failure mode you enumerate is a question: "did I handle this case?" If no, that's a bug to fix and test before moving on. Example: the whitespace-summary bug in buildContinuationState was found this way.
  - **(b) Debugging speed.** Recurring symptom→cause mappings get captured in `DEBUGGING.md` so future-Taylor can grep a symptom at 11pm and find the diagnostic steps instantly.
  
  The walkthrough itself is ephemeral — don't save it as a document. Its durable output is (a) bug fixes + new tests, and (b) DEBUGGING.md entries.

  **Test-debt rule:** if a pre-debugging walkthrough surfaces *load-bearing logic* (security boundaries, correctness boundaries, privacy gates, anything where silent regression would cause real harm) that has *no test*, the walkthrough isn't complete until either (a) a regression test is added, or (b) the test debt is explicitly logged to the testing-foundation backlog (`project_summit_harness_plan.md` retroactive-coverage list) with a ship-by date. Don't end a walkthrough with "we found 4 untested boundaries" and no follow-up — that's how silent regressions land. Plumbing surfaced as untested doesn't need this; only the load-bearing pieces.

  **Who drives the walkthrough — depends on the code type. Claude must classify the code and propose a driver mode at the start of every walkthrough; Taylor confirms or overrides.** Don't silently pick a mode — surface the choice so Taylor can override (e.g. "this looks like plumbing — propose Claude-driven, but say so if you want to predict instead").

  - **Load-bearing logic** (cap math, scoring, state transitions, prompt rules, anything with computation Taylor will need to defend) → **Taylor predicts, Claude verifies.** Predicting forces him to confront edge cases himself. This is how the whitespace-summary bug in `buildContinuationState` was caught (2026-04-22). High value, slower.
  - **Plumbing** (process management, wiring, OS-level mechanics, lifecycle hooks) → **Claude analyzes, Taylor cold-reads findings + asks questions on gaps.** Bugs here come from OS/Node primitives Taylor doesn't have intuition for yet. Asking him to predict things he has no basis to predict is theater. Better: Claude shows the failure modes, Taylor learns the primitives + DEBUGGING.md gets seeded.
  - **Hybrid (default for mixed code, or anytime there are >5 scenarios)** — Claude proposes this proactively whenever the file has both load-bearing pieces and plumbing pieces, or whenever an exhaustive walkthrough would have a long tail. Format: *"I count ~N total scenarios. ~M of them are load-bearing or interview-relevant — predict those. I'll cover the rest."* Taylor picks the load-bearing/high-blast-radius/realistic-at-11pm scenarios; Claude fills the long tail. Fast AND comprehensive — prediction muscle on what matters, Claude covers OS-level/wiring quirks Taylor doesn't have intuition for yet.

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

### Testing Discipline (TDD)
- **Test before fix.** Write the test, run it, watch it fail for the RIGHT reason, then write the fix to make it pass. A test that passes before the fix is testing nothing.
- **Characterization tests** (retroactive coverage for working code that has no test). The "must fail first" rule doesn't apply — the code already works. Substitute discipline: the test must PASS against current code AND have a documented counter-example — the exact code change that would make the test fail. If you can't write the counter-example, the test pins nothing; drop it. The counter-example is what separates real characterization from theater.
- **Scaffolding-first when needed.** If tests need infrastructure that doesn't exist (a function to import, a mock mode), write MINIMUM stubs so the test can run-and-fail — then write the tests — then implement. Stubs exist so the red state is real.
- **Unit consistency.** Pick ONE unit (chars, tokens, bytes, whatever) and stick with it across the codebase. Convert at external-API boundaries ONCE, not at every call site. Mixed units produce off-by-4× bugs that are hard to find.
- **Predictive over reactive.** When a cap exists, budget for the worst-case payload size BEFORE sending, don't wait until the cap is crossed to react. `max_tokens` always belongs in pre-send checks — it's the known upper bound on response size.
- **Live-API tests are a separate tier.** Tests that hit paid APIs must be (a) guarded by an explicit env-var opt-in, (b) excluded from the deploy gate, (c) labeled "manual/verification only." They verify formulas against reality, not behavior under change.
- **The load-bearing rule.** When a test breaks the deploy gate, fix the test or fix the code — NEVER disable the gate. A gate that can be waived is theater. See `project_summit_harness_plan.md`. This includes never using `git push --no-verify` to bypass the pre-push hook. If the hook is wrong, fix the hook.
- **TDD division of labor.** When production code is Drive-tier or load-bearing Watch, TEST SPECIFICATIONS are a Drive-supervised decision — specs encode the behavioral contract, so the choices matter. **Acceptable patterns:** (1) Taylor specs from scratch; (2) **Claude DRAFTS specs from the design doc (failure modes + counter-examples + behavioral assertions), Taylor REVIEWS, prunes, or extends** — this is the recommended default for plumbing-with-state-machine work where failure modes dominate; (3) Taylor states behavioral contracts, Claude drafts tests against them — recommended for pedagogy-heavy work where intent dominates. TEST IMPLEMENTATIONS are Watch (Claude writes test code from approved spec). PRODUCTION CODE follows TDD red-green-refactor. **Don't let Claude pick test cases silently or invisibly** — every spec must be surfaced for Taylor's review before implementation. Origin: Taylor 2026-05-12 — pre-implementation spec pass on phase-aware /api/chat handler.
- **Testability planning — before writing load-bearing-correctness code.** Drive/Watch/Review classifies for *comprehension* (who reads carefully). It does NOT classify for *testability* (who designs the test seam). Some Watch-tier code is plumbing (correctly classified Watch) but has a load-bearing correctness boundary — financial trust, security gate, privacy boundary, anything where a silent regression causes real harm. Before writing that code, spend 2-5 minutes asking *"how will I write the regression test?"* and adjust the design if the answer requires retroactive plumbing. Specifically check: (a) is there a clean function/module seam to mock, (b) can the handler be invoked in-process without spawning a server, (c) does the auth/middleware/DB layer expose hooks for tests, (d) can scenarios be configured per-test without env-var sprawl. **If any answer is "no," fix the seam BEFORE writing the production code, not after.** This is NOT full TDD — no red-green-refactor ritual required, no test-first ceremony. Just a 2-5 min design pass for testability. **Triggers:** any code where a regression would (i) silently over-charge a user, (ii) leak a bypass/auth gate, (iii) corrupt persistent state, (iv) break a privacy boundary, (v) cause loud cascading failures that are hard to diagnose at 11pm. **Skip for:** Watch code without correctness boundaries (admin UX, observability, banners) — Lightning Watch inline specs (per `feedback_lightning_watch_protocol.md`) are sufficient there. **Origin: Taylor 2026-05-20.** Phase 2B paywall gate was written without a testability pass — converting the 12 Lightning specs to actual tests required retroactively adding `app` to server.js exports, a test-auth header hook, a `__setMockClient` hook on db.js, and surfaced 4 specs that couldn't be auto-tested without extending the mock-anthropic short-circuit. Cost ~25 min of seam-plumbing that would have been ~5 min upfront if the question "how will I test this?" had been asked at design time. The seam is now in place; the cost was paid once. The rule exists to not pay it again.

### Understanding Checks — Cold-Read vs Prediction Drill
Two complementary tools for verifying Taylor understands AI-written code. Both optional but at least one is required before declaring a component "done."

- **Cold-read (primary, default)** — Taylor reads the component end-to-end and narrates in his own words what each piece does. Good for broad comprehension; captures structure, error handling, edge cases.
  - **Before reading — name the patterns.** Claude lists the general programming patterns the file uses (e.g. "polling-with-deadline, child-process lifecycle, signal cleanup, buffered logging"). Taylor watches for them as he reads. **Why this matters:** tech interviews don't test "what does this file do" — they test "given problem X, can you reach for pattern Y." Naming patterns in cold-reads builds that retrieval muscle. File-specific knowledge fades; pattern recognition compounds.
  - **Per-section AI-mistakes rundown (REQUIRED first step — the "diagnose AI-written code" pass).** Goal: route Taylor's attention ONLY to where bugs are actually likely, and let him rest fast when they're not. For each changed section give (a) the file:line, (b) a one-line **kind-of-code / pattern** label, then run three parts in order:

    1. **Bug-likelihood verdict — state it up front (per diff or per section).** Estimate expected bug density from three signals:
       - *How it was produced:* TDD'd (red→green) / mirrors an existing tested pattern / carefully reviewed during the build → **LOW**. Fast / unreviewed / vibe-coded / large unread batch → **HIGHER**.
       - *Claude blind-spot exposure:* Claude reliably avoids AND solo-catches the textbook classics (output-escaping, owner filters, status codes, null checks) → those are LOW-yield for Taylor. Claude is genuinely weak on **concurrency/races, resource leaks, perf-at-scale, subtle authz beyond the obvious filter, floating-point, mobile rendering, and above all intent-vs-behavior** (code that works but does the wrong thing) → **HIGHER**.
       - *Covered elsewhere:* already pinned by tests, or smoke-obvious → **LOW**.
       Output one line, e.g. *"LOW — TDD'd + mirrors a tested pattern + no blind-spot exposure; trust the tests, glance at the one silent spot, then rest."*

    2. **Spend Taylor's time only where Claude is weak or blind.** Priority order:
       - **Intent-vs-behavior — ONLY Taylor can check this.** Claude states what each load-bearing spot *appears* to do; Taylor confirms it's what it *should* do. Claude treats code as authoritative and literally cannot catch "works but wrong." Highest-value use of his attention.
       - **Blind-spot failure modes** (race / leak / perf / authz / mobile) for any section touching them — list the specific ones, predict-driven where useful.
       The textbook classics: **Claude verifies those solo and just reports the findings** — don't make Taylor hunt for what Claude already catches. Keep every listed mistake specific ("dropped `.eq(user_id)` IDOR"), never generic ("add error handling"). More items for blind-spot-heavy sections; one or none for low-risk.

    3. **Rest-quickly path.** On a LOW verdict, do NOT manufacture a list — name the 0–1 genuinely-silent thing worth a glance (or "nothing — trust the tests") and let Taylor move on. **Skip smoke-obvious failures** (visual breakage, dead button, modal won't open, class/ID collision) — EXCEPT silent HTML/CSS ones a desktop smoke misses: **XSS / output-encoding in rendered user data, and mobile-only rendering.**

    **Why:** Taylor's attention is the scarce resource. Carefully-TDD'd code from a model that's good at the classics has near-zero yield on classic-mistake hunts (proven 2026-05-28: a full pass on the rename/delete diff caught nothing). The yield lives in Claude's blind spots and in intent — so route his time there and explicitly green-light resting when the verdict is LOW. The deeper narration/quiz steps below remain available for load-bearing IP. **Origin: Taylor 2026-05-28.**
  - **Stamp verified code with an obvious marker.** Once a section passes the mistake-check (and any concept gaps are closed), mark it in-code: `// ✅ COLD-READ VERIFIED <YYYY-MM-DD>` (`-- ` prefix for SQL), placed at the top of the verified function/endpoint/file. It's greppable and tells future-Taylor (and reviewers) exactly which AI-written code has actually been audited vs. merely shipped. Don't stamp code with unresolved concept gaps or open bug flags. **Origin: Taylor 2026-05-28.**
  - **What the narration must cover** — a cold-read passes only if Taylor can articulate all four:
    1. **Top-level flow** — what calls what, in what order.
    2. **Each helper's purpose** — what it does AND why it exists separately (not inlined).
    3. **Patterns** — name each pattern and point to where it appears.
    4. **Gaps** — anything Taylor couldn't explain. Gaps are the most valuable output; they get closed before passing.
  - **Pattern quiz (after narration)** — Claude picks ONE pattern from the file and asks Taylor to re-derive it from scratch in a *generic* interview-style problem framing ("if asked to poll a URL until ready with a timeout..."). Pseudocode is fine. Tests transferability — if Taylor can sketch it without referring to the file's specific code, the pattern is internalized. If not, re-walk that pattern before passing.
  - **Taylor-notes structure** — include a `## Patterns` section listing each pattern + where it appears in the file. Becomes a personal pattern library greppable before interviews.
  - **Passes if** Taylor can write taylor-notes (including patterns section) without looking at the code AND sketches the quizzed pattern correctly.
  - **Fresh-watched calibration — lighter mode for code Taylor watched land in the same session.** When Taylor (a) Drove the design (wrote the pseudocode or outline), (b) watched the implementation land batch-by-batch in real time, AND (c) saw the tests go red→green, the cold-read can be a **light pass**: narrate ONLY the load-bearing function(s), skip trivial helpers (one-line defaulters, small wrappers), skip the recognition-trigger-per-section ritual (batch them at end-of-file instead). The drive-watch-test-green loop already produced the comprehension — the cold-read is a refresher pass, not a discovery pass. Audit-mode rigor stays available for the load-bearing piece in the middle of the file. **Origin: Taylor 2026-05-12 — cold-read of `lib/three-agent.js` after he Drove the design + watched implementation + saw 14/14 tests green; standard Recap-on-every-section was ceremony for the trivial helpers, useful only on `synthesizeAndStore`.**
  - **AI code-smell checklist (separate skill from understanding).** As Taylor reads, he should also flag anything that smells like reflexive AI output rather than considered code. Common smells in AI-written code:
    1. **Defensive checks for impossible cases** — e.g. `typeof x === 'string'` when `x` is internally controlled and always a string. Real input validation belongs at boundaries; defensive checks inside trusted paths are noise.
    2. **Over-abstraction** — helper functions called once with names that read like job titles ("ResponseManager"). If it's used once, inline it.
    3. **Verbose try/catch that just rethrows** — wrapping a call in try/catch only to `throw err` adds nothing. If you can't recover, don't catch.
    4. **Made-up error messages for impossible errors** — "Failed to validate input format" when the input came from your own code two lines up.
    5. **Comments that re-state the code** — `// loop through users\nfor (const user of users)`. Comments should explain *why*, not *what*.
    6. **Unused parameters / dead branches** — `function foo(opts = {})` where `opts` is never read. Or `if (false)` blocks left after refactors.
    7. **"Just-in-case" code paths** — fallbacks for cases that can't happen given the actual call sites. Hypothetical robustness.
    8. **Inconsistent units / styles within the same file** — chars in one function, tokens in the next. AI doesn't always notice when it switches conventions mid-file.

    Smells flagged during the cold-read get discussed; we decide together whether to fix or leave. **This is a separate skill from understanding the code or recognizing patterns** — don't try to do all three in the same intensity. For a comprehensive audit-style read on new load-bearing code, all three apply. For shipped/working code, code-smell scan is the highest-leverage one.
- **Prediction drill (optional, diagnostic)** — Claude gives Taylor specific inputs to a function; Taylor predicts the return value WITHOUT running code. Good for verifying Taylor has internalized the actual computation, not just the prose description. Use for formula-heavy functions where off-by-one matters (e.g. cap checks, scoring, state transitions). 3-4 questions is enough; if Taylor misses one, the mental model diverges from code and we align before continuing.

**Which to use:** cold-read (with pattern naming + quiz) for every component. Prediction drill additionally for load-bearing formula functions. Skip prediction for plumbing (require statements, wiring, boilerplate).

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

### Oversight Policy When AI Writes Code
Once a design is approved, construction does NOT require line-by-line supervision. Review at BATCH BOUNDARIES, not within them.

- **Trust:** boilerplate, wiring, test plumbing, shell scripting, require/import statements, mock-mode mechanics.
- **Verify (must cold-read at each boundary):**
  - The logic core — the function or code path that is the heart of the change.
  - Test assertions — the "given X expect Y" claims, not the plumbing around them.
  - Taylor-notes for new components.
- **Sign-off standard:** "I understand this well enough to debug it later" — NOT "is the code correct." Correctness is often invisible at review time; comprehension is not.
- **Crumble signal:** if at any review Taylor can't cold-read something, that piece gets rewritten together before continuing. Per the anti-crumble principle in `project_summit_harness_plan.md`.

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
- Watch- or Review-tier work — NOT Drive, NOT cold-read, NOT prediction drill, NOT debugging that needs Taylor's keyboard.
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
| 2 — Watch | Medium-high | Claude writes plumbing, you observe + ask | Can do 2 hr stretches |
| 3 — Cold-read / comprehension | Medium | Reading AI-written code from queue | Mid-morning or post-lunch |
| 4 — Tech debt mechanical | Low-medium | Lint/typecheck fixes, test-debt conversion, npm audit cleanup, file-upload hardening | Afternoon — mechanical focus, lower creative demand |
| 5 — Outreach / admin / strategy | Different mode | Faculty emails, gameplan updates, scheduling | Batch — morning warm-up + end-of-day reflection |
| 6 — Summit-study | Different mode, recovery-shaped | Eat-your-own-dogfood learning sessions | 1-2 hr stretches. Counts toward CS-domain session data so isn't pure overhead. |

**Default 8-hour shape (build-heavy day):**

1. **Warm-up (30 min)** — Tier 5. Email, faculty outreach, scan queues + debt trackers.
2. **Deep build (3 hr cap)** — Tier 1. Drive-tier IP work.
3. **Lunch / hard break (1 hr)** — walk, no screens.
4. **Build follow-up (1.5 hr)** — Tier 2 Watch work after morning's Drive, OR Tier 3 cold-read of code touched this morning.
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

### Background Subagents
Background agents run async and notify when done. Tempting because they look like parallelism, but the parallel productivity is illusory if there isn't a real second task lined up — backgrounding then just defers Taylor's review without buying anything.

Before backgrounding any agent, run this 3-question gate:

1. **Is the previous change manually verified?** If no → don't stack. Foreground or pause-and-verify first. Stacking unverified work doubles the debug surface if something is wrong.
2. **Does Taylor have a real parallel task lined up?** If no → backgrounding just defers review. Use foreground. (Tell: if Taylor asks "what should I work on while this runs," that's a signal there was no real parallel task and the agent should have been foreground.)
3. **Is this load-bearing for Taylor's mental model?** If yes → strongly consider foreground so Taylor cold-reads at batch boundaries instead of after the diff lands. Per the Oversight Policy, comprehension is the sign-off standard, and watching the work happen makes comprehension easier than reading a finished diff cold.

**Batch-size rule.** An agent that will modify 3+ load-bearing files in one batch is almost always worth foregrounding or splitting, even if 2/3 gates pass. Big batches feel too expensive to read, so they get queued; queued reads decay. Split the work or pause-and-read between files. Origin: 2026-04-30 supabase migration produced 3 same-day queued cold-reads (admin.html + db.js + server.js) — none read promptly.

Default is **foreground**. Use background only when 2/3 pass AND the third isn't load-bearing.

Once an agent is running in background, you can't literally "bring it to foreground" — but you can recover the same supervision quality by treating the rest of the session as foreground: pause new work, manual-test prior unverified changes, then cold-read the agent's diff carefully on landing.

### Workflow by change type
Not all code is created equal. Apply different oversight workflows depending on what kind of change is in front of you. Classify FIRST, pick workflow SECOND.

**Classification announcement (required at start of every code task).** Before writing any code in response to a task, Claude must announce the classification: *"This looks like [Drive / Watch / Review] work because [reason]. Confirm or override?"* Don't silently default to writing — that's the same mistake as silently picking a cold-read mode. Writing without classification skips the deliberate choice about who has the keyboard.

**Drive (Taylor writes, Claude advises with snippets/answers).**
- For: pedagogy logic, prompt content, scoring/audit rules, the actual product surface.
- Why: Taylor must defend this in pitches, debug it under pressure, and own the reasoning. Comprehension here is non-negotiable.
- **Pitch-surface test (operational).** Before classifying anything as Watch or Review, ask: *"would a BYU prof / dept chair / investor ask me about this in a pitch?"* If yes, Drive it — even if the implementation looks like plumbing. The IP-defining work must be Driven; reviewing AI output is not authorship of the IP. See "Honest authorship" (item 6) in `How to own AI-written code efficiently` for the legal/practical framing.
- **How — outline-then-fill (the recommended pattern).** Taylor writes the *structural outline* (pseudocode + comments + intent for each step — the parts that compound for understanding). Claude fills in the *non-load-bearing syntax* (specific phrasing, JSON schema details, library-call wrapping, error handling boilerplate). Taylor owns the design, Claude handles the tedium. Avoids the slowdown of "Taylor writes every line" while preserving the comprehension lockdown of "Taylor decided every load-bearing structure."
- **Claude's posture in Drive mode:** explain the structure → draft hints / pseudocode / outline → wait for Taylor's draft → review and suggest refinements. Do NOT write the implementation. Use the `[Drive — your turn]` wait-time label so it's clear Claude is intentionally hands-off.
- **When NOT to use outline-then-fill:** truly straightforward Drive code (e.g. minor prompt tweaks Taylor knows by heart) where the outline is the implementation. Taylor just writes it directly. Don't ceremonialize.

**Watch (Claude writes in foreground, Taylor observes and asks questions in flight).**
- For: load-bearing infrastructure (deploy gate, session storage architecture, auth, anything Taylor will extend).
- Why: ~80% of the learning at ~50% of the time cost vs. driving. Mid-flight questions catch architectural drift before it's set in stone.
- **Extension test (operational).** Before classifying as Review, ask "will I modify this file in the next 4 weeks?" If yes, treat as Watch even if it looks like plumbing. The 2026-04-30 supabase migration looked Review-tier (CRUD, wiring) but was Watch-tier — score persistence extends exactly that code. Misclassifying load-bearing-but-coming-soon work as Review is the main source of cold-read debt.

**Review (Claude writes — foreground or background — Taylor cold-reads after).**
- For: plumbing (admin UX, cookies, file uploads, CSS, banners, wiring).
- Why: writing this yourself wastes scarce hours on patterns that don't compound. Reviewing working code is fast.

**Default rule:** if unsure between Watch and Review, pick Watch. Cost is small; comprehension upside is real.

**Boundary-in-disguise rule (Origin: Taylor 2026-07-22).** A change framed as UI / redesign / cleanup / plumbing (Review-tier) that touches **auth / session / redirect / token-or-cookie storage** is NOT Review-tier *for that part* — the correctness boundary hides inside the cosmetic 95%, and it slips because the task *looks* like plumbing. Tells: `getSession`, `signInWith`/`signOut`, `supabase.auth`, a session guard that redirects, `req.user_id`, `checkAdminPassword`, `localStorage`/`sessionStorage`/`cookie`, `refresh_token`, `JWT`. When you touch any of them, run the failure-mode pass on the boundary before writing: **(1)** enumerate the gate states — absent / valid / expired / **corrupted** / cross-version-stale — and confirm a *broken* one degrades cleanly instead of trapping the user; **(2)** self-heal: purge local auth state (`signOut({scope:'local'})`) *before* redirecting so a bad token can't get sticky; **(3)** redirect to the real login page with a reason flag, never a silent bounce; **(4)** pin any external auth dep (no floating `@latest`/`@2`); **(5)** add a regression test for the invalid-session path. A `PreToolUse` hook (`.claude/hooks/auth-boundary.js`) surfaces this checklist automatically on matching edits — but the hook is a **backstop**; the habit is the point. **Origin:** the professor-launchpad redesign added a hard `getSession()→redirect` guard with no handling for a *corrupted stored session*; a browser (Scott, Safari) that couldn't persist the session got trapped in an inescapable login loop, fixable only by manually clearing site data. The unpinned `@supabase/supabase-js@2` CDN tag was the aggravator (write/read version drift left the token unhealable).

**5-min cold-read tax on plumbing.** After every Review-tier batch, spend 5 minutes cold-reading what landed. Not to verify correctness — verification is already done. The point is to absorb the patterns (Express routing, cookie syntax, fetch idioms) so Taylor can diagnose AI-written code when it breaks at 11pm. The most load-bearing technical skill in 2026 is "diagnose AI-written code" — that requires having read enough patterns to recognize bugs. Reading is cheap; not having the muscle when you need it is expensive.

**Post-change cold-read prompt — closing the comprehension loop.** After any Watch- or Review-tier work lands (commit pushed, batch merged, feature shipped), the assistant must explicitly ask: *"Cold-read the diff now (targeted) or queue?"* Do NOT silently move on. The rules above (5-min tax for Review, full audit for Watch on load-bearing) only fire if there's a forcing function — without an explicit prompt, comprehension debt accumulates silently the same way test debt does.

- **Default toward "now"** for load-bearing changes (Watch-tier, anything touching session state, auth, prompts, or correctness boundaries). The diff is fresh and you'll never read it as efficiently again.
- **Queueing is fine for plumbing** (Review-tier — CSS, wiring, admin CRUD). Queue does NOT mean ignore — it means logged for later.
- **When queued:** append a line to `summit/v1/notes/cold_read_debt.md` in the format `<YYYY-MM-DD>: <files or sections> (<commit msg or short description>) — queued`. Surfaced at session-start so anything queued >7 days flags as drift risk.
- **Drive-tier work doesn't trigger this prompt** — Taylor wrote it, comprehension is already locked in.

### How to own AI-written code efficiently

Named synthesis so it's greppable. Four steps, sequenced — this is the workflow for the bulk of Summit's code:

1. **Cold-read the diff** (or full file if recently-AI-written) — comprehension via narration + recognition triggers. Builds durable mental model + transferable pattern recognition. Use `/cold-read`. **Pair with step 3 in the same sitting for load-bearing code** — write the regression tests before closing the file. Reading-then-testing in one pass locks comprehension in; doing them in separate sessions means the second pass usually doesn't happen.
2. **Findings-driven pre-debug** — Claude analyzes for bug surfaces (empty / null / wrong-type / boundary / concurrency / environment) and surfaces ⚠ flags + 🧪 test gaps. Taylor reviews findings, doesn't predict — predict-mode is reserved for interview-relevant code OR domain-context cases (pedagogy, prompt logic, intent verification).
3. **Tests** — write regression tests against the flag list while code is fresh. Each ⚠ becomes a fix + test; each 🧪 becomes a regression test.
4. **Production runtime** — N sessions over M days without bugs is the actual confidence signal you can show others.
5. **Defend check (shipping criterion for load-bearing code).** Before declaring load-bearing code shipped, ask: *"could I walk a hostile prof or interviewer through this in 5 minutes, without notes, and answer 'why this way and not the alternative?'"* If no, it's not shippable yet — regardless of test coverage. Three lenses, three different standards — all should pass for load-bearing IP code before shipping:
   - **"I can debug this later"** (Oversight Policy) → implementation fluency
   - **"I can defend why this way"** (defend check) → rationale fluency
   - **"I can honestly claim authorship of this"** (honest-authorship check, item 6) → IP defensibility

   The deploy gate blocks bad ships; the defend check blocks ships you can't *talk about* — the actual constraint for the BYU sale. Origin: Taylor 2026-05-05.

6. **Honest authorship — what you can claim as your IP.** Three distinct claims with different bars; don't conflate them.
   1. **Legal copyright.** US law (Thaler v. Perlmutter, 2023): purely AI-generated code is not copyrightable. Authorship requires creative contribution. **Cold-reading does not count as creative contribution. Driving does.** Architectural decisions you make and Claude implements probably count but are untested. Practical: don't claim copyright on the deploy gate; do claim it on the scoring engine you Drove.
   2. **"I designed this and can defend every choice"** — the pitch standard for BYU profs, dept chairs, investors. Cold-read + you-made-the-design-decision is enough here. *"I chose X because Y, here's the tradeoff with Z"* — you don't need to have typed the SQL.
   3. **"I wrote it line-by-line."** Wrong frame for AI-assisted dev. Don't make this claim.

   **The pitch-surface test (decides Drive vs cold-read for IP purposes):**
   > If a BYU prof / dept chair / investor would ask about it in a pitch, Drive it. If they wouldn't, cold-read is sufficient for honest authorship.

   **Mapping for Summit:**
   - **Drive (this is the IP):** scoring/audit engine, prompt content (`prompt.json`, `audit-prompt.json`, v2.2 encoding), pedagogy logic in Agent 2/3, scoring rubric implementation, anything encoding Scott's pedagogy spec.
   - **Cold-read sufficient (infrastructure, not IP):** deploy gate, test runners, persistence layer (`db.js`, schema migrations), admin UI, CSS/banners, observability/token-counting, SSE plumbing, session storage mechanics.

   **Cold-read alone is NOT enough for IP claims** on code that *is* the IP. Cold-read + design ownership IS enough for plumbing. The Drive-mode outline-then-fill pattern is the minimum bar for IP-defining work. Origin: Taylor 2026-05-05 — IP/authorship integrity check for the BYU sale.

7. **IP documentation discipline — what to log, who writes it.**

   For any **IP-defining decision** (Drive-tier work — scoring/audit engine, prompt content, pedagogy logic, anything you'd be asked about in a pitch), keep a short decision log at `summit/v1/notes/decisions/<date>-<topic>.md`. Template + index live in that directory.

   **Who writes what — same split as Taylor-notes, stricter:**
   - **Claude can scaffold:** template, index, supporting facts (date, files involved, related memory references). Not IP-defining content; just structure.
   - **Taylor writes the rationale.** WHY / ALTERNATIVES / TRADEOFFS sections MUST be Taylor-written. An AI-generated document about AI-assisted code actively *damages* the IP claim — Thaler v. Perlmutter requires human creative contribution. Claude paraphrasing Taylor's verbal explanation also counts as AI-mediated authorship; transcribe verbatim instead.

   **Why it pays off:** when an investor or dept chair asks *"who designed this?"* the log is your evidence. It only counts if it's actually yours. Doubles as the *"why this and not the alternative"* half of the defend-check (item 5) — pull up the log instead of reconstructing reasoning mid-pitch.

   Origin: Taylor 2026-05-11 — surfaced the right question ("does Claude writing the logs defeat the purpose?"). Answer: yes for the IP claim; no for pitch reference. The split protects the load-bearing use case.

Predictions are a personal comprehension tool, NOT a credibility signal. Tests + production runtime are what you point to when telling investors, collaborators, or interviewers "this code works." Don't conflate the two.

### Pre-demo polish pass (borrowed from gstack /cso + /qa + /review)

Three-tier audit. Run all three. Each tier produces a punch list; nothing ships to Bean, Reynolds, or any other external audience until each list is empty or explicitly waived. The structure + checklists below borrow heavily from Garry Tan's gstack skills, adapted for Summit:
- `/cso` — Chief Security Officer audit (https://github.com/garrytan/gstack/blob/main/cso/SKILL.md)
- `/qa` — Browser testing with regression generation (https://github.com/garrytan/gstack/blob/main/qa/SKILL.md)
- `/review` — Pre-landing code review on PR diffs (https://github.com/garrytan/gstack/blob/main/review/SKILL.md)

We chose to fold the checklists into CLAUDE.md rather than install gstack wholesale because gstack's build-phase tools (`/ship`, `/autoplan`, the CEO→Design→Eng pipeline) conflict with Drive/Watch/Review and the honest-authorship rule (item 6 above). Post-ship audit checklists are additive — they run on already-comprehended code where the design decisions are already locked in.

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
