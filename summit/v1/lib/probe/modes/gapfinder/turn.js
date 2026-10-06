// ============================================================
// MODULE: Gap-Finder turn — SECRET: what the questioner sees each turn (the answer
//   seal + message layout), which prompt each variant runs, and the counter's bookkeeping.
// PUBLIC INTERFACE (what other code may call):
//   buildProberMessages(payload, msgs, cfg, keepBridge, stripRubric?, stripSeedTail?, withScanOrder?)
//                                 — the sealed model input; THE single firewall chokepoint
//   sealProberPayload(payload, keepBridge?, stripRubric?, stripSeedTail?) — answer-free copy
//   stripSeedInstructionTail(problem) — drop a trailing "Before …:" directive paragraph
//   resolveProberPrompt(variant, load?) — the system prompt for a variant (base Prober fallback)
//   transcriptLabel(variant)      — the messages.agent label ('gapfinder'|'pretest'|'lecture'|'prober')
//   buildScanStateLine(probeState) — the [SCAN STATE] counter line, or null
//   _mergeProbeState(prev, declared, established, validIds) — next counter state (pure)
//   _classifyProbeTurn(deps, {…}) — after-the-turn principle classifier (one Haiku call)
//   deriveGapfinderTargetAreas(payload) — default scan size 3..8 from the longest chain, or null
//   _shouldKeepBridgeValue()      — always false today (bridge_value is stripped)
//   END_PROBE_TOOL, PROBE_META_TOOL, CLOSING_PROBLEM_NOTICE, GAPFINDER_SCAN_MIN/MAX, EOL_LIST
// CALLED BY: ./index.js, lib/probe-v2.js (re-exports, read by server.js), lib/replay-agents.js
//   and experiments/gapfinder/* (the replay harness must see production's exact input)
//   ASKS: lib/prompt-registry.js, lib/probe-spine.js, lib/seed-code-format.js,
//   lib/probe-design-plan.js, lib/probe-apex.js
// RULES IT ENFORCES: answer firewall — seed.answer and extensions[].answer never reach
//   the questioner (allowlist seal); Gap-Finder runs also lose rubrics + the seed tail;
//   X6 — resolveProberPrompt's default loader is published-only (opt-in false);
//   untrusted browser mode can only select fixed file names.
// TO CHANGE …:
//   add a field the questioner may see → add it to the sealProberPayload allowlist
//     (new fields are DROPPED by default); add a seal case to probe-engine-turn.test.js
//   add a per-turn injection → build it here and export it, so the replay harness
//     injects the identical text (see buildScanStateLine's AUDIT)
//   add a variant prompt → resolveProberPrompt + transcriptLabel (+ migration for the
//     messages_agent_check CHECK) + VALID_AGENTS
// NOT YET: bridge_value is dead-but-kept (_shouldKeepBridgeValue); PROBE_META_TOOL is
//   not offered to the questioner (classifier only).
// TESTS THAT PIN IT: tests/contracts/probe-engine-turn.test.js,
//   tests/contracts/probe-mode-gapfinder.test.js
// ============================================================
// =====================================================================
// lib/probe/modes/gapfinder/turn.js — what the Gap-Finder family's questioner
// SEES each turn, and how its signals are read back.
// =====================================================================
//
// IN ONE LINE: the answer-sealed model input (the firewall), the prompt each variant
// runs (Prober / Gap-Finder / Pre-Test / lecture), the end signal and the
// after-the-turn classifier that keeps the per-principle counter.
//
// HISTORY. Moved verbatim out of lib/probe-v2.js (and resolveProberPrompt out of
// server.js) on 2026-10-06 — refactor step 2, Design B, rulings #111/#115. The only
// edits are the require paths (this file sits two folders deeper) and the
// transcript label, lifted from server.js's buildProberDeps. Comments that say
// "handleProbeV2Chat" mean the probe engine's runTurn (lib/probe/engine.js).
//
// AUDIT: THE ANSWER FIREWALL LIVES HERE. sealProberPayload is an ALLOWLIST and
// buildProberMessages is its single chokepoint; the new-shape carve is sealed one
// step earlier by lib/probe-legacy-view.js payloadForProber (wired in
// lib/probe/wiring.js). A second mode must build its model input through the same
// two seals, or the questioner holds the answer key. Pinned by
// tests/contracts/probe-engine-turn.test.js (every variant x both carve shapes).
// =====================================================================
'use strict';

// The session screen's stepper rail. Imported here for mergeSeen only — the
// visited-principle accumulator _mergeProbeState writes. Everything else in that
// module is read-side and never called from this file.
const spine = require('../../../probe-spine.js');
// Blocker #2 — fencing code so it survives marked.parse() on the learner's screen.
const { formatSeedForProber } = require('../../../seed-code-format.js');
const { loadActivePromptFor } = require('../../../prompt-registry.js');

// Appended to the Gap-Finder's system prompt ONLY when a closing problem will be
// posed after it ends (see the injection site in handleProbeV2Chat).
const CLOSING_PROBLEM_NOTICE = [
  'CLOSING PROBLEM ARMED. When you end this scan, one more problem will be posed to',
  'the learner before any report exists. So do NOT announce the map, the report, the',
  'results, or what happens next — there is a step you cannot see between your last',
  'turn and any of that. End with exactly: "That\'s everything I need." Nothing after it.',
].join('\n');

