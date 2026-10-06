// ============================================================
// MODULE: Gap-Finder professor report — SECRET: what a professor may see of a class's
//   probes (roster, mean-score map, misconceptions, per-student gaps) and the strip counts.
// PUBLIC INTERFACE (what other code may call):
//   shapeProfReport({ reportMode, sessions, principleLabels, includeMisconceptions? })
//                                — the class report payload (pure)
//   shapeCompletionCounts({ reportMode, status, sessions }) — the completion strip (pure)
//   MIN_MISCONCEPTION_COHORT (2)     — students who must share a missed concept
//   MIN_MISCONCEPTION_CLASS_SIZE (5) — completers before any misconception is shown
// CALLED BY: server.js (GET …/materials/:id/reports, GET …/materials/completion) via the
//   lib/probe-v2.js re-exports; ./index.js (shapeReportSection)   ASKS: ../../phases.js,
//   ../../disclosure.js
// RULES IT ENFORCES: class report counts PEOPLE (one row per student, latest attempt;
//   strip counts distinct students); misconceptions withheld below 5 completers and
//   need 2 students per concept, beliefs sorted (privacy, not tidiness); report_mode
//   'none' -> no report and no numbers; unfinished students appear named with NO gaps;
//   no prof prose crosses (scores + coverage only); roster never falls back to an id.
//   Owner runs are excluded UPSTREAM — db.js isNotOwnersOwnSession in both reads that
//   feed this file (any new reader must apply it).
// TO CHANGE …:
//   add a column to the professor table → add it in shapeProfReport's students map
//     AND to the read in db.getProbeReportsForMaterial; check it is not answer-key or prose
//   change a privacy threshold → DON'T without a re-ruling (rule 7, #115 brief)
//   second mode shaping its own section → lift the privacy floor (counting people,
//     cohort gate) into a shared class-report module first (AUDIT below)
// NOT YET: the gap-score map (aggregate means) has no class-size minimum here — only the
//   misconception section is gated at 5 (verify that matches the intended "gap chart at 5").
// TESTS THAT PIN IT: tests/contracts/probe-mode-gapfinder.test.js,
//   tests/unit/probe-roster-name.test.js
// ============================================================
// =====================================================================
// lib/probe/modes/gapfinder/report.js — the Gap-Finder's section of the professor
// report, and the completion strip.
// =====================================================================
//
// IN ONE LINE: pure shapers over already-fetched session rows. The owner-gate, the
// owner's-own-session filter and the raw read live in db.getProbeReportsForMaterial;
// what crosses to a professor is decided here.
//
// HISTORY. Moved verbatim out of lib/probe-v2.js on 2026-10-06 (refactor step 2,
// Design B, rulings #111/#115). lib/probe-v2.js re-exports every name.
//
// AUDIT: PRIVACY RULES LIVE INSIDE THIS MODE'S SHAPER TODAY — one row per student,
// the unfinished-student "named, no gaps" row, the 5-completer misconception gate.
// Taylor's rule 7 (rulings ledger #115 brief): keep them exactly as they are. A second
// mode that shapes its own section must keep them too; when one arrives, lift the
// privacy floor (counting people, the cohort gate) into the course/class-report
// module rather than copying it. Pinned by tests/contracts/probe-mode-gapfinder.test.js.
// =====================================================================
'use strict';

const { PHASES } = require('../../phases.js');
const { REPORT_MODE_ORDER } = require('../../disclosure.js');

// internal — not part of the interface (helpers below, down to shapeProfReport)
function _probeSessionStatus(s) {
  if (s.completion === 'complete') return 'completed';
  if (s.completion === 'incomplete') return 'incomplete';
  if (s.phase === PHASES.SCORING) return 'pending';   // scoring in flight / results_delayed (F4)
  return 'in_progress';                                // probe_v2_active — student still probing
}

