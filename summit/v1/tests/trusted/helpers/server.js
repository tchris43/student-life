// Shared harness for server-level trusted tests: the REAL Express app on a random
// port, mock AI, test auth (X-Test-User-Id), and a database whose functions are
// replaced per test. Every db call is recorded by name, so a test can say "nothing
// was written" without knowing every write function in advance.
//
// AUDIT: the fakes stand in for SQL. Where the real guarantee lives in SQL (an
// owner WHERE clause, a unique index), a fake that mirrors it proves only that the
// route trusts it — each test says so where that is the case.
'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
process.env.SENTRY_ENABLED = '0';

const db = require('../../../db.js');
const { app } = require('../../../server.js');

const ORIGINAL = { ...db };

/** Start the app. Returns { baseUrl, close }. */
function start() {
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve({
      baseUrl: `http://localhost:${server.address().port}`,
      close: () => new Promise((r) => server.close(r)),
    }));
  });
}

/**
 * Replace db functions for one test. Every db function (faked or not) is wrapped so
 * its calls land in the returned `calls` list as { name, args }. Unfaked functions
 * keep their real body, which with Supabase blank means "no database".
 */
function fakeDb(fakes) {
  const calls = [];
  for (const [name, fn] of Object.entries(ORIGINAL)) {
    if (typeof fn !== 'function') continue;
    const impl = fakes[name] || fn;
    db[name] = (...args) => { calls.push({ name, args }); return impl(...args); };
  }
  db.isEnabled = () => true;   // routes refuse with 503 otherwise
  return calls;
}

function restoreDb() { Object.assign(db, ORIGINAL); }

/** Names of db calls that write (create/insert/update/record/seed/consume/charge/grant…). */
const WRITE = /^(create|insert|update|upsert|record|seed|consume|decrement|charge|grant|set|save|mark|add|claim|atomic|log|append|delete)/i;
function writes(calls) { return calls.map((c) => c.name).filter((n) => WRITE.test(n)); }

module.exports = { db, start, fakeDb, restoreDb, writes };
