// ==== Challenge tone check — rules the writer's prompt kept slipping on, enforced in code ====
// PUBLIC API
//   lineProblem(recent, action, text) -> string   '' when the line is fine, else what's wrong
//   PRAISE, REPEAT_LOOKBACK
// USED BY: lib/probe/modes/challenge/writer.js; inlined into prototype/interview by build.py
// TO CHANGE: edit here, add a case to tests/unit/challenge-tone.test.js, rebuild the prototype.
// ====
// =====================================================================
// lib/probe/modes/challenge/tone.js — the interviewer's tone rules (CM-15c)
// =====================================================================
//
// IN ONE LINE: read one drafted interviewer line and say what's wrong with it, if
// anything: a grading word mid-interview, more than one question, or a sentence
// repeated from a recent interviewer turn. The writer rewrites ONCE with that reason;
// the second draft stands either way.
//
// SHARED WITH THE PROTOTYPE. prototype/interview/build.py inlines this file byte for
// byte, the way it inlines policy.js, so the artifact and v1 run one copy. No require()
// here: it has to run inside the artifact's page too.
// =====================================================================
'use strict';

// Words that grade the candidate. Allowed in a slip correction and the closing line.
const PRAISE = /\b(good|great|nice|solid|clear|thorough|excellent|well done|i like|covers (it|the ground)|spot on|exactly|correct|you'?re right|that'?s right)\b/i;

// How many recent interviewer turns the repeat check reads (Taylor 2026-10-27: 4, what
// the prototype's code did; its comment saying 2 was stale).
const REPEAT_LOOKBACK = 4;

// recent: the interviewer's earlier lines, oldest first. action: the policy's action.
function lineProblem(recent, action, text) {
  if (action.type === 'close') return '';
  const m = (action.type === 'correct' || action.correctSlip) ? null : text.match(PRAISE);
  if (m) return `It says "${m[0]}", which grades the candidate. Reflect their words instead, without judging them.`;
  if ((text.match(/\?/g) || []).length > 1) return 'It asks more than one question. Keep only the most useful one.';
  // Repeats: the same sentence, or the same first five words, in a recent interviewer turn.
  const prev = (recent || []).slice(-REPEAT_LOOKBACK).map((t) => String(t).toLowerCase());
  const lead = (s) => s.toLowerCase().replace(/[^a-z' ]/g, '').split(/\s+/).slice(0, 5).join(' ');
  const sents = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length > 12);
  const rep = sents.find((s) => prev.some((p) => p.includes(s.toLowerCase())
    || p.split(/(?<=[.!?])\s+/).some((q) => lead(q).split(' ').length >= 5 && lead(q) === lead(s))));
  return rep ? `It repeats "${rep}" (or how it starts) from an earlier turn. Say it differently or drop it.` : '';
}

module.exports = { lineProblem, PRAISE, REPEAT_LOOKBACK };
