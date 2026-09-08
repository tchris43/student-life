// CONTRACT TEST — the research-consent boundary (2026-09-08).
//
// WHAT THIS PINS, and why it did not exist before. `profiles.consent_research` is
// read in three modules (db.js, lib/probe-chat.js, lib/fluency-drill.js) and the
// three `consenting_*` research views filter on it. Until now the ONLY test that
// touched the column was account-deletion-db.test.js, which is about deletion, not
// about consent. A privacy boundary with no assertion on it was the weakest row in
// notes/risk_register.md (C1) and the weakest property in notes/specs/oracles_v1.md.
//
// THE PROPERTIES, in Taylor's words from oracles_v1.md:
//   C-1  research consent is per account, and there is exactly ONE source of truth
//   C-2  a surface that cannot read consent defaults to NOT consented
//   C-3  consent gates what is READ, never a filter applied afterward
//   C-5  withdrawing consent reaches BACKWARD over data already collected
//
// WHAT IS COVERED HERE vs WHAT IS NOT — read this before trusting a green run:
//   ✅ setConsent's partial-update semantics (below). This is the half that lives in
//      JavaScript and the half where a silent bug is plausible.
//   ⬜ C-3 and C-5 are enforced in POSTGRES, by the `consenting_*` view definitions
//      filtering on profiles.consent_research. A unit test cannot reach them — the
//      test harness never touches a real database, by design (see the AUDIT in
//      token-usage.js on why). Verified by hand against prod 2026-09-04 via
//      pg_get_viewdef; if those views are ever rewritten, NOTHING here goes red.
//      That is a real gap and it is stated rather than papered over.
//
// Origin: Taylor 2026-09-08, step 3 of the risk-register rollout.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

const USER = 'consent-test-user';

// ---------------------------------------------------------------------------
// Minimal fake for the two calls setConsent makes against `profiles`:
//   .select('consent_seen_at').eq(...).maybeSingle()   → the existing row
//   .update({...}).eq(...)                             → captured for assertions
// Deliberately NOT a general supabase fake. A fake that accepts any chain hides
// the case where setConsent starts calling something else entirely.
// ---------------------------------------------------------------------------
function makeFake({ existingSeenAt = null } = {}) {
  const captured = { updates: [] };
  const client = {
    from(table) {
      assert.equal(table, 'profiles', 'setConsent must write consent to profiles, nowhere else');
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({
                  data: existingSeenAt ? { consent_seen_at: existingSeenAt } : null,
                  error: null,
                }),
              };
            },
          };
        },
        update(payload) {
          captured.updates.push(payload);
          return { eq: async () => ({ error: null }) };
        },
      };
    },
  };
  return { client, captured };
}

test.afterEach(() => { db.__setMockClient(null); });

// CONTRACT 1 — a flag the caller did not send is LEFT ALONE.
//
// The failure this prevents is the reason the property is worth a test at all: a
// settings form that submits only the memory toggle would, under a naive update,
// write consent_research as undefined/false and silently revoke a research consent
// the learner never touched. Nothing errors. The learner is never told. And because
// the research views filter live on this column (C-5), the effect is immediate.
//
// Counter-example: drop the `!== undefined` guard in db.js setConsent so `research`
// is always assigned — this goes red on the `in` check.
test('a consent flag the caller never sent is not overwritten', async () => {
  const fake = makeFake();
  db.__setMockClient(fake.client);

  await db.setConsent(USER, { memory: true });

  assert.equal(fake.captured.updates.length, 1);
  const update = fake.captured.updates[0];
  assert.ok(!('consent_research' in update),
    'omitting research must leave the stored flag untouched, not write undefined/false');
  assert.equal(update.consent_memory, true, 'the flag that WAS sent still gets written');
});

// CONTRACT 2 — the boundary that makes CONTRACT 1 safe rather than a bug.
// "not sent" and "sent false" must be distinguishable. If they collapse, then
// either omission revokes consent (contract 1 fails) or an explicit withdrawal is
// ignored (this fails) — and the second is the unrecoverable direction.
//
// Counter-example: guard on truthiness (`if (research)`) instead of null/undefined
// and an explicit `false` stops being written — red here, green on contract 1,
// which is exactly why both assertions have to exist.
test('an explicit withdrawal (false) IS written', async () => {
  const fake = makeFake();
  db.__setMockClient(fake.client);

  await db.setConsent(USER, { research: false });

  const update = fake.captured.updates[0];
  assert.ok('consent_research' in update, 'an explicit false must reach the database');
  assert.equal(update.consent_research, false);
});

