// ==== Python sandbox — run generated Python on the server, safely ====
// PUBLIC API
//   runPython({ code, calls: [{ fn, args }] }, { timeoutMs }) -> Promise<{ ok, results, error, timedOut, output }>
//       results: one per call, { ok: true, value, repr } or { ok: false, error }
//       args: an array (positional) or a plain object (keyword arguments)
//   verifyProblem(problem, { timeoutMs }) -> Promise<{ ok, checked, outs, why }>
//   DEFAULT_TIMEOUT_MS, VERIFY_TIMEOUT_MS, PY_SHIM, pyLit, stripImports
// USED BY: (CM-11c, problem generation; nothing yet)
// TO CHANGE: edit here or python-sandbox-worker.js, add a case to tests/unit/python-sandbox.test.js.
// ====
// =====================================================================
// lib/python-sandbox.js — the sandbox's outside (CM-11b, ruling #164)
// =====================================================================
//
// IN ONE LINE: every run gets a fresh worker thread running Skulpt (Python written in
// JavaScript); if the worker has not answered by the wall-clock limit it is terminated
// and the run is reported as failed. Nothing here ever throws past the API or hangs.
//
// WHY SKULPT IN A WORKER (ruling #164, 2026-10-27): no real filesystem, sockets or
// subprocesses exist inside Skulpt by construction, the prototype already verifies
// problems with the same interpreter (so results match), and a worker can be killed
// mid-loop. The cost: Skulpt is slower than CPython and covers less of the stdlib.
//
// verifyProblem is a faithful port of the prototype's verifyProblem
// (prototype/interview/template.html:296): the reference and the brute force run on the
// problem's 8-12 edge-case tests plus 30 inputs from gen_small with a seeded Rnd, and any
// disagreement rejects the problem with the first mismatch as the reason.
// =====================================================================
'use strict';

const path = require('path');
const { Worker } = require('worker_threads');

const DEFAULT_TIMEOUT_MS = 5000;
const VERIFY_TIMEOUT_MS = 25000; // the prototype's limit for one verification
const WORKER_FILE = path.join(__dirname, 'python-sandbox-worker.js');

// AUDIT: a heap cap, not a precise memory limit. A program that allocates past it kills
// the worker with ERR_WORKER_OUT_OF_MEMORY, which runOnce reports as a failure. Skulpt
// itself needs ~40MB, so lowering this much further breaks every run.
const RESOURCE_LIMITS = { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 };

// The prototype's Python shims, copied from prototype/interview/shim.py: Skulpt has no
// heapq or functools.lru_cache, and gen_small draws from a seeded Rnd so the 30 random
// inputs are the same on every run.
// AUDIT: this is a COPY. prototype/interview/ is not in git, so the two can drift
// silently; if the prototype's shim changes, a problem it verified may fail here (or
// the reverse). Update both together.
const PY_SHIM = `
def _hdown(h, i):
    n = len(h)
    while True:
        l = 2 * i + 1
        r = l + 1
        m = i
        if l < n and h[l] < h[m]:
            m = l
        if r < n and h[r] < h[m]:
            m = r
        if m == i:
            return
        h[i], h[m] = h[m], h[i]
        i = m
def heappush(h, x):
    h.append(x)
    i = len(h) - 1
    while i > 0:
        p = (i - 1) // 2
        if h[i] < h[p]:
            h[i], h[p] = h[p], h[i]
            i = p
        else:
            break
def heappop(h):
    last = h.pop()
    if not h:
        return last
    top = h[0]
    h[0] = last
    _hdown(h, 0)
    return top
def heapify(h):
    for i in range(len(h) // 2 - 1, -1, -1):
        _hdown(h, i)
def heappushpop(h, x):
    if h and h[0] < x:
        x, h[0] = h[0], x
        _hdown(h, 0)
    return x
def heapreplace(h, x):
    top = h[0]
    h[0] = x
    _hdown(h, 0)
    return top
class _NS:
    pass
heapq = _NS()
heapq.heappush = heappush
heapq.heappop = heappop
heapq.heapify = heapify
heapq.heappushpop = heappushpop
heapq.heapreplace = heapreplace
def lru_cache(maxsize=None):
    def deco(f):
        memo = {}
        def g(*a):
            if a not in memo:
                memo[a] = f(*a)
            return memo[a]
        return g
    if callable(maxsize):
        return deco(maxsize)
    return deco
def cache(f):
    return lru_cache(None)(f)
functools = _NS()
functools.lru_cache = lru_cache
functools.cache = cache
class Rnd:
    def __init__(self, seed):
        self.s = seed % 2147483647 or 1
    def random(self):
        self.s = (self.s * 48271) % 2147483647
        return self.s / 2147483647
    def randint(self, a, b):
        return a + int(self.random() * (b - a + 1)) % (b - a + 1)
    def choice(self, seq):
        return seq[self.randint(0, len(seq) - 1)]
    def shuffle(self, seq):
        for i in range(len(seq) - 1, 0, -1):
            j = self.randint(0, i)
            seq[i], seq[j] = seq[j], seq[i]
    def sample(self, seq, k):
        s = list(seq)
        self.shuffle(s)
        return s[:k]
`;