// Enrich raw {principle_id, score} results with labels, DROPPING any id not in the
// decomposition (F9 — Scorer drift must never surface a phantom concept). Transition
// note: pre-batch-3 rows hold {principle_id, status}; g.score is then undefined and
// callers (the mean aggregate) skip it.
function _knownGaps(principleGaps, principleLabels) {
  const labels = principleLabels || {};
  const out = [];
  for (const g of principleGaps || []) {
    if (!(g.principle_id in labels)) {
      console.warn(`[shapeProfReport] unknown principle_id '${g.principle_id}' — ignored`);
      continue;
    }
    out.push({ principleId: g.principle_id, label: labels[g.principle_id], score: g.score });
  }
  return out;
}

// COVERAGE — the denominator a per-student score is meaningless without.
//
// A Gap-Finder scans a SUBSET of the hierarchy and the lecture score is a mean over
// only what it probed (agent_scorer.md:121). The report used to hand a professor a
// score plus a teaching list with that denominator invisible: the live "Interview
// Prep" scan probed 8 of 31 concepts and reported 38/100 with no line saying over
// what.
//
// WAS A SENTENCE, IS NOW DATA (2026-09-19). `_withCoverage` glued a plain-text header
// onto the front of the Scorer's prose summary. That summary no longer crosses to a
// professor (Taylor's ruling — scores, not the detail beyond), so the coverage figure
// would have gone out with it. It ships as `{scanned, total}` instead and the client
// writes the sentence: the same fact, on a surface that no longer carries prose.
//
// COMPUTED here, not asked of the Scorer (Taylor ruled 2026-08-20). The Scorer's own
// count was wrong on that report — 8 scored plus 22 listed unprobed is 30, not 31 —
// so the arithmetic belongs where the numbers already are, not in a prompt rule.
//
// AUDIT: the NUMERATOR is the KNOWN gaps, never the raw array. A Scorer that drifts
// and emits a phantom id would otherwise inflate coverage toward "all covered" — the
// one direction that hides the gap this figure exists to surface.
// AUDIT: `total` is 0 when the material has no hierarchy. Same null-is-load-bearing
// rule as deriveGapfinderTargetAreas: never invent a denominator. The client keys its
// coverage line on a truthy `total`, so 0 renders nothing rather than "0 of 0".
// The per-student misconception TAG: {principleId -> the matcher's short paraphrase}.
//
// ONE FIELD, TAKEN BY NAME. `cards` is the learner's full probe_cards column and it
// holds VERBATIM QUOTES, the grader-facing scorer note, the belief sentence, the
// explanation and the matched practice problem (db.js:7667 says so out loud: "Never
// hand this column to a professor-facing response raw"). Only `label` crosses — the
// same <=80-char field the anonymous aggregate block already takes, and the same
// headline the learner reads on their own report.
//
// WHY THIS IS A NARROWING, NOT A WIDENING: it replaces a free-prose paragraph about
// a named learner that crossed already. It is not licence to relax
// MIN_MISCONCEPTION_CLASS_SIZE on the pooled anonymous list — that gate answers a
// different question (a small class must not have "someone believes X" read back as
// "you believe X") and is unchanged.
//
// AUDIT: the label is MODEL-AUTHORED and nothing upstream enforces its length, so a
// drifted matcher could put a paragraph where a chip goes. Clamped here rather than
// trusted, because the consumer is a professor-facing row.
const MISCONCEPTION_TAG_MAX = 140;

function _misconceptionTags(cards) {
  const out = {};
  for (const c of (Array.isArray(cards) ? cards : [])) {
    // Only a misconception card names a belief. A 'held' / 'gap' / 'unprobed' card
    // records an absence or a success, and a tag on those rows would be a claim
    // nobody made.
    if (!c || c.kind !== 'misconception' || !c.principle_id) continue;
    const label = typeof c.label === 'string' ? c.label.trim() : '';
    if (!label) continue;
    out[String(c.principle_id)] = label.length > MISCONCEPTION_TAG_MAX
      ? `${label.slice(0, MISCONCEPTION_TAG_MAX - 1)}…`
      : label;
  }
  return out;
}


