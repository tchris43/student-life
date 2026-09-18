// @covers P5 (seeded from risk_register.md — claim not yet confirmed by a human)
const test = require('node:test');
const assert = require('node:assert');

const {
  buildMisconceptionCards,
  looksLikeAbsence,
  DECLINE_REASONS,
  buildMatcherPrompt,
} = require('../../lib/misconception-cards');
const { lookupProblems, DFS_WITH_MEMOIZATION } = require('../../lib/misconception-catalog');

const MATERIAL = DFS_WITH_MEMOIZATION;

function gap(overrides = {}) {
  return {
    principle_id: 'P10',
    name: 'Bottom-up DP (tabulation)',
    blurb: 'Stated that the two loops can be nested in either order without changing the result.',
    score: 25,
    ...overrides,
  };
}

// A stub standing in for callModelWithTool. Returns whatever tool input it is
// told to, and records the calls so "did we even ask the model" is assertable.
function fakeModel(toolInput, { throws = false } = {}) {
  const calls = [];
  const fn = async (system, messages, tool, opts) => {
    calls.push({ system, messages, tool, opts });
    if (throws) throw new Error('boom');
    return { content: [{ type: 'tool_use', input: toolInput }] };
  };
  fn.calls = calls;
  return fn;
}

test('matched: a valid pick from the closed set becomes a card with its problem', async () => {
  const model = fakeModel({
    problem_id: 'LC518',
    connection: 'Nesting the loops the way you described will count 9 here instead of 4.',
    explanation: 'You said the loops can be nested either way. Coins-outside counts combinations; amount-outside counts orderings.',
    belief_restated: 'You said the two loops can be nested in either order.',
  });
  const cards = await buildMisconceptionCards({
    gaps: [gap()], materialId: MATERIAL, callModelWithTool: model, sessionId: 's1',
  });
  assert.strictEqual(cards.length, 1);
  assert.strictEqual(cards[0].match_status, 'matched');
  assert.strictEqual(cards[0].problem.id, 'LC518');
  assert.match(cards[0].connection, /9 here instead of 4/);
  // CHANGED 2026-08-19: the report shows a plain-sentence restatement; the
  // Scorer's grader note is kept beside it as the record of what was read.
  assert.strictEqual(cards[0].belief, 'You said the two loops can be nested in either order.');
  assert.strictEqual(cards[0].scorer_note, gap().blurb);
});

// Counter-example: this test fails if the matcher is ever allowed to name a
// problem outside the authored list — the fabrication this design exists to stop.
test('invented id: a problem the catalog does not contain is DROPPED, not trusted', async () => {
  const model = fakeModel({ problem_id: 'LC9999', connection: 'made up' });
  const cards = await buildMisconceptionCards({
    gaps: [gap()], materialId: MATERIAL, callModelWithTool: model, sessionId: 's1',
  });
  assert.strictEqual(cards[0].problem, null);
  assert.strictEqual(cards[0].connection, null);
  assert.strictEqual(cards[0].match_status, 'invented_id');
  assert.strictEqual(cards[0].belief, gap().blurb); // belief half survives
});

test('no match: an empty problem_id ships a belief-only card', async () => {
  const model = fakeModel({ problem_id: '', connection: '' });
  const cards = await buildMisconceptionCards({
    gaps: [gap()], materialId: MATERIAL, callModelWithTool: model, sessionId: 's1',
  });
  assert.strictEqual(cards[0].match_status, 'no_match');
  assert.strictEqual(cards[0].problem, null);
});

test('matcher error: a throwing model still yields the belief half', async () => {
  const model = fakeModel(null, { throws: true });
  const cards = await buildMisconceptionCards({
    gaps: [gap()], materialId: MATERIAL, callModelWithTool: model, sessionId: 's1',
  });
  assert.strictEqual(cards.length, 1);
  assert.strictEqual(cards[0].match_status, 'matcher_error');
  assert.strictEqual(cards[0].belief, gap().blurb);
});

