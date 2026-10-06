// scripts/test-affected.js — the selection rules, as a pure function.
//
// Each test names its COUNTER-EXAMPLE: the edit to selectTests() that would make it
// fail. A selector that over-selects costs seconds; one that under-selects is the
// 2026-10-06 incident (15 browser specs nobody knew depended on a sign-in change), so
// most of these pin that a real consumer IS picked, and the negatives pin that the
// match is not a plain substring.

const test = require('node:test');
const assert = require('node:assert/strict');
const { selectTests, namesFromDiff } = require('../../scripts/test-affected.js');

const SUITES = ['unit', 'verify', 'contracts'];
const pick = (changed, files, diffs) => selectTests({ changed, files, suiteDirs: SUITES, diffs });
const names = (r) => [...r.selected.keys()].sort();

test('a changed test file selects itself', () => {
  // Counter-example: drop the `test file changed` branch and this selects nothing.
  const r = pick(['tests/unit/a.test.js'], { 'tests/unit/a.test.js': 'x' });
  assert.deepEqual(names(r), ['tests/unit/a.test.js']);
  assert.equal(r.selected.get('tests/unit/a.test.js').kind, 'node');
});

test('a page change selects specs that load it by name, with or without the leading slash', () => {
  const files = {
    'public/probe.html': '<html></html>',
    'tests/browser/a.spec.js': "await page.goto('/probe.html?materialId=m1');",
    'tests/verify/b.test.js': "fs.readFileSync(path.join(ROOT, 'public', 'probe.html'), 'utf8')",
    'tests/browser/c.spec.js': "await page.goto('/old-probe.html');",
    'tests/browser/d.spec.js': '// probe.html renders the report (comment only)',
  };
  const r = pick(['public/probe.html'], files);
  // Counter-example: a plain `text.includes('probe.html')` also selects c and d.
  assert.deepEqual(names(r), ['tests/browser/a.spec.js', 'tests/verify/b.test.js']);
  assert.match(r.selected.get('tests/browser/a.spec.js').reasons[0], /names 'probe\.html'/);
});

test("index.html is selected by goto('/')", () => {
  // Counter-example: remove the goto('/') special case — the root page has no name in the URL.
  const r = pick(['public/index.html'], {
    'public/index.html': '',
    'tests/browser/home.spec.js': "await page.goto('/');",
  });
  assert.deepEqual(names(r), ['tests/browser/home.spec.js']);
});

test('require() is resolved relative to the test, extension optional', () => {
  const files = {
    'lib/foo.js': 'module.exports = {};',
    'lib/foo-bar.js': 'module.exports = {};',
    'tests/unit/foo.test.js': "const foo = require('../../lib/foo');",
    'tests/unit/foobar.test.js': "const fb = require('../../lib/foo-bar.js');",
  };
  const r = pick(['lib/foo.js'], files);
  // Counter-example: matching on the specifier text instead of the resolved path either
  // misses '../../lib/foo' (no .js) or also selects foo-bar.
  assert.deepEqual(names(r), ['tests/unit/foo.test.js']);
  assert.equal(r.selected.get('tests/unit/foo.test.js').reasons[0], 'requires lib/foo.js');
});

test('a change follows the require graph up to the modules that load it', () => {
  const files = {
    'lib/c.js': 'module.exports = {};',
    'lib/b.js': "const c = require('./c');",
    'lib/a.js': "const b = require('./b');",
    'tests/unit/a.test.js': "require('../../lib/a.js');",
  };
  const r = pick(['lib/c.js'], files);
  // Counter-example: walk only ONE hop (never queue the parents) and a.test.js, two
  // requires away, is missed.
  assert.deepEqual(names(r), ['tests/unit/a.test.js']);
  assert.equal(r.selected.get('tests/unit/a.test.js').reasons[0], 'requires lib/c.js ← lib/b.js ← lib/a.js');
});

test('the walk stops at server.js/db.js and says so, instead of selecting the whole suite', () => {
  const files = {
    'lib/x.js': 'module.exports = {};',
    'server.js': "require('./lib/x.js');",
    'tests/unit/boots-server.test.js': "require('../../server.js');",
  };
  const r = pick(['lib/x.js'], files);
  // Counter-example: let the walk pass through server.js and boots-server.test.js is
  // selected — on the real repo that is ~100 files for any lib change.
  assert.deepEqual(names(r), []);
  assert.match(r.notes.join('\n'), /loaded through server\.js .* NOT selected/);
});