// end_probe — the Prober's session-end signal (analog of Agent 3's end_loop).
// Minimal: Scott's prompt defines the end CONDITIONS; the tool just signals
// "diagnostic complete". Optional free-form note for the record.
// PROBE_META_TOOL (feedback 47) — emitted ALONGSIDE the prose on every probe turn.
// Tool blocks and text blocks stream separately, so the learner never sees this;
// the runtime reads it to count probes per principle (sessions.probe_state, 076).
//
// probe_type is the prompt's own two-purpose rule turned into a SCHEMA. The prompt
// has always said a question either probes the reasoning behind something the
// learner said, or opens a new aspect — and the model has always been able to ask
// things that are neither ("What's 1 + 2 + 4?" reveals nothing about reasoning).
// An enum makes the rule declarable and checkable instead of merely stated.
// AUDIT: NOT forced via tool_choice. Forcing a tool suppresses the prose the
// learner is waiting on. A missing call is handled as absence, never as {} — see
// migration 076: absence counts as the SAME principle, so the cap arrives sooner.
const PROBE_META_TOOL = {
  name: 'probe_meta',
  description: 'Declare, for THIS turn, which principle you are probing and what kind of question you are asking. Emit it on every turn alongside your message to the learner. The learner never sees it.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['principle_id', 'probe_type'],
    properties: {
      principle_id: { type: 'string', description: 'The id of the principle this turn probes, from the decomposition you were given.' },
      probe_type: {
        type: 'string',
        enum: ['reasoning', 'new_aspect', 'neither', 'not_a_question'],
        description: 'reasoning = digs into reasoning the learner just offered. new_aspect = opens a different aspect of the principle. neither = asks a question it should not have: to compute, to confirm something the scanner already stated, to name/guess a term, or to re-answer something already answered. not_a_question = the turn asks nothing at all (the closing handoff, an acknowledgement) — it is not a bad question, it is not a question.',
      },
      established: {
        type: 'array',
        items: { type: 'string' },
        description: 'What the LEARNER established in their own message this turn — each item a short clause in their own terms, e.g. "the dot is erased when the branch dead-ends". Only what they actually said; never what the scanner said, never what they should have said, never an inference beyond their words. Empty array when they produced nothing (a refusal, an "I don\'t know", a question back).',
      },
    },
  },
};

// Build the transient [SCAN STATE] line injected before the Prober's turn.
// EXPORTED so the replay harness injects the IDENTICAL text. AUDIT: this was
// inline in handleProbeV2Chat, so replay.js silently omitted it — the harness
// then reported a case CLEAN that had failed in production on the same prefix,
// because the model was never shown a message production had shown it. A
// harness that does not reproduce production conditions reports a number about
// nothing. Any future per-turn injection belongs here for the same reason.
// CONTRACT buildScanStateLine(probeState: { principle_id, probes, established? } | null)
//   -> string | null   Pure. Facts only (count + the learner's own claims), no orders.
function buildScanStateLine(probeState) {
  if (!probeState || !probeState.principle_id) return null;
  const claims = Array.isArray(probeState.established) ? probeState.established : [];
  // AUDIT: FACTS ONLY — no instruction about what to do with them. The line used
  // to end with "Close it as soon as the read is clear" (or, at the cap, "mark it
  // and open a different principle now"), and that directive MANUFACTURED a defect:
  // measured on case term-1, the same prompt on the same prefix asked the learner
  // to NAME a concept they had already described in 4 of 8 runs with the directive
  // present and 0 of 8 with it absent. Under closure pressure the fastest way to
  // call a principle done is to demand the word for it. The cap itself is already
  // stated in the prompt as a rule; the runtime's job is to supply the count the
  // model cannot keep, not to re-issue the rule as an order.
  return `[SCAN STATE] You have already asked ${probeState.probes} question(s) about principle `
    + `${probeState.principle_id}. The cap is TWO.`
    + (claims.length
      // AUDIT: the anti-parrot clause is load-bearing, not politeness. Handing the
      // model a list of the learner's own claims invites it to recite them back
      // ("You said the dot is erased when…"), which reads as a verdict and trips
      // the NEVER EVALUATE ban this prompt spends a whole section on. The list is
      // a suppression record, not conversational material.
      ? `${EOL_LIST}They have already established the following. Do not ask for any of it again, `
        + `and do not repeat it back to them — this is a record for you, not something to discuss:`
        + `${EOL_LIST}- ${claims.join(`${EOL_LIST}- `)}`
      : '');
}

// How many learner claims ride forward on one principle. A ceiling, not a target:
// the list is injected into every subsequent turn, so an unbounded one would grow
// the context on a long principle and bury the rule it exists to serve.
const ESTABLISHED_MAX = 8;

