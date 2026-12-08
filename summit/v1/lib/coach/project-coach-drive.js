// ==== Project coach DRIVE — turn the coach's chosen move into one block for the tutor (Taylor 2026-12-04) ====
// IN ONE LINE: before Agent 3 writes its next turn, Jev reads the learner's reply, code picks the
// move (lib/coach/project-coach.js decide), and this file words it as a short block appended to
// the tutor's system prompt for THAT turn only.
//
// ⚠ The wording below is the first draft of tutor-facing text. It states the move and the element
// and nothing about pedagogy beyond Scott's bank. Scott should edit it (it is the only place).
//
// FAIL-SOFT: any failure, or no answer within DRIVE_TIMEOUT_MS, returns null and the tutor writes
// its turn exactly as it did before this existed. OFF switch: PROJECT_COACH_DRIVE=0.
'use strict';

const watch = require('./project-coach-watch.js');
const coach = require('./project-coach.js');
const { buildProjectSessionContext } = require('../project-session-context.js');

const DRIVE_TIMEOUT_MS = 25000;

function enabled(env = process.env) {
  const v = String(env.PROJECT_COACH_DRIVE == null ? '1' : env.PROJECT_COACH_DRIVE).trim().toLowerCase();
  return !['0', 'false', 'no', 'off'].includes(v);
}

// Check-and-reject switch (Taylor 2026-12-08). PROJECT_COACH_GATE=0 sends the tutor's reply as written: no Jev
// check, no rewrite, no template. The coach still reads, steers and ends sessions. Default on.
function gateEnabled(env = process.env) {
  const v = String(env.PROJECT_COACH_GATE == null ? '1' : env.PROJECT_COACH_GATE).trim().toLowerCase();
  return !['0', 'false', 'no', 'off'].includes(v);
}

// The block. `move` is decide()'s move: { kind, element, canonical?, counts, ... }.
function moveBlock(move) {
  if (!move || !move.kind) return null;
  const el = move.element ? `"${move.element}"` : null;
  const lines = ['', '## COACH MOVE FOR THIS TURN (from the Jev coach — follow it)'];
  lines.push('Open by reading back, in the learner\'s own words, what they just said.');
  switch (move.kind) {
    case 'challenge':
      lines.push(`The learner has worked with ${el} but has not yet stated how it connects. Challenge them on ${el}; do not state the connection for them.`);
      if (move.canonical) lines.push(`For your eyes only, never say it: the connection they should reach is: ${move.canonical}`);
      break;
    case 'add':
      lines.push(`Bring ${el} to the learner and ask them to connect it to what they have built so far.`);
      break;
    case 'add_next':
      lines.push(`${el} is the next element. Introduce it and ask the learner to connect it to the links they have already built.`);
      break;
    case 'combine':
      lines.push('The learner has produced every link. Ask them to tie the points together into the principle — how they fit or why one follows from another — rather than listing them side by side.');
      break;
    case 'close_principle':
      lines.push('The learner has tied this principle together. Close this principle and move on.');
      break;
    case 'bridge_forward':
      lines.push('This principle is closed. Bridge forward to the next one.');
      break;
    default:
      return null;
  }
  lines.push('Do not pose a closing or final problem this turn, and do not wrap the session up. The coach decides when the session ends.');
  return lines.join('\n');
}

// Every principle for this session is closed. The tutor poses the closing problem; it does not end anything.
function closeBlock() {
  return [
    '',
    '## COACH MOVE FOR THIS TURN (from the Jev coach — follow it)',
    'Open by reading back, in the learner\'s own words, what they just said.',
    'Every principle planned for this session is now closed. Pose the closing application problem now, in your own words, for the learner to answer on their own. Write it out as visible text. You cannot end the session; the coach does that.',
  ].join('\n');
}

// On a coach-driven turn the tutor has no end_loop tool, but its instructions still say to call it, so it
// sometimes TYPES the word into the reply (staging smoke test 2026-12-07). Remove it, with any `(...)` or
// backticks around it, so the learner never sees it. Pure.
function stripTypedEndSignal(text) {
  if (typeof text !== 'string' || !/end_loop/i.test(text)) return text;
  return text
    .replace(/`{0,3}\s*end_loop\b(\s*\([^)\n]*\))?\s*`{0,3}/gi, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Same removal for a STREAMED reply: the word can arrive split across chunks ("end_" then "loop"), so hold back
// any tail that could still become it. push(text) -> text safe to show; flush() -> whatever is left, cleaned.
function makeEndSignalFilter() {
  let buf = '';
  const MATCH = /`{0,3}[ \t]*end_loop\b(?!\s*\([^)\n]*$)(\s*\([^)\n]*\))?[ \t]*`{0,3}/gi;
  const MATCH_END = /`{0,3}[ \t]*end_loop\b(\s*\([^)\n]*\)?)?[ \t]*`{0,3}/gi;
  const HOLD = /(`{0,3}[ \t]*(e|en|end|end_|end_l|end_lo|end_loo|end_loop(\s*\([^)\n]*)?)`{0,3})$/i;
  return {
    push(text) {
      buf += String(text || '');
      buf = buf.replace(MATCH, '');
      const m = HOLD.exec(buf);
      if (!m) { const out = buf; buf = ''; return out; }
      const out = buf.slice(0, m.index); buf = buf.slice(m.index); return out;
    },
    flush() { const out = buf.replace(MATCH_END, ''); buf = ''; return out; },
  };
}

// plan — returns { block, plan } or null. input as for observeTurn (reply omitted).
async function planDrive(input, deps) {
  if (!enabled()) return null;
  let timer;
  try {
    const row = await Promise.race([
      watch.observeTurn({ ...input, reply: null }, deps, { skipGate: true }),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('drive timed out')), DRIVE_TIMEOUT_MS); timer.unref && timer.unref(); }),
    ]);
    if (!row || !row.move || row.error || row.skipped) return null;
    // The coach, not the tutor, ends the session: once every principle planned for it is closed the tutor is
    // told to pose the closing problem in words, and the server arms the close itself (server.js).
    let done = false;
    try {
      const { context } = buildProjectSessionContext({ master: input.master, sessionIndex: input.sessionIndex });
      const units = (context && context.curriculum_this_session && context.curriculum_this_session.units) || [];
      done = coach.sessionDone({ units, state: row.state });
    } catch (_e) { done = false; }
    const block = done ? closeBlock() : moveBlock(row.move);
    return block ? { block, plan: row, sessionDone: done } : null;
  } catch (err) {
    console.error(`[project-coach] drive failed session=${input && input.sessionId}:`, err && err.message);
    return null;
  } finally { if (timer) clearTimeout(timer); }
}

module.exports = { planDrive, moveBlock, closeBlock, stripTypedEndSignal, makeEndSignalFilter, enabled, gateEnabled, DRIVE_TIMEOUT_MS };
