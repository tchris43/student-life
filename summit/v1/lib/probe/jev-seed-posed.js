// ==== Was this seed asked? — the code half of the check (#394 change 3, DARK) ====
// PUBLIC API
//   seedCodeMatch(seed, proberMessages) → true | false | null
//     true  = the seed's code appears (whitespace-normalized) in some Prober message → asked
//     false = the seed has code and it appears nowhere → the code check says "not asked"
//     null  = the seed has no code; the code check cannot decide, Jev must
// USED BY: lib/probe/jev-score-session.js. HIDES: the normalization rule.
// =====================================================================
//
// WHY CODE FIRST: it is free, instant and exact. Principle tags are NOT used — the Prober
// tags wrong often (CS 111 u11 was asked in 14 sessions and tagged u10 every time).
// A swapped input breaks the exact match, which lands on "not asked": the safe direction,
// because a wrong "not asked" only makes the report less complete.
// BORDER: pure function, same inputs give the same answer, runs on plain strings.
'use strict';

const _norm = (s) => String(s).replace(/\s+/g, '');

function seedCodeMatch(seed, proberMessages) {
  const code = seed && typeof seed.code === 'string' ? _norm(seed.code) : '';
  if (!code) return null;
  return (proberMessages || []).some((m) => typeof m === 'string' && _norm(m).includes(code));
}

module.exports = { seedCodeMatch };
