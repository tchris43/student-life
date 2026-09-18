// @covers A4 (seeded from risk_register.md — claim not yet confirmed by a human)
// Contract test for the terms-acceptance WRITE surface (migration 095, 2026-08-28).
//
// This row is the ONLY record that a user agreed to the Terms of Service and Privacy
// Policy. Before it existed the acceptance lived in the browser and nowhere else. It
// has two producers -- public/onboarding/signup.html at the first authed moment, and
// public/onboarding/signin.html flushing a stash left by the email-confirmation path --
// both going through POST /api/me/accept-terms. The invariants they rely on:
//
//   - the write is an UPSERT keyed on (user_id, terms_version, privacy_version) with
//     duplicates IGNORED, so a retry or a second login does not error or double-file;
//   - accepted_at is NEVER sent by the caller -- the column default stamps it
//     server-side, which is the whole reason the timestamp cannot be forged;
//   - a missing version is REFUSED rather than written as null/'undefined', because a
//     row that does not name what was accepted is worse than no row at all;
//   - source defaults to 'signup' when the caller omits it.
//
// COUNTER-EXAMPLE: drop `ignoreDuplicates: true` from the upsert options in db.js and
// the "re-accepting the same pair is a no-op" test fails on its options assertion --
// which is the regression that would turn a returning user's second login into a 23505
// unique-violation, logged as an error on a path that is supposed to be silent.
// Second counter-example: add `accepted_at: new Date().toISOString()` to the row and
// the "accepted_at is never client-supplied" test fails.
//
// Run: node --test tests/unit/terms-acceptance-write-contract.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// Fake Supabase client that captures the row + options handed to .upsert().
function makeFake(captured, result) {
  const chain = {
    from(table) { captured.table = table; return chain; },
    async upsert(row, options) {
      captured.row = row;
      captured.options = options;
      return result || { error: null };
    },
  };
  return chain;
}

test.afterEach(() => { db.__setMockClient(null); });

const OK = { termsVersion: '2026-08-28', privacyVersion: '2026-08-28', source: 'signup' };

test('recordTermsAcceptance: writes the versions to terms_acceptances', async () => {
  const captured = {};
  db.__setMockClient(makeFake(captured));
  await db.recordTermsAcceptance('user-1', OK);
  assert.equal(captured.table, 'terms_acceptances');
  assert.equal(captured.row.user_id, 'user-1');
  assert.equal(captured.row.terms_version, '2026-08-28');
  assert.equal(captured.row.privacy_version, '2026-08-28');
  assert.equal(captured.row.source, 'signup');
});

test('recordTermsAcceptance: accepted_at is NEVER client-supplied (server stamps it)', async () => {
  const captured = {};
  db.__setMockClient(makeFake(captured));
  await db.recordTermsAcceptance('user-1', OK);
  assert.equal('accepted_at' in captured.row, false);
});

test('recordTermsAcceptance: re-accepting the same pair is a no-op, not an error', async () => {
  const captured = {};
  db.__setMockClient(makeFake(captured));
  await db.recordTermsAcceptance('user-1', OK);
  assert.equal(captured.options.onConflict, 'user_id,terms_version,privacy_version');
  assert.equal(captured.options.ignoreDuplicates, true);
});

test('recordTermsAcceptance: source defaults to signup when omitted', async () => {
  const captured = {};
  db.__setMockClient(makeFake(captured));
  await db.recordTermsAcceptance('user-1', { termsVersion: 'v', privacyVersion: 'v' });
  assert.equal(captured.row.source, 'signup');
});

test('recordTermsAcceptance: a missing version is REFUSED, nothing is written', async () => {
  for (const bad of [
    { termsVersion: '', privacyVersion: '2026-08-28' },
    { termsVersion: '2026-08-28', privacyVersion: '' },
    {},
  ]) {
    const captured = {};
    db.__setMockClient(makeFake(captured));
    await assert.rejects(() => db.recordTermsAcceptance('user-1', bad), /required/);
    assert.equal(captured.row, undefined);
  }
});

test('recordTermsAcceptance: a missing userId is REFUSED, nothing is written', async () => {
  const captured = {};
  db.__setMockClient(makeFake(captured));
  await assert.rejects(() => db.recordTermsAcceptance(null, OK), /userId required/);
  assert.equal(captured.row, undefined);
});

test('recordTermsAcceptance: a DB error THROWS so the endpoint can 500 (not silently ok)', async () => {
  const captured = {};
  db.__setMockClient(makeFake(captured, { error: { message: 'boom' } }));
  await assert.rejects(() => db.recordTermsAcceptance('user-1', OK), /recordTermsAcceptance failed/);
});

// =====================================================================
// THE READ SIDE — what the re-acceptance gate measures against
// =====================================================================
// getLatestTermsAcceptance feeds lib/legal-versions.js. It takes the max PER
// DOCUMENT rather than reading the newest row, because the two versions move
// independently and the newest row can be older on one of them.
//
// COUNTER-EXAMPLE: replace the per-document max with "the last row wins" and the
// "maxes each document independently" test fails -- the regression that would let
// a user who re-accepted only the Terms look like they had also re-accepted the
// Privacy Policy, or vice versa.

function makeReadFake(rows, error) {
  const chain = {
    from() { return chain; },
    select() { return chain; },
    async eq() { return { data: rows, error: error || null }; },
  };
  return chain;
}

test('getLatestTermsAcceptance: maxes each document independently', async () => {
  db.__setMockClient(makeReadFake([
    { terms_version: '2026-08-28', privacy_version: '2026-11-01' },
    { terms_version: '2026-09-15', privacy_version: '2026-08-28' },
  ]));
  assert.deepEqual(
    await db.getLatestTermsAcceptance('user-1'),
    { terms: '2026-09-15', privacy: '2026-11-01' },
  );
});

test('getLatestTermsAcceptance: no rows → nulls (reads as "behind")', async () => {
  db.__setMockClient(makeReadFake([]));
  assert.deepEqual(await db.getLatestTermsAcceptance('user-1'), { terms: null, privacy: null });
});

test('getLatestTermsAcceptance: a DB error FAILS CLOSED, it does not throw', async () => {
  // Fail-open would silently let a user who owes an acceptance skip it, which is
  // the one thing the gate exists to prevent. Throwing would 500 the landing
  // endpoint. Nulls are the third option and the right one.
  db.__setMockClient(makeReadFake(null, { message: 'boom' }));
  assert.deepEqual(await db.getLatestTermsAcceptance('user-1'), { terms: null, privacy: null });
});

test('getLatestTermsAcceptance: no userId → nulls, no query attempted', async () => {
  db.__setMockClient(makeReadFake([{ terms_version: 'x', privacy_version: 'x' }]));
  assert.deepEqual(await db.getLatestTermsAcceptance(null), { terms: null, privacy: null });
});