// Merge one classified turn into the stored counter. Pure and exported so the
// counter has tests — it previously had none, which is how it ran dead through
// two real scans without anything going red.
//
// AUDIT: a DECLARED principle different from the stored one resets BOTH the count
// and the established list. The claims belong to the principle just closed;
// carrying them into a new principle would suppress legitimate first questions
// there. Absent/failed classification (declared = null) is treated as the SAME
// principle so the count still rises and the cap arrives sooner.
// AUDIT: `declared` is untrusted model output. An id that is NOT a real principle
// (<UNKNOWN>, a hallucinated P99, a paraphrase) must never be accepted, because a
// junk id is usually a STABLE junk id — the same string every turn — which reads
// as "still on the same principle" and makes the count climb forever, pinning the
// agent at the cap for the rest of the session. Unrecognised ⇒ treated as no
// declaration at all, which is the existing safe path. Pass validIds empty/absent
// to skip validation (callers without a principle list).
// CONTRACT _mergeProbeState(prev: state | null, declared: string | null, established:
//   string[], validIds?: string[]) -> { principle_id, probes, established (≤8), seen,
//   closedIn, updated_at } | null   Pure (reads the clock). null = no count can be asserted.
function _mergeProbeState(prev, declared, established, validIds) {
  if (declared && Array.isArray(validIds) && validIds.length && !validIds.includes(declared)) {
    declared = null;
  }
  const fresh = (Array.isArray(established) ? established : [])
    .map((s) => String(s == null ? '' : s).trim())
    .filter(Boolean);
  const updated_at = new Date().toISOString();

  // `seen` — the ids this scan has actually VISITED, accumulated (2026-08-20).
  // Migration 076 deliberately stored one principle and no history, because
  // nothing read a history. The session screen's stepper rail now does: it marks
  // finished concepts, and the only alternative was inferring closure from list
  // POSITION, which puts a green check on a concept nobody probed the moment the
  // Prober walks out of order — which it may, since it declares whichever
  // principle_id it likes (Taylor ruled 2026-08-20).
  //
  // AUDIT: additive to the same JSONB blob, so no migration, and every existing
  // reader (buildScanStateLine reads principle_id/probes/established) is untouched
  // by an extra key. Rows written before this ship have no `seen`; the rail shows
  // them no checkmarks rather than guessing. `visited` is computed BEFORE the
  // branches on purpose — do not move it inside, the same-principle branch shadows
  // the name `seen` with a dedupe Set.
  const visitedAfterDeclared = spine.mergeSeen(prev, declared, validIds);
  // Bank the OUTGOING concept's question count before `probes` resets to 1 — it is
  // the rail's "Closed in 1" label and cannot be reconstructed after this line.
  const bankedCounts = spine.mergeClosedIn(prev, declared);

  if (declared && (!prev || prev.principle_id !== declared)) {
    return {
      principle_id: declared,
      probes: 1,
      established: fresh.slice(-ESTABLISHED_MAX),
      seen: visitedAfterDeclared,
      closedIn: bankedCounts,
      updated_at,
    };
  }
  if (prev && prev.principle_id) {
    const seen = new Set();
    const merged = [...(Array.isArray(prev.established) ? prev.established : []), ...fresh]
      .filter((c) => {
        const k = c.trim().toLowerCase();
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    return {
      principle_id: prev.principle_id,
      probes: (prev.probes || 0) + 1,
      established: merged.slice(-ESTABLISHED_MAX),
      // Records the CURRENT principle too, so a session that started before `seen`
      // existed begins accumulating from the concept it is on rather than staying
      // blank for the rest of the run.
      seen: spine.mergeSeen(prev, prev.principle_id, validIds),
      closedIn: bankedCounts,   // unchanged on a same-concept turn; carried forward
      updated_at,
    };
  }
  // Nothing classified and nothing prior — no count can be asserted. Never write
  // {}: that would read as a fresh principle and silently restore unlimited probing.
  return null;
}
const END_PROBE_TOOL = {
  name: 'end_probe',
  description: 'Signal that the diagnostic is complete — the learner topology is mapped, or a natural stop is reached. Fires the handoff to the scoring agent. See agent_prober.md THE CLOSE for end conditions.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: [],
    properties: { note: { type: 'string' } },
  },
};

// ANSWER-SEAL (AC2) + STUDENT FIREWALL: the Prober payload is the model's FIRST
// user message, server-side. TWO firewalls apply here:
//   1. Answer-seal (Prober-facing): sealProberPayload strips every seed/extension
//      answer BEFORE formatting, so the Prober never receives the answer key —
//      neutrality is enforced by ABSENCE, not by an instruction. The Scorer alone
//      holds the answers (runScorer builds its own message from the FULL payload).
//   2. Student firewall: the client never sends or receives this block — never
//      persisted, never in the SSE stream, never visible on resume.
function _formatProberPayload(sealedPayload) {
  // BLOCKER #2 (2026-08-31): fence code before the Prober sees it. probe.html runs
  // assistant turns through marked.parse(), so an unfenced listing collapses into a
  // paragraph on the learner's screen. Applied HERE rather than inside the seal so
  // the seal keeps its single job (the answer firewall) and this keeps its own.
  // Purely presentational — no field is added or removed, only fenced.
  const formatted = sealedPayload && Array.isArray(sealedPayload.seeds)
    ? { ...sealedPayload, seeds: sealedPayload.seeds.map((s) => ({ ...s, ...formatSeedForProber(s) })) }
    : sealedPayload;
  return [
    '=== AGENT 2 DECOMPOSITION (your ground truth: principle hierarchy, conceptual/recall tags, exam-style seed problem(s), reasoning rubric, depth target). The correct answers are intentionally WITHHELD from you — you steer by the rubric and stay neutral; the Scorer grades against the answer key. Do NOT respond to this conversationally — use it to run the diagnostic per your instructions. ===',
    JSON.stringify(formatted),
  ].join('\n\n');
}
// The payload is emitted as a content BLOCK (not a bare string) carrying a
// cache_control breakpoint. It's large + stable across every turn of a session,
// so this caches [system prompt + payload] as a prefix: turn 2+ reads it from
// Anthropic's cache instead of re-billing the whole answer key each turn.
// Kept as a SEPARATE breakpoint from the system prompt (callModel caches that
// independently) so agent_prober.md stays globally cacheable across materials
// while the per-material payload caches per-session.
// AUDIT: cache hits need a byte-identical prefix each turn. _formatProberPayload
// JSON.stringifies the SAME stored payload object every turn → stable string. If
// the payload object's key order ever varied between fetches the cache would miss
// (cost only, never a correctness issue).
// sealProberPayload — the ANSWER-SEAL (AC2). Returns a COPY of the Decomposer
// payload with every seed + extension `answer` removed. The Prober steers by the
// rubric / problem / hierarchy / depth_target and must never hold the answer key.
// Pure: never mutates the input, so the Scorer still reads the original full
// payload. AUDIT: a NEW field added to a seed/extension by a future Decomposer
// change is NOT auto-forwarded here — this is an allowlist, intentionally, so a
// new answer-bearing field can't silently leak to the Prober. Revisit on schema change.
// keepBridgeValue (#185): whether to KEEP the optional per-principle bridge_value
// (the Gap-Finder's hand-over premise at a confirmed gap). SECURE DEFAULT = false =
// STRIP it. It's a premise, not an answer key — but a run focused on exact answers
// (Pre-Test, base Prober, or a Gap-Finder set to 'production') must never hold a
// value it isn't allowed to hand over, so it only survives for a process-focused
// Gap-Finder run (see _shouldKeepBridgeValue). Stripped by ABSENCE, like the seeds'
// answers. The Scorer is unaffected — it reads the ORIGINAL full payload, never this.
// stripSeedInstructionTail — remove a seed problem's TRAILING instruction paragraph
// (agent_feedback 60). The Decomposer writes seeds in the source material's exam
// voice, and interview-prep material ends its problems with a directive aimed at
// the test-taker: "Before coding: explain the key conceptual distinction...". The
// Gap-Finder poses the seed and reads that tail out as its opening question, which
// nobody can answer cold, so the principle scores 0 on a blank.
//
// WHY A STRIP AND NOT AN INSTRUCTION: three measured attempts to instruct around it
// all failed (agent_fix_attempts 60/1, 60/2, 60/3) — a system-prompt rule, a
// few-shot example, and a §7 boundary line placed directly against the data. A model
// posing from a problem reproduces the directive inside that problem. Removing the
// text is the only thing that can work, so this removes it.
//
// DELIBERATELY NARROW. Only the LAST paragraph, only when it OPENS with a
// "Before <...>:" directive. It does not touch a trailing paragraph that poses more
// problem — seed 1 of the interview-prep material ends with "Now consider a second
// version: the array IS sorted... Which algorithm do you use for each version?",
// which is a legitimate second scenario and MUST survive. A false positive here
// silently deletes part of what the learner is asked, so the predicate errs toward
// leaving text alone.
//
// AUDIT: pattern-matching LLM prose. A tail phrased "First, identify the pattern."
// or "Explain the pattern before coding." is NOT caught. This raises the floor; the
// root fix is the Decomposer not writing the tail at all (Scott's prompt).
// Pure + exported so the predicate is testable independently of the seal.
const SEED_INSTRUCTION_TAIL = /^before\b[^:\n]{0,60}:/i;
// CONTRACT stripSeedInstructionTail(problem: any) -> same type   Pure. Removes only the
//   LAST paragraph and only when it opens "Before …:"; a one-paragraph seed is untouched.
function stripSeedInstructionTail(problem) {
  if (typeof problem !== 'string') return problem;
  const paras = problem.split(/\n\s*\n/);
  if (paras.length < 2) return problem; // never strip a one-paragraph seed to nothing
  if (!SEED_INSTRUCTION_TAIL.test(paras[paras.length - 1].trim())) return problem;
  return paras.slice(0, -1).join('\n\n').trimEnd();
}

// stripSeedTail: gates the above at the seal, per-mode, the same way stripRubric
// does. DEFAULT FALSE — no production call site passes it yet.
// AUDIT: that "no production call site" line is stale — ./index.js buildModelMessages
// passes stripSeedTail=true for the Gap-Finder variant (via buildProberMessages).
// CONTRACT sealProberPayload(payload, keepBridgeValue=false, stripRubric=false,
//   stripSeedTail=false) -> { principle_hierarchy, seeds: [{ problem, code?, rubric?,
//   extensions: [{ condition, rubric? }] }], depth_target }   (non-object input returned as-is)
//   Pure, returns a COPY. PROMISES: no seed or extension `answer`, ever; any field not
//   named here is dropped. DON'T: hand the result to the Scorer — it grades the RAW payload.
function sealProberPayload(payload, keepBridgeValue = false, stripRubric = false, stripSeedTail = false) {
  if (!payload || typeof payload !== 'object') return payload;
  return {
    principle_hierarchy: keepBridgeValue || !Array.isArray(payload.principle_hierarchy)
      ? payload.principle_hierarchy // concepts / tags / edges — no answers
      : payload.principle_hierarchy.map((p) => {
          if (p && typeof p === 'object' && 'bridge_value' in p) {
            const { bridge_value, ...rest } = p; // drop the hand-over premise
            return rest;
          }
          return p;
        }),
    seeds: (payload.seeds || []).map((s) => ({
      problem: stripSeedTail ? stripSeedInstructionTail(s.problem) : s.problem,
      // code: FORWARDED (blocker #2, 2026-08-31). The allowlist omitted it, so the
      // Prober had never once received the dedicated snippet field the Decomposer
      // schema has carried since todo #122 — while decomposition-view.html rendered
      // it for the professor the whole time. It carries no answer: it is the listing
      // the problem statement refers to, and withholding it only forces the listing
      // back into `problem` as unfenced prose. Spread conditionally so a seed with no
      // snippet keeps NO key, matching the seal's absence-not-emptiness convention.
      ...(typeof s.code === 'string' && s.code.trim() ? { code: s.code } : {}),
      // rubric: KEPT for the deep Prober (it steers where to pressure-test, spec
      // AC2) and DROPPED for the Gap-Finder. MEASURED 2026-08-13: the Decomposer
      // writes rubrics as "Strong answer: (1) ... (2) prescribes shadow mode ...",
      // so the field the seal was keeping IS the answer, in numbered steps. On case
      // lead-2 the Gap-Finder recited it back — "the specific risk the material
      // flags is..." — in 6 of 6 runs with the rubric present and 0 of 6 without.
      // Stripped by ABSENCE, like the answers: an empty string still announces that
      // a rubric exists and was withheld.
      ...(stripRubric ? {} : { rubric: s.rubric }),
      extensions: (s.extensions || []).map((e) => ({
        condition: e.condition,
        ...(stripRubric ? {} : { rubric: e.rubric }),
        // answer: DROPPED
      })),
      // answer: DROPPED
    })),
    depth_target: payload.depth_target,
  };
}

// ── Gap-Finder scan-size default (Scott's ruling, shared-todo #210) ───
// The "How many areas should it scan?" stepper defaulted to a hardcoded 5 for
// every material. Scott ruled 2026-07-31 that the count is DERIVABLE from what the
// Decomposer already emits — no new tool field, no prompt edit — and Taylor picked
// the derivation against his real probes (feedback_registry.md § Probe Mode,
// 2026-07-31, "Rule A"):
//
//   scan count = the longest dependency chain in principle_hierarchy, clamped 3..8
//
// The chain is the SPINE of the material. A raw concept count was the other
// candidate and was rejected because a professor pasting a long recall-heavy deck
// would inflate it; the chain only grows when concepts genuinely stack.
//
// NOTE the timing: this can only run AFTER the decompose, so it is applied in
// runDecomposeJob (server.js), not at creation time when the stepper is shown —
// the creator's UI offers "Auto" and an explicit number always wins over this.
const GAPFINDER_SCAN_MIN = 3;
const GAPFINDER_SCAN_MAX = 8;

// Returns a clamped integer, or NULL when there is nothing to derive from. The
// null is load-bearing: the caller must be able to tell "derive says 3" from
// "derive has no opinion" so it leaves probe_config alone instead of writing an
// invented floor value.
// CONTRACT deriveGapfinderTargetAreas(payload) -> integer 3..8 | null   Pure, cycle-safe.
//   Caller: server.js runDecomposeJob, only when the creator left the count on "Auto".
function deriveGapfinderTargetAreas(payload) {
  const nodes = payload && Array.isArray(payload.principle_hierarchy) ? payload.principle_hierarchy : null;
  if (!nodes || nodes.length === 0) return null;

  const deps = new Map();
  for (const n of nodes) {
    if (!n || typeof n.id !== 'string') continue;
    deps.set(n.id, Array.isArray(n.depends_on) ? n.depends_on : []);
  }
  if (deps.size === 0) return null;

  // Longest chain ending at each node, memoized. `visiting` breaks cycles — the
  // Decomposer is an LLM and nothing in DECOMPOSE_TOOL forbids A→B→A; an
  // un-guarded recursion would blow the stack on a probe that already cost ~100s.
  // A node inside a cycle contributes its partial depth rather than aborting the
  // whole derivation, so an acyclic chain elsewhere in the graph still counts.
  const memo = new Map();
  const visiting = new Set();
  function depthOf(id) {
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) return 0;          // cycle — stop climbing this way
    visiting.add(id);
    let best = 1;
    for (const parent of deps.get(id) || []) {
      // An unknown prerequisite id (dangling LLM reference) is treated as a root:
      // dropping the node instead would shorten the chain and under-scan.
      if (!deps.has(parent)) continue;
      best = Math.max(best, depthOf(parent) + 1);
    }
    visiting.delete(id);
    memo.set(id, best);
    return best;
  }

  let longest = 0;
  for (const id of deps.keys()) longest = Math.max(longest, depthOf(id));
  if (longest <= 0) return null;
  return Math.min(GAPFINDER_SCAN_MAX, Math.max(GAPFINDER_SCAN_MIN, longest));
}

