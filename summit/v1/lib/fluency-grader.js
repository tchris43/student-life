// =====================================================================
// Fluency Mode — the DETERMINISTIC grader (shared-todo #283, ruling 2).
// PURE — no DB, no I/O, no model call.
// =====================================================================
// IN ONE LINE: normalize away the wrapper, then demand every CONTENT word of the
// canonical — Quizlet-style, so a learner who knows it isn't failed by punctuation.
//
// WHY THIS EXISTS: the live drill used to ask the model "did they get it?", and
// the model over-credited echoes (V-013), self-answered its own cue (V-016), and
// graded one node's answer against another node's canonical (V-010). None of that
// is possible here: grading is a string function of (learner text, THIS node's
// canonical_text), and it returns the same verdict every time it is called.
//
// SCOTT'S RULINGS THIS IMPLEMENTS
//   1. VERBATIM SCOPE — pass = the exact canonical form, for every node type.
//   2. MATCH TOLERANCE — silent-pass the wrapper (case, whitespace, punctuation,
//      minor typos, trivial grammar); STRICT on content words. A missing or wrong
//      content word is a MISS.
//
// THE ONE JUDGMENT CALL, made explicit: "content word" is defined by SUBTRACTION
// — everything that is not in STOP_WORDS. That is deliberate. A whitelist of
// important words would need authoring per node (Scott's job, and he has not
// authored one); a blacklist of throwaway words is material-independent and errs
// toward STRICT, which is the side ruling 2 names.
// =====================================================================
'use strict';

// The wrapper. Anything here may be missing, extra, or wrong without failing the
// rep. Deliberately SHORT — every word added here is a word the learner is no
// longer required to produce, so this list is a slow, Scott-facing decision, not
// a place to quiet down false misses.
// AUDIT: English-only. A non-English canonical grades every word as a content
// word — strictly correct but harsher than intended. Revisit if Summit takes
// non-English source material.
const STOP_WORDS = new Set([
  'a', 'an', 'the',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
  'do', 'does', 'did', 'has', 'have', 'had',
  'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'as', 'into',
  'and', 'or', 'that', 'this', 'these', 'those', 'it', 'its',
  'which', 'who', 'whom', 'what',
]);

