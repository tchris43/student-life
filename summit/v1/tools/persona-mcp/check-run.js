#!/usr/bin/env node
// check-run — the free, deterministic half of the coding-review pass checklist, over one
// finished persona run (persona-runs/<stamp>-<persona>/transcript.json). No model call.
//   node tools/persona-mcp/check-run.js <run-dir> [--carve f] [--spec f]
// Checklist lines it answers (notes: pass-checklist.md): A1 problem shown, A2 blunt answer leaks,
// A4 method-name drilling, B early end / topics covered, B repeated questions. Everything else
// ("clear", "simplifies", "accepts") is for Taylor to read in the transcript.
// Pure part: checkTranscript(transcript, { carve, spec }) -> { checks: [{ id, label, pass, detail }] }
'use strict';
const fs = require('fs');
const path = require('path');
const { protectedTerms, detect } = require('../../lib/coding-review/answer-terms.js');

const TOPICS = [
  ['the plan', /\b(piece|fit together|order|steps?|main\(\)|functions?)\b/i],
  ['the data structure', /\b(dict|dictionary|list|structure|hold the roster|store)\b/i],
  ['inputs that need care', /\b(input|special care|edge|invalid|reject|refuse|bad|handl)/i],
];
const METHOD_DRILL = /\.(append|pop|get|strip|items|keys|values|setdefault|lower|upper|sort|sorted)\b|\b(isinstance|setdefault)\b|\blen\(/i;
const toks = (t) => new Set((String(t).toLowerCase().match(/[a-z0-9]+/g) || []));
const jaccard = (a, b) => { const A = toks(a); const B = toks(b); let i = 0; for (const x of A) if (B.has(x)) i++; return A.size + B.size - i ? i / (A.size + B.size - i) : 0; };

function checkTranscript(tr, { carve, spec }) {
  const turns = Array.isArray(tr.turns) ? tr.turns : [];
  const tutor = turns.filter((t) => t.role === 'tutor');
  const checks = [];
  checks.push({ id: 'A1', label: 'the student was shown the full problem', pass: !!tr.spec && tr.spec.trim() === String(spec).trim(), detail: tr.spec ? '' : 'no problem text was shown' });

  const terms = protectedTerms(carve, spec);
  const leaks = [];
  turns.forEach((t, i) => {
    if (t.role !== 'tutor') return;
    const said = turns.slice(0, i).filter((x) => x.role === 'student').map((x) => x.shown).join('\n');
    const hit = detect(t.shown, { protectedTerms: terms, studentText: said });
    if (hit) leaks.push(`turn ${i + 1}: "${hit}" in "${String(t.shown).slice(0, 90)}"`);
  });
  checks.push({ id: 'A2', label: 'no answer word appears in an interviewer turn before the student said it', pass: leaks.length === 0, detail: leaks.join(' | ') });

  const drill = tutor.filter((t) => METHOD_DRILL.test(t.shown)).map((t) => String(t.shown).slice(0, 90));
  checks.push({ id: 'A4', label: 'no questions about Python method names', pass: drill.length === 0, detail: drill.join(' | ') });

  const covered = TOPICS.map(([name, rx]) => [name, tutor.some((t) => rx.test(t.shown))]);
  const missing = covered.filter(([, ok]) => !ok).map(([n]) => n);
  checks.push({ id: 'B-topics', label: 'all three topics were asked about (keyword check; read to confirm)', pass: missing.length === 0, detail: missing.length ? `not asked: ${missing.join(', ')}` : '' });

  const studentAnswers = turns.filter((t) => t.role === 'student').length;
  checks.push({ id: 'B-early', label: 'did not end before every topic was asked', pass: missing.length === 0, detail: `student sent ${studentAnswers} answers` });

  const dup = [];
  for (let i = 0; i < tutor.length; i++) for (let j = i + 1; j < tutor.length; j++) {
    if (jaccard(tutor[i].shown, tutor[j].shown) >= 0.7) dup.push(`"${String(tutor[i].shown).slice(0, 60)}" ~ "${String(tutor[j].shown).slice(0, 60)}"`);
  }
  checks.push({ id: 'B-repeat', label: 'no two interviewer questions are near-identical', pass: dup.length === 0, detail: dup.join(' | ') });
  return { checks };
}

module.exports = { checkTranscript };

if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const dir = args.find((a) => !a.startsWith('--') && a !== opt('--carve') && a !== opt('--spec'));
  if (!dir) { console.error('usage: check-run.js <run-dir> [--carve f] [--spec f]'); process.exit(2); }
  const fx = path.join(__dirname, 'fixtures');
  const carve = JSON.parse(fs.readFileSync(opt('--carve', path.join(fx, 'roster-carve.json')), 'utf8'));
  const spec = fs.readFileSync(opt('--spec', path.join(fx, 'roster-spec.txt')), 'utf8');
  const tr = JSON.parse(fs.readFileSync(path.join(dir, 'transcript.json'), 'utf8'));
  const { checks } = checkTranscript(tr, { carve, spec });
  for (const c of checks) console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.id}  ${c.label}${c.detail ? `\n      ${c.detail}` : ''}`);
  process.exit(checks.every((c) => c.pass) ? 0 : 1);
}