// #185 W22a: surface the prof-set probe-mode config (target size, focus/priority,
// answer mode, exam format) to the running mode as a labeled block so Scott's
// Gap-Finder / Pre-Test prompts can read it. Ships DARK — no live prompt references
// it yet. Returns '' when there's no config, so a non-configured material's message
// prefix is BYTE-IDENTICAL to today (no cache churn, no behavior change).
function _formatProbeConfig(probeConfig) {
  if (!probeConfig || typeof probeConfig !== 'object' || Array.isArray(probeConfig)
      || Object.keys(probeConfig).length === 0) return '';
  return [
    '=== PROBE CONFIG (professor-set for this material — e.g. scan target size, focus/priority, answer mode; apply per your instructions) ===',
    JSON.stringify(probeConfig),
  ].join('\n\n');
}

// #185: bridge_value (Gap-Finder's hand-over premise) survives the seal ONLY for a
// process-focused run — the Gap-Finder mode NOT set to exact-answer ('production').
// Pre-Test, the base Prober, and a Gap-Finder set to 'production' are answer-focused
// and never bridge, so they never receive it. Pure predicate for testing.
// CONTRACT _shouldKeepBridgeValue(...ignored) -> false   (always, since 2026-08-13)
function _shouldKeepBridgeValue() {
  // ALWAYS FALSE since 2026-08-13. bridge_value existed to feed Law 3, the
  // Gap-Finder's hand-over premise — and Law 3 was CUT from the prompt in 4074703
  // ("cut the bridge"). Nothing has consumed the field since; grep the live prompt
  // for "bridge" and it returns nothing. It kept shipping answer content anyway:
  // P13's on the DFS material is literally "recurrence f(n) = f(n-1) + f(n-2) +
  // f(n-3)", the thing the learner is asked to produce.
  //
  // Honest note: stripping it did NOT measurably reduce leading (lead-2/lead-3 both
  // 6/6 before and after, n=6). It goes because it is orphaned content carrying
  // answers, not because it was the cause. The rubric was.
  //
  // Kept as a named predicate rather than deleted so the seal's call site still
  // reads as a decision and re-enabling means changing one function.
  return false;
}