// CHANGED 2026-08-19: an absence now produces a GAP row — listed by name in the
// report so the learner sees what was never produced — but still no belief, no
// problem, no correction, and no model call. There is nothing to correct.
test('absence produces a gap row with nothing to correct, and no model call', async () => {
  const model = fakeModel({ problem_id: 'LC518', connection: 'x', explanation: 'x' });
  const cards = await buildMisconceptionCards({
    gaps: [gap({ blurb: 'No production. The distinction did not land even with direct scaffolding.' })],
    materialId: MATERIAL,
    callModelWithTool: model,
    sessionId: 's1',
  });
  assert.strictEqual(cards.length, 1);
  assert.strictEqual(cards[0].kind, 'gap');
  assert.strictEqual(cards[0].belief, null);
  assert.strictEqual(cards[0].problem, null);
  assert.strictEqual(cards[0].explanation, null);
  assert.strictEqual(cards[0].match_status, 'absence');
  assert.strictEqual(model.calls.length, 0, 'an absence must never cost a model call');
});

// CHANGED 2026-08-17 (Taylor): an explanation is wanted on EVERY misconception,
// so the matcher now runs even where nothing is authored. The problem half still
// degrades to null; only the explanation survives.
test('uncovered principle: no problem, but the explanation is still produced', async () => {
  const model = fakeModel({ problem_id: '', connection: '', explanation: 'You said X; here is why that breaks.', belief_restated: 'You said something wrong.' });
  const cards = await buildMisconceptionCards({
    gaps: [gap({ principle_id: 'P7', name: 'Naive Fibonacci runtime' })],
    materialId: MATERIAL,
    callModelWithTool: model,
    sessionId: 's1',
  });
  assert.strictEqual(cards[0].match_status, 'no_coverage');
  assert.strictEqual(cards[0].problem, null);
  assert.match(cards[0].explanation, /why that breaks/);
  assert.strictEqual(model.calls.length, 1, 'a complete response must not trigger the retry');
  // The model must be TOLD the list is empty rather than handed a blank section.
  assert.match(model.calls[0].messages[0].content, /none authored/);
});

test('uncovered material: explanations still produced, problems still null', async () => {
  const model = fakeModel({ problem_id: '', connection: '', explanation: 'Because you said Y.', belief_restated: 'You said something wrong.' });
  const cards = await buildMisconceptionCards({
    gaps: [gap(), gap({ principle_id: 'P2' })],
    materialId: 'not-a-material',
    callModelWithTool: model,
    sessionId: 's1',
  });
  assert.strictEqual(cards.length, 2);
  assert.ok(cards.every((c) => c.match_status === 'no_coverage' && c.problem === null));
  assert.ok(cards.every((c) => c.explanation === 'Because you said Y.'));
});

// The cap moved to 1200 on 2026-08-20: the report collapses a long correction to
// six lines with a control, so length stopped being a layout constraint. The cap
// still exists — past ~1200 characters a correction has become the lesson the
// learner was supposed to build.
test('the explanation is capped, but long enough to be a real correction', async () => {
  const model = fakeModel({ problem_id: '', connection: '', explanation: 'z '.repeat(5000), belief_restated: 'b' });
  const cards = await buildMisconceptionCards({
    gaps: [gap()], materialId: MATERIAL, callModelWithTool: model, sessionId: 's1',
  });
  assert.ok(cards[0].explanation.length <= 1200);
  assert.ok(cards[0].explanation.length > 900, 'the cap should allow a fuller correction now');
});

test('matcher error: no explanation, but the belief still survives', async () => {
  const model = fakeModel(null, { throws: true });
  const cards = await buildMisconceptionCards({
    gaps: [gap()], materialId: MATERIAL, callModelWithTool: model, sessionId: 's1',
  });
  assert.strictEqual(cards[0].explanation, null);
  assert.strictEqual(cards[0].belief, gap().blurb);
});

test('the connection sentence is capped', async () => {
  const model = fakeModel({ problem_id: 'LC518', connection: 'x '.repeat(3000), explanation: 'e', belief_restated: 'b' });
  const cards = await buildMisconceptionCards({
    gaps: [gap()], materialId: MATERIAL, callModelWithTool: model, sessionId: 's1',
  });
  assert.ok(cards[0].connection.length <= 300);
});

