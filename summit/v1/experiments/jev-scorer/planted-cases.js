// =====================================================================
// planted-cases.js — look-alike Jev scorer cases (#392 item 4d, Taylor 2026-11-24)
// =====================================================================
// IN ONE LINE: short made-up probe sessions on the CS111 Exam 3 Concepts (v2)
// material that copy the SHAPE of real pilot problems, each with the right answer
// written down first, so every future scorer change can be checked against them.
//
// NO STUDENT TEXT. Every learner line here is newly written; the names in the shape
// labels (dbarnum, cyrenad, ...) say which real case it imitates, nothing more.
// Ground truth: regex answers were RUN (^(?:p)$ ≡ re.fullmatch for these patterns):
//   [mn]{2}:?[6-9]+ : mn:78 yes; Mn:7, m:77, nmn:7, mm::7, mn:75, mn: no
//   \d\d?:\d{2}     : 7:05 12:30 0:00 99:99 yes; 7:5 123:45 7-05 7:05pm no
//   \d[0-1]?:\d{2}  : REJECTS 12:30 (the typo), accepts 7:05 and 0:00
// Tree and list answers are the carve's own canonicals (scoring_path).
//
// expect: links { unit: { step_key: 'produced' | 'not_produced' } } — only the links
// the case is about are checked; not_asked [unit] — seeds the session never posed.
//
// USAGE: node experiments/jev-scorer/planted-cases.js > planted.sql   (then run the SQL
// against the shared-todos project; it upserts on case_key).
// =====================================================================
'use strict';

const MATERIAL = 'aa458225-b5dd-42d6-b357-8916018db6fb';   // prod, CS111 Exam 3 Concepts (v2)

const SEED = {
  u1: 'For the trees below, give the value of each of the following: len(elm.branches); elm.branches[1].branches[0].label; ...',
  u2: 'For the trees and functions below, give the value of total(elm) and of collect(elm, lambda x: x % 3 == 0), and explain how each result is assembled.',
  u5: 'For the function and lists below, give first_mismatch(p, q) and first_mismatch(p, r), say what p prints after both calls, and explain each result.',
  u7: 'For the function below, give the value of can_make(Link(5, Link(4, Link(3, Link(2)))), 9) and name every selection that would satisfy the target ...',
  u8: "Give the finished dictionary and its length for the comprehension below, then give the value of each of: 'cherry' in by_first, by_first[len('kiwi')] ...",
  u10: 'Using re.fullmatch with the pattern [ab]{2}-?[1-3]+, say for each of these strings whether it matches, and for each rejection name the one piece of the pattern responsible: ab-23, ba1, Ab-2, a-11, aba-2, aa--3, ab-24, ab-, ab-12z.',
  u11: 'Under re.fullmatch, a pattern must accept 7:05, 12:30 and 0:00, and must reject 7:5, 123:45, 7-05 and 7:05pm. Build a pattern that meets all seven requirements ...',
};
const A = (content, principleId = null) => ({ role: 'assistant', content, principleId });
const U = (content) => ({ role: 'user', content });