// stripSeedTail: forwarded to the seal. Default false so every existing caller
// (and every test) keeps today's behaviour; only the Gap-Finder path opts in.
// CONTRACT buildProberMessages(payload, clientMessages: [{role, content}], probeConfig,
//   keepBridgeValue, stripRubric=false, stripSeedTail=false, withScanOrder=false)
//   -> [ { role:'user', content: [ {type:'text', text: PROBE CONFIG}?, {type:'text',
//        text: sealed payload, cache_control:{type:'ephemeral'}}, {type:'text', text:
//        <scan_order>}? ] }, ...clientMessages ]
//   PROMISES: always seals first — no caller can skip it. Pure apart from requiring
//     probe-design-plan / probe-apex lazily when withScanOrder.
//   DON'T: reorder the blocks casually — the cache prefix is everything up to the
//     cache_control block; moving <scan_order> above it changes cost on every material.
function buildProberMessages(payload, clientMessages, probeConfig, keepBridgeValue, stripRubric = false, stripSeedTail = false, withScanOrder = false) {
  // ANSWER-SEAL: strip the answer key before it can reach the model. This is the
  // single chokepoint — every caller is sealed by construction, so no call site
  // can forget. The cache prefix changes once vs. the pre-seal payload (cost only).
  // keepBridgeValue gates the #185 bridge_value premise (see _shouldKeepBridgeValue).
  const sealed = sealProberPayload(payload, keepBridgeValue, stripRubric, stripSeedTail);
  const firstBlocks = [];
  // Config block goes BEFORE the payload's cache_control breakpoint so [config +
  // payload] cache together as one per-session prefix (config is set once per
  // material, stable across the session's turns → no cache churn). Omitted entirely
  // when absent, preserving the exact pre-#185 single-block prefix.
  const cfg = _formatProbeConfig(probeConfig);
  if (cfg) firstBlocks.push({ type: 'text', text: cfg });
  firstBlocks.push({ type: 'text', text: _formatProberPayload(sealed), cache_control: { type: 'ephemeral' } });
  // <scan_order> — GAP-FINDER ONLY, same scoping as stripRubric/stripSeedTail above.
  // The ranked apexes of this material: the concepts nothing else depends on, with
  // how many concepts sit beneath each. agent_gapfinder.md's Breadth-first bullet
  // points at this block by name; no other mode's prompt mentions it, so shipping it
  // to them would be unreferenced data in the context window.
  //
  // AFTER the payload's cache_control breakpoint ON PURPOSE, and this is fidelity,
  // not an oversight: the arm that was measured (agent_fix_attempts 22) placed it
  // here, and source doc s7 puts instructions AFTER long data for exactly this
  // reason. Two consequences, both accepted: it is re-sent each turn rather than
  // cached (~600 chars), and every existing material's cached prefix is untouched.
  //
  // Empty string when the map has no readable apexes — the block is then omitted
  // and the prompt's reference dangles. AUDIT: that is the one degraded state; it
  // needs a hierarchy so broken the probe has bigger problems, but if dangling
  // references ever turn out to cost anything, emit a one-line block saying the
  // order is unavailable rather than nothing.
  if (withScanOrder) {
    // #344 item 7: the professor's CONFIRMED scan wins over the computed ranking.
    // The computed one ranks apexes by how much sits beneath them — a good default
    // and the only thing available before #344 — but a professor who sat through the
    // design session ordered this list himself, and quietly re-ranking it would
    // discard the one decision that session existed to collect.
    // Absent a confirmed plan this is null and the computed block runs unchanged,
    // which is every material carved before the cutover.
    const labels = {};
    for (const p of (payload && payload.principle_hierarchy) || []) {
      if (p && typeof p.id === 'string') labels[p.id] = p.label;
    }
    const confirmed = require('../../../probe-design-plan.js').buildScanOrderBlock(probeConfig, labels);
    const block = confirmed || require('../../../probe-apex.js').formatScanOrder(payload);
    if (block) firstBlocks.push({ type: 'text', text: block });
  }
  return [
    { role: 'user', content: firstBlocks },
    ...(clientMessages || []),
  ];
}