// ============================================================
// AGGREGATE MISCONCEPTIONS (walk 2026-08-26, blocker 7)
//
// Taylor, walking the pilot: "It is cool to see these principles, but it would
// also be helpful to actually see the specific misconceptions that the class has
// if they opt in to share."
//
// IN ONE LINE: a mean score of 62 tells a professor nothing to teach to; "students
// believe recursive Fibonacci is O(n)" does.
//
// SPEC GAP, not a bug. A8 says a scored probe produces exactly two things -- a
// per-concept score and a per-student written summary. Misconception cards shipped
// 2026-08-17, months after this spec locked, and the professor-visibility ladder
// was never re-asked about them. A11/A12 are that question answered.
//
// ==== WHAT CROSSES, AND WHAT NEVER DOES ====
// ONLY `label` -- the matcher's own <=80-char paraphrase ("Recursive Fibonacci is
// O(n)"). Deliberately NOT:
//   * `quote`       -- VERBATIM learner prose. 24 of the 25 misconception cards in
//                      prod carry one. Verbatim writing is re-identifying in a
//                      small class in a way a number is not.
//   * `explanation` -- the matcher is instructed to "quote what they said", so it
//                      carries verbatim text too.
//   * `belief`      -- second person ("You said the same work over and over"), and
//                      embeds learner fragments. Written FOR the learner.
// A future edit that adds a field here is a CONSENT change, not a display change.
//
// ==== WHY THE FLOOR IS A PRINCIPLE, NOT A BELIEF STRING ====
// Grouping identical label STRINGS would essentially never cluster -- the matcher
// writes free prose, so "Recursive Fibonacci is O(n)" and "Recursive is O(n),
// bottom-up is O(1)" are the same belief and never the same key. A per-label
// threshold would therefore suppress everything and the feature would read as
// broken. The category is the CONCEPT (Taylor's own framing, 2026-08-26): a
// principle qualifies once >=MIN_MISCONCEPTION_COHORT distinct completers missed
// it, and the beliefs are listed unattributed underneath. Pooling >=2 students'
// beliefs under one concept is what makes an individual belief unattributable --
// stronger than a per-label count, which would print "1" beside a lone belief.
//
// AUDIT: F8 (no small-class suppression) is deliberately NOT inherited here. F8
// was ruled about SCORES. A belief is closer to a quotation than to a number, and
// "one student believes X" in a class of four is very nearly a name. If F8 is ever
// widened to cover this, that is a consent decision, not a consistency cleanup.
//
// ==== THE COHORT GATE, AND WHY THE PER-CONCEPT FLOOR IS NOT ENOUGH ====
// Found by the intent-check 2026-08-26, ruled by Taylor the same day.
//
// MIN_MISCONCEPTION_COHORT alone protects a class of thirty and does NOTHING for a
// class of three. The roster ships in the SAME response, by name, at every rung >=1
// -- so "2 students missed this concept" beside a two-person roster names both of
// them with certainty. The material Taylor walked had exactly 2 sharing completers.
// The consent was real; the anonymity it promised is what breaks.
//
// So a second, independent gate: the whole block is withheld until the cohort is
// large enough that knowing 2 of them missed something does not identify anyone.
// The two gates answer different questions -- "is this belief pooled?" and "is the
// pool big enough to hide in?" -- and neither implies the other.
//
// AUDIT: 5 is a judgement, not a derivation. It is the smallest cohort where a
// 2-student block leaves real ambiguity (3 of 5 unaccounted for). Raising it is
// always safe; LOWERING it is a consent change and must be ruled, not tuned.
//
// AUDIT: the withheld case reports `have` -- the cohort size. That is NOT a new
// disclosure: completerCount already ships on every aggregate row. It exists so the
// professor is told WHY the section is empty; silence there reads as a broken
// feature and sends him looking for a bug that is not there.
//
// AUDIT: beliefs are SORTED, not left in source order. Source order is completer
// order is roster order -- a professor could line the two up and re-attribute a
// belief to a student. The sort is a privacy control, not tidiness. Do not
// "improve" it into a frequency or recency ordering.
// ============================================================
const MIN_MISCONCEPTION_COHORT = 2;      // per CONCEPT: how many students must have missed it
const MIN_MISCONCEPTION_CLASS_SIZE = 5;  // per MATERIAL: how big the pool must be to hide in

