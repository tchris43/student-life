// A3 — every /api/admin/* route is gated, and gated FIRST.
//
// WHAT THIS PINS. CLAUDE.md's Tier-3 trust-boundary rule says every /api/admin/*
// endpoint must call checkAdminPassword at the HEAD of its handler — before any
// side effect. prompt-draft-auth.test.js pins ONE route's credential scoping.
// Nothing pinned the route TABLE, so the expensive failure was never a broken
// gate: it was a NEW admin route shipped with no gate at all, which no existing
// test would have noticed and which fails silently (it works, for everyone).
//
// WHY IT DISCOVERS THE ROUTES INSTEAD OF LISTING THEM. A hardcoded list of the
// four routes that exist today would pass forever no matter what gets added.
// The routes are read out of server.js, so a fifth one joins the sweep the
// moment it is written, and an ungated one is what turns this red.
//
// TWO CHECKS, BECAUSE THEY CATCH DIFFERENT THINGS.
//   Static  — the gate is the first executable statement (ordering; a gate that
//             runs AFTER a DB write is a gate that ran too late).
//   Runtime — an unauthenticated request actually gets 401 (wiring; proves the
//             statement the static pass read is really reached).
//
// HONEST FLOOR: this reads route declarations of the form
// `app.<verb>('<path>', ... )` in server.js. A route mounted some other way — an
// express.Router, a path built by concatenation, a proxy — is invisible to it.
// The discovery-drift assertion below is the tripwire for exactly that: if a
// line looks like an admin route but the strict parser cannot read it, the test
// fails rather than quietly sweeping a smaller set.
//
// COUNTER-EXAMPLE (run 2026-09-09): adding
//   app.get('/api/admin/leak', (req, res) => { res.json({ ok: true }); });
// to server.js turns this red on both the static and the runtime check.
//
// Origin: risk_register row A3.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ADMIN_PW = 'admin-sweep-secret';
process.env.ADMIN_PASSWORD = ADMIN_PW;

const SERVER_PATH = path.join(__dirname, '..', '..', 'server.js');
const SRC = fs.readFileSync(SERVER_PATH, 'utf8');
const LINES = SRC.split(/\r?\n/);

// The gate every /api/admin/* handler must open with. Written as the literal
// statement rather than "mentions checkAdminPassword" so a call whose result is
// ignored — `checkAdminPassword(req, res);` with no `return` — still fails.
const GATE_STATEMENT = /^if\s*\(!checkAdminPassword\(req,\s*res\)\)\s*return;$/;

const ROUTE_DECL = /^app\.(get|post|put|patch|delete|all)\(\s*'([^']+)'/;

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------
function discoverAdminRoutes() {
  const routes = [];
  LINES.forEach((line, i) => {
    const m = ROUTE_DECL.exec(line);
    if (!m) return;
    if (!m[2].startsWith('/api/admin')) return;
    routes.push({ method: m[1].toUpperCase(), routePath: m[2], line: i + 1 });
  });
  return routes;
}

// Everything that even LOOKS like an admin route declaration, read loosely.
// Used only to prove the strict parser above did not miss one.
function looseAdminRouteLines() {
  return LINES.filter((line) => /^app\.[a-z]+\(/.test(line) && line.includes('/api/admin'))
    // app.use('/api/admin', adminLimiter) is middleware, not a handler.
    .filter((line) => !/^app\.use\(/.test(line));
}

// First executable line of the handler that starts on `line` (1-indexed),
// skipping blank lines and comments.
function firstStatementAfter(lineNumber) {
  for (let i = lineNumber; i < LINES.length; i++) {
    const t = LINES[i].trim();
    if (!t) continue;
    if (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) continue;
    return { text: t, line: i + 1 };
  }
  return null;
}

const ROUTES = discoverAdminRoutes();

// ---------------------------------------------------------------------------
// Static: the parser sees every admin route, and each opens with the gate.
// ---------------------------------------------------------------------------
test('A3: admin route discovery finds at least the known routes', () => {
  assert.ok(
    ROUTES.length >= 4,
    `expected to discover the /api/admin/* routes in server.js, found ${ROUTES.length}. ` +
    'If the route declarations were reformatted, fix the parser — do not lower this number.'
  );
});

test('A3: no admin route escapes the parser (discovery drift)', () => {
  const loose = looseAdminRouteLines();
  assert.equal(
    loose.length,
    ROUTES.length,
    'a line in server.js looks like an /api/admin route but the strict parser could not ' +
    `read it, so it would be swept by nothing. loose=${loose.length} strict=${ROUTES.length}\n` +
    loose.map((l) => '  ' + l.trim()).join('\n')
  );
});

test('A3: every /api/admin/* handler calls checkAdminPassword FIRST', () => {
  const offenders = [];
  for (const r of ROUTES) {
    const first = firstStatementAfter(r.line);
    if (!first || !GATE_STATEMENT.test(first.text)) {
      offenders.push(
        `${r.method} ${r.routePath} (server.js:${r.line}) — first statement is ` +
        `${first ? `server.js:${first.line} \`${first.text}\`` : '(none found)'}`
      );
    }
  }
  assert.deepEqual(
    offenders,
    [],
    'admin route(s) whose FIRST executable statement is not ' +
    '`if (!checkAdminPassword(req, res)) return;`. A gate that runs after a side ' +
    'effect is a gate that ran too late:\n' + offenders.join('\n')
  );
});

// ---------------------------------------------------------------------------
// Runtime: an unauthenticated request to each discovered route gets 401.
// ---------------------------------------------------------------------------
const { app } = require('../../server.js');

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(() => new Promise((resolve) => server.close(resolve)));

test('A3: every discovered admin route rejects an unauthenticated request', async () => {
  const offenders = [];
  for (const r of ROUTES) {
    // A path parameter would make the URL unfetchable as written; the gate runs
    // before routing params matter, so substitute a placeholder.
    const url = baseUrl + r.routePath.replace(/:[a-zA-Z0-9_]+/g, 'x');
    const res = await fetch(url, {
      method: r.method === 'ALL' ? 'GET' : r.method,
      headers: { 'content-type': 'application/json' },
      body: ['POST', 'PUT', 'PATCH'].includes(r.method) ? '{}' : undefined,
    });
    // 401 = wrong/absent password. Nothing else is acceptable: a 200 is an open
    // endpoint, and a 500 means the handler did work before deciding to refuse.
    if (res.status !== 401) offenders.push(`${r.method} ${r.routePath} → ${res.status}`);
  }
  assert.deepEqual(
    offenders,
    [],
    'admin route(s) that did not return 401 to a request carrying no admin password:\n' +
    offenders.join('\n')
  );
});
