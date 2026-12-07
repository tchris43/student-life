// ==== Project coach — Jev reads, code decides, the tutor only words it (#397, WATCH ONLY) ====
// IN ONE LINE: for one learner reply in a project session, ask Jev Scott's narrow yes/no
// questions, keep the count in code, pick the next move, and check the tutor's draft.
//
// Scott's #397 (2026-12-03, supersedes the Oct 28 #380 state machine):
//   READER on the learner reply — Q1 engaged (per element), R1 linked (per unproduced link),
//     T1 tied (on a newly produced link), C2 close (on ONE combining reply).
//   CODE — per element: engaged + linked = baked in (add the next element) · engaged + not
//     linked = challenge on coherence · not engaged = add it. Close only when R1 passes for
//     every link on the same reply AND C2 passes. A produced link never un-produces.
//   GATE on the tutor's draft — G2 integration (Jev), read-back (code: quoted words must be
//     the learner's own), and after max_regen failed drafts a fixed template turn.
//
// PURE: no I/O here. lib/coach/project-coach-watch.js is the shell that loads state, calls
// Jev and writes the log row. Question text lives in prompts/jev/project_coach_bank.json and
// every number in prompts/jev/project_coach_rules.json, so Scott's edits never touch code.
//
// [ASSUMED] gaps Scott has not ruled, each a single place to change:
//   - which element is in play first: the first derivable step (initPrincipleState)
//   - challenge before re-presenting an unengaged element (decide, step 3 before 4)
//   - Scott's "maintain / descend / ascend to peak" cascade from the engaged count is not
//     specified yet; the counts are recorded on every move so it can be added from data.
'use strict';

const fs = require('fs');
const path = require('path');

const BANK_PATH = path.join(__dirname, '..', '..', 'prompts', 'jev', 'project_coach_bank.json');
const RULES_PATH = path.join(__dirname, '..', '..', 'prompts', 'jev', 'project_coach_rules.json');

function loadBank(p = BANK_PATH) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function loadRules(p = RULES_PATH) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

// The pace button (#380, Dec 3): a level picks a row of overrides. Unknown level → default.
function paceRules(rules, pace) {
  const p = rules.pace || {};
  const levels = p.levels || {};
  const level = levels[pace] ? pace : (p.default || 'normal');
  return { level, challengesBeforeMovingOn: 2, elementsAddedPerTurn: 1, ...renamePace(levels[level]) };
}
function renamePace(row) {
  if (!row) return {};
  const out = {};
  if (Number.isInteger(row.challenges_before_moving_on)) out.challengesBeforeMovingOn = row.challenges_before_moving_on;
  if (Number.isInteger(row.elements_added_per_turn)) out.elementsAddedPerTurn = row.elements_added_per_turn;
  return out;
}

function derivableSteps(node) {
  return (node && Array.isArray(node.scoring_path) ? node.scoring_path : [])
    .filter((s) => s && s.kind === 'derivable' && typeof s.step_key === 'string');
}

function principleStatement(node) {
  const b = node && node.canonical_branch;
  return (b && (b.reasoning || b.canonical_text)) || '';
}

function initPrincipleState(node, pace) {
  const steps = derivableSteps(node);
  return {
    unit_id: node.unit_id,
    in_play: steps.slice(0, Math.max(1, pace.elementsAddedPerTurn)).map((s) => s.step_key),
    linked: {},        // step_key → { p, turn }   (never removed)
    tied: {},          // step_key → p
    challenges: {},    // step_key → count
    built_so_far: [],  // { step_key, words } — the learner's own reply that produced the link
    resolution: 'open',
  };
}

// ---- Jev requests -------------------------------------------------------------

function fill(text, fields) {
  return String(text || '').replace(/<element>/g, fields.element || '<element>');
}

function question(bankQ, fields) {
  const extra = [];
  for (const k of ['element', 'canonical_link', 'principle_statement']) {
    if ((bankQ.uses || []).includes(k) && fields[k]) extra.push(`${k}: ${fields[k]}`);
  }
  return {
    type: bankQ.type,
    instructions: fill(bankQ.text, fields) + (extra.length ? '\n\n' + extra.join('\n') : ''),
  };
}