function _aggregateMisconceptions(completers, principleLabels) {
  const labels = principleLabels || {};
  // principle_id -> { students:Set, beliefs:Set }
  const byPrinciple = new Map();
  completers.forEach((s, studentIdx) => {
    const cards = Array.isArray(s.cards) ? s.cards : [];
    for (const c of cards) {
      if (!c || c.kind !== 'misconception') continue;
      const pid = c.principle_id;
      // F9 parity: a Scorer/matcher that drifts must never surface a concept the
      // material does not contain.
      if (!pid || !(pid in labels)) continue;
      let e = byPrinciple.get(pid);
      if (!e) { e = { students: new Set(), beliefs: new Set() }; byPrinciple.set(pid, e); }
      // Keyed by INDEX, not by any student identifier -- the count must be
      // "how many people", and no id needs to enter this function to get it.
      e.students.add(studentIdx);
      const label = typeof c.label === 'string' ? c.label.trim() : '';
      if (label) e.beliefs.add(label);
    }
  });
  const out = [];
  for (const [pid, e] of byPrinciple) {
    if (e.students.size < MIN_MISCONCEPTION_COHORT) continue;   // the floor
    if (!e.beliefs.size) continue;                              // nothing to say
    out.push({
      principleId: pid,
      label: labels[pid],
      studentCount: e.students.size,
      beliefs: [...e.beliefs].sort(),   // AUDIT: sorted = un-orderable back to students
    });
  }
  // Most-missed concept first -- the one a professor should spend Thursday on.
  // Ties broken by label so the order is stable across reloads.
  return out.sort((a, b) => b.studentCount - a.studentCount || String(a.label).localeCompare(String(b.label)));
}

// shapeProfReport — (reportMode, sessions, principleLabels) → the prof response.
//   sessions: [{ sessionId, name, completion, phase, disclosedMode,
//                principleGaps, profReport }]
//     NOTE: studentShareLevel is NOT read (auto-report). db.js deliberately stops
//     SELECTING the column rather than passing a value nothing consults.
//   principleLabels: { principle_id: label }  (from the decomposition, for the map)
//   includeMisconceptions: opt-in for the aggregate-misconception block (blocker 7).
//     PASSED IN rather than read from the environment so this stays a pure function
//     and both states are unit-testable. server.js supplies the flag.
// _latestPerStudent — collapse a student's repeat attempts to the ONE that counts.
//
// WHY THIS EXISTS: shapeProfReport counted SESSIONS everywhere, so a learner who
// re-took a scan appeared once per attempt -- N roster rows, N in completerCount
// (the denominator of every mean), and N toward MIN_MISCONCEPTION_CLASS_SIZE.
// Measured in prod 2026-08-26 on material a440311c: ONE student with NINE complete
// named_gaps sessions, which cleared the 5-student "crowd to hide in" gate by
// itself. That gate is the promise that a professor cannot read a small class's
// beliefs back to an individual, so this is a consent fix, not a cosmetic one.
// Taylor ruled 2026-08-26: dedupe by student, keep the LATEST attempt -- the same
// call shapeCompletionCounts already implements for the strip.
//
// WHICH ATTEMPT WINS: a COMPLETED attempt outranks an unfinished one, then newest
// createdAt. A student who finished and later re-opened the professor's link has
// still finished; ordering on time alone would silently un-finish them.
//
// IDENTITY DOES NOT REACH HERE. studentKey is an opaque per-report key minted in
// db.js (getProbeReportsForMaterial), never the user_id -- so a future edit that
// spills it into the response leaks an index, not a person.
//
// AUDIT: a session with NO studentKey is never collapsed -- legacy callers and
// anonymous mints each stay their own row. Folding them into one phantom learner
// would UNDER-report a real class and, worse here, could push a genuine cohort
// below the gate and hide findings the class consented to share. Same direction
// shapeCompletionCounts documents.
//
// AUDIT: attempts no longer carry a per-session visibility level, so collapsing to
// the latest one cannot change what crosses — it only changes WHICH attempt's gaps
// and status the professor reads. Under the old ladder this line also picked up the
// winning attempt's sharing level; that nuance is gone with the ladder.
// AUDIT: input order is PRESERVED -- a student holds the slot of their first
// attempt rather than being appended after the unkeyed rows. The roster had no
// documented sort before this and the UI renders it as given, so reordering it
// would have been a silent, unrelated change to what a professor sees.
function _latestPerStudent(entries) {
  const winnerFor = new Map();
  for (const e of entries) {
    const key = e.s.studentKey;
    if (!key) continue;
    const held = winnerFor.get(key);
    if (!held || _outranks(e.s, held.s)) winnerFor.set(key, e);
  }
  const emitted = new Set();
  const out = [];
  for (const e of entries) {
    const key = e.s.studentKey;
    if (!key) { out.push(e); continue; }   // unkeyed rows are never collapsed
    if (emitted.has(key)) continue;
    emitted.add(key);
    out.push(winnerFor.get(key));
  }
  return out;
}

