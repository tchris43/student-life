// ==== Python sandbox worker — runs ONE Python program in Skulpt, then exits ====
// PUBLIC API (a worker_thread entry, not a module)
//   workerData: { program: string }
//   posts ONE message: { ok, out, error, results }   (results only when the program set _results)
// USED BY: lib/python-sandbox.js, which spawns a fresh one per run and kills it at the limit.
// TO CHANGE: edit here, add a case to tests/unit/python-sandbox.test.js.
// ====
// =====================================================================
// lib/python-sandbox-worker.js — the inside of the sandbox (CM-11b, ruling #164)
// =====================================================================
//
// IN ONE LINE: load Skulpt (a Python interpreter written in JavaScript) into an empty
// vm context, run the program there, and post back only strings and plain data.
//
// THREE WALLS, innermost first:
//   1. Skulpt is an interpreter, not CPython. Python can only reach what Skulpt's own
//      builtins and modules expose. We delete the ones that touch the outside
//      (jseval runs raw JavaScript; open/file/execfile read files; input waits on stdin)
//      and the import hook serves only an allowlist of pure modules, so `import os`,
//      `socket` and `subprocess` are ImportErrors.
//   2. Skulpt itself runs inside vm.createContext({}): that context has no `process`,
//      `require`, `fetch` or timers. Even JavaScript that got loose inside it finds
//      nothing to call. Nothing from this file is handed IN to the context; the program
//      text goes in as a JSON string literal and the result comes OUT as a JSON string.
//   3. This whole thread is killed by the parent at the wall-clock limit, with a heap cap
//      (resourceLimits in python-sandbox.js). That is what stops `while True: pass`.
// =====================================================================
'use strict';

const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const vm = require('vm');

// Modules generated code may import. The prompt allows bisect, collections and math;
// the rest are what those pull in internally, plus a few pure helpers.
// AUDIT: anything added here becomes reachable by generated code. Before adding a
// module, read its Skulpt source (node_modules/skulpt/src/lib/<name>.js) for any call
// that leaves the interpreter (Sk.builtin.jseval, XMLHttpRequest, document, Sk.read).
// sys is here because Skulpt's print() imports it for sys.stdout. Its file objects (stdin,
// stdout) go through the same read hook, which serves only bundled module source.
const ALLOWED_MODULES = ['bisect', 'collections', 'keyword', 'itertools', 'operator', 'math', 'string', 'copy', 're', 'functools', 'sys'];

// Builtins removed before any Python runs.
const REMOVED_BUILTINS = ['jseval', 'open', 'file', 'execfile', 'input', 'raw_input', 'help', 'reload'];

function post(msg) { parentPort.postMessage(msg); }

try {
  const skulptJs = fs.readFileSync(require.resolve('skulpt/dist/skulpt.min.js'), 'utf8');
  const stdlibJs = fs.readFileSync(require.resolve('skulpt/dist/skulpt-stdlib.js'), 'utf8');
  const ctx = vm.createContext({});
  // Skulpt's bundle writes to a global `Sk` and looks for `global`; give it the
  // context's own global, never Node's.
  vm.runInContext('globalThis.global = globalThis; globalThis.Sk = {};', ctx);
  vm.runInContext(skulptJs, ctx, { filename: 'skulpt.min.js' });
  vm.runInContext(stdlibJs, ctx, { filename: 'skulpt-stdlib.js' });

  // AUDIT: the runner below is source text evaluated INSIDE the context. Only JSON
  // literals are spliced into it. Interpolating anything else (a function, an object)
  // would hand a Node-side object to the context, and its .constructor.constructor is
  // Node's Function, which reaches `process`. Keep it strings in, string out.
  const runner = `
(function () {
  var allowed = ${JSON.stringify(ALLOWED_MODULES)};
  ${JSON.stringify(REMOVED_BUILTINS)}.forEach(function (n) { delete Sk.builtins[n]; });
  Sk.builtin.jseval = undefined;
  var out = '';
  Sk.configure({
    output: function (x) { out += x; },
    __future__: Sk.python3,
    // AUDIT: execLimit/yieldLimit are left off on purpose: the wall clock in the parent is
    // the one limit (ruling #164). With no yieldLimit the program runs synchronously, so
    // nothing here needs setTimeout, which this context does not have.
    read: function (path) {
      var m = /^src\\/(?:builtin|lib)\\/([A-Za-z_]\\w*)(?:\\.py|\\.js|\\/__init__\\.(?:py|js))$/.exec(path);
      if (!m || allowed.indexOf(m[1]) < 0 || Sk.builtinFiles.files[path] === undefined) {
        throw new Sk.builtin.ImportError('No module named ' + String(path).replace(/^.*\\//, '').replace(/(\\/__init__)?\\.(py|js)$/, ''));
      }
      return Sk.builtinFiles.files[path];
    },
  });
  var mod;
  try {
    mod = Sk.importMainWithBody('<main>', false, ${JSON.stringify(String(workerData.program))}, false);
  } catch (e) {
    return JSON.stringify({ ok: false, out: out, error: e && e.toString ? e.toString() : String(e) });
  }
  var results = null;
  var r = mod && mod.$d && mod.$d._results;
  if (r && r.v) {
    results = r.v.map(function (item) {
      var kind = Sk.ffi.remapToJs(item.v[0]);
      if (kind !== 'ok') return { ok: false, error: Sk.ffi.remapToJs(item.v[1]) };
      var value = null;
      try { value = Sk.ffi.remapToJs(item.v[1]); } catch (e) { value = null; }
      return { ok: true, value: value === undefined ? null : value, repr: Sk.ffi.remapToJs(item.v[2]) };
    });
  }
  return JSON.stringify({ ok: true, out: out, results: results });
})()`;
  const json = vm.runInContext(runner, ctx, { filename: 'sandbox-runner.js' });
  post(JSON.parse(json));
} catch (e) {
  // Skulpt failed to load, or the runner itself broke. Not the program's fault.
  post({ ok: false, out: '', error: 'sandbox error: ' + ((e && e.message) || String(e)) });
}