test('empty input is not an error', async () => {
  const model = fakeModel({ problem_id: '', connection: '' });
  assert.deepStrictEqual(
    await buildMisconceptionCards({ gaps: [], materialId: MATERIAL, callModelWithTool: model }),
    [],
  );
  assert.deepStrictEqual(
    await buildMisconceptionCards({ gaps: null, materialId: MATERIAL, callModelWithTool: model }),
    [],
  );
});

test('the closed list handed to the model contains ONLY authored problems', async () => {
  const model = fakeModel({ problem_id: 'LC518', connection: 'ok', explanation: 'ok', belief_restated: 'ok' });
  await buildMisconceptionCards({
    gaps: [gap()], materialId: MATERIAL, callModelWithTool: model, sessionId: 's1',
  });
  const sent = model.calls[0].messages[0].content;
  for (const p of lookupProblems(MATERIAL, 'P10')) assert.ok(sent.includes(p.id));
  // A problem authored for a DIFFERENT principle must not leak into this list.
  assert.ok(!sent.includes('LC494'));
});

// ── Replay of the first live run — session probe-v2-f67dd65b, 2026-08-17 ──────
// These are the Scorer's ACTUAL blurbs from Taylor's DFS scan. The run produced
// cards for two principles the learner demonstrably OWNED and asked the matcher
// to find a problem for a blank. Both are fixed here, and this case is what
// stops them regressing.
const LIVE_RUN_GAPS = [
  { principle_id: 'P1', name: 'Recognizing recursive problem structure', score: 72,
    blurb: 'Produced cold: learner immediately identified that f(n) depends on the three prior steps without scaffolding.' },
  { principle_id: 'P2', name: 'Base cases and recursive case definition', score: 68,
    blurb: 'Recursive case produced correctly. Base case error: f(0) stated as 0 ways (correct is 1). Steps 1 and 2 correct with justification.' },
  { principle_id: 'P9', name: 'Memoization (top-down DP)', score: 70,
    blurb: 'Named memoization as the fix, described caching correctly, identified O(n) unique subproblems. Functional ownership.' },
  { principle_id: 'P10', name: 'Bottom-up DP (tabulation)', score: 25,
    blurb: "Clear gap. 'I am not sure.' Could follow step-by-step prompting but did not produce the iterative approach independently." },
  { principle_id: 'P11', name: 'Space optimization: rolling variables', score: 35,
    blurb: "Initially said all values needed. Recognized 'just 3 back' when prompted, but the insight was entirely led — not generated cold." },
];

test('live run: strengths become held rows, blanks become gaps, the belief still cards', async () => {
  const model = fakeModel({ problem_id: 'LC70', connection: 'Your f(0) will undercount here.', explanation: 'You said f(0)=0.', belief_restated: 'You said the empty case counts 0 ways.' });
  const cards = await buildMisconceptionCards({
    gaps: LIVE_RUN_GAPS, materialId: MATERIAL, callModelWithTool: model, sessionId: 'live',
  });
  const byId = Object.fromEntries(cards.map((c) => [c.principle_id, c]));

  // CHANGED 2026-08-20: strengths are now HELD rows — shown beside the notes as
  // what stood up — but they still carry no belief, no problem and no model call.
  assert.strictEqual(byId.P1.kind, 'held');
  assert.strictEqual(byId.P9.kind, 'held');
  assert.strictEqual(byId.P1.belief, null);
  // P10 records the learner saying "I am not sure" — an absence. It appears as a
  // GAP row (the learner should see what they never produced) but carries no
  // belief and no correction.
  assert.strictEqual(byId.P10.kind, 'gap');
  assert.strictEqual(byId.P10.belief, null);

  // P2 survives despite a high-ish score, because the blurb records an ERROR.
  assert.ok(byId.P2, 'the base-case error must still card');
  assert.strictEqual(byId.P2.problem.id, 'LC70');
  // P11 is a real asserted belief ("said all values needed") at a low score, so
  // it cards — but belief-only, because nothing is authored for P11 yet. That is
  // the intended degradation and the signal that the catalog is thin there.
  assert.ok(byId.P11, 'a stated wrong belief must card');
  assert.strictEqual(byId.P11.problem, null);
  // The stub answers 'LC70' to every call. On P11 the authored list is EMPTY, so
  // that id is outside the closed set and is dropped — invented_id, not a silent
  // attach. Exactly the enforcement this design exists for, observed here by
  // accident of the stub.
  assert.strictEqual(byId.P11.match_status, 'invented_id');

  // Two model calls: the two surviving beliefs (P2 and P11). The strengths and
  // the blank cost nothing — screening before matching is still what keeps the
  // spend proportional to real misconceptions.
  assert.strictEqual(model.calls.length, 2);
  // Misconceptions are the only rows that cost a call.
  assert.strictEqual(cards.filter((c) => c.kind === 'misconception').length, 2);
});