// Completed beats unfinished; then newest first. String compare is safe on the
// ISO-8601 timestamptz values Postgres returns (same reasoning as the strip's
// lastActivity). A missing createdAt sorts oldest, so a row that predates the
// column never displaces a dated one.
function _outranks(candidate, held) {
  const done = (x) => (x.completion === 'complete' ? 1 : 0);
  if (done(candidate) !== done(held)) return done(candidate) > done(held);
  return (candidate.createdAt || '') > (held.createdAt || '');
}

// THE ROSTER NAME, and the only place it is decided (2026-08-27).
//
// `tester_name` is NULL on most sessions -- 92 of 99 in prod on 2026-08-27, because
// the probe UI never collected one until the start-screen name choice shipped. It
// stays legitimately null for every learner who chooses to stay anonymous, so this
// fallback is not a stopgap: it is the promise that choosing anonymity actually
// delivers anonymity.
//
// TRIMMED, not merely truthy-checked. `'   ' || 'Anonymous'` is `'   '` -- a
// whitespace name rendered as a BLANK CELL in the professor's table, which reads as
// a bug in his roster and sends him looking for a student who is not missing. Caught
// by tests/unit/probe-roster-name.test.js.
//
// NEVER falls back to an identifier. db.js (getProbeReportsForMaterial) reads
// `user_id` and drops it before this function sees it, and `studentKey` is an opaque
// per-report key. Reaching for either here would identify precisely the learners who
// chose not to be identified -- the counter-example that test injects.
function _rosterName(name) {
  return (typeof name === 'string' && name.trim()) ? name.trim() : 'Anonymous';
}

