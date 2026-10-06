#!/usr/bin/env node
// =====================================================================
// test-affected.js — run only the tests a change can break
// =====================================================================
// IN ONE LINE: from the files changed since a base commit, pick every test that
// references them, say WHY each one was picked, and run just those — node tiers with
// the gate's own runner, browser specs with Playwright.
//
// ==== HOW A TEST GETS SELECTED ====
//   1. A changed test file selects itself.
//   2. A changed source file selects every test that require()s/imports it (relative
//      paths resolved), or names it in a string literal ('probe.html', '/probe.html',
//      path.join(..., 'curriculum-designer.js')). `page.goto('/')` counts as index.html.
//   3. The change is followed UP the require graph: if lib/b.js changed and lib/a.js
//      requires it, tests of lib/a.js are selected too. The walk STOPS at server.js /
//      db.js / instrument.js (they load everything; walking through them selects the
//      whole suite). Tests that reach a change only through them are named in a note,
//      not selected. A changed public .js/.css file follows to the pages that load it.
//   4. For lib/ and server.js, the changed hunks (`git diff -U0`) are read for the
//      enclosing function / route and the names declared on changed lines. Tests that
//      name an exported function or the route string ('/api/me/role', also matched
//      against '**/api/probe/*/start' style stubs) are selected. Best effort.
//   5. A change to a SHARED ROOT (server.js boot, db.js, package.json, test helpers,
//      runners, playwright configs) prints "shared root changed: run the full gate".
//      The selected set still runs; it is never presented as full coverage.
//
// ==== THE HONEST FLOOR ====
// It sees only couplings written down as a path, a filename, a route string or an
// exported name. It MISSES coupling through runtime strings it can't see — a filename
// built at runtime, a prompt loaded by key, a DB column, an endpoint a page calls via
// a computed URL. Green here means "the tests that visibly depend on this passed",
// not "nothing broke". The full gate (`npm test`) still runs once before landing.
//
// ==== USAGE ====
//   npm run test:affected                     base = git merge-base HEAD main
//   npm run test:affected -- --list           print the selection + reasons, run nothing
//   npm run test:affected -- --base <ref>     diff against another ref instead
//   npm run test:affected -- --pilot          also run matching tests/pilot/code specs
//                                             (needs the pilot env — see tests/pilot/README.md)
// Changed = committed since base + staged + unstaged + untracked (not ignored).
'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawnSync } = require('child_process');

const V1_ROOT = path.join(__dirname, '..');

// Files everything depends on. A change here can break tests that never name it.
// AUDIT: this list is judgment, not derivation. A new boot-time module that every
// test loads indirectly belongs here; until it is added, a change to it reads as
// narrowly-scoped when it is not.
const SHARED_ROOTS = [
  'server.js', 'instrument.js', 'db.js', 'package.json', 'package-lock.json',
  'playwright.config.js', 'tests/pilot/playwright.config.js', 'tests/test-dirs.js',
  'tests/run-gate.js', 'tests/run-unit.js', 'tests/run-verify.js', 'tests/server-tier.js',
];

// Runtime hubs: modules that load nearly every other module. The require-graph walk
// stops here (see selectTests) — walking through them selects the whole suite.
const HUBS = ['server.js', 'db.js', 'instrument.js'];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Which tier a v1-relative path belongs to, or null if it is not a test file. */
function testKind(file, suiteDirs) {
  for (const dir of suiteDirs) {
    if (file.startsWith(`tests/${dir}/`) && file.endsWith('.test.js') && file.split('/').length === 3) return 'node';
  }
  if (/^tests\/browser\/[^/]+\.spec\.js$/.test(file)) return 'browser';
  if (/^tests\/pilot\/code\/[^/]+\.spec\.js$/.test(file)) return 'pilot';
  return null;
}

function isSharedRoot(file) {
  return SHARED_ROOTS.includes(file) || /^tests\/.*\/helpers\//.test(file);
}