// Learner words and drafts go in `problem` (de-identified by lib/jev.js), labelled with the
// names Scott's questions use. Never in the question text.
function problemText(blocks) {
  return Object.entries(blocks)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${k}:\n${Array.isArray(v) ? v.map((x) => `- ${x}`).join('\n') : v}`)
    .join('\n\n');
}

// One reader request: Q1 per element in scope + R1 per link not yet produced.
// Plus, once every link is produced, a separate CLOSE request (R1 per link against this
// reply alone + C2) — separate because its learner_said is the one reply, not the history.
function readerRequests({ node, pstate, rules, bank, learnerReply, learnerSaid }) {
  const steps = derivableSteps(node);
  const scope = rules.engaged_scope === 'in_play'
    ? steps.filter((s) => pstate.in_play.includes(s.step_key)) : steps;
  const stmt = principleStatement(node);
  const reqs = [];

  const reader = {};
  for (const s of scope) reader[`engaged__${s.step_key}`] = question(bank.engaged, { element: s.element });
  const unproduced = steps.filter((s) => !pstate.linked[s.step_key]);
  for (const s of unproduced) {
    reader[`linked__${s.step_key}`] = question(bank.linked, { element: s.element, canonical_link: s.canonical });
  }
  if (Object.keys(reader).length) {
    reqs.push({ name: 'reader', questions: reader, problem: problemText({ learner_reply: learnerReply, learner_said: learnerSaid }) });
  }

  if (steps.length && !unproduced.length) {
    const close = { close: question(bank.close, { principle_statement: stmt }) };
    for (const s of steps) {
      close[`linked__${s.step_key}`] = question(bank.linked, { element: s.element, canonical_link: s.canonical });
    }
    reqs.push({ name: 'close', questions: close, problem: problemText({ learner_reply: learnerReply, learner_said: [learnerReply] }) });
  }
  return reqs;
}

// T1 runs after the reader, only on links this reply newly produced.
function tiedRequest({ node, newlyLinked, bank, learnerReply }) {
  if (!newlyLinked.length) return null;
  const stmt = principleStatement(node);
  const qs = {};
  for (const s of derivableSteps(node).filter((x) => newlyLinked.includes(x.step_key))) {
    qs[`tied__${s.step_key}`] = question(bank.tied, { element: s.element, canonical_link: s.canonical, principle_statement: stmt });
  }
  return { name: 'tied', questions: qs, problem: problemText({ learner_reply: learnerReply }) };
}

// ---- Code: count and decide ------------------------------------------------------

function engagedWeight(p, rules) {
  const theta = rules.theta;
  const band = rules.engaged_band || {};
  if (p >= theta) return 1;
  if (typeof band.low === 'number' && p >= band.low) {
    return band.mode === 'count' ? 1 : band.mode === 'half' ? 0.5 : 0;
  }
  return 0;
}

const p = (answers, name) => (answers && answers[name] && typeof answers[name].noul === 'number' ? answers[name].noul : null);

// Folds the reader's answers into a COPY of the principle state. Returns the new state, the
// per-element reads, and which links this reply newly produced.
function applyReader({ node, pstate, rules, answers, turn, learnerReply }) {
  const next = JSON.parse(JSON.stringify(pstate));
  const reads = {};
  const newlyLinked = [];
  for (const s of derivableSteps(node)) {
    const pe = p(answers, `engaged__${s.step_key}`);
    const pl = p(answers, `linked__${s.step_key}`);
    reads[s.step_key] = { engaged: pe, engaged_weight: pe === null ? null : engagedWeight(pe, rules), linked: pl };
    if (!next.linked[s.step_key] && pl !== null && pl >= rules.theta) {
      next.linked[s.step_key] = { p: pl, turn };
      next.built_so_far.push({ step_key: s.step_key, words: learnerReply });
      newlyLinked.push(s.step_key);
      if (!next.in_play.includes(s.step_key)) next.in_play.push(s.step_key);   // a jump-ahead counts
    }
  }
  return { pstate: next, reads, newlyLinked };
}

function applyTied({ pstate, answers }) {
  const next = JSON.parse(JSON.stringify(pstate));
  for (const [name, a] of Object.entries(answers || {})) {
    if (name.startsWith('tied__') && a && typeof a.noul === 'number') next.tied[name.slice(6)] = a.noul;
  }
  return next;
}

// Close: every link stated on THIS reply AND C2. Both read from the close request alone.
function closePassed({ node, rules, closeAnswers }) {
  if (!closeAnswers) return false;
  const c2 = p(closeAnswers, 'close');
  if (c2 === null || c2 < rules.theta) return false;
  return derivableSteps(node).every((s) => (p(closeAnswers, `linked__${s.step_key}`) ?? 0) >= rules.theta);
}

// Per-element route, Scott's three states (#397, from Q1 x R1).
function route(stepKey, pstate, reads) {
  if (pstate.linked[stepKey]) return 'baked_in';
  const r = reads[stepKey];
  return r && r.engaged_weight > 0 ? 'challenge' : 'add';
}

// The next move, and the state after it. Pure: same inputs, same move.
function decide({ node, pstate, reads, rules, pace, closeAnswers }) {
  const next = JSON.parse(JSON.stringify(pstate));
  const steps = derivableSteps(node);
  const byKey = Object.fromEntries(steps.map((s) => [s.step_key, s]));
  const inPlay = next.in_play.filter((k) => byKey[k]);
  const engagedCount = inPlay.reduce((sum, k) => sum + ((reads[k] && reads[k].engaged_weight) || 0), 0);
  const counts = { linked: Object.keys(next.linked).length, n: steps.length, in_play: inPlay.length, engaged: engagedCount };
  const move = (kind, stepKey, extra = {}) => ({
    pstate: next,
    move: { kind, unit_id: node.unit_id, step_key: stepKey || null, element: stepKey ? byKey[stepKey].element : null, counts, ...extra },
  });

  if (next.resolution === 'closed') return move('bridge_forward');

  // 1. Every link produced: the one combining reply decides the close.
  if (steps.length && counts.linked === steps.length) {
    if (closePassed({ node, rules, closeAnswers })) {
      next.resolution = 'closed';
      return move('close_principle');
    }
    return move('combine', null, { built_so_far: next.built_so_far.map((b) => b.step_key) });
  }

  // 2. Challenge an engaged-but-unlinked element, up to the pace's limit.
  for (const k of inPlay) {
    if (route(k, next, reads) === 'challenge' && (next.challenges[k] || 0) < pace.challengesBeforeMovingOn) {
      next.challenges[k] = (next.challenges[k] || 0) + 1;
      return move('challenge', k, { canonical: byKey[k].canonical });
    }
  }
  // 3. An element in play the learner did not engage: add it (again).
  for (const k of inPlay) {
    if (route(k, next, reads) === 'add' && (next.challenges[k] || 0) < pace.challengesBeforeMovingOn) {
      next.challenges[k] = (next.challenges[k] || 0) + 1;
      return move('add', k);
    }
  }
  // 4. In-play elements are baked in (or out of tries): add the next element(s).
  const fresh = steps.filter((s) => !next.in_play.includes(s.step_key)).slice(0, pace.elementsAddedPerTurn);
  if (fresh.length) {
    for (const s of fresh) next.in_play.push(s.step_key);
    return move('add_next', fresh[0].step_key, { added: fresh.map((s) => s.step_key) });
  }
  // 5. Nothing new left and tries spent: keep challenging the first unproduced link.
  const open = steps.find((s) => !next.linked[s.step_key]);
  return move('challenge', open.step_key, { canonical: open.canonical, over_limit: true });
}

// ---- The gate on the tutor's draft ---------------------------------------------

function gateRequest({ bank, rules, node, pstate, draft }) {
  const qs = {};
  const built = pstate.built_so_far.map((b) => b.words);
  // G2 asks about connecting to links already built; with nothing built it has no meaning.
  if (built.length) qs.integration = question(bank.integration, {});
  if (bank.states_link && bank.states_link.enabled) {
    for (const s of derivableSteps(node).filter((x) => !pstate.linked[x.step_key])) {
      qs[`states_link__${s.step_key}`] = question(bank.states_link, { canonical_link: s.canonical });
    }
  }
  if (!Object.keys(qs).length) return null;
  return { name: 'gate', questions: qs, problem: problemText({ draft, built_so_far: built.length ? built : undefined }) };
}

// Fails when Jev says the draft does not integrate (G2 < theta) or states an unproduced
// link (B1 ≥ theta_bounce). Returns the reasons; empty = pass.
function gateFailures({ rules, answers }) {
  const out = [];
  const g2 = p(answers, 'integration');
  if (g2 !== null && g2 < rules.theta) out.push('not_integrating');
  for (const [name, a] of Object.entries(answers || {})) {
    if (name.startsWith('states_link__') && a && a.noul >= rules.theta_bounce) out.push(`states_link:${name.slice(13)}`);
  }
  return out;
}

// READ-BACK (code, not Jev): Scott — "only repeat the learner's words, nothing else."
// Every quoted span in the draft must appear in something the learner wrote.
// "you said", "you wrote", "you called it", "your answer", "in your own words", "you've put" ... right before a quote.
const LEARNER_ATTRIBUTION = /\b(you|you've|you'd|you're)\s+(\w+\s+){0,2}(said|say|wrote|write|put|typed|called|call|described|describe|mentioned|noted|answered|stated|phrased|used|offered|suggested|framed|claimed)\b|\byour\s+(\w+\s+){0,2}(words?|answer|phrase|phrasing|description|reply|response|point|version|take)\b|\bin your (own )?words\b/i;
const norm = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function readBackCheck(draft, learnerTexts, minChars = 8) {
  const spans = [];
  const text = String(draft || '');
  const re = /"([^"]+)"|“([^”]+)”/g;
  let m;
  while ((m = re.exec(text))) {
    const span = (m[1] || m[2] || '').trim();
    if (norm(span).length < minChars) continue;
    // Only quotes PRESENTED AS THE LEARNER'S WORDS are checked (Taylor 2026-12-04). A quote inside the
    // tutor's own example or scenario ("she says "I don't know"") is not a read-back, and checking it cost a
    // 35 s rewrite in the live test. Presented as theirs = the text just before the quote says so.
    const before = text.slice(Math.max(0, m.index - 70), m.index);
    if (LEARNER_ATTRIBUTION.test(before)) spans.push(span);
  }
  const haystack = learnerTexts.map(norm);
  const unmatched = spans.filter((s) => !haystack.some((h) => h.includes(norm(s))));
  return { spans, unmatched, ok: unmatched.length === 0 };
}

// Scott's fallback B: after max_regen failed drafts, code writes the turn.
function fallbackTurn({ bank, pstate, element }) {
  const said = pstate.built_so_far.map((b) => `"${b.words.trim()}"`);
  const readBack = said.length ? `You've said ${said.join(' and ')}. ` : '';
  return bank.fallback_template.replace('{read_back}', readBack).replace('{element}', element || 'the next piece');
}

// SESSION END belongs to the coach, not the tutor (Taylor 2026-12-07). The session is done only when EVERY
// principle planned for it is closed in the coach's state. A principle never started is not closed, and an
// empty plan is never "done". Pure; `state` is the project_coach_turns state ({ principles: {...} }).
function sessionDone({ units, state } = {}) {
  if (!Array.isArray(units) || !units.length) return false;
  const pr = state && state.principles;
  if (!pr || typeof pr !== 'object') return false;
  return units.every((u) => pr[u] && pr[u].resolution === 'closed');
}

module.exports = {
  sessionDone,
  loadBank, loadRules, paceRules, derivableSteps, principleStatement, initPrincipleState,
  readerRequests, tiedRequest, applyReader, applyTied, closePassed, decide,
  gateRequest, gateFailures, readBackCheck, fallbackTurn, engagedWeight,
};