// Trivial grammar (ruling 2). Folded so "peoples" matches "people". Inflection
// ONLY, never derivation — folding "reversal"/"reversing" together would quietly
// accept a different word, which ruling 2 calls a miss.
function stemInflection(word) {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  // 'es' is only a plural marker after a SIBILANT (boxes, churches, bushes). Strip
  // it blindly and "peoples" becomes "peopl" while "people" stays "people" — the
  // two forms of the same word then stem APART, which is worse than not stemming.
  if (/(?:s|x|z|ch|sh)es$/.test(word) && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  return word;
}

// Strip the wrapper: lowercase, drop punctuation/diacritics, collapse whitespace.
// This is the ONLY place text is canonicalized — both sides of the comparison go
// through it, so a change here moves both at once and can never make the grader
// compare a normalized string to a raw one.
function normalize(text) {
  if (typeof text !== 'string') return '';
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')         // combining diacritics
    .toLowerCase()
    .replace(/[‘’“”]/g, "'") // smart quotes -> plain
    .replace(/[^a-z0-9'\s-]/g, ' ')          // punctuation -> space
    .replace(/[-']/g, '')                    // hyphens/apostrophes close up: "re-frame" -> "reframe"
    .replace(/\s+/g, ' ')
    .trim();
}

// The content words of a string, in order, inflection-folded.
function contentWords(text) {
  return normalize(text)
    .split(' ')
    .filter(Boolean)
    .filter((w) => !STOP_WORDS.has(w))
    .map(stemInflection);
}

// Levenshtein, capped. The cap short-circuits the DP for the common far-apart case.
function editDistance(a, b, cap) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > cap) return cap + 1;   // whole row already past the cap
    prev = cur;
  }
  return prev[b.length];
}

// The typo budget for ONE content word, by length. [SCOTT-tunable — Scott left
// "the exact edit-distance threshold for typos" to Taylor's default.]
// Short words get ZERO budget on purpose: at this length a one-character edit is
// usually a DIFFERENT word ("isles"/"idles", "Kedar"/"cedar"), which is exactly
// the content error ruling 2 says must miss — and it is V-010's own shape, so the
// cutoff is set to cover it rather than one notch below it.
function typoBudget(word) {
  if (word.length <= 5) return 0;
  if (word.length <= 9) return 1;
  return 2;
}

function wordMatches(expected, produced) {
  if (expected === produced) return true;
  const cap = typoBudget(expected);
  if (cap === 0) return false;
  return editDistance(expected, produced, cap) <= cap;
}

// -----------------------------------------------------------------------------
// gradeAnswer — the whole verdict, in one pure call.
//
//   canonicalText : THIS node's authored answer. The caller passes the canonical
//                   of the PINNED node and nothing else — that binding is what
//                   makes the V-010 cross-wire unrepresentable.
//   learnerText   : what they typed.
//
// Returns { pass, missing, extraneousOnly, expectedCount, ungradable }.
//   pass           — every content word of the canonical was produced.
//   missing        — the canonical content words they did NOT produce (feeds the
//                    reveal's compare-to-converge; never shown before the reveal).
//   extraneousOnly — true when they produced everything AND added more. Still a
//                    pass: ruling 2 is strict about ABSENCE, not about surplus.
//
// ORDER IS NOT REQUIRED. A learner who says the right things in a different
// order knows it; failing them there would be grading prose style, not recall.
// -----------------------------------------------------------------------------
function gradeAnswer(learnerText, canonicalText) {
  const expected = contentWords(canonicalText);
  const produced = contentWords(learnerText);

  // A canonical with no content words cannot be graded — the caller must never
  // reach here (the canonical-gate keeps such nodes out of the queue), so this is
  // a guard, not a path: report NOT-pass rather than vacuously passing everyone.
  if (expected.length === 0) {
    return { pass: false, missing: [], extraneousOnly: false, expectedCount: 0, ungradable: true };
  }

  // Greedy consume: each produced word is spent on at most one expected word, so
  // saying "coastlands coastlands" cannot cover "coastlands peoples".
  const unspent = produced.slice();
  const missing = [];
  for (const want of expected) {
    const at = unspent.findIndex((got) => wordMatches(want, got));
    if (at === -1) missing.push(want);
    else unspent.splice(at, 1);
  }

  const pass = missing.length === 0;
  return {
    pass,
    missing,
    extraneousOnly: pass && unspent.length > 0,
    expectedCount: expected.length,
    ungradable: false,
  };
}

// A learner turn that is not an attempt at all (blank, "idk", "no idea"). Ruling:
// NO PENALTY for a not-yet — the caller treats this as a miss with NO rep logged
// rather than as a wrong answer, so a shrug never damages the node's ledger.
const NON_ATTEMPT = /^\s*(idk|i dont know|i don't know|no idea|not sure|pass|skip|dunno|\?+)\s*$/i;
function isNonAttempt(learnerText) {
  if (typeof learnerText !== 'string') return true;
  if (!learnerText.trim()) return true;
  return NON_ATTEMPT.test(learnerText.trim());
}


// =====================================================================
// SLOT-AND-ORDER (shared-todo #325) — the movement and session grains.
// PURE, and built on the SAME primitives as gradeAnswer.
// =====================================================================
// IN ONE LINE: check a whole production slot by slot, so the queue learns WHICH
// leaf is weak instead of only that the movement went badly.
//
// SCOTT'S WRONG-CASE, which this exists to prevent: "a whole-string match fails
// the entire movement over one dropped article and cannot say which leaf broke."
//
// TWO GRAINS, TWO ORDER RULES (#325):
//   movement — leaves match as an UNORDERED SET. No intra-movement order is
//              stored in v1, so a scrambled movement is a pass BY CONSTRUCTION.
//              See the spec's [SCOTT] fork 3: this makes the movement half of
//              Scott's demotion rule unreachable until a leaf order_index exists.
//   session  — movement-to-movement order is STRICT (his `unit_1..6` arc). This
//              is the only grain where an order/association failure can be seen.
//
// NO SECOND NORMALIZER. Both functions route through contentWords/wordMatches, so
// a change to what counts as a word moves every grain at once. Two normalizers is
// how the leaf rung and the movement rung would start disagreeing.
// -----------------------------------------------------------------------------

// THE SHARED SPENT-WORD POOL. [ASSUMED — spec fork 5, with Scott on #345.]
// Every slot draws from ONE pool of the learner's produced words, so a word said
// once cannot satisfy two leaves. Slots are served LONGEST CANONICAL FIRST: when
// two leaves share a word, the more specific leaf claims it, and the leaf that was
// genuinely not produced is the one marked weak.
//
// TWO ROUNDS, EXACT BEFORE FUZZY — and the rounds are GLOBAL, not per-slot.
// The typo budget is measured against the EXPECTED word, so "prophecy" sits one
// edit from "prophesy". Served first, a longer slot would fuzzy-claim a word that
// another leaf owns outright, and BOTH verdicts invert: the leaf the learner never
// said passes, the leaf they did say is marked weak, and the queue demotes the
// wrong one. Exact-first within a single slot's pass does not fix it — the round
// has to be global, so every leaf lands its exact claims before any fuzz is spent.
// (gradeAnswer cannot have this bug: its fuzz only ever ranges over one canonical.)
function assignSlots(learnerText, slots) {
  const pool = contentWords(learnerText).map((w, i) => ({ w, i, spent: false }));

  const prepared = slots.map((slot, idx) => ({
    slot, idx, expected: contentWords(slot.canonicalText),
  }));

  // Longest first; ties break on authored order so the result is deterministic.
  const serveOrder = prepared
    .slice()
    .sort((a, b) => (b.expected.length - a.expected.length) || (a.idx - b.idx));

  const stillWanted = new Map(prepared.map((e) => [e.idx, e.expected.slice()]));
  const consumedAt = new Map(prepared.map((e) => [e.idx, []]));

  for (const exactOnly of [true, false]) {
    for (const entry of serveOrder) {
      const unmatched = [];
      for (const want of stillWanted.get(entry.idx)) {
        const hit = pool.find((u) => !u.spent
          && (exactOnly ? u.w === want : wordMatches(want, u.w)));
        if (hit) {
          hit.spent = true;
          consumedAt.get(entry.idx).push(hit.i);
        } else unmatched.push(want);
      }
      stillWanted.set(entry.idx, unmatched);
    }
  }

  return prepared.map((entry) => {
    // A canonical with no content words is UNGRADABLE, never a free pass — the same
    // guard as gradeAnswer. The canonical-gate (#267) keeps such a leaf out of the
    // queue, so its movement can never be complete and this stays a guard.
    const ungradable = entry.expected.length === 0;
    const missing = stillWanted.get(entry.idx);
    return {
      nodeKey: entry.slot.nodeKey,
      pass: !ungradable && missing.length === 0,
      missing,
      expectedCount: entry.expected.length,
      ungradable,
    };
  });
}

// -----------------------------------------------------------------------------
// sequencePositions — WHERE each movement landed. A SEPARATE left-to-right pass.
//
// WHY IT IS NOT DERIVED FROM assignSlots' consumption: one pool cannot answer two
// different questions. "Which leaf is weak" wants Scott's longest-first pooling;
// "what order did the movements come in" wants a left-to-right read. Deriving
// position from the content pool lets a LATER movement reach back and claim an
// EARLIER occurrence of a recurring word — and "servant" recurs across unit_1 and
// unit_2 in the real baee2201 carve. The result was a perfectly-ordered recitation
// graded as an order failure, which under Scott's demotion rule re-drills the
// movement association on a learner who did it right. No positional statistic over
// the shared pool fixes that (min and median both still invert); the read has to be
// its own pass.
//
// The cursor only moves FORWARD, so a correct recitation is monotone by
// construction. A movement that cannot find ALL its words at or after the cursor is
// OUT OF PLACE — its words exist, just not here, which is exactly a scramble.
function sequencePositions(learnerText, units) {
  const pool = contentWords(learnerText);
  const spent = new Set();
  const positions = [];
  let cursor = 0;
  let ok = true;

  for (const unit of units) {
    const leaves = Array.isArray(unit.leaves) ? unit.leaves : [];
    const expected = leaves.flatMap((l) => contentWords(l.canonicalText));
    if (!expected.length) { positions.push(null); continue; }  // leafless: no opinion

    const hits = [];
    for (const want of expected) {
      for (let i = cursor; i < pool.length; i += 1) {
        if (spent.has(i)) continue;
        if (wordMatches(want, pool[i])) { spent.add(i); hits.push(i); break; }
      }
    }
    // PARTIAL counts as out of place, not as "close enough". A movement recited in
    // the wrong slot typically finds one stray recurring word ahead of the cursor
    // and nothing else — accepting that would read a scramble as ordered.
    if (hits.length < expected.length) { positions.push(null); ok = false; continue; }
    const start = Math.min(...hits);
    positions.push(start);
    cursor = start + 1;
  }
  return { positions, ok };
}

// -----------------------------------------------------------------------------
// gradeSlots — ONE movement. Returns { slots, pass, failureMode, nonAttempt }.
//   slots       — per-leaf verdicts in AUTHORED order (the demotion list).
//   failureMode — 'content' | 'ungradable' | null. NEVER 'order': see the header.
//   nonAttempt  — a shrug. Scott's no-penalty rider: the caller logs NO rep and
//                 demotes nothing. The leaf rung guards this in the state machine;
//                 the flag is here so the movement rung cannot forget to.
// -----------------------------------------------------------------------------
function gradeSlots(learnerText, slots) {
  const list = Array.isArray(slots) ? slots : [];
  const graded = assignSlots(learnerText, list);
  const nonAttempt = isNonAttempt(learnerText);

  // Nothing to grade against. 'content' would assert a claim about the learner's
  // production that no slot supports, and a caller demoting "every failing slot"
  // would demote nothing while the movement never passed.
  if (!list.length) {
    return { slots: graded, pass: false, failureMode: 'ungradable', nonAttempt };
  }
  if (nonAttempt) {
    return { slots: graded, pass: false, failureMode: null, nonAttempt: true };
  }
  const pass = graded.every((s) => s.pass);
  return { slots: graded, pass, failureMode: pass ? null : 'content', nonAttempt: false };
}

// -----------------------------------------------------------------------------
// gradeSequence — a CUMULATIVE SESSION span. Movement order is strict.
//   units : [{ nodeKey, label, leaves: [{ nodeKey, canonicalText }] }] in unit
//           order — the caller sorts by the integer in `unit_<N>_...`, never
//           lexically (a lexical sort passes on six movements and mis-orders at
//           unit_10). AUDIT: this function TRUSTS that ordering and cannot detect
//           a caller that got it wrong.
//
// Returns { units, slots, pass, sequenceOk, failureMode, nonAttempt }.
//   sequenceOk — true | false | NULL. Null means "not asked": content already
//                failed, so position is not evidence. A caller reading this instead
//                of failureMode must not be able to double-demote.
//
// CONTENT TAKES PRECEDENCE OVER ORDER. [ASSUMED — #345 fork 7, with Scott.]
// A movement with a missing leaf cannot be located in the production reliably, so
// its position proves nothing. Reporting 'order' there would re-drill the movement
// association while leaving the genuinely-weak leaf strong — the expensive
// direction of Scott's two failure modes.
// -----------------------------------------------------------------------------
function gradeSequence(learnerText, units) {
  const list = Array.isArray(units) ? units : [];
  const flat = [];
  const spans = [];
  for (const unit of list) {
    const leaves = Array.isArray(unit.leaves) ? unit.leaves : [];
    spans.push({ unit, from: flat.length, to: flat.length + leaves.length });
    flat.push(...leaves);
  }

  const graded = assignSlots(learnerText, flat);
  const nonAttempt = isNonAttempt(learnerText);
  const { positions, ok: orderOk } = sequencePositions(learnerText, list);

  const unitRows = spans.map(({ unit, from, to }, i) => {
    const mine = graded.slice(from, to);
    return {
      nodeKey: unit.nodeKey,
      label: unit.label,
      // A movement with no leaves is UNGRADABLE, not failed. Reporting false here
      // while the session reported true made the two grains contradict each other on
      // one verdict, and whichever the engine read decided whether that movement was
      // demoted forever on a session the matcher called clean.
      pass: mine.length ? mine.every((s) => s.pass) : null,
      ungradable: mine.length === 0,
      slots: mine,
      firstIndex: positions[i],
    };
  });

  if (!flat.length) {
    return {
      units: unitRows,
      slots: graded,
      pass: false,
      sequenceOk: null,
      failureMode: 'ungradable',
      nonAttempt,
    };
  }
  if (nonAttempt) {
    return {
      units: unitRows,
      slots: graded,
      pass: false,
      sequenceOk: null,
      failureMode: null,
      nonAttempt: true,
    };
  }

  const contentOk = graded.every((s) => s.pass);
  const sequenceOk = contentOk ? orderOk : null;   // null = not asked

  let failureMode = null;
  if (!contentOk) failureMode = 'content';
  else if (!orderOk) failureMode = 'order';

  return {
    units: unitRows,
    slots: graded,
    pass: contentOk && orderOk,
    sequenceOk,
    failureMode,
    nonAttempt: false,
  };
}

module.exports = {
  gradeAnswer,
  gradeSlots,
  gradeSequence,
  normalize,
  contentWords,
  isNonAttempt,
  editDistance,
  typoBudget,
  wordMatches,
  stemInflection,
  STOP_WORDS,
};