/** Every require()/import specifier in a file's text. */
function moduleSpecifiers(text) {
  const out = [];
  const re = /(?:require\(\s*|import\s*\(\s*|from\s+)['"`]([^'"`]+)['"`]/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1]);
  return out;
}

/** Resolve a relative specifier from `fromFile` to a v1-relative path in `known`, or null. */
function resolveSpecifier(spec, fromFile, known) {
  if (!spec.startsWith('.')) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec));
  for (const cand of [base, `${base}.js`, `${base}.json`, `${base}/index.js`]) {
    if (known.has(cand)) return cand;
  }
  return null;
}

/** Does `text` name this file in a string literal? Returns the match label or null. */
function namesFile(text, file, known) {
  let base = path.posix.basename(file);
  if (!base) return null;
  // An ambiguous basename (lib/probe/modes/gapfinder/index.js vs every other index.js)
  // must be named with its parent dir, or it matches unrelated tests.
  const twins = known ? [...known].filter((k) => path.posix.basename(k) === base).length : 1;
  if (twins > 1) base = path.posix.join(path.posix.basename(path.posix.dirname(file)), base);
  const lit = new RegExp(`['"\`/\\\\]${escapeRe(base)}(?=['"\`?#])`);
  if (lit.test(text)) return `names '${base}'`;
  if (file === 'public/index.html' && /goto\(\s*['"`]\/['"`?#]/.test(text)) return "goto('/')";
  return null;
}

/** A route path → a regex that also matches the spec stub style '**\/api/x/*\/y'. */
function routeRegex(route) {
  const body = route.split('/').map((seg) => (seg.startsWith(':') ? "[^/'\"`\\s]+" : escapeRe(seg))).join('/');
  return new RegExp(`${body}(?![\\w-])`);
}

/**
 * Names a diff hunk touches: the enclosing function/route from each `@@` header, plus
 * names declared and route strings written on the changed lines.
 * @param {string} diffText  `git diff -U0` output for ONE file
 */
function namesFromDiff(diffText) {
  const fns = new Set();
  const routes = new Set();
  const declRe = /(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/g;
  const routeDeclRe = /\b(?:app|router)\.(?:get|post|put|patch|delete|use|all)\(\s*['"`](\/[^'"`]+)['"`]/g;
  const apiLitRe = /['"`](\/api\/[^'"`?\s]+)['"`]/g;
  for (const line of diffText.split('\n')) {
    let text;
    if (line.startsWith('@@')) text = line.replace(/^@@[^@]*@@/, '');
    else if ((line.startsWith('+') || line.startsWith('-')) && !line.startsWith('+++') && !line.startsWith('---')) text = line.slice(1);
    else continue;
    let m;
    declRe.lastIndex = 0;
    while ((m = declRe.exec(text))) fns.add(m[1] || m[2]);
    routeDeclRe.lastIndex = 0;
    while ((m = routeDeclRe.exec(text))) routes.add(m[1]);
    apiLitRe.lastIndex = 0;
    while ((m = apiLitRe.exec(text))) routes.add(m[1]);
  }
  return { fns: [...fns], routes: [...routes].filter((r) => r.length > 2) };
}

/** Names that appear in the file's module.exports (anything after the first `module.exports`). */
function exportedNames(sourceText, names) {
  const at = sourceText.indexOf('module.exports');
  if (at < 0) return [];
  const tail = sourceText.slice(at);
  return names.filter((n) => n.length >= 4 && new RegExp(`\\b${escapeRe(n)}\\b`).test(tail));
}

/**
 * The selection — a pure function so it can be unit-tested without git or a disk.
 *
 * @param {object} input
 * @param {string[]} input.changed      v1-relative posix paths that changed
 * @param {Object<string,string>} input.files  v1-relative path → contents, for every
 *        test file AND every source file the graph should know about
 * @param {string[]} input.suiteDirs    node-runner suite dirs (tests/test-dirs.js)
 * @param {Object<string,string>} [input.diffs]  path → `git diff -U0` text (lib/, server.js)
 * @returns {{ selected: Map<string,{kind:string,reasons:string[]}>, warnings: string[], notes: string[] }}
 */
function selectTests({ changed, files, suiteDirs, diffs = {} }) {
  const known = new Set(Object.keys(files));
  const selected = new Map();
  const warnings = [];
  const notes = [];
  const add = (test, reason) => {
    if (!selected.has(test)) selected.set(test, { kind: testKind(test, suiteDirs), reasons: [] });
    const r = selected.get(test).reasons;
    if (!r.includes(reason)) r.push(reason);
  };

  const tests = [...known].filter((f) => testKind(f, suiteDirs));
  const sources = [...known].filter((f) => !testKind(f, suiteDirs));

  // Reverse edges: who requires X, and which pages load a public asset.
  const requiredBy = new Map();
  const link = (dep, by) => {
    if (!requiredBy.has(dep)) requiredBy.set(dep, new Set());
    requiredBy.get(dep).add(by);
  };
  for (const src of sources) {
    if (!src.endsWith('.js') && !src.endsWith('.html')) continue;
    for (const spec of moduleSpecifiers(files[src])) {
      const dep = resolveSpecifier(spec, src, known);
      if (dep && dep !== src) link(dep, src);
    }
    if (src.startsWith('public/') && src.endsWith('.html')) {
      for (const asset of sources) {
        if (!asset.startsWith('public/') || !/\.(js|css)$/.test(asset)) continue;
        const re = new RegExp(`(?:src|href)=["'][^"']*${escapeRe(path.posix.basename(asset))}["'?#]`);
        if (re.test(files[src])) link(asset, src);
      }
    }
  }

  for (const file of changed) {
    if (isSharedRoot(file)) warnings.push(`shared root changed: ${file} — run the full gate`);

    if (testKind(file, suiteDirs)) {
      if (known.has(file)) add(file, 'test file changed');
      else notes.push(`${file} was deleted — nothing to run`);
      continue;
    }

    // Walk up the require graph; `chain` explains how we got here. The walk STOPS at a
    // shared root: db.js and server.js load nearly every module, so walking through
    // them selects the whole suite and the tool says nothing. Tests that reach the
    // change only through a hub are named in a note instead, and the full gate is
    // what covers them.
    // AUDIT: this is the main place the selection under-selects ON PURPOSE. A test
    // that require()s db.js and exercises a lib function db.js calls lazily is missed.
    const reach = new Map([[file, file]]);
    const hubs = new Set();
    const queue = [file];
    while (queue.length) {
      const cur = queue.shift();
      for (const parent of requiredBy.get(cur) || []) {
        if (reach.has(parent) || parent === file) continue;
        if (HUBS.includes(parent)) { hubs.add(parent); continue; }
        reach.set(parent, `${reach.get(cur)} ← ${parent}`);
        queue.push(parent);
      }
    }
    if (hubs.size) {
      notes.push(`${file} is also loaded through ${[...hubs].sort().join(', ')} — tests that reach it only that way are NOT selected (the full gate covers them)`);
    }

    for (const [target, chain] of reach) {
      const via = target === file ? file : chain;
      // Name matching only for the changed file itself and for pages: a module two
      // requires up is reached by its require edge, and matching its bare filename
      // ('index.js', 'server.js') in source-scanning tests is noise, not coupling.
      const nameable = target === file || target.endsWith('.html');
      for (const test of tests) {
        const text = files[test];
        const required = moduleSpecifiers(text).some((s) => resolveSpecifier(s, test, known) === target);
        if (required) { add(test, `requires ${via}`); continue; }
        const named = nameable && namesFile(text, target, known);
        if (named) add(test, `${named} (${via})`);
      }
    }

    // Best-effort name matching from the changed hunks.
    const diff = diffs[file];
    if (diff && (file.startsWith('lib/') || file === 'server.js') && known.has(file)) {
      const { fns, routes } = namesFromDiff(diff);
      const names = exportedNames(files[file], fns);
      for (const test of tests) {
        const text = files[test];
        for (const n of names) {
          if (new RegExp(`\\b${escapeRe(n)}\\b`).test(text)) add(test, `names ${n}() changed in ${file}`);
        }
        for (const r of routes) {
          if (routeRegex(r).test(text)) add(test, `names route ${r} changed in ${file}`);
        }
      }
    }
  }

  return { selected, warnings: [...new Set(warnings)], notes };
}

// ---------------------------------------------------------------------
// CLI — git, disk, and running the selection.
// ---------------------------------------------------------------------

function git(args) {
  const r = spawnSync('git', args, { cwd: V1_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(r.stderr || '').trim()}`);
  return r.stdout;
}

function parseArgs(argv) {
  const opts = { list: false, pilot: false, base: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--list') opts.list = true;
    else if (a === '--pilot') opts.pilot = true;
    else if (a === '--base') opts.base = argv[++i];
    else if (a === '-h' || a === '--help') opts.help = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (opts.base === undefined) throw new Error('--base needs a ref');
  return opts;
}

/** Every file the graph should see: tracked + untracked, under v1, minus noise. */
function loadFiles() {
  const listed = git(['ls-files', '--cached', '--others', '--exclude-standard', '--', '.'])
    .split('\n').map((s) => s.trim()).filter(Boolean);
  const files = {};
  for (const rel of listed) {
    if (!/\.(js|cjs|mjs|json|html|css|md|sql|txt)$/.test(rel)) continue;
    if (/^(node_modules|coverage|qa-reports|test-results|experiments|prompt-versions)\//.test(rel)) continue;
    const abs = path.join(V1_ROOT, rel);
    try {
      const st = fs.statSync(abs);
      if (!st.isFile() || st.size > 2 * 1024 * 1024) continue;
      files[rel] = fs.readFileSync(abs, 'utf8');
    } catch (_) { /* deleted in the working tree */ }
  }
  return files;
}

function changedFiles(base) {
  const prefix = git(['rev-parse', '--show-prefix']).trim(); // e.g. "summit/v1/"
  const committedAndDirty = git(['diff', '--name-only', base, '--', '.']).split('\n');
  const untracked = git(['ls-files', '--others', '--exclude-standard', '--', '.']).split('\n')
    .map((p) => p.trim()).filter(Boolean).map((p) => prefix + p);
  const all = [...committedAndDirty, ...untracked].map((s) => s.trim()).filter(Boolean);
  const inV1 = [...new Set(all)].filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length));
  return { changed: inV1, outside: all.length - inV1.length };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

function printSelection(selected, warnings, notes) {
  const order = { node: 0, browser: 1, pilot: 2 };
  const rows = [...selected.entries()].sort((a, b) => order[a[1].kind] - order[b[1].kind] || a[0].localeCompare(b[0]));
  for (const [test, { kind, reasons }] of rows) {
    console.log(`  [${kind}] ${test}`);
    for (const r of reasons.slice(0, 3)) console.log(`      ← ${r}`);
    if (reasons.length > 3) console.log(`      ← …and ${reasons.length - 3} more`);
  }
  for (const n of notes) console.log(`  note: ${n}`);
  for (const w of warnings) console.log(`  ⚠ ${w}`);
}

async function main() {
  const started = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('Usage: node scripts/test-affected.js [--list] [--base <ref>] [--pilot]');
    return 0;
  }

  let base = opts.base;
  if (!base) {
    try { base = git(['merge-base', 'HEAD', 'main']).trim(); } catch (_) {
      console.log('⚠ no merge-base with main — diffing against HEAD (uncommitted changes only).');
      base = 'HEAD';
    }
  }
  const { changed, outside } = changedFiles(base);
  console.log(`Base ${base.slice(0, 12)} — ${changed.length} changed file(s) under summit/v1` +
    (outside ? ` (${outside} outside it, ignored)` : '') + '.');
  if (changed.length === 0) { console.log('Nothing changed — nothing to run.'); return 0; }

  const { SUITE_DIRS } = require('../tests/test-dirs');
  const files = loadFiles();
  const diffs = {};
  for (const f of changed) {
    if (!(f.startsWith('lib/') || f === 'server.js') || !(f in files)) continue;
    try { diffs[f] = git(['diff', '-U0', base, '--', f]); } catch (_) { /* untracked: no diff */ }
  }

  const { selected, warnings, notes } = selectTests({ changed, files, suiteDirs: SUITE_DIRS, diffs });
  if (Object.keys(diffs).length) notes.push('function/route-name matching for lib/ and server.js is best effort (from git diff -U0 hunks)');

  const byKind = (k) => [...selected].filter(([, v]) => v.kind === k).map(([f]) => f);
  const node = byKind('node');
  const browser = byKind('browser');
  const pilot = byKind('pilot');
  console.log(`Selected ${node.length} node, ${browser.length} browser, ${pilot.length} pilot test file(s):`);
  printSelection(selected, warnings, notes);
  if (pilot.length && !opts.pilot) console.log('  (pilot specs listed but not run — pass --pilot)');

  if (opts.list) {
    console.log(`\nListed in ${((Date.now() - started) / 1000).toFixed(1)}s (--list: nothing run).`);
    return 0;
  }

  let failed = 0;
  // AUDIT: same runner the gate uses (tests/run-unit.js), so the subset gets the gate's
  // SUMMIT_TEST_HARNESS env — a runner without it would write real cost rows.
  if (node.length) {
    console.log('\n=== NODE (unit/verify/contracts) ===');
    const r = spawnSync(process.execPath, ['tests/run-unit.js', ...node],
      { cwd: V1_ROOT, stdio: 'inherit', env: { ...process.env, SUMMIT_TEST_HARNESS: '1' } });
    if (r.status !== 0) failed = 1;
  }
  const playwright = (args, extraEnv) => spawnSync(process.execPath,
    ['node_modules/@playwright/test/cli.js', 'test', '--reporter=line', ...args],
    { cwd: V1_ROOT, stdio: 'inherit', env: { ...process.env, ...extraEnv } });
  if (browser.length) {
    console.log('\n=== BROWSER (playwright) ===');
    // Same port policy as tests/run-gate.js: ask the OS, never a fixed port.
    const port = process.env.PW_PORT || String(await freePort());
    const r = playwright(browser, { PW_PORT: port, PW_WORKERS: process.env.PW_WORKERS || '2' });
    if (r.status !== 0) failed = 1;
  }
  if (pilot.length && opts.pilot) {
    console.log('\n=== PILOT (code project) ===');
    const r = playwright(['-c', 'tests/pilot/playwright.config.js', '--project=code', ...pilot], {});
    if (r.status !== 0) failed = 1;
  }

  console.log(`\n${failed ? 'FAILED' : 'PASSED'} — ${node.length + browser.length + (opts.pilot ? pilot.length : 0)} file(s) in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
  if (warnings.length) console.log('⚠ A shared root changed — this run is NOT full coverage. Run `npm test` before landing.');
  return failed;
}

if (require.main === module) {
  main().then((code) => process.exit(code), (err) => { console.error(err.message); process.exit(2); });
}

module.exports = { selectTests, namesFromDiff, routeRegex, moduleSpecifiers, resolveSpecifier, testKind, SHARED_ROOTS };