// A JS value as a Python literal (the prototype's pyLit, unchanged).
function pyLit(v) {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True'; if (v === false) return 'False';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'None';
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(pyLit).join(', ') + ']';
  return '{' + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ': ' + pyLit(x)).join(', ') + '}';
}

// Drop the imports the shim stands in for (the prototype's stripImports, unchanged).
const stripImports = (code) => String(code || '').replace(/^\s*(import heapq|from heapq import [^\n]*|import functools|from functools import [^\n]*|import random|from random import [^\n]*|from typing import [^\n]*|import typing)\s*$/gm, '');

// One program, one fresh worker. Resolves { ok, out, error, timedOut, results }; never rejects.
function runOnce(program, timeoutMs) {
  const limit = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
  return new Promise((resolve) => {
    let settled = false;
    let worker;
    let timer = null;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // AUDIT: terminate() is what actually stops a runaway loop; the worker never yields,
      // so nothing inside it can be asked to stop. Do not replace this with a message.
      if (worker) worker.terminate().catch(() => {});
      resolve({ ok: !!r.ok, out: r.out || '', error: r.error || null, timedOut: !!r.timedOut, results: r.results || null });
    };
    try {
      worker = new Worker(WORKER_FILE, { workerData: { program: String(program) }, resourceLimits: RESOURCE_LIMITS, stdout: true, stderr: true });
    } catch (e) {
      finish({ ok: false, error: 'sandbox error: ' + ((e && e.message) || String(e)) });
      return;
    }
    // AUDIT: the clock starts at spawn, so Skulpt's load (~30-100ms) counts against the
    // limit. Fine at the defaults; a limit under ~200ms may time out a correct program.
    timer = setTimeout(() => finish({ ok: false, timedOut: true, error: `timed out after ${limit}ms` }), limit);
    worker.once('message', (m) => finish(m || { ok: false, error: 'sandbox error: empty reply' }));
    worker.once('error', (e) => finish({ ok: false, error: (e && e.code === 'ERR_WORKER_OUT_OF_MEMORY') ? 'out of memory' : 'sandbox error: ' + ((e && e.message) || String(e)) }));
    worker.once('exit', (code) => finish({ ok: false, error: `sandbox exited (${code}) without an answer` }));
  });
}

const IDENT = /^[A-Za-z_]\w*$/;

