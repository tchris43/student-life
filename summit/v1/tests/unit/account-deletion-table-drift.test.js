// C3 — no table created by a migration is invisible to deleteAccount.
//
// PLAIN LANGUAGE. db.js decides what to erase from a name-keyed list typed out
// by hand on 2026-08-28. A table added by a later migration is not on that list,
// so a deletion request runs, reports success, and leaves that table's rows
// behind. Nobody finds out — the operator was told the account was erased, and
// the published privacy policy (§9.1) now says something false. This test makes
// a new table force a decision at migration time instead of being forgotten.
//
// WHAT "COVERED" MEANS HERE — four ways, all read live, none hardcoded:
//   1. named in one of db.js's exported lists (delete / session-orphan /
//      email-keyed / deliberately-retained), or
//   2. queried by name inside deleteAccount itself — bypass_codes is unlinked
//      there rather than listed, and token_usage is de-identified there, or
//   3. reachable by ON DELETE CASCADE from a table that is itself covered,
//      transitively, or
//   4. nothing — which is the failure.
//
// AUTH.USERS CASCADES DO NOT COUNT, AND THAT IS THE WHOLE TRAP. Twelve tables
// carry `REFERENCES auth.users(id) ON DELETE CASCADE`, which reads like
// protection. deleteAccount DE-IDENTIFIES the auth row instead of deleting it
// (migration 096), so not one of those cascades ever fires. A coverage check
// that rooted its closure at auth.users would pass while the rows survived —
// the exact way `subscriptions` hid in no list at all until 2026-09-04. The
// closure below roots ONLY at tables deleted explicitly by user id.
//
// HONEST FLOOR: this diffs against the MIGRATIONS, so it sees a table only if a
// migration file creates it. `sessions` and `token_usage` predate the migration
// series and are invisible to the scan (both are covered anyway). It also reads
// FK edges as text — a constraint added by hand in the Supabase SQL editor and
// never written into a migration is not here, and cannot be.
//
// COUNTER-EXAMPLE (run 2026-09-09): a scratch migration containing
//   CREATE TABLE public.learner_notes (id uuid PRIMARY KEY, user_id uuid, body text);
// — user content, no cascade, in no list — turns this red naming learner_notes.
//
// Origin: risk_register row C3.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../../db.js');

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'migrations');

// ---------------------------------------------------------------------------
// Read the migrations: what gets created, and what cascades off what.
// ---------------------------------------------------------------------------
function scanMigrations() {
  const created = new Map();       // table -> migration file that creates it
  const cascadeEdges = [];         // [child, parentSchema, parent]

  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const lines = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8').split(/\r?\n/);
    let current = null;            // the table the statement in flight belongs to
    for (const raw of lines) {
      const line = raw.replace(/--.*$/, '');   // a commented-out FK is not an FK

      let m = /^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?([a-z0-9_]+)"?/i.exec(line);
      if (m) {
        current = m[1];
        if (!created.has(current)) created.set(current, file);
        continue;
      }
      m = /^\s*ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?"?([a-z0-9_]+)"?/i.exec(line);
      if (m) { current = m[1]; continue; }

      // Only CASCADE counts. ON DELETE SET NULL leaves the row alive — that is
      // how empty_turn_diagnostics outlives its session — so it is not coverage.
      m = /REFERENCES\s+(?:(public|auth)\.)?"?([a-z0-9_]+)"?\s*\([^)]*\)\s*ON\s+DELETE\s+CASCADE/i.exec(line);
      if (m && current) cascadeEdges.push([current, m[1] || 'public', m[2]]);
    }
  }
  return { created, cascadeEdges };
}

const { created, cascadeEdges } = scanMigrations();

// ---------------------------------------------------------------------------
// Read db.js: what is classified, and what deleteAccount touches by name.
// ---------------------------------------------------------------------------
const DELETE_ROOTS = new Set(db.ACCOUNT_USER_SCOPED_DELETES.map(([table]) => table));

