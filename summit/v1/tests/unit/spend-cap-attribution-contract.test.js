// @covers M5 (seeded from risk_register.md — claim not yet confirmed by a human)
// CONTRACT TEST — how the subscription spend cap ATTRIBUTES a cost row (2026-09-08).
//
// WHAT THIS PINS. `subscription_period_spend(user, since)` is the one query the
// $10/period soft cap reads. Migration 099 defined it with an INNER JOIN from
// token_usage to sessions, which silently DROPPED every row with no session_id —
// and the decompose runs at project-creation time, outside any session. Measured in
// production the day the subscription shipped: one carve cost $0.445, carves retry,
// so a single project setup that retried once burned 11% of a subscriber's entire
// monthly cap while the cap reported them comfortably under it.
//
// Migration 100 fixed it: LEFT JOIN, and a row counts when EITHER its session
// belongs to the user OR it names the user directly. Re-measured 2026-09-08 over all
// session-less spend since Sept 5 — $0.5188 attributed, $0.0201 not.
//
// WHY THIS FILE EXISTS AT ALL. The fix is a single word (`LEFT`) plus one `OR`, and
// NOTHING asserted either of them. A later migration tidying the query back to a
// plain JOIN would re-open the exact hole, silently, and the only symptom would be a
// cap that reads low — which looks like a well-behaved subscriber.
//
// WHY IT READS MIGRATION TEXT RATHER THAN CALLING THE FUNCTION. The function lives
// in Postgres, and the unit harness never touches a real database by design. So the
// assertion is on the SQL the repo would deploy: the LATEST migration that defines
// this function, found by scanning rather than hardcoded, so a future migration 1xx
// that redefines it is what gets checked. That is the closest an offline test can get
// to the invariant, and it is checked here rather than nowhere.
//
// HONEST FLOOR: this proves the repo's newest DEFINITION is right. It does NOT prove
// the deployed database matches it — a hand-run statement in the SQL editor could
// still diverge. Verified by hand via pg_get_viewdef/pg_get_functiondef 2026-09-08.
// The JS half of the cap (who is allowed to start a session, cap boundaries, fail-open
// on an unreadable spend) is already covered by subscription-access.test.js; this file
// deliberately does not duplicate it.
//
// Origin: Taylor 2026-09-08 — oracles_v1.md property P-6, risk-register row M5.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'migrations');

// Find the highest-numbered migration that (re)defines a given object. Scanning
// rather than naming migration 100 is the point: the test must follow the
// definition forward, or it silently stops guarding the moment someone supersedes it.
function latestMigrationDefining(pattern) {
  const hits = fs.readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .filter((f) => pattern.test(fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf-8')))
    .sort();
  assert.ok(hits.length > 0, `no migration defines ${pattern}`);
  const file = hits[hits.length - 1];
  return { file, sql: fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8') };
}

const DEFINES_SPEND_FN =
  /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.subscription_period_spend/i;

// Pull just the function body, so a comment mentioning "LEFT JOIN" cannot satisfy an
// assertion the actual SQL fails. Migration 100's header discusses the join at
// length — without this, every test below would pass on prose alone.
function spendFunctionBody() {
  const { file, sql } = latestMigrationDefining(DEFINES_SPEND_FN);
  const start = sql.search(DEFINES_SPEND_FN);
  const body = sql.slice(start);
  const stripped = body
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  return { file, body: stripped };
}

// CONTRACT 1 — the join is a LEFT JOIN. This single word is the bug and the fix.
// Counter-example: change `LEFT JOIN public.sessions` to `JOIN public.sessions` in
// the newest migration — red here, and the cap goes back to undercounting.
test('the spend query LEFT JOINs sessions, so session-less rows survive', () => {
  const { file, body } = spendFunctionBody();
  assert.match(body, /LEFT\s+JOIN\s+public\.sessions/i,
    `${file}: an INNER JOIN drops every row with no session_id — that is the migration-099 bug`);
  assert.doesNotMatch(body, /\n\s*(INNER\s+)?JOIN\s+public\.sessions/i,
    `${file}: a plain or INNER JOIN onto sessions must not appear`);
});

// CONTRACT 2 — both attribution paths count, and they are OR'd.
// The decompose endpoints carry a user_id and no session; the teaching endpoints
// carry a session and no user_id. Dropping either side loses real money.
// Counter-example: delete `OR t.user_id = p_user_id` — red.
test('a row counts when its session belongs to the user OR it names the user', () => {
  const { file, body } = spendFunctionBody();
  assert.match(body, /s\.user_id\s*=\s*p_user_id/i, `${file}: the session path must count`);
  assert.match(body, /t\.user_id\s*=\s*p_user_id/i, `${file}: the direct path must count`);
  assert.match(body, /s\.user_id\s*=\s*p_user_id\s+OR\s+t\.user_id\s*=\s*p_user_id/i,
    `${file}: the two paths must be OR'd in one WHERE, not unioned`);
});

// CONTRACT 3 — NEGATIVE, and the subtle one. A UNION of two selects would look
// equivalent and would DOUBLE-COUNT every row that satisfies both conditions — a
// session-bearing call that also names its user. The OR is evaluated per row.
// Counter-example: rewrite as `SELECT ... WHERE s.user_id = p UNION ALL SELECT ...
// WHERE t.user_id = p` — red here, and every dual-attributed row bills twice.
test('attribution is one pass, never a UNION of two selects', () => {
  const { file, body } = spendFunctionBody();
  assert.doesNotMatch(body, /UNION/i,
    `${file}: a UNION double-counts rows carrying both a session and a user_id`);
});

// CONTRACT 4 — synthetic traffic never bills a real person.
// Counter-example: drop the is_test clause and every eval/harness row lands on
// whichever user happens to match, pushing a real subscriber toward their cap.
test('test rows are excluded from a real subscriber spend', () => {
  const { file, body } = spendFunctionBody();
  assert.match(body, /is_test/i, `${file}: synthetic rows must not count against a paying user`);
});

// CONTRACT 5 — the period is bounded. A missing time filter would sum the user's
// ENTIRE history against a per-period cap, so a long-tenured subscriber would be
// permanently blocked the moment their lifetime spend crossed $10.
// Counter-example: delete the `created_at >= p_since` clause — red.
test('spend is bounded to the billing period, not lifetime', () => {
  const { file, body } = spendFunctionBody();
  assert.match(body, /created_at\s*>=\s*p_since/i,
    `${file}: without this the cap becomes a lifetime limit`);
});

// CONTRACT 6 — the column the cap sums actually exists to be summed.
// token_usage.user_id is what migration 100 added; the function reads it, so a
// migration that dropped the column would leave the function referencing nothing.
// Counter-example: remove the ADD COLUMN from migration 100 — red.
test('token_usage.user_id is added by a migration, not assumed', () => {
  const { sql } = latestMigrationDefining(/ALTER\s+TABLE\s+public\.token_usage[\s\S]*?user_id/i);
  assert.match(sql, /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+user_id/i,
    'the direct-attribution column must be created by a migration in this repo');
});