// CONTRACT shapeProfReport({ reportMode: 'none'|'completion'|'aggregate_gaps'|'named_gaps',
//   sessions: [{ sessionId, studentKey, name, completion, phase, createdAt, principleGaps,
//   cards, … }], principleLabels: { [principleId]: label }, includeMisconceptions?: boolean })
//   -> { mode:'none', reportsDisabled:true }  for a 'none' (or unknown) mode, else
//      { mode, roster: [{ sessionId, name, status }],
//        aggregate: [{ principleId, label, meanScore|null, n, completerCount }],
//        misconceptionFloor?, misconceptions?, misconceptionsWithheld?: { reason, need, have },
//        students: [{ sessionId, name, status, coverage: { scanned, total },
//                     principleGaps: [{ principleId, label, score, misconception? }] }] }
//   Pure. PRECONDITIONS: sessions already owner-gated and owner-filtered by db.js.
//   DON'T: spread a session row into the output — every field that crosses is named.
function shapeProfReport({ reportMode, sessions, principleLabels, includeMisconceptions = false }) {
  const mat = REPORT_MODE_ORDER[reportMode] ?? 0;
  if (mat === 0) return { mode: 'none', reportsDisabled: true };       // F3

  // EFFECTIVE VISIBILITY IS A CONSTANT (auto-report, Taylor ruled 2026-09-01).
  //
  // There is no longer anything to compute. A session that belongs to a material
  // that shares at all is shown at the TOP of the ladder: the professor sees the
  // learner's name and their gaps. The old
  //     min(material, max(completion, the student's stored level))
  // is GONE rather than pinned to its maximum — a formula with no variables left in
  // it reads as a live control to the next person and invites someone to "restore"
  // an input that no longer means anything.
  //
  // WHAT STOPPED PARTICIPATING, and why each column still exists:
  //   * sessions.student_share_level — the column STAYS (23 learners really did
  //     choose a level and that record is not ours to destroy) but it no longer
  //     gates anything and is no longer read here.
  //   * sessions.disclosed_mode — STAYS as write-once provenance: what the learner
  //     was told at their own mint. No longer the gate.
  //   * materials.report_mode — no longer an input to the ceiling. The 'none' guard
  //     above is NOT that ceiling: it is the distinct product state of a learner's
  //     own project probe, which has no professor audience at all.
  //
  // NOT BACKFILLED, and deliberately NOT branched on session age: Taylor ruled
  // 2026-09-01 that the 577 pre-existing sessions are his and Scott's own dev and
  // test usage, not real student pilot data, so there is no prior promise to honor
  // and no cutover to express in code. If real learner sessions had existed under
  // the old ladder, this line would need a provenance branch — see the spec's
  // § Consent record of what shipped before.
  // NOTE: there is no per-session `eff` any more. Every session is simply visible,
  // so the map below carries the session and nothing else.
  const visibleAttempts = (sessions || []).map((s) => ({ s }));

  // ONE STUDENT = ONE ROW. Everything below counts people from here on: the roster,
  // the aggregate denominator, and the misconception cohort gate. See
  // _latestPerStudent -- this line is the consent fix, not a tidy-up.
  const visible = _latestPerStudent(visibleAttempts);

  const out = {
    mode: reportMode,
    roster: visible.map(({ s }) => ({ sessionId: s.sessionId, name: _rosterName(s.name), status: _probeSessionStatus(s) })),
  };

  // Aggregate gap map — the sessions that actually COMPLETED (the denominator).
  //
  // The old `mat >= 2` / `eff >= 2` pair is GONE with the ladder (auto-report). Both
  // were the material-ceiling mechanism, and a material that shares at all now shares
  // fully; keeping them would leave a second dead ceiling beside the deleted `min`.
  // COMPLETION is still the real gate here and always was: an unfinished probe has no
  // gaps to aggregate.
  {
    const completers = visible.filter((x) => x.s.completion === 'complete').map((x) => x.s);
    const completerCount = completers.length;
    // Per-principle MEAN score (0-100) across completers scored on it. Transition-safe:
    // pre-batch-3 rows hold {status} (g.score undefined) and are SKIPPED, so a mixed
    // old/new cohort yields a mean over the numeric entries only — never NaN.
    const scoreSum = {};
    const scoreCount = {};
    for (const s of completers) {
      for (const g of _knownGaps(s.principleGaps, principleLabels)) {
        if (typeof g.score === 'number') {
          scoreSum[g.principleId] = (scoreSum[g.principleId] || 0) + g.score;
          scoreCount[g.principleId] = (scoreCount[g.principleId] || 0) + 1;
        }
      }
    }
    // One row per principle in the decomposition (a concept no one was scored on still
    // shows, meanScore=null). n = completers scored on THIS principle (the mean's
    // denominator) — differs per principle since unprobed principles are omitted.
    out.aggregate = Object.keys(principleLabels || {}).map((pid) => ({
      principleId: pid,
      label: principleLabels[pid],
      meanScore: scoreCount[pid] ? Math.round(scoreSum[pid] / scoreCount[pid]) : null,
      n: scoreCount[pid] || 0,
      completerCount,
    }));

    // The beliefs behind the numbers (blocker 7). SAME cohort as the means above —
    // the completers — so the two halves of the map can never disagree about who is
    // in the class. The cohort gate below is UNCHANGED by auto-report and must not be
    // lowered: it is a separate promise (a small class cannot have "someone believes
    // X" read back as "you believe X"), not part of the removed ladder.
    if (includeMisconceptions) {
      out.misconceptionFloor = MIN_MISCONCEPTION_COHORT;
      if (completerCount < MIN_MISCONCEPTION_CLASS_SIZE) {
        // THE COHORT GATE. Withheld, and said so -- see the AUDIT above on why the
        // count is reported rather than the section simply being absent.
        out.misconceptions = [];
        out.misconceptionsWithheld = {
          reason: 'cohort_too_small',
          need: MIN_MISCONCEPTION_CLASS_SIZE,
          have: completerCount,
        };
      } else {
        out.misconceptions = _aggregateMisconceptions(completers, principleLabels);
      }
    }
  }

  // Named per-student gaps. Under auto-report EVERY visible session reaches this
  // branch: a completed probe reports the learner's name and their gaps, which is
  // the whole change. The old eff>=3 firewall protected an anonymous middle rung
  // that no longer exists.
  //
  // AUDIT: an UNFINISHED session appears here too, by ruling (Taylor 2026-09-01) —
  // named row, status 'in_progress'/'incomplete', and NO gap content, because it
  // never scored, so `profReport` and `principleGaps` are empty. That is the spec's
  // "started and did not finish, no gap content" case, and it holds structurally
  // rather than by a filter: if a future edit ever writes gaps before scoring
  // completes, this line starts leaking them. Pinned by the contract test.
  {
    const totalConcepts = Object.keys(principleLabels || {}).length;
    out.students = visible.map(({ s }) => {
      // The numerator is the KNOWN gaps, not the raw array — a Scorer that drifts and
      // emits a phantom id must not inflate coverage toward "all covered", which is
      // the one direction that hides the gap this line exists to surface.
      const known = _knownGaps(s.principleGaps, principleLabels);
      const tags = _misconceptionTags(s.cards);
      return {
        sessionId: s.sessionId,
        name: _rosterName(s.name),
        status: _probeSessionStatus(s),
        // NO PROSE (Taylor, 2026-09-19: "I just want the student scores to be
        // reported. Not necessarily the detail beyond."). This used to carry
        // _withCoverage(s.profReport, ...) — the Scorer's grader-facing paragraph
        // about a named learner. A professor was promised scores; a paragraph is
        // the detail beyond. _withCoverage had no other caller and is deleted; the
        // coverage figure it carried survives as `coverage` below.
        //
        // The row itself is UNTOUCHED — probe_prof_report is still written and still
        // readable server-side. This changes what crosses, not what is kept.
        coverage: { scanned: known.length, total: totalConcepts },
        principleGaps: known.map((g) => (
          tags[g.principleId] ? { ...g, misconception: tags[g.principleId] } : g
        )),
      };
    });
  }
  return out;
}