// Counter-example: this fails if the score floor is ever allowed to override the
// prose — P2 scores 68 today, but a Scorer that graded it 75 must still card it.
test('error language beats a high score', () => {
  const { looksLikeStrength } = require('../../lib/misconception-cards');
  assert.strictEqual(
    looksLikeStrength({ score: 95, blurb: 'Base case error: f(0) stated as 0 ways.' }),
    false,
  );
  assert.strictEqual(
    looksLikeStrength({ score: 95, blurb: 'Produced cold, unscaffolded, complete.' }),
    true,
  );
  // A missing score never suppresses a card — absence of evidence is not strength.
  assert.strictEqual(looksLikeStrength({ score: null, blurb: 'Produced cold.' }), false);
});

test('looksLikeAbsence screens blanks but keeps real beliefs', () => {
  assert.ok(looksLikeAbsence(''));
  assert.ok(looksLikeAbsence('No production.'));
  assert.ok(looksLikeAbsence("Could not name the pattern."));
  assert.ok(!looksLikeAbsence('Said the left pointer advances by one when a repeat appears.'));
});

// ── Regression: the empty-explanation bug, session probe-v2-98d2824f ──────────
// First live run of the card layer WITH a transfer close: every card came back
// explanation:null. The model had read "empty string when problem_id is empty" on
// the connection field and generalised it to the correction, so a card with no
// matching problem silently lost the only half Taylor asked for.
test('empty explanation is retried once, and the retry is used', async () => {
  const calls = [];
  const model = async (system, messages, tool, opts) => {
    calls.push(messages);
    if (calls.length === 1) return { content: [{ type: 'tool_use', input: { explanation: '', belief_restated: '', problem_id: '', connection: '' } }] };
    return { content: [{ type: 'tool_use', input: { explanation: 'You said exponential growth is the trigger; permutations are exponential and gain nothing from a cache.', belief_restated: 'You said exponential growth is what makes DP apply.', problem_id: 'LC46', connection: 'No subproblem repeats here.' } }] };
  };
  const cards = await buildMisconceptionCards({
    gaps: [{ principle_id: 'P8', name: 'Overlapping subproblems', score: 30,
             blurb: 'Named wrong concept twice unprompted (branching factor, exponential growth).' }],
    materialId: MATERIAL, callModelWithTool: model, sessionId: 'retry',
  });
  assert.strictEqual(calls.length, 2, 'an empty explanation must be retried exactly once');
  assert.match(cards[0].explanation, /permutations are exponential/);
  assert.strictEqual(cards[0].problem.id, 'LC46');
  // The retry states the failure plainly rather than re-sending the same prompt,
  // and names BOTH required fields — the restatement is what the report shows.
  assert.match(JSON.stringify(calls[1]), /required and one was empty/i);
  assert.match(JSON.stringify(calls[1]), /belief_restated/);
  assert.strictEqual(cards[0].belief, 'You said exponential growth is what makes DP apply.');
});

test('a second empty explanation is accepted as null, not retried forever', async () => {
  let n = 0;
  const model = async () => { n += 1; return { content: [{ type: 'tool_use', input: { explanation: '', problem_id: '', connection: '' } }] }; };
  const cards = await buildMisconceptionCards({
    gaps: [gap()], materialId: MATERIAL, callModelWithTool: model, sessionId: 'give-up',
  });
  assert.strictEqual(n, 2);
  assert.strictEqual(cards[0].explanation, null);
  assert.ok(cards[0].belief);
});

