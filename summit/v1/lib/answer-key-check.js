// answer-key-check — run a probe material's code and compare it to the answer key.
//
// WHY (Taylor 2026-11-13): two carves of the CS 111 material shipped 12 answer keys
// whose stated output the code does not produce. The scorer grades against the key, so
// a student who gets it right is marked as having a gap. Answer keys are facts: run the
// code, never ask a model.
//
// WHAT IT CAN CHECK, honestly:
//   - a seed whose `code` runs as written, with the question either asking what the
//     program prints or naming a `print(...)` to evaluate after it;
//   - an extension whose condition names a new `print(...)` over the seed's code.
// Anything else is reported UNCHECKED with the reason, never as OK. In particular an
// extension that describes its change in words ("the step is changed to -3") has no
// code to run; turning those words into code needs a model, which is a separate
// decision (automatic checking after every decompose is a later conversation).
//
// PURE except runPython, which spawns CPython. No network, no model, no DB.

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// The course's Tree and Link, as CS 111 writes them. Prepended only when the code uses
// the class and does not define it. AUDIT: if a course defines these differently
// (e.g. is_leaf as a function, or a different Link __repr__), outputs that print a
// Tree or Link object will differ; outputs of labels/numbers/booleans won't.
const COURSE_CLASSES = {
  Tree: `class Tree:
    def __init__(self, label, branches=[]):
        self.label = label
        self.branches = list(branches)
    def is_leaf(self):
        return not self.branches
    def __repr__(self):
        if self.branches:
            return 'Tree({0}, {1})'.format(repr(self.label), repr(self.branches))
        return 'Tree({0})'.format(repr(self.label))
`,
  Link: `class Link:
    empty = ()
    def __init__(self, first, rest=empty):
        assert rest is Link.empty or isinstance(rest, Link)
        self.first = first
        self.rest = rest
    def __repr__(self):
        if self.rest is not Link.empty:
            rest_repr = ', ' + repr(self.rest)
        else:
            rest_repr = ''
        return 'Link(' + repr(self.first) + rest_repr + ')'
    def __str__(self):
        string = '<'
        while self.rest is not Link.empty:
            string += str(self.first) + ' '
            self = self.rest
        return string + str(self.first) + '>'
`,
};

function prelude(code) {
  let out = '';
  for (const [name, src] of Object.entries(COURSE_CLASSES)) {
    const used = new RegExp(`\\b${name}\\b`).test(code);
    const defined = new RegExp(`^\\s*class\\s+${name}\\b`, 'm').test(code);
    if (used && !defined) out += src + '\n';
  }
  return out;
}

// Every top-level `print(...)` call in a piece of prose, with balanced parentheses.
function findPrintCalls(text) {
  const calls = [];
  const re = /\bprint\(/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    let depth = 0;
    for (let i = m.index + 5; i < text.length; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') { depth--; if (depth === 0) { calls.push(text.slice(m.index, i + 1)); re.lastIndex = i + 1; break; } }
    }
  }
  return calls;
}