// ============================================================
// Completion strip (2026-08-24) — the fall pilot's evidence problem.
//
// IN ONE LINE: per-material counts of how far a class actually got, so a
// professor can answer "how many of my 30 took it" and notice that the Scorer
// died on a batch — neither of which was observable before.
//
// EVERY NUMBER IS DISTINCT STUDENTS, never session rows. Taylor ruled
// 2026-08-24: the professor's question is about people. 31 orphaned duplicate
// (user, material) pairs predate the resume fix and sit in prod right now, so a
// row count would overstate a class on the one number he repeats out loud — and
// mixing units across the strip ("24 started, 26 completed") discredits all of
// them at once. A student counts at a stage if ANY of their sessions reached it,
// which is also the forgiving reading: a learner who abandoned one attempt and
// finished another has finished. The raw mint count survives as `attempts`.
//
// WHY THIS IS NOT THE OBVIOUS SQL: a LEFT JOIN + count(*) returns 1 for a
// material nobody has taken, because the outer join emits one all-null row.
//
// PRIVACY: this tracks shapeProfReport exactly, deliberately, because a count is
// not exempt from a promise made to a learner. After auto-report one rule is left:
//   * report_mode 'none' -> no numbers at all. That material shares nothing (a
//     learner's own project probe), and "14 students completed" is something.
// The per-session disclosed_mode filter is GONE, matching shapeProfReport: it was
// the ladder's write-once provenance gate, and there is no ladder. disclosed_mode
// is still written and still means what it meant; it just no longer decides.
// ============================================================

// The funnel, in true pipeline order. Each stage is a superset of the next, so
// the displayed numbers can only ever descend — a strip that reads "20 finished,
// 22 scored" would be read as a bug in Summit rather than a bug in the data.
//
// Real order is close -> score -> report, NOT the intuitive close -> report ->
// score: probe_completion is stamped at close, atomic_begin_scoring runs next,
// and phase only becomes REPORT once results exist. Listing "saw their report"
// last is therefore correct even though it reads backwards at a glance.
const _COMPLETION_STAGES = [
  ['started', () => true],
  ['finished', (s) => s.completion != null],
  ['scored', (s) => !!s.probeScoredAt],
  ['sawReport', (s) => s.phase === PHASES.REPORT],
];