// P8 was added to the catalog the night the transfer close first ran, because the
// learner's sharpest misconception had nowhere to go.
test('P8 is covered, and its pair is the discriminator', () => {
  const probs = lookupProblems(MATERIAL, 'P8');
  assert.strictEqual(probs.length, 2);
  const ids = probs.map((p) => p.id).sort();
  assert.deepStrictEqual(ids, ['LC46', 'LC91']);
  // LC46 must say WHY it is memo-proof, or the matcher cannot use it against the
  // "exponential growth is the trigger" belief.
  assert.match(probs.find((p) => p.id === 'LC46').discriminates, /never repeats|no subproblem/i);
});

// ---------------------------------------------------------------------------
// Session probe-v2-49667e77 (2026-08-24). Taylor got three cards correcting
// beliefs he never held. Root cause was TWO defects, one per test below.
// ---------------------------------------------------------------------------

// DEFECT 1 — the matcher was handed the learner's answers with the Prober's
// questions stripped, so it re-read a SPACE answer as a TIME claim.
// Counter-example: revert buildMatcherInput to `[id] content` and this fails.
test('the question that prompted each answer is sent as context', async () => {
  const model = fakeModel({
    problem_id: '', connection: '', explanation: 'x', belief_restated: 'You said x.',
  });
  await buildMisconceptionCards({
    gaps: [gap()],
    materialId: MATERIAL,
    callModelWithTool: model,
    sessionId: 's1',
    transcript: [
      { id: 1, role: 'assistant', content: 'both O(n) time — what is the space difference?' },
      { id: 2, role: 'user', content: 'recursive is O(n) and bottom up is O(1)' },
    ],
  });
  const sent = model.calls[0].messages[0].content;
  assert.match(sent, /what is the space difference/,
    'the Prober question must reach the matcher as context');
  assert.match(sent, /\[2\] LEARNER: recursive is O\(n\)/,
    'only the learner line carries the [id] and is quotable');
  assert.doesNotMatch(sent, /\[1\]/,
    'the question must NOT carry an [id] — it would become quotable');
});

// DEFECT 2 — a gap the scorer described as CORRECT still reached the matcher,
// whose schema required a belief, so it invented one. The matcher needs a way
// to decline. Counter-example: drop the no_misconception check and this fails.
test('the matcher can decline: no_misconception drops the card', async () => {
  const model = fakeModel({
    no_misconception: true,
    problem_id: '', connection: '', explanation: '', belief_restated: '', belief_short: '',
  });
  const cards = await buildMisconceptionCards({
    // P7's real blurb from the session: the scorer said the answer was CORRECT.
    gaps: [gap({
      principle_id: 'P7',
      name: 'Naive recursive Fibonacci runtime: O(2^n)',
      blurb: 'Correct answer produced but only after the Prober scaffolded the argument; derivation not owned.',
      score: 45,
    })],
    materialId: MATERIAL, callModelWithTool: model, sessionId: 's1',
  });
  assert.strictEqual(cards.length, 1);
  // CHANGED 2026-08-26 (walk blocker 3): a decline is 'no_belief', not 'gap'.
  // The matcher found nothing false to correct. That is NOT the same claim as
  // "the learner was right" — see the schema note in lib/misconception-cards.js.
  assert.strictEqual(cards[0].kind, 'no_belief', 'a declined belief is not a blank');
  assert.strictEqual(cards[0].belief, null);
  assert.strictEqual(cards[0].match_status, 'no_misconception');
  assert.strictEqual(model.calls.length, 1, 'declining must NOT trigger the empty-field retry');
});

// ══════════════════════════════════════════════════════════════════════════
// WALK 2026-08-26 — the report misreported what happened. Blockers 3 / 4 / 5.
// ══════════════════════════════════════════════════════════════════════════