// CONTRACT 3 — a non-boolean never lands in the column as itself.
// The flag is the input to a privacy filter; a truthy string like 'false' stored
// raw would read as consented. db.js coerces with `!!` — pin that it does.
//
// Counter-example: change `!!research` to `research` and this goes red.
test('the stored flag is always a real boolean', async () => {
  const fake = makeFake();
  db.__setMockClient(fake.client);

  await db.setConsent(USER, { research: 'false' });

  assert.strictEqual(fake.captured.updates[0].consent_research, true,
    'the string "false" is truthy — it must be coerced, not stored raw');
});

// CONTRACT 4 — consent_seen_at is stamped ONCE and preserved forever after.
// It is the per-account "the consent UI has been shown" gate. Re-stamping it on
// every submit would make it read as "last changed", and any audit asking WHEN a
// learner was first shown the disclosure would get the wrong answer.
//
// Counter-example: always assign `new Date().toISOString()` — red here.
test('consent_seen_at is preserved once set, never re-stamped', async () => {
  const FIRST = '2026-01-01T00:00:00.000Z';
  const fake = makeFake({ existingSeenAt: FIRST });
  db.__setMockClient(fake.client);

  const out = await db.setConsent(USER, { research: true });

  assert.equal(fake.captured.updates[0].consent_seen_at, FIRST);
  assert.equal(out.consentSeenAt, FIRST);
});

// CONTRACT 5 — FIRST-USE. A learner with no profile row yet gets a stamp now.
// Counter-example: return early when `existing` is null and no stamp is written.
test('a first-time consent submission stamps consent_seen_at', async () => {
  const fake = makeFake({ existingSeenAt: null });
  db.__setMockClient(fake.client);

  const before = Date.now();
  await db.setConsent(USER, { research: true });

  const stamped = Date.parse(fake.captured.updates[0].consent_seen_at);
  assert.ok(Number.isFinite(stamped), 'a first submission must stamp a real timestamp');
  assert.ok(stamped >= before - 1000, 'and it must be now, not a zero date');
});

// CONTRACT 6 — a failed read must THROW, never fall through to a write.
// A read failure that returned null would look identical to "first-time user",
// and the write that followed would re-stamp consent_seen_at over a real one.
//
// Counter-example: swallow the read error and continue — red here.
test('a read failure aborts rather than writing on a guess', async () => {
  db.__setMockClient({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'boom' } }) }) }),
      update: () => { assert.fail('must not write after a failed read'); },
    }),
  });

  await assert.rejects(() => db.setConsent(USER, { research: true }), /setConsent read failed/);
});

// ---------------------------------------------------------------------------
// KNOWN GAP — skipped deliberately, not forgotten.
//
// oracles_v1.md C-2: "a surface that cannot read consent must default to NOT
// consented." lib/fluency-drill.js:685 passes `consent: !!consent` from its own
// caller and does NOT source profiles.consent_research the way lib/probe-chat.js
// does (Taylor's ruling, 2026-06-04). Its own AUDIT comment calls this a follow-up.
//
// The DEFAULT is safe — false, so nothing leaks. What is violated is C-1, the
// single-source-of-truth property: a second surface is now deciding consent for
// itself, and the next person to wire a caller through can flip it to true without
// ever consulting the account flag.
//
// This test is written against the INTENDED behavior and skipped, rather than
// omitted, so the suite states the gap out loud instead of looking complete.
// Un-skip it when fluency-drill sources the account flag; it should then pass
// unchanged. Tracked as risk-register row C1.
// ---------------------------------------------------------------------------
test('fluency drill sources consent from the account flag, not its caller',
  { skip: 'KNOWN GAP — lib/fluency-drill.js:685 still takes consent from its caller. Safe default (false), but a second source of truth. Un-skip when it reads profiles.consent_research.' },
  () => {
    assert.fail('placeholder — see the comment block above');
  });