const CLASSIFIED = new Map();      // table -> how it is covered, for the failure message
for (const t of DELETE_ROOTS) CLASSIFIED.set(t, 'deleted by user id');
for (const t of db.ACCOUNT_SESSION_ORPHAN_TABLES) CLASSIFIED.set(t, 'session-orphan purge');
for (const t of db.ACCOUNT_EMAIL_KEYED_TABLES) CLASSIFIED.set(t, 'email-keyed purge');
for (const t of Object.keys(db.ACCOUNT_RETAINED_TABLES)) CLASSIFIED.set(t, 'deliberately retained');

// Tables deleteAccount queries directly without going through a list.
const deleteAccountSrc = db.deleteAccount.toString();
for (const m of deleteAccountSrc.matchAll(/\.from\(\s*['"]([a-z0-9_]+)['"]\s*\)/g)) {
  if (!CLASSIFIED.has(m[1])) CLASSIFIED.set(m[1], 'handled inline in deleteAccount');
}

// Transitive cascade closure — rooted at the explicit deletes ONLY, never auth.
function cascadeClosure() {
  const reached = new Map();
  let grew = true;
  while (grew) {
    grew = false;
    for (const [child, schema, parent] of cascadeEdges) {
      if (schema !== 'public') continue;              // auth.users cascades never fire
      const parentCovered = DELETE_ROOTS.has(parent) || reached.has(parent);
      if (parentCovered && !reached.has(child) && !CLASSIFIED.has(child)) {
        reached.set(child, 'cascades from ' + parent);
        grew = true;
      }
    }
  }
  return reached;
}

const CASCADED = cascadeClosure();

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------
test('C3: the migration scan actually found the schema', () => {
  assert.ok(
    created.size >= 30,
    `expected the migration scan to find the tables, found ${created.size}. ` +
    'A parser that finds nothing would pass every check below vacuously.'
  );
  assert.ok(
    cascadeEdges.some(([, schema]) => schema === 'public'),
    'no public-schema CASCADE edges parsed — the FK reader is broken, and every ' +
    'cascade-covered table would report as unclassified.'
  );
});

test('C3: deleteAccount roots the closure at explicit deletes, not auth.users', () => {
  // Guards the trap in the header: if someone "simplifies" the delete list on the
  // theory that auth.users cascades cover it, this says no.
  assert.ok(DELETE_ROOTS.has('sessions'), 'sessions must be deleted explicitly by user id');
  assert.ok(DELETE_ROOTS.has('projects'), 'projects must be deleted explicitly by user id');
  assert.ok(
    !CLASSIFIED.has('auth.users'),
    'auth.users is de-identified, never deleted — it must not be a coverage root'
  );
});

test('C3: every table a migration creates is classified for account deletion', () => {
  const unclassified = [];
  for (const [table, file] of created) {
    if (CLASSIFIED.has(table) || CASCADED.has(table)) continue;
    unclassified.push('  ' + table + '  (created by ' + file + ')');
  }
  assert.deepEqual(
    unclassified,
    [],
    'table(s) created by a migration that deleteAccount neither removes, nor reaches by ' +
    'CASCADE, nor deliberately retains. A deletion request would report success and leave ' +
    'these rows behind.\n' + unclassified.join('\n') +
    '\n\nFIX: decide, then record the decision — add it to ACCOUNT_USER_SCOPED_DELETES ' +
    '(it holds user content), or to ACCOUNT_RETAINED_TABLES WITH A REASON (it does not). ' +
    'Do not silence this by editing the test.'
  );
});

test('C3: every retained table gives a reason', () => {
  const reasonless = Object.entries(db.ACCOUNT_RETAINED_TABLES)
    .filter(([, reason]) => !reason || String(reason).trim().length < 10)
    .map(([table]) => table);
  assert.deepEqual(
    reasonless,
    [],
    'ACCOUNT_RETAINED_TABLES entries with no stated reason. "Retained" without a reason ' +
    'is indistinguishable from "forgotten":\n' + reasonless.join(', ')
  );
});