// Typed input, in order: the backtick spans after "types" in the question.
// "the user types `red`, then `quit`, then `blue`" → ['red','quit','blue'].
function findTypedInputs(text) {
  const i = String(text || '').search(/\btypes?\b/i);
  if (i < 0) return [];
  const tail = text.slice(i).split(/[.?!](\s|$)/)[0];
  return [...tail.matchAll(/`([^`]*)`/g)].map((x) => x[1]);
}

const ASKS_WHAT_PRINTS = /\b(what (is|gets|does it) (printed|print|display)|state (exactly )?what is printed|what prints|what is displayed|what does (this|it|the program|the code) (print|display))\b/i;
// Words that say the condition CHANGES the code — those need a rewrite we can't do here.
const DESCRIBES_A_CHANGE = /\b(change[sd]?|replace[sd]?|swap|instead|rewritten|becomes|is written|moved|reorder|wrapped|removed|added)\b/i;

// What the key claims the code prints: a leading `backtick span`, else a short
// one-line answer. Prose answers are not claims about output.
function claimedOutput(answer) {
  const a = String(answer == null ? '' : answer).trim();
  const lead = a.match(/^`([^`]+)`/);
  if (lead) return lead[1];
  if (a && a.length <= 80 && !a.includes('\n') && !/[.;:]\s+[A-Za-z]/.test(a)) return a.replace(/\.$/, '');
  return null;
}

// CS 111's Link prints `<5 1 6>` through __str__ and shows `Link(5, Link(1, Link(6)))`
// through __repr__ (Taylor 2026-11-13). Both name the same list, so compare in one form.
function linkReprToStr(s) {
  let t = String(s); let prev;
  do {
    prev = t;
    t = t.replace(/Link\(([^(),<>]+?),\s*<([^<>]*)>\)/g, (_, a, b) => `<${a.trim()} ${b.trim()}>`)
      .replace(/Link\(([^(),<>]+?)\)/g, (_, a) => `<${a.trim()}>`);
  } while (t !== prev);
  return t;
}
const norm = (s) => linkReprToStr(String(s)).replace(/\s+/g, ' ').trim();

// A key that argues with itself: "40 3 4 … four? No: … Final answer: 40 4 3".
// Taylor's list (2026-11-13): "wait", "no:", "strictly", plus the same family.
const SELF_CORRECTS = /\bwait\b|(^|[\s—–-])no[:,]\s|\bstrictly\b|\bfinal (answer|display|value)\b|\brecompute\b|\bactually,|\bcorrection\b/i;
function selfCorrects(answer) { return SELF_CORRECTS.test(String(answer || '')); }

// Functions a question calls that no seed in the material defines (case 11: a problem
// asked about ways(s, n) in a material that only defines count_to). Bare calls only.
const PY_BUILTINS = new Set('print len max min sum sorted list range str int float bool isinstance repr abs any all map filter zip enumerate dict set tuple type input open iter next reversed round divmod pow hash id ord chr format getattr hasattr super object Exception ValueError TypeError IndexError KeyError'.split(' '));
function definedNames(payload) {
  const names = new Set();
  for (const u of (payload && payload.decomposition) || []) {
    const code = String((u && u.seed && u.seed.code) || '');
    for (const m of code.matchAll(/^\s*(?:def|class)\s+([A-Za-z_]\w*)/gm)) names.add(m[1]);
    for (const m of code.matchAll(/^\s*([A-Za-z_]\w*)\s*=/gm)) names.add(m[1]);
  }
  return names;
}
function unknownCalls(text, defined) {
  const out = new Set();
  for (const m of String(text || '').matchAll(/(^|[^.\w])([A-Za-z_]\w*)\(/g)) {
    const n = m[2];
    if (!PY_BUILTINS.has(n) && !defined.has(n) && !['Tree', 'Link'].includes(n)) out.add(n);
  }
  return [...out];
}

// Decide what to run for one item. → { program, stdin } | { unchecked: reason }
function toProgram({ code, question, isExtension }) {
  if (!code || !String(code).trim()) return { unchecked: 'no code on this seed' };
  const prints = findPrintCalls(question);
  const inputs = findTypedInputs(question);
  if (isExtension && DESCRIBES_A_CHANGE.test(question) && !prints.length) {
    return { unchecked: 'the extension describes a change to the code in words; nothing to run' };
  }
  if (isExtension && !prints.length) return { unchecked: 'the extension names no print(...) to run' };
  if (!prints.length && !ASKS_WHAT_PRINTS.test(question) && !/\bprint\(/.test(code)) {
    return { unchecked: 'the question does not ask what the code prints' };
  }
  if (/\binput\(/.test(code) && !inputs.length) return { unchecked: 'the code reads input but the question names none' };
  const body = prints.length ? `${code}\n${prints.join('\n')}\n` : `${code}\n`;
  return { program: prelude(body) + body, stdin: inputs.join('\n') + (inputs.length ? '\n' : '') };
}

function runPython(program, stdin, { python = process.env.PYTHON || 'python', timeoutMs = 5000 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'akc-'));
  const file = path.join(dir, 'item.py');
  fs.writeFileSync(file, program);
  try {
    const r = spawnSync(python, ['-I', file], { input: stdin || '', encoding: 'utf8', timeout: timeoutMs });
    if (r.error) throw r.error;
    return { stdout: r.stdout || '', stderr: r.stderr || '', status: r.status };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The last line of a traceback: "KeyError: 'Moon'".
const errorLine = (stderr) => (String(stderr).trim().split('\n').pop() || '').trim();

// Every seed and extension in a carve payload (the new `decomposition[]` shape).
function listItems(payload) {
  const units = (payload && Array.isArray(payload.decomposition)) ? payload.decomposition : [];
  const items = [];
  units.forEach((u, i) => {
    const s = u && u.seed;
    if (!s) return;
    items.push({ where: `decomposition[${i}].seed`, unit: u.unit_id, code: s.code, question: s.problem, answer: s.answer, isExtension: false });
    (Array.isArray(s.extensions) ? s.extensions : []).forEach((e, j) => {
      items.push({ where: `decomposition[${i}].seed.extensions[${j}]`, unit: u.unit_id, code: s.code, question: e && e.condition, answer: e && e.answer, isExtension: true });
    });
  });
  return items;
}

// opts.programs — the hand-written PROGRAMS FILE, keyed by `where`:
//   { "decomposition[0].seed.extensions[0]": { "program": "...", "stdin": "", "claims": "1 141414" } }
// For an item whose change is described in words, someone (a person or a Claude
// session) writes the program the words describe and copies what the key says it
// prints into `claims`. The checker runs it; CPython decides, never the writer.
// AUDIT: `claims` is copied from the key by hand — if the copy is wrong the check is
// wrong. The report prints the key's opening words beside it so a bad copy is visible.
//
// → [{ where, unit, verdict: 'ok'|'mismatch'|'unchecked', claimed, actual, reason, source }]
function checkPayload(payload, opts = {}) {
  const run = opts.run || runPython;
  const programs = opts.programs || {};
  const defined = definedNames(payload);
  return listItems(payload).map((item) => {
    const row = checkItem(item);
    // Text checks run on every item, checked or not: they need no code.
    const flags = [];
    if (selfCorrects(item.answer)) flags.push('the key corrects itself (wait / no: / strictly / final answer)');
    if (row.verdict === 'mismatch' && row.actual && norm(item.answer).includes(row.actual)) flags.push('the key states more than one candidate output');
    // Names the question defines for itself ("def deepest(t): …") and their parameters count too.
    const local = new Set(defined);
    for (const m of String(item.question || '').matchAll(/\bdef\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g)) {
      local.add(m[1]);
      for (const p of m[2].split(',')) { const n = p.split('=')[0].trim(); if (n) local.add(n); }
    }
    const unknown = unknownCalls(item.question, local);
    if (unknown.length) flags.push(`the question calls ${unknown.join(', ')}, which no seed in this material defines`);
    return flags.length ? { ...row, flags } : row;
  });

  function checkItem(item) {
    const base = { where: item.where, unit: item.unit, key: String(item.answer == null ? '' : item.answer).slice(0, 80) };
    const given = programs[item.where];
    let plan; let claimed; let source = 'auto';
    if (given && given.program) {
      source = 'programs file';
      plan = { program: prelude(given.program) + given.program, stdin: given.stdin || '' };
      claimed = given.claims != null ? String(given.claims) : claimedOutput(item.answer);
    } else {
      plan = toProgram(item);
      if (plan.unchecked) return { ...base, verdict: 'unchecked', reason: plan.unchecked, source };
      claimed = claimedOutput(item.answer);
    }
    base.source = source;
    const r = run(plan.program, plan.stdin);
    const err = r.status !== 0 ? errorLine(r.stderr) : '';
    // In auto mode these mean OUR program is incomplete, not that the key is wrong:
    // the code uses names from an earlier seed, or carries fill-in blanks.
    if (source === 'auto' && /^(NameError|SyntaxError|IndentationError)\b/.test(err)) {
      return { ...base, verdict: 'unchecked', reason: `the code does not run on its own (${err.split(':')[0]}) — needs a programs-file entry` };
    }
    if (claimed == null) {
      // A prose answer can still be checked when the code fails: the key must name the error.
      if (err) {
        const errName = err.split(':')[0];
        return String(item.answer).includes(errName)
          ? { ...base, verdict: 'ok', actual: err }
          : { ...base, verdict: 'mismatch', claimed: String(item.answer).slice(0, 120), actual: err, reason: 'the code raises an error the answer does not name' };
      }
      return { ...base, verdict: 'unchecked', reason: 'the answer is prose, not a stated output', actual: norm(r.stdout) };
    }
    const actual = err ? norm(r.stdout + ' ' + err) : norm(r.stdout);
    if (norm(claimed) === actual) return { ...base, verdict: 'ok', claimed, actual };
    if (err && norm(claimed).includes(err.split(':')[0])) return { ...base, verdict: 'ok', claimed, actual };
    return { ...base, verdict: 'mismatch', claimed, actual };
  }
}

module.exports = { checkPayload, prelude, selfCorrects, unknownCalls, definedNames, linkReprToStr, listItems, toProgram, claimedOutput, findPrintCalls, findTypedInputs, runPython, COURSE_CLASSES };