// Run `code`, then each call in order. A failing call is reported in its own slot and
// the next call still runs; a program that fails to load (syntax error, import of a
// blocked module, timeout) fails every slot with the same error.
async function runPython({ code, calls } = {}, { timeoutMs } = {}) {
  const list = Array.isArray(calls) ? calls : [];
  const lines = [String(code || ''), '_results = []'];
  list.forEach((c) => {
    const fn = c && c.fn;
    if (!IDENT.test(String(fn || ''))) {
      lines.push(`_results.append(['err', ${JSON.stringify('not a function name: ' + String(fn))}])`);
      return;
    }
    const a = c.args;
    const callExpr = Array.isArray(a) ? `${fn}(*${pyLit(a)})` : (a && typeof a === 'object') ? `${fn}(**${pyLit(a)})` : `${fn}()`;
    lines.push('try:', `    _v = ${callExpr}`, "    _results.append(['ok', _v, repr(_v)])",
      'except Exception as _e:', "    _results.append(['err', type(_e).__name__ + ': ' + str(_e)])");
  });
  const r = await runOnce(lines.join('\n'), timeoutMs);
  if (!r.ok) {
    const error = r.error || 'failed';
    return { ok: false, results: list.map(() => ({ ok: false, error })), error, timedOut: r.timedOut, output: r.out };
  }
  const results = list.map((_, i) => (r.results && r.results[i]) || { ok: false, error: 'no result' });
  return { ok: true, results, error: null, timedOut: false, output: r.out };
}

// The prototype's verifyProblem, run here instead of in the browser.
async function verifyProblem(p, { timeoutMs } = {}) {
  const fail = (why) => ({ ok: false, checked: 0, outs: [], why });
  if (!p || typeof p !== 'object') return fail('missing fields');
  const fn = p.function_name, params = (p.params || []).map((x) => x.name);
  if (!fn || !params.length || !p.reference_solution || !p.brute_force || !p.gen_small) return fail('missing fields');
  // AUDIT: function_name is spliced into the program; reject anything that is not a
  // plain identifier so a bad name fails here rather than as a confusing SyntaxError.
  if (!IDENT.test(String(fn))) return fail('function_name is not a Python identifier');
  const call = (who, lit) => `${who}(**${lit})`;
  const cases = (p.tests || []).map((t) => pyLit((t && t.input) || {}));
  const prog = [PY_SHIM, stripImports(p.reference_solution), stripImports(p.brute_force), stripImports(p.gen_small),
    'def _dc(x):', '    if isinstance(x, list):', '        return [_dc(v) for v in x]', '    if isinstance(x, dict):', '        return {k: _dc(v) for k, v in x.items()}', '    if isinstance(x, tuple):', '        return tuple(_dc(v) for v in x)', '    return x',
    '_bad = []', '_n = 0',
    ...cases.map((c, i) => `_a = ${call(fn, c)}\n_b = ${call('brute', c)}\n_n += 1\nif _a != _b:\n    _bad.append(("test ${i + 1}", ${JSON.stringify(c)}, str(_a), str(_b)))`),
    '_r = Rnd(12345)', 'for _i in range(30):', '    _in = gen(_r)', `    _a = ${fn}(**_dc(_in))`, '    _b = brute(**_dc(_in))', '    _n += 1', '    if _a != _b:', "        _bad.append(('random', str(_in), str(_a), str(_b)))",
    "print('CHECKED', _n)", 'for _x in _bad[:3]:', "    print('MISMATCH', _x)",
    ...cases.map((c, i) => `print('OUT${i}', repr(${call(fn, c)}))`),
  ].join('\n');
  const r = await runOnce(prog, timeoutMs || VERIFY_TIMEOUT_MS);
  if (!r.ok) {
    if (r.timedOut) return fail(r.error);
    return fail((r.out + '\n' + (r.error || '')).trim().split('\n').slice(-2).join(' '));
  }
  // AUDIT: the verdict is read back from printed text, as in the prototype. Generated
  // code that prints a line starting MISMATCH or CHECKED would confuse it; the prompt
  // says "No printing", and a stray MISMATCH only ever rejects, never passes.
  if (/MISMATCH/.test(r.out)) return fail((r.out.match(/MISMATCH.*/) || [''])[0]);
  const n = +((r.out.match(/CHECKED (\d+)/) || [])[1] || 0);
  const outs = (p.tests || []).map((t, i) => { const m = r.out.match(new RegExp(`OUT${i} (.*)`)); return m ? m[1] : null; });
  if (!(n > 0)) return { ok: false, checked: n, outs, why: 'nothing was checked' };
  return { ok: true, checked: n, outs, why: null };
}

module.exports = { runPython, verifyProblem, DEFAULT_TIMEOUT_MS, VERIFY_TIMEOUT_MS, PY_SHIM, pyLit, stripImports };