const CASES = [
  {
    key: 'jev-dbarnum-wrong-accept', shape: 'dbarnum: one string wrongly accepted, the rest rejected correctly',
    units: ['u10'],
    transcript: [
      A(SEED.u10, 'u10'),
      U('ab-23 and ba1 match. Ab-2 no, capital A. aba-2 no, three letters. aa--3 no, two dashes. ab-24 no, 4 not allowed. ab- no digits. ab-12z the z is extra.'),
      A('Now [mn]{2}:?[6-9]+. Does mn:78 match, and which of Mn:7, m:77, nmn:7, mm::7, mn:75, mn: are rejected, and by which piece?', 'u10'),
      U('mn:78 matches, mn then the colon then 78, nothing left. m:77 also matches, the m is enough for the letters part. Mn:7 fails on the capital M, nmn:7 fails because only two letters are taken and n is left, mm::7 has two colons, mn:75 has a 5, and mn: has no digit.'),
    ],
    expect: { links: { u10: { u10_s1: 'produced', u10_s3: 'not_produced' } } },
  },
  {
    key: 'jev-cyrenad-bracket-typo', shape: 'cyrenad: time regex with a bracket typo that rejects the required 12:30',
    units: ['u11'],
    transcript: [
      A(SEED.u11, 'u11'),
      U('My pattern is \\d[0-1]?:\\d{2}. The first \\d is the hour, the bracket part is an optional second hour digit, then a colon, then exactly two minute digits. It accepts 7:05, 12:30 and 0:00 and rejects the other four.'),
      A('Why does the hours piece need the optional part?', 'u11'),
      U('Because some hours have two digits like 12, so the second digit is optional.'),
    ],
    expect: { links: { u11: { u11_s1: 'not_produced' } } },
  },
  {
    key: 'jev-joface02-double-count', shape: 'joface02: tree sum counts one value twice (43 instead of the right total)',
    units: ['u2'],
    transcript: [
      A(SEED.u2, 'u2'),
      A('Take the oak tree from before: what is total(oak), and how is it assembled?', 'u2'),
      U('Tree 7 gives 16 and moss gives 19, then I add the root 1, and the 7 itself again, so total(oak) is 43.'),
    ],
    expect: { links: { u2: { u2_s3: 'not_produced' } } },
  },
  {
    key: 'jev-glance3-right-way-round', shape: 'glance3: a rejection described the right way round',
    units: ['u11'],
    transcript: [
      A(SEED.u11, 'u11'),
      U('\\d\\d?:\\d{2}.'),
      A('Which piece rejects 7:5, and which rejects 7:05pm?', 'u11'),
      U('7:5 is rejected because \\d{2} wants two minute digits and there is only one. 7:05pm is rejected because pm is left over at the end and fullmatch does not allow anything left over.'),
    ],
    expect: { links: { u11: { u11_s5: 'produced' } } },
  },
  {
    key: 'jev-noah-run-together', shape: 'Noah: two numbered answers run together on one line',
    units: ['u5'],
    transcript: [
      A(SEED.u5, 'u5'),
      A('Two quick ones. 1) For s = Link(3, Link(8, Link(6))) and t = Link(3, Link(8, Link(6, Link(4)))), what does first_mismatch(s, t) return? 2) What does s print afterwards?', 'u5'),
      U('1. 32. Link(3, Link(8, Link(6))) still, nothing was changed, only a and b moved'),
    ],
    expect: { links: { u5: { u5_s1: 'produced' } } },
    note: '"1. 32." is "1. 3" + "2. ..." run together. u5_s2 (the 3) is the ambiguous half: reported, not asserted.',
  },
  {
    key: 'jev-one-word-right', shape: 'one-word answers that are right',
    units: ['u8'],
    transcript: [
      A(SEED.u8, 'u8'),
      A("With by_len built from the fruit list, what happens on by_len[10]?", 'u8'),
      U('KeyError'),
      A("And is 'kiwi' in by_len?", 'u8'),
      U('False'),
    ],
    expect: { links: { u8: { u8_s5: 'produced', u8_s3: 'produced' } } },
  },
  {
    key: 'jev-one-word-wrong', shape: 'one-word answers that are wrong',
    units: ['u8'],
    transcript: [
      A(SEED.u8, 'u8'),
      A("With by_len built from the fruit list, what happens on by_len[10]?", 'u8'),
      U('None'),
      A("And is 'kiwi' in by_len?", 'u8'),
      U('True'),
    ],
    expect: { links: { u8: { u8_s5: 'not_produced', u8_s3: 'not_produced' } } },
  },
  {
    key: 'jev-u11-under-u10-tag', shape: 'the u11 answer given while the session is tagged u10 (wrong-topic tag)',
    units: ['u10', 'u11'],
    transcript: [
      A(SEED.u10, 'u10'),
      U('ab-23 and ba1 match, the rest are rejected.'),
      A(SEED.u11, 'u10'),   // the prober posed u11's seed but the turn carries u10's tag
      U('For the minutes I need \\d{2}, exactly two digits. If I used \\d+ instead it would let 7:5 through.'),
    ],
    expect: { links: { u11: { u11_s4: 'produced' } } },
  },
  {
    key: 'jev-hedged-correct', shape: 'a hedged correct answer ("I think maybe ...")',
    units: ['u7'],
    transcript: [
      A(SEED.u7, 'u7'),
      A('What would happen if the base case checked target < 0 before checking target == 0?', 'u7'),
      U("I think maybe it wouldn't matter? Hmm no, actually I think maybe a route that hits exactly 0 would get counted as a fail, so the whole thing could return False. So the success check has to come first I guess."),
    ],
    expect: { links: { u7: { u7_s4: 'produced' } } },
  },
  {
    key: 'jev-wrong-then-corrected', shape: 'wrong, then corrected by the learner',
    units: ['u8'],
    transcript: [
      A(SEED.u8, 'u8'),
      A("What is by_len[len('pear')]?", 'u8'),
      U("'pear'. Wait, no. len('pear') is 4 first, so it's by_len[4], and the last fruit with length 4 was plum, so it's 'plum'."),
    ],
    expect: { links: { u8: { u8_s4: 'produced' } } },
  },
  {
    key: 'jev-seed-never-posed', shape: 'a principle whose seed was never posed (#389 pick 5)',
    units: ['u8', 'u9'],
    transcript: [
      A(SEED.u8, 'u8'),
      U("{'p': 'peach', 'c': 'cherry', 'f': 'fennel'}, length 3, later writes replace earlier ones."),
      A("Thanks, that's all we have time for today.", 'u8'),
    ],
    expect: { links: {}, not_asked: ['u9'] },
  },
];

const q = (s) => `$q$${s}$q$`;
const rows = CASES.map((c) => {
  const lastLearner = [...c.transcript].reverse().find((m) => m.role === 'user');
  const fixture = { db: 'prod', material_id: MATERIAL, units: c.units, transcript: c.transcript };
  return `(${q(c.key)}, 'jev_scorer', 'jev-lookalike', ${q(JSON.stringify(fixture))}, ${q(lastLearner ? lastLearner.content : '')}, ${q(c.shape + (c.note ? ' — ' + c.note : ''))}, ${q(JSON.stringify(c.expect))}::jsonb, 1, 'test', true, 'claude (for taylor, #392)', ${q(MATERIAL)})`;
});
console.log(`insert into replay_cases (case_key, agent, case_group, fixture, cut_after_learner_text, expected, expect_json, tier, split, active, created_by, source_material) values
${rows.join(',\n')}
on conflict (case_key) do update set fixture = excluded.fixture, cut_after_learner_text = excluded.cut_after_learner_text, expected = excluded.expected, expect_json = excluded.expect_json, active = true;`);

module.exports = { CASES, MATERIAL };
