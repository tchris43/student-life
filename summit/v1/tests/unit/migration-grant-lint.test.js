// X5 — every table a migration creates is GRANTed, or opts out on purpose.
//
// PLAIN LANGUAGE. Supabase's Data API stopped handing new tables automatic
// privileges. A table created without an explicit GRANT looks completely fine —
// the migration applies, the table exists, psql can read it — and then the first
// real supabase-js call against it fails with `42501: permission denied`. The
// failure lands in production, on a user, at the moment the feature is first
// exercised, because nothing before that point touches the table through the
// Data API. This lint moves that discovery to the deploy gate.
//
// TWO WAYS TO SATISFY IT, and the second one matters as much as the first:
//   1. a `GRANT ... ON <table>` in the same migration file, or
//   2. an explicit opt-out marker within 12 lines of the CREATE TABLE.
//
// WHY AN OPT-OUT EXISTS AT ALL. Some tables must NOT be reachable by the Data
// API roles. bypass_allowlist (migration 041) is a paywall control surface: RLS
// on, no policies, no grants, service-role only — granting it would be the bug.
// The lint's job is to make the absence of a GRANT a DECISION someone wrote
// down, not an omission nobody noticed. The two are indistinguishable in the
// SQL itself, which is exactly why this needs a marker.
//
// Canonical marker for new migrations:  -- NO-GRANT: <reason>
// The prose form migration 041 already uses ("deliberately NO grants") is also
// accepted, so this lint reads the existing tree without editing it.
//
// HONEST FLOOR: this proves a GRANT STATEMENT WAS WRITTEN. It does not prove the
// grant is correct — right roles, right verbs — and it cannot prove the
// migration was ever applied to the live database. A table granted to `anon`
// that should have been service-role-only passes this and is still wrong. RLS
// coverage is a separate question this says nothing about.
//
// COUNTER-EXAMPLE (run 2026-09-09): a scratch migration containing
//   CREATE TABLE public.learner_notes (id uuid PRIMARY KEY, body text);
// with no GRANT and no marker turns this red naming learner_notes; adding
// either a GRANT line or `-- NO-GRANT: service-role only` turns it green again.
//
// Origin: risk_register row X5; memory project_supabase_data_api_grant_change.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'migrations');

const CREATE_TABLE = /^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?([a-z0-9_]+)"?/i;
const OPT_OUT = /NO-GRANT|deliberately\s+NO\s+grants?/i;
const OPT_OUT_LOOKAHEAD = 12;   // lines after the CREATE TABLE the marker may sit in

function grantsTable(src, table) {
  // `GRANT SELECT, INSERT ON public.foo TO service_role;` — and the variants with
  // ON TABLE, without the schema, quoted, or wrapped across lines.
  const re = new RegExp(
    String.raw`\bGRANT\b[\s\S]{0,200}?\bON\s+(?:TABLE\s+)?(?:public\.)?"?` + table + String.raw`"?\b`,
    'i'
  );
  return re.test(src);
}

function scan() {
  const findings = [];
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const src = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const lines = src.split(/\r?\n/);
    lines.forEach((line, i) => {
      const m = CREATE_TABLE.exec(line);
      if (!m) return;
      const table = m[1];
      const granted = grantsTable(src, table);
      const optedOut = OPT_OUT.test(lines.slice(i, i + OPT_OUT_LOOKAHEAD).join('\n'));
      findings.push({ file, table, line: i + 1, granted, optedOut });
    });
  }
  return findings;
}

const FINDINGS = scan();

test('X5: the migration scan actually found CREATE TABLE statements', () => {
  assert.ok(
    FINDINGS.length >= 30,
    `expected to find the CREATE TABLE statements under migrations/, found ${FINDINGS.length}. ` +
    'A parser that finds nothing lints nothing.'
  );
});

test('X5: every created table has a GRANT or a written opt-out', () => {
  const offenders = FINDINGS
    .filter((f) => !f.granted && !f.optedOut)
    .map((f) => `  ${f.table}  (${f.file}:${f.line})`);

  assert.deepEqual(
    offenders,
    [],
    'table(s) created with neither a GRANT nor an opt-out marker. supabase-js will get ' +
    '42501 permission denied the first time production touches these, and nothing before ' +
    'that moment will notice:\n' + offenders.join('\n') +
    '\n\nFIX: add the GRANT the table actually needs, or — if it must stay unreachable by ' +
    'the Data API roles, the way bypass_allowlist does — write `-- NO-GRANT: <reason>` ' +
    'beside the CREATE TABLE.'
  );
});

test('X5: the opt-out is used sparingly and stays visible', () => {
  const optedOut = FINDINGS.filter((f) => !f.granted && f.optedOut);
  // Not a cap on what is allowed — a tripwire. If the opt-out marker starts
  // spreading, it has become the way to silence the lint rather than the way to
  // record a locked-down table, and this asks for a look.
  assert.ok(
    optedOut.length <= 3,
    'more tables opt out of GRANTs than expected (' + optedOut.length + '). Confirm each is ' +
    'genuinely a control surface that must stay service-role only:\n' +
    optedOut.map((f) => `  ${f.table}  (${f.file}:${f.line})`).join('\n')
  );
});