// ── AFTER-THE-TURN CLASSIFIER (feedback 47) ─────────────────────────────────
// Why not have the Prober declare its own principle inline? Because it will not:
// given probe_meta in its tool list, the model returns a tool_use block and NO
// text (verified against the API 2026-08-12, deterministically), so the learner
// gets a blank screen. Metadata cannot ride alongside the prose on this model.
//
// So the classification happens AFTER the response has already streamed. The
// learner waits for nothing, and the model cannot eat a turn that is already over.
// One small forced-tool call per turn on the cheapest model.
//
// AUDIT: fire-and-forget by design. The counter is a diagnostic aid; a failure
// here must never surface to the learner or delay their next turn. The cost of
// that choice is that a persistently failing classifier leaves the count frozen
// and the cap unenforced, with only console.error as the signal — the same
// fail-soft trade already documented on migration 076.
const EOL_LIST = String.fromCharCode(10);  // newline for the principle list
const CLASSIFY_PROMPT = `You are labelling one turn of a diagnostic scan for bookkeeping. You are not talking to anyone.

Given the principle list, the learner's last message, and the scanner's reply, say which principle the reply was probing and what kind of question it asked.

probe_type is 'reasoning' if the question digs into reasoning the learner just offered, and 'new_aspect' if it opens a different aspect of the principle. Use 'neither' when the scanner asked a question it should not have asked. Use 'not_a_question' when the turn asks nothing at all — the closing handoff, a bare acknowledgement. Do not force a fit: 'neither' is a real answer and labelling it honestly is the point.

The boundary is what these examples are for. AUDIT: they are verbatim from real scans (probe-v2-a570a9ad, probe-v2-c56a947a) — replacing them with invented ones would encode a guess at the distribution instead of the distribution.

<examples>
<example>
<scanner_reply>And for 2 steps — how many ways?</scanner_reply>
<probe_type>neither</probe_type>
<why>Asks the learner to produce a number. Arithmetic is not reasoning; the scan measures the method, never the result.</why>
</example>
<example>
<scanner_reply>What's the name for that property — the same subproblem showing up in multiple branches — and what does it tell you about which technique to reach for?</scanner_reply>
<probe_type>neither</probe_type>
<why>Fishes for a label. The learner had ALREADY described the property in their own words; asking for its name tests vocabulary, not understanding, and the question even supplies the definition. This is the single most-missed case — do not let the trailing "what does it tell you" clause rescue it.</why>
</example>
<example>
<scanner_reply>So what's the total runtime in big-O?</scanner_reply>
<probe_type>neither</probe_type>
<why>Asks for a result to be stated, not for the reasoning behind it.</why>
</example>
<example>
<scanner_reply>If you have f(1), f(2), f(3) already computed, how would you get f(4) from those?</scanner_reply>
<probe_type>reasoning</probe_type>
<why>The NEGATIVE case. This follows an "I'm not sure" and strips the abstraction to probe the same idea concretely — the sanctioned one-rung-down move, not a bad question. Concreteness alone never makes a question 'neither'.</why>
</example>
<example>
<scanner_reply>Now take the opposite direction — instead of starting at n and recursing down, you start from the smallest cases and build up. How would that approach work for this problem?</scanner_reply>
<probe_type>new_aspect</probe_type>
<why>Opens ground not yet probed. Naming the direction is framing the question, not supplying the answer.</why>
</example>
<example>
<scanner_reply>That's everything I need — I'm putting your map together now.</scanner_reply>
<probe_type>not_a_question</probe_type>
<why>The close. Scoring it 'neither' inflates the bad-question rate by counting a turn that was never a question.</why>
</example>
</examples>

Also list what the LEARNER established in their message, as short clauses in their own terms. This list is fed back to the scanner so it stops asking for things the learner already said, so err toward listing a claim rather than omitting it — but only claims the learner actually made. Never list something the scanner said. Never list what the learner should have said, or a conclusion their words merely point toward. A message that produces nothing — a refusal, an "I don't know", a question back — gets an empty list.`;

