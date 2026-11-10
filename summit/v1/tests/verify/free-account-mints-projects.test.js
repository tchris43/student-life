// @covers M9
//
// BUG (found by the intent-check pass on the probe-report CTA work, 2026-09-19;
// Taylor ruled "yes gate it" the same day): POST /api/projects/seed-from-probe
// has no entitlement check and never has. Any signed-in account can POST it
// directly and mint projects, each carrying a session-1 stub that runs on the
// payment signal rather than on credits.
//
// NOT A REGRESSION, and worth being precise about: the hole predates the
// probe-report button. The endpoint shipped with the Seeded Session work and
// had ZERO callers, so nothing in the product could reach it; the button gave
// it its first caller and an `isPaying` check in the browser, which is a hint,
// not a gate. Anyone with the network tab open was always able to skip it.
//
// WHY IT WAS OPEN, because the reason was good at the time: the handler is
// deliberately SOFT-GATED. Its only caller was success.html, straight after
// checkout, where a just-paid learner has no credits posted yet — the hard
// credit gate is session 2. A naive credit check here would 402 exactly the
// person who had just paid.
//
// THE CONTRACT: gate on subscriptionAccess.resolveAccess — the same resolver
// the session gate and /api/me/menu already use, so this cannot drift from what
// the product will actually allow — and gate on `mode`, NOT on `allowed`.
//   G1  no access at all              -> 402 no_access, nothing seeded
//   G2  active subscriber             -> 200, seeds
//   G3  bypass (comped prof, pilot)   -> 200, seeds
//   G4  subscriber AT THE SPEND CAP   -> 200, seeds. `allowed` is false for
//       them and `mode` is still 'subscription': the cap refuses their next
//       TURN, it does not stop being a paying account. Gating on `allowed`
//       would tell a customer who has paid that they cannot make a project.
//   G5  legacy credit balance         -> 200, seeds. Credits were sold under
//       the old per-session model and are still honoured.
//
// This also keeps the soft gate intact for the case it was written for: G2
// passes with a ZERO credit balance, which is the just-paid state.
//
// RED BEFORE GREEN: today the handler checks only req.user_id and db.isEnabled,
// so G1 receives 200 and a seeded project where 402 and no seed are expected.
// G2-G5 pass now and are the guard — they are what a fix that reached for
// `allowed`, or for a credit count, would break.
//
// NOT COVERED: the 402's message copy, and whether the probe-report button
// hides itself for these users (it does, via /api/me/menu — but that is the
// hint, and this file is about the gate).

'use strict';

// Projects are locked by default (PROJECTS_ENABLED, 2026-11-09); this file tests the
// routes as they behave once switched on. The lock itself: tests/trusted/project-creation-locked.test.js.
process.env.PROJECTS_ENABLED = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getProfile: db.getProfile,
  getSubscription: db.getSubscription,
  getPeriodSpendUsd: db.getPeriodSpendUsd,
  getMostRecentProbeWithGaps: db.getMostRecentProbeWithGaps,
  getOwnedProbeWithGaps: db.getOwnedProbeWithGaps,
  seedProjectFromProbe: db.seedProjectFromProbe,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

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

test.after(() => {
  restoreDb();
  return new Promise((resolve) => server.close(resolve));
});

const USER = 'learner-1';

function seedReq() {
  return fetch(`${baseUrl}/api/projects/seed-from-probe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': USER },
  });
}

// The learner always HAS a probe to seed from. Access is the only variable, so
// a 402 can only be the gate and never "no probe data".
function mockWorld({ profile, subscription = null, spendUsd = 0 }) {
  const seeded = [];
  db.isEnabled = () => true;
  db.getProfile = async () => profile;
  db.getSubscription = async () => subscription;
  db.getPeriodSpendUsd = async () => spendUsd;
  db.getMostRecentProbeWithGaps = async () => ({ session_id: 'probe-1' });
  db.getOwnedProbeWithGaps = async () => ({ session_id: 'probe-1' });
  db.seedProjectFromProbe = async (userId, sessionId) => {
    seeded.push({ userId, sessionId });
    return { projectId: 'proj-1', sessionId: 'sess-1', topic: 'Recursion' };
  };
  return seeded;
}

const activeSub = {
  isActive: true, inGracePeriod: false, status: 'active',
  currentPeriodStart: '2026-09-01T00:00:00Z', currentPeriodEnd: '2026-10-01T00:00:00Z',
};

// G1 — the hole. CE: removing the gate → 200 and a project, and this goes red.
test('G1: an account with no access is refused, and nothing is seeded', async (t) => {
  const seeded = mockWorld({ profile: { creditBalance: 0, isBypass: false } });
  t.after(restoreDb);

  const res = await seedReq();

  assert.equal(res.status, 402);
  assert.equal((await res.json()).error, 'no_access');
  assert.deepEqual(seeded, [], 'no project was created');
});

// G2 — the soft gate survives. A just-paid subscriber holds ZERO credits, which
// is the whole reason this endpoint never had a credit check.
// CE: gating on creditBalance → the person who just paid gets a 402.
test('G2: an active subscriber with zero credits still seeds', async (t) => {
  const seeded = mockWorld({
    profile: { creditBalance: 0, isBypass: false },
    subscription: activeSub,
  });
  t.after(restoreDb);

  const res = await seedReq();

  assert.equal(res.status, 200);
  assert.equal(seeded.length, 1);
});

// G3 — comped professors and pilot participants.
test('G3: a bypass account seeds', async (t) => {
  const seeded = mockWorld({ profile: { creditBalance: 0, isBypass: true } });
  t.after(restoreDb);

  const res = await seedReq();

  assert.equal(res.status, 200);
  assert.equal(seeded.length, 1);
});

// G4 — the distinction that makes `mode` the right field. resolveAccess returns
// allowed:false, mode:'subscription' for a capped subscriber.
// CE: gating on access.allowed → a paying customer is told they cannot make a
// project because they used too many turns this month.
test('G4: a subscriber at the spend cap is still a paying account and seeds', async (t) => {
  const seeded = mockWorld({
    profile: { creditBalance: 0, isBypass: false },
    subscription: activeSub,
    spendUsd: 9999,
  });
  t.after(restoreDb);

  const res = await seedReq();

  assert.equal(res.status, 200, 'the cap refuses the next turn, not the account');
  assert.equal(seeded.length, 1);
});

// G5 — legacy credits are still honoured; they were sold under the old model.
// CE: gating on subscription only → everyone who bought a credit pack loses it.
test('G5: a legacy credit balance seeds', async (t) => {
  const seeded = mockWorld({ profile: { creditBalance: 3, isBypass: false } });
  t.after(restoreDb);

  const res = await seedReq();

  assert.equal(res.status, 200);
  assert.equal(seeded.length, 1);
});