test('an ambiguous filename must be named with its folder', () => {
  const files = {
    'lib/probe/modes/gapfinder/index.js': '',
    'lib/probe/modes/index.js': '',
    'tests/contracts/wiring.test.js': "read('lib/probe/modes/gapfinder/index.js')",
    'tests/unit/other.test.js': "const entry = 'index.js';",
  };
  const r = pick(['lib/probe/modes/gapfinder/index.js'], files);
  // Counter-example: match the bare basename and other.test.js is selected for every
  // index.js in the repo.
  assert.deepEqual(names(r), ['tests/contracts/wiring.test.js']);
});

test('a public script follows to the pages that load it', () => {
  const files = {
    'public/probe-join.js': '',
    'public/probe.html': '<script src="/probe-join.js?v=3"></script>',
    'public/other.html': '<script src="/other.js"></script>',
    'tests/browser/p.spec.js': "page.goto('/probe.html')",
    'tests/browser/o.spec.js': "page.goto('/other.html')",
  };
  const r = pick(['public/probe-join.js'], files);
  // Counter-example: skip the <script src> edge and p.spec.js is missed.
  assert.deepEqual(names(r), ['tests/browser/p.spec.js']);
});

test('hunk names: an EXPORTED function the hunk touches selects tests that name it', () => {
  const files = {
    'lib/scoring.js': 'function computeScore() {}\nfunction helperInner() {}\nmodule.exports = { computeScore };',
    'tests/unit/uses.test.js': "const { computeScore } = load('scoring');",
    'tests/unit/inner.test.js': 'helperInner()',
  };
  const diff = '@@ -1,2 +1,2 @@ function computeScore() {\n-  return 1;\n+  return 2;\n+function helperInner() {}';
  const r = pick(['lib/scoring.js'], files, { 'lib/scoring.js': diff });
  // Counter-example: drop the module.exports filter and inner.test.js is selected too;
  // drop hunk-name matching entirely and uses.test.js is missed (it never require()s it).
  assert.deepEqual(names(r), ['tests/unit/uses.test.js']);
});

test('hunk routes: a server.js route change selects specs that stub that route', () => {
  const files = {
    'server.js': '',
    'tests/browser/role.spec.js': "await page.route('**/api/me/role', (r) => r.fulfill({}));",
    'tests/browser/roles.spec.js': "await page.route('**/api/me/roles', (r) => r.fulfill({}));",
    'tests/browser/start.spec.js': "await page.route('**/api/probe/*/start', (r) => r.fulfill({}));",
  };
  const diff = [
    "@@ -10,0 +11,2 @@ app.get('/api/me/role', async (req, res) => {",
    '+  res.json({});',
    "@@ -40 +42 @@ app.post('/api/probe/:id/start', async (req, res) => {",
    '-  x();',
  ].join('\n');
  const r = pick(['server.js'], files, { 'server.js': diff });
  // Counter-example: substring match on '/api/me/role' also selects roles.spec.js; a
  // literal ':id' match misses start.spec.js's '*' stub.
  assert.deepEqual(names(r), ['tests/browser/role.spec.js', 'tests/browser/start.spec.js']);
});

test('shared roots warn; an ordinary lib change does not', () => {
  const files = { 'db.js': '', 'lib/x.js': '', 'tests/browser/helpers/probe-start.js': '' };
  // Counter-example: an empty SHARED_ROOTS list, or a helpers rule that only checks one suite dir.
  assert.equal(pick(['db.js'], files).warnings.length, 1);
  assert.match(pick(['tests/browser/helpers/probe-start.js'], files).warnings[0], /shared root changed/);
  assert.deepEqual(pick(['lib/x.js'], files).warnings, []);
});

test('pilot specs are classified as pilot, not browser', () => {
  // Counter-example: a browser glob of tests/**/*.spec.js runs pilot specs (which need
  // staging creds) on every invocation.
  const r = pick(['tests/pilot/code/pilot-flows.spec.js'], { 'tests/pilot/code/pilot-flows.spec.js': '' });
  assert.equal(r.selected.get('tests/pilot/code/pilot-flows.spec.js').kind, 'pilot');
});

test('namesFromDiff reads the @@ header context and declarations on changed lines', () => {
  const { fns, routes } = namesFromDiff(
    "@@ -1 +1 @@ async function startProbe(req) {\n+const buildRow = (x) => x;\n+fetch('/api/probe/v2/begin')");
  assert.deepEqual(fns.sort(), ['buildRow', 'startProbe']);
  assert.deepEqual(routes, ['/api/probe/v2/begin']);
});