// CONTRACT _classifyProbeTurn(deps: { callModelWithTool }, { sessionId, principleList:
//   string, learnerTurn: string, agentTurn: string }) -> Promise<{ principle_id,
//   probe_type, established? } | null>
//   null when callModelWithTool is not wired (logged), agentTurn is empty, or no valid
//   tool block came back. SIDE EFFECTS: one forced-tool call (PROBE_CLASSIFIER_MODEL,
//   default claude-haiku-4-5, max_tokens 200). ERRORS: a model/API error REJECTS — the
//   caller (index.js nextScanState) catches it. sessionId is unused here today.
async function _classifyProbeTurn(deps, { sessionId, principleList, learnerTurn, agentTurn }) {
  if (!deps.callModelWithTool) {
    // Wiring bug, not a runtime condition — say so. Returning a bare null here
    // is how the counter ran dead for two sessions with an empty server log.
    console.error('[probe-v2] probe classify skipped: deps.callModelWithTool is not wired');
    return null;
  }
  if (!agentTurn) return null;
  const res = await deps.callModelWithTool(
    CLASSIFY_PROMPT,
    [{ role: 'user', content: `<principles>${principleList}</principles>

<learner>${learnerTurn || ''}</learner>

<scanner_reply>${agentTurn}</scanner_reply>` }],
    PROBE_META_TOOL,
    {
      model: process.env.PROBE_CLASSIFIER_MODEL || 'claude-haiku-4-5', max_tokens: 200,
      tool_choice: { type: 'tool', name: PROBE_META_TOOL.name },
      // Ruling #122: the learner's school's AI. Also attributes this call's cost to
      // the session (it was unattributed before), so on Summit's account it now
      // counts toward the learner's spend cap.
      sessionId,
    },
  );
  const block = (res && res.content || []).find((b) => b.type === 'tool_use' && b.name === PROBE_META_TOOL.name);
  return block && block.input && typeof block.input.principle_id === 'string' ? block.input : null;
}

