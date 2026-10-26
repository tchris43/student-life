// @covers L28
//
// CM-03 (ruling #141, 2026-10-26). A probe session stored no pedagogy, so every turn
// asked the MATERIAL which mode to run. Once a second mode exists, a professor who
// switches a material from Gap-Finder to the challenge interview would flip every
// student who is mid-scan onto the other interviewer and grader — silently.
//
// THE CONTRACT: the pedagogy is stamped on the session row at every door that makes
// a probe session (mint, and the intake conversion — ruling #103 names the doors),
// and the session reads it back from its own row, never from the material. A row
// written before the lock (no pedagogy) reads as gapfinder.
//
// RED-BEFORE-GREEN (2026-10-26): against e751b8d the stamp and the read-back are
// both absent.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// Just the three chains these helpers use: upsert, update().eq()..., select().eq().maybeSingle().
function fakeClient({ storedRow = null } = {}) {
  const writes = { upserts: [], updates: [] };
  const client = {
    from(table) {
      return {
        upsert(row) { writes.upserts.push({ table, row }); return Promise.resolve({ error: null }); },
        update(args) {
          const builder = {
            eq() { return builder; },
            then(resolve) { writes.updates.push({ table, args }); resolve({ error: null }); },
          };
          return builder;
        },
        select() {
          const builder = {
            eq() { return builder; },
            async maybeSingle() { return { data: storedRow, error: null }; },
          };
          return builder;
        },
      };
    },
  };
  return { client, writes };
}

const MINT = { sessionId: 'probe-v2-s1', userId: 'u1', materialId: 'm1', disclosedMode: 'none' };

test('given a session minted as gapfinder, when the material\'s mode changes, then the session still reads gapfinder', async () => {
  const minted = fakeClient();
  db.__setMockClient(minted.client);
  await db.mintProbeV2Session(MINT);
  const row = minted.writes.upserts.find((u) => u.table === 'sessions').row;

  // The material now says challenge; the session reads its OWN row, which was
  // stamped at mint. getSessionMeta never consults the material.
  const read = fakeClient({ storedRow: row });
  db.__setMockClient(read.client);
  const meta = await db.getSessionMeta(MINT.sessionId);
  assert.equal(meta.pedagogy, 'gapfinder');
});

test('given a session stored as challenge, then it reads challenge (the column is read, not assumed)', async () => {
  const { client } = fakeClient({ storedRow: { session_id: 's2', pedagogy: 'challenge' } });
  db.__setMockClient(client);
  const meta = await db.getSessionMeta('s2');
  assert.equal(meta.pedagogy, 'challenge');
});

test('given an existing session with no stored mode, then it reads gapfinder', async () => {
  const { client } = fakeClient({ storedRow: { session_id: 's3', pedagogy: null } });
  db.__setMockClient(client);
  const meta = await db.getSessionMeta('s3');
  assert.equal(meta.pedagogy, 'gapfinder');
});

test('given every mint path, then the mode is stamped — standalone start and course first-session probe (mintProbeV2Session)', async () => {
  const { client, writes } = fakeClient();
  db.__setMockClient(client);
  await db.mintProbeV2Session(MINT);
  await db.mintProbeV2Session({ ...MINT, sessionId: 'probe-v2-s4', pedagogy: 'challenge' });
  const [first, second] = writes.upserts.filter((u) => u.table === 'sessions').map((u) => u.row);
  assert.equal(first.pedagogy, 'gapfinder');
  assert.equal(second.pedagogy, 'challenge');
});

test('given every mint path, then the mode is stamped — intake hand-off (convertSessionToProbeV2)', async () => {
  const { client, writes } = fakeClient();
  db.__setMockClient(client);
  await db.convertSessionToProbeV2({ sessionId: 's5', materialId: 'm1', disclosedMode: 'none' });
  const update = writes.updates.find((u) => u.table === 'sessions');
  assert.equal(update.args.pedagogy, 'gapfinder');
});