// BLOCKER 3 — THE CONTRACT. Two opposite outcomes must not share a kind.
// probe.html renders every kind:'gap' as "nothing produced", so collapsing these
// told a learner who answered in his own words that he had said nothing. Session
// probe-v2-6fc4ccd3 shipped FOUR such rows.
//
// COUNTER-EXAMPLE (proven red before this landed): change the no_misconception
// branch in lib/misconception-cards.js back to kind:'gap' / 'absence' and the
// notStrictEqual below fails.
test('BLOCKER 3: a keyword blank and a matcher decline are DIFFERENT kinds', async () => {
  // Path 1 — the Scorer recorded a blank. Screened textually, no model call.
  const blankModel = fakeModel({});
  const blank = await buildMisconceptionCards({
    gaps: [gap({ principle_id: 'P4', blurb: 'No production. Could not name it.', score: 10 })],
    materialId: MATERIAL, callModelWithTool: blankModel, sessionId: 's1',
  });

  // Path 2 — P7's REAL blurb from the walk. The Scorer said he produced the
  // answer; the matcher declined because there was no wrong belief in it.
  const declineModel = fakeModel({
    no_misconception: true,
    problem_id: '', connection: '', explanation: '', belief_restated: '', belief_short: '',
  });
  const answered = await buildMisconceptionCards({
    gaps: [gap({
      principle_id: 'P7',
      name: 'Memoized runtime O(n)',
      blurb: "Correct answer stated. Reasoning stopped at 'each subproblem computed once' "
        + 'without connecting to the pruned recursion tree node count.',
      score: 62,
    })],
    materialId: MATERIAL, callModelWithTool: declineModel, sessionId: 's1',
  });

  assert.strictEqual(blank[0].kind, 'gap');
  assert.strictEqual(blank[0].match_status, 'absence');
  assert.strictEqual(blankModel.calls.length, 0, 'a textual blank must not cost a model call');

  assert.strictEqual(answered[0].kind, 'no_belief');
  assert.strictEqual(answered[0].match_status, 'no_misconception');

  assert.notStrictEqual(blank[0].kind, answered[0].kind,
    'the report cannot say "nothing produced" for both — that is blocker 3');
  // The label is what the chip and the arrival row read. A decline used to carry
  // none, so it fell through to whatever the next fallback happened to be.
  assert.strictEqual(answered[0].label, 'Memoized runtime O(n)');
});

// WHICH DECLINE (Taylor, 2026-08-26): "I would rather know if it is because it
// was not probed or because I was correct." One boolean covered three cases; the
// enum carries which one onto the card. Three buckets rather than two, ruled --
// two would force "produced the answer but not the reasoning" into had_it.
//
// COUNTER-EXAMPLE (proven red before this landed): drop `decline_reason: reason`
// from the pushed card and every assertion below reads undefined.
//
// NOTE the explicit `declineReason: true`. In production the flag is OFF -- the
// replay over the real walk sessions came back 5 of 6 wrong. These tests pin the
// WIRING so it is ready when the prompt earns the switch; they say nothing about
// whether the model picks the right bucket. That is what the replay is for.
test('a decline carries WHICH of the three reasons it was', async () => {
  for (const reason of ['had_it', 'answer_only', 'never_reached']) {
    const model = fakeModel({
      no_misconception: true, decline_reason: reason,
      problem_id: '', connection: '', explanation: '', belief_restated: '', belief_short: '',
    });
    const cards = await buildMisconceptionCards({
      gaps: [gap({ principle_id: 'P7', blurb: 'Correct answer stated; derivation absent.', score: 62 })],
      materialId: MATERIAL, callModelWithTool: model, sessionId: 's1', declineReason: true,
    });
    assert.strictEqual(cards[0].kind, 'no_belief');
    assert.strictEqual(cards[0].decline_reason, reason);
  }
});

// THE DARK DEFAULT. A caller that does not ask for the reason must not get one --
// this is what makes "deploy is not live" true rather than a claim in a comment.
// Counter-example: default `declineReason` to true and this goes red.
test('the decline reason is OFF unless the caller opts in', async () => {
  const model = fakeModel({
    no_misconception: true, decline_reason: 'had_it',
    problem_id: '', connection: '', explanation: '', belief_restated: '', belief_short: '',
  });
  const cards = await buildMisconceptionCards({
    gaps: [gap({ principle_id: 'P7', blurb: 'Correct answer stated.', score: 62 })],
    materialId: MATERIAL, callModelWithTool: model, sessionId: 's1',
  });
  assert.strictEqual(cards[0].kind, 'no_belief');
  assert.strictEqual(cards[0].decline_reason, null, 'the word must not reach a learner yet');
});