// shapeCompletionCounts — (reportMode, status, sessions) -> the strip's numbers.
//   sessions: [{ userId, completion, phase, disclosedMode,
//                probeScoredAt, probeScoringStartedAt, lastActivity }]
//
// Returns { mode, state, attempts, counts, lastActivity }.
//   state:  'sharing_off' | 'unpublished' | 'empty' | 'live'
//   counts: { started, finished, incomplete, scored, sawReport, scoringStuck }
//           — all distinct-student figures.
// CONTRACT (above, in brief): pure; 'none' -> { mode:'none', state:'sharing_off' } with
//   no counts at all; every count is distinct students, `attempts` is the raw row count.
function shapeCompletionCounts({ reportMode, status, sessions }) {
  const mat = REPORT_MODE_ORDER[reportMode] ?? 0;
  // F3 parity: the report endpoint refuses entirely at 'none', so the strip does
  // too. Zeros here would still leak "nobody has taken it" — a fact about the
  // class the professor opted out of seeing.
  if (mat === 0) return { mode: 'none', state: 'sharing_off' };

  // Every session of a material that shares at all is counted (auto-report). See
  // the PRIVACY note above for what stopped filtering here and why.
  const visible = sessions || [];

  // Group by student. AUDIT: a null user_id (anonymous / pre-auth mint) cannot be
  // deduped, so each gets its own synthetic key. Collapsing them into one phantom
  // learner would UNDER-report a real class, the worse of the two directions.
  const byStudent = new Map();
  visible.forEach((s, i) => {
    const key = s.userId || `anon:${i}`;
    const bucket = byStudent.get(key);
    if (bucket) bucket.push(s); else byStudent.set(key, [s]);
  });

  const counts = { started: 0, finished: 0, incomplete: 0, scored: 0, sawReport: 0, scoringStuck: 0 };
  for (const attempts of byStudent.values()) {
    for (const [stage, reached] of _COMPLETION_STAGES) {
      if (attempts.some(reached)) counts[stage] += 1;
    }
    // Finished but gave up rather than completing — and not rescued by another
    // attempt. Reported alongside the funnel, not inside it.
    if (attempts.some((s) => s.completion === 'incomplete')
        && !attempts.some((s) => s.completion === 'complete')) counts.incomplete += 1;
    // THE POINT OF THE STRIP: scoring claimed, never finished, on every attempt
    // this student made. A silent Scorer failure has to be visible, not quietly
    // absorbed into "finished".
    //
    // AUDIT: no time grace period, deliberately. atomic_begin_scoring (migration
    // 028:123) re-claims any lease older than 1 minute, so a genuinely in-flight
    // scan clears within seconds and a row still standing is a real failure. If
    // that lease interval ever changes, a healthy scan could flash as stuck — the
    // fix then is a grace window here, not a wider bucket.
    if (!attempts.some((s) => s.probeScoredAt)
        && attempts.some((s) => s.probeScoringStartedAt)) counts.scoringStuck += 1;
  }

  // String compare is safe and intentional: these are ISO-8601 timestamptz values
  // from Postgres, which sort lexicographically the same as chronologically.
  let lastActivity = null;
  for (const s of visible) {
    if (s.lastActivity && (!lastActivity || s.lastActivity > lastActivity)) lastActivity = s.lastActivity;
  }

  // 'unpublished' outranks 'empty': a material nobody can reach yet has not failed
  // to attract anyone, and "No one yet" about an unpublished probe sends a
  // professor hunting for a bug that is not there.
  const state = counts.started === 0
    ? (status === 'published' ? 'empty' : 'unpublished')
    : 'live';

  return { mode: reportMode, state, attempts: visible.length, counts, lastActivity };
}

module.exports = {
  shapeProfReport,
  shapeCompletionCounts,
  MIN_MISCONCEPTION_COHORT,
  MIN_MISCONCEPTION_CLASS_SIZE,
};