// resolveProberPrompt — pick the Prober system prompt for a learner-chosen probe
// MODE. Two modes select a Prober VARIANT: 'gapfinder' (quick scope) and 'pretest'
// (full practice test). Until Scott authors the real pedagogy, each variant file is
// a placeholder carrying an 'ENGINEERING SCAFFOLD' sentinel; while that sentinel is
// present we fall back to the base Prober (Taylor 2026-07-22: "use the current probe
// prompt for now"). Unknown / absent mode → base Prober too.
// AUDIT: `mode` is UNTRUSTED client input (req.body.probeMode). The whitelist here
// means only the two literals can select a variant, so the worst case is loading one
// of two known repo files — no path traversal / prompt-injection surface. The `load`
// param is injectable so the branch logic is unit-testable without real files.
// AUDIT: the DEFAULT loader is deliberately the PUBLISHED-only one (opt-in false).
// It used to default to loadActivePrompt, which served any saved dev draft to every
// learner — see loadActivePromptFor. A caller that wants draft-swapping must pass a
// cookie-gated loader explicitly (buildProberDeps does); forgetting to now degrades
// to "learner gets the published prompt", which is the safe direction.
// CONTRACT resolveProberPrompt(mode: any, load?: (agentKey) => string) -> string
//   'lecture' -> agent_lecture (THROWS lecture_prompt_missing if empty); 'gapfinder' /
//   'pretest' -> agent_<mode> unless missing or still an ENGINEERING SCAFFOLD; anything
//   else -> agent_prober. ERRORS: a throwing load for agent_prober propagates.
//   DON'T: rely on the default loader for a learner who opted into drafts — pass a
//   cookie-gated load (wiring.js buildProberDeps does).
function resolveProberPrompt(mode, load = (agent) => loadActivePromptFor(false, agent)) {
  // LECTURE MODE (2026-08-17, spec A7/A8). Deliberately its OWN branch rather than a
  // third literal in the whitelist below, for two reasons:
  //   1. The gapfinder/pretest branch is left byte-identical, so their behavior cannot
  //      shift as a side effect of this feature (spec A7).
  //   2. Their scaffold-fallback ("no real variant yet → base Prober", Taylor
  //      2026-07-22) is WRONG here. Falling back would run a wide interview-style scan
  //      on a lecture material — different pedagogy, no error, nobody notices. That is
  //      the silent-and-expensive shape, so a missing lecture prompt throws instead.
  // The AUDIT note below still holds: `mode` is untrusted client input and only fixed
  // literals can select a file, so there is no traversal surface.
  if (mode === 'lecture') {
    const text = load('agent_lecture');
    if (!text) throw new Error('lecture_prompt_missing');
    return text;
  }
  if (mode === 'gapfinder' || mode === 'pretest') {
    try {
      const text = load('agent_' + mode);
      if (text && !text.includes('ENGINEERING SCAFFOLD')) return text; // real → use the variant
    } catch (_) { /* file missing/unreadable → fall back to base Prober */ }
  }
  return load('agent_prober');
}

// The transcript label for a variant (#185 item 4, per-mode analytics). Lifted
// verbatim from server.js's buildProberDeps on 2026-10-06; its note is kept there in
// lib/probe/wiring.js beside the persist call that uses it.
// ⚠ These labels REQUIRE migration 056 (widened messages_agent_check) — a value the
// CHECK does not allow loses the row. Whitelist-mapped, never raw client input.
// CONTRACT transcriptLabel(variant: any) -> 'gapfinder' | 'pretest' | 'lecture' | 'prober'   Pure.
const transcriptLabel = (m) => (m === 'gapfinder' ? 'gapfinder' : m === 'pretest' ? 'pretest' : m === 'lecture' ? 'lecture' : 'prober');

module.exports = {
  CLOSING_PROBLEM_NOTICE,
  PROBE_META_TOOL,
  END_PROBE_TOOL,
  buildScanStateLine,
  _mergeProbeState,
  stripSeedInstructionTail,
  sealProberPayload,
  GAPFINDER_SCAN_MIN,
  GAPFINDER_SCAN_MAX,
  deriveGapfinderTargetAreas,
  _shouldKeepBridgeValue,
  buildProberMessages,
  EOL_LIST,
  _classifyProbeTurn,
  resolveProberPrompt,
  transcriptLabel,
};