// THE CLOSED SET, for the same reason problem_id has one: this word is SHOWN TO
// THE LEARNER, so a value the model invented must never reach them. It degrades
// to null, which the report renders as the bare "no wrong belief" that shipped
// earlier the same day -- last week's wording, never a wrong claim.
//
// COUNTER-EXAMPLE (proven red before this landed): trust out.decline_reason
// directly instead of filtering through DECLINE_REASONS.
test('an invented or missing decline reason degrades to null, never to a wrong word', async () => {
  for (const bad of ['definitely_correct', 'HAD_IT', '', undefined, 42, null]) {
    const model = fakeModel({
      no_misconception: true, decline_reason: bad,
      problem_id: '', connection: '', explanation: '', belief_restated: '', belief_short: '',
    });
    const cards = await buildMisconceptionCards({
      gaps: [gap({ principle_id: 'P7', blurb: 'Correct answer stated.', score: 62 })],
      materialId: MATERIAL, callModelWithTool: model, sessionId: 's1', declineReason: true,
    });
    assert.strictEqual(cards[0].kind, 'no_belief', String(bad));
    assert.strictEqual(cards[0].decline_reason, null, String(bad));
  }
  // And the set itself is exactly the three Taylor ruled -- no silent fourth.
  assert.deepStrictEqual([...DECLINE_REASONS].sort(), ['answer_only', 'had_it', 'never_reached']);
});

// The prompt must teach all three, or the enum is a field the model cannot fill.
// Counter-example: untag any DECLINE example and its bucket disappears here.
test('the matcher prompt shows one worked example per bucket', () => {
  const p = buildMatcherPrompt();
  for (const r of DECLINE_REASONS) {
    assert.ok(p.includes(`DECLINE (${r})`), `no worked example for ${r}`);
  }
  assert.match(p, /ALSO set decline_reason/);
});

// BLOCKER 4 — ONE MOMENT, ONE NOTE. Turn 17851 of session probe-v2-6fc4ccd3 was
// scored under two principles; the report drew the same sentence twice, and only
// the copy whose catalog covered the belief carried a problem.
//
// COUNTER-EXAMPLE (proven red before this landed): drop the dedupeByQuote() call
// at the end of buildMisconceptionCards and cards.length is 2.
test('BLOCKER 4: one quoted moment yields one card, and it is the one with a problem', async () => {
  const TURN = '17851';
  const QUOTE = 'well it would be O(2^n) because there are n levels each with 2 options';
  const transcript = [
    { id: '17850', role: 'assistant', content: 'What would the runtime look like?' },
    { id: TURN, role: 'user', content: QUOTE },
  ];
  // The matcher answers differently per principle, exactly as it did live: one
  // list covered the belief, the other's candidate discriminated something else.
  const calls = [];
  const model = async (system, messages) => {
    calls.push(messages);
    // Keyed on what the model can actually SEE: the candidate list it was handed.
    // The principle id is not in the prompt; the authored problems are.
    const covered = /LC518/.test(JSON.stringify(messages));
    return {
      content: [{
        type: 'tool_use',
        input: {
          problem_id: covered ? 'LC518' : '',
          connection: covered ? 'It will count 9 here instead of 4.' : '',
          explanation: 'You said each level has two options, but the problem gives three.',
          belief_restated: 'You said the recursion branches two ways.',
          belief_short: 'Recursion branches two ways',
          quote: QUOTE,
          quote_turn: TURN,
        },
      }],
    };
  };

  const cards = await buildMisconceptionCards({
    gaps: [
      gap({ principle_id: 'P2', name: 'Naive Fibonacci runtime', score: 60 }),
      gap({ principle_id: 'P10', name: 'Recursion tree analysis', score: 52 }),
    ],
    materialId: MATERIAL, callModelWithTool: model, sessionId: 's1', transcript,
  });

  assert.strictEqual(cards.length, 1, 'the same sentence must not be drawn twice');
  assert.ok(cards[0].problem, 'the surviving copy is the one with somewhere to go');
  assert.strictEqual(cards[0].problem.id, 'LC518');
  assert.strictEqual(calls.length, 2, 'both principles are still SCORED and still asked about');

  // BLAST-RADIUS PIN. lib/probe-v2.js _aggregateMisconceptions counts one student
  // per (principle_id, misconception card) toward MIN_MISCONCEPTION_COHORT for the
  // professor's view. Dedupe therefore REMOVES this student from the losing
  // principle's count -- accepted, and small. What must never happen is the
  // survivor carrying a merged, invented or null principle_id, which would credit
  // the belief to a concept nobody was scored on. It keeps the id it was born with.
  assert.strictEqual(cards[0].principle_id, 'P10');
});

