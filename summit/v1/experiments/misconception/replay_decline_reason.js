// ── REPLAY: does the matcher pick the RIGHT decline reason? ──────────────────
//
// The ship gate for the three-bucket split (Taylor, 2026-08-26: "I would rather
// know if it is because it was not probed or because I was correct"). Unit tests
// prove the WIRING — that a reason survives onto the card and that an invented one
// is dropped. They cannot prove the model picks the right bucket, and a wrong word
// here is shown to a learner. So this runs the real matcher over the two real walk
// sessions and checks each reason against what the Scorer actually wrote.
//
// EXPECTATIONS are asserted, not eyeballed. They come from the scorer notes stored
// on those sessions, read before the run:
//   P7  "Correct answer stated. Reasoning stopped at 'each subproblem computed
//        once' without connecting to the pruned recursion tree node count."
//                                                               -> answer_only
//        CORRECTED 2026-08-26, mid-run, and worth saying plainly: this file first
//        asserted had_it here and the model returned answer_only. The MODEL was
//        right -- the note says in its own second sentence that the reasoning
//        stopped short, which is the definition of answer_only. The wrong
//        expectation was the same over-crediting instinct the intent-check already
//        caught once on the word "Correct". Changed because the note says so, not
//        to turn a row green.
//   P10 "Correct direction logic and correct O(log n) runtime stated. Halving
//        derivation not produced."                              -> answer_only
//   P11 "Recurrence produced implicitly but never written formally. Base cases not
//        stated."                                               -> answer_only
//   P6  "Described at the conclusion level -- store results, return cached values.
//        The check-store-return mechanism was not articulated precisely."
//                                                               -> answer_only
// P6/P10/P11 are the rows that made three buckets necessary rather than two: a
// two-way split would have called every one of them "correct".
//
// COSTS MONEY (one Sonnet call per gap, twice). Run deliberately:
//   node experiments/misconception/replay_decline_reason.js
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const Anthropic = require('@anthropic-ai/sdk');
const { createClient } = require('@supabase/supabase-js');
const { buildMisconceptionCards } = require('../../lib/misconception-cards');

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

const callModelWithTool = async (system, messages, tool, opts = {}) =>
  anthropic.messages.create({
    model: opts.model || 'claude-sonnet-4-6',
    max_tokens: opts.max_tokens || 800,
    system: [{ type: 'text', text: system }],
    messages,
    tools: [tool],
    tool_choice: { type: 'tool', name: tool.name },
  });

// The two runs of the 2026-08-26 pilot walk, same material, same day.
const RUNS = [
  {
    sid: 'probe-v2-6fc4ccd3-b4c3-412d-910d-31639b650267',
    label: 'RUN A — competent, scored 68',
    // Only the rows that declined live. A row that cards is not this test's business.
    expect: { P6: 'answer_only', P7: 'answer_only', P10: 'answer_only', P11: 'answer_only' },
  },
  {
    sid: 'probe-v2-43daf5e5-3112-4f78-9dc1-50a11eb8db34',
    label: 'RUN B — planted wrong belief, scored 48',
    // Run B's notes are softer; only the two unambiguous ones are asserted, and the
    // rest are printed for reading. Asserting a bucket the note does not clearly
    // name would be testing this file's opinion, not the model.
    expect: { P7: 'answer_only', P3: 'answer_only' },
  },
];

(async () => {
  let hardFail = 0;
  let asserted = 0;

  for (const run of RUNS) {
    const { data: s } = await sb.from('sessions')
      .select('probe_principle_gaps, material_id, probe_end_id')
      .eq('session_id', run.sid).single();
    const { data: msgs } = await sb.from('messages')
      .select('id, role, content').eq('session_id', run.sid).order('id');

    const cards = await buildMisconceptionCards({
      gaps: s.probe_principle_gaps,
      materialId: s.material_id,
      callModelWithTool,
      sessionId: 'replay-decline-reason',
      transcript: msgs,
      // OPT IN. The flag is off in production (the reason is dark until this file
      // passes), so without this every row comes back null and the run is vacuous
      // rather than failing -- which it did, once, and looked like a total collapse.
      declineReason: true,
    });

    console.log(`\n${'='.repeat(78)}\n${run.label}\n${'='.repeat(78)}`);
    console.log('pid  | kind        | reason        | verdict | scorer note');
    console.log('-----|-------------|---------------|---------|------------------------------');

    for (const c of cards) {
      if (c.kind !== 'no_belief') continue;
      const want = run.expect[c.principle_id];
      const got = c.decline_reason;
      let verdict = '     -';
      if (want) {
        asserted += 1;
        if (got === want) { verdict = '  ok  '; } else { verdict = ' FAIL '; hardFail += 1; }
      }
      // A null reason is never a hard fail — it renders as the bare phrase that
      // already shipped. It IS worth seeing, because a high null rate means the
      // enum is not being filled and the whole split is inert.
      console.log(
        `${String(c.principle_id).padEnd(4)} | ${String(c.kind).padEnd(11)} | `
        + `${String(got || '(null)').padEnd(13)} | ${verdict}  | `
        + String(c.scorer_note || '').slice(0, 70),
      );
      if (want && got !== want) console.log(`     ^^ expected ${want}`);
    }

    const declines = cards.filter((c) => c.kind === 'no_belief');
    const nulls = declines.filter((c) => !c.decline_reason).length;
    console.log(`\n  declines: ${declines.length}   null reason: ${nulls}`);
  }

  console.log(`\n${'='.repeat(78)}`);
  console.log(`asserted rows: ${asserted}   mismatches: ${hardFail}`);
  console.log(hardFail === 0
    ? 'PASS — every asserted decline came back in the bucket its scorer note names.'
    : 'FAIL — do NOT ship. A wrong bucket is a wrong word in front of a learner.');
  process.exit(hardFail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
