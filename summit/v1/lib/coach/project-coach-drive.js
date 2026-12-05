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

const DRIVE_TIMEOUT_MS = 25000;

function enabled(env = process.env) {
  const v = String(env.PROJECT_COACH_DRIVE == null ? '1' : env.PROJECT_COACH_DRIVE).trim().toLowerCase();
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
  return lines.join('\n');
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
    const block = moveBlock(row.move);
    return block ? { block, plan: row } : null;
  } catch (err) {
    console.error(`[project-coach] drive failed session=${input && input.sessionId}:`, err && err.message);
    return null;
  } finally { if (timer) clearTimeout(timer); }
}

module.exports = { planDrive, moveBlock, enabled, DRIVE_TIMEOUT_MS };