// THE NEGATIVE HALF. Deduping on quote_turn alone would collapse two genuinely
// different beliefs stated inside one long answer. Counter-example: drop `quote`
// from the key in dedupeByQuote and this drops to 1.
test('BLOCKER 4 (negative): two different sentences in ONE turn stay two cards', async () => {
  const TURN = '17851';
  const A = 'each level has 2 options';
  const B = 'the base case is zero ways';
  const transcript = [{ id: TURN, role: 'user', content: A + ', and ' + B }];
  let n = 0;
  const model = async () => {
    n += 1;
    return {
      content: [{
        type: 'tool_use',
        input: {
          problem_id: '', connection: '',
          explanation: 'That claim fails on the smallest case.',
          belief_restated: 'You said something.',
          belief_short: 'A belief',
          quote: n === 1 ? A : B,
          quote_turn: TURN,
        },
      }],
    };
  };
  const cards = await buildMisconceptionCards({
    gaps: [gap({ principle_id: 'P2' }), gap({ principle_id: 'P10' })],
    materialId: MATERIAL, callModelWithTool: model, sessionId: 's1', transcript,
  });
  assert.strictEqual(cards.length, 2, 'different sentences are different notes');
});

// BLOCKER 5 (the leak folded in with it) — an unprobed row is the ONE card kind
// with no Scorer name of its own, so it used to fall back to the Decomposer's raw
// label, which states the answer. Group A closed this on the session rail and
// never reached the report.
//
// COUNTER-EXAMPLE (proven red before this landed): put `pr.label` back in place
// of conceptName(pr.label) and the raw assertion reappears.
test('BLOCKER 5: an unprobed row shows a NAME, never the raw answer key', async () => {
  const hierarchy = [
    { id: 'P7', label: 'Memoized Fibonacci runtime: O(n) time because each of the O(n) distinct subproblems is computed exactly once' },
    { id: 'P10', label: 'Half-and-half approach: divide the data set in half and recurse on the relevant half (e.g., binary search, merge sort)' },
    { id: 'P11', label: 'ways(n) = ways(n-1) + ways(n-2) + ways(n-3)' },
  ];
  const cards = await buildMisconceptionCards({
    gaps: [gap({ principle_id: 'P7', blurb: 'No production.' })],
    materialId: MATERIAL, callModelWithTool: fakeModel({}), sessionId: 's1',
    principleHierarchy: hierarchy,
  });
  const un = cards.filter((c) => c.kind === 'unprobed');
  assert.strictEqual(un.length, 2, 'P7 was probed; P10 and P11 were not');

  const p10 = un.find((c) => c.principle_id === 'P10');
  assert.strictEqual(p10.label, 'Half-and-half approach');
  assert.doesNotMatch(p10.label, /binary search/, 'the gloss is the answer key');
  assert.strictEqual(p10.principle, p10.label, 'both fields the report reads are shortened');

  // No name derivable (bare notation) => the positional name the rail already
  // uses, never a truncated half-answer.
  const p11 = un.find((c) => c.principle_id === 'P11');
  assert.strictEqual(p11.label, 'Area 3');
  assert.doesNotMatch(p11.label, /ways/);
});
