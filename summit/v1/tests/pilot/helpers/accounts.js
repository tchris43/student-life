// Fast accounts and seeded finishers for the pilot suite, against the STAGING
// database (summit/v1/.env.pilot: PILOT_DB_URL, PILOT_DB_ANON_KEY, PILOT_DB_SERVICE_KEY).
//
// WHY THIS EXISTS. Signing up through the form costs every test ~10s of page loads
// and retries, and most tests are not about signup. These helpers make the SAME
// account the form makes — a confirmed Supabase user, then the app's own
// /api/me/accept-terms, /api/me/consent, /api/me/role and /api/redeem-code calls with
// the same bodies signup.html sends — so what the rest of the test sees is
// unchanged. Tests whose subject IS signup/consent/sign-in keep the real form.
//
// seedFinishedStudent is ruling #125: a class-report test may seed students who have
// ALREADY FINISHED, through db.js's own write functions, instead of running whole
// probes. At least one student in that test still runs the real probe.
//
// NO SERVER ENDPOINT IS ADDED FOR ANY OF THIS — it talks to staging directly, the way
// the server would.
//
// CLEANUP: none, matching the rest of the pilot helpers (accounts made through the
// form are not deleted either). Staging is schema-only test data (ruling #66).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ENV = {
  url: process.env.PILOT_DB_URL,
  anon: process.env.PILOT_DB_ANON_KEY,
  service: process.env.PILOT_DB_SERVICE_KEY,
};
// AUDIT: hard stop, same as world.js — none of this may ever touch production.
const PRODUCTION_SUPABASE_REF = 'fqrbvnmkwabruuxeeyge';
if (ENV.url && ENV.url.includes(PRODUCTION_SUPABASE_REF)) {
  throw new Error('Refusing to create pilot accounts on the PRODUCTION Supabase project.');
}

/** True when accounts can be made without the form (a real staging DB is configured). */
function canMakeAccountsDirectly() {
  return !!(ENV.url && ENV.anon && ENV.service);
}

let _admin = null;
function admin() {
  if (!_admin) {
    const { createClient } = require('@supabase/supabase-js');
    _admin = createClient(ENV.url, ENV.service, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return _admin;
}

// The versions signup.html records, read from the page itself so the two cannot
// drift: signup.html is the one place they are declared (TERMS_VERSION/PRIVACY_VERSION).
function signupVersions() {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'public', 'onboarding', 'signup.html'), 'utf8');
  const terms = (src.match(/const TERMS_VERSION = '([^']+)'/) || [])[1];
  const privacy = (src.match(/const PRIVACY_VERSION = '([^']+)'/) || [])[1];
  if (!terms || !privacy) throw new Error('could not read TERMS_VERSION / PRIVACY_VERSION from signup.html — did it move?');
  return { termsVersion: terms, privacyVersion: privacy };
}

async function api(baseUrl, token, route, body) {
  const res = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${route} answered HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}

/**
 * A ready account, exactly as the signup form leaves it: confirmed user, terms +
 * consent recorded (ruling #92 — never an account without them), the instructor flag
 * when role is Instructor, and an access code redeemed when one is given.
 * Returns { email, password, userId }.
 */
async function createReadyAccount(baseUrl, { email, password, role = 'Student', accessCode } = {}) {
  const { data, error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`creating ${email} failed: ${error.message}`);
  const userId = data.user.id;

  const { createClient } = require('@supabase/supabase-js');
  const anon = createClient(ENV.url, ENV.anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const signedIn = await anon.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw new Error(`signing ${email} in failed: ${signedIn.error.message}`);
  const token = signedIn.data.session.access_token;

  // Same order and bodies as signup.html's saveAgreementsOrStop → writeRole → redeemAndRoute.
  await api(baseUrl, token, '/api/me/accept-terms', { ...signupVersions(), source: 'signup' });
  await api(baseUrl, token, '/api/me/consent', { research: true, memory: true });
  if (role === 'Instructor') await api(baseUrl, token, '/api/me/role', { instructor: true });
  if (accessCode) await api(baseUrl, token, '/api/redeem-code', { code: accessCode });
  return { email, password, userId };
}

/** An access token for an existing account, without a browser. */
async function signInToken({ email, password }) {
  const { createClient } = require('@supabase/supabase-js');
  const anon = createClient(ENV.url, ENV.anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await anon.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`signing ${email} in failed: ${error.message}`);
  return data.session.access_token;
}

/**
 * Is this owner's material still published? Asks the app's own owner-scoped status
 * endpoint (GET /api/probe/v2/material/:id/status — 404 for gone or not theirs).
 */
async function materialIsPublished(baseUrl, creds, materialId) {
  const token = await signInToken(creds);
  const res = await fetch(`${baseUrl}/api/probe/v2/material/${encodeURIComponent(materialId)}/status`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return false;
  const body = await res.json().catch(() => ({}));
  return body.status === 'published';
}

let _db = null;
/** db.js pointed at the staging project (it reads SUPABASE_* lazily, on first call). */
function stagingDb() {
  if (!_db) {
    process.env.SUPABASE_URL = ENV.url;
    process.env.SUPABASE_SERVICE_KEY = ENV.service;
    _db = require('../../../db.js');
  }
  return _db;
}

/**
 * One student who has ALREADY FINISHED the probe on `materialId` and been scored
 * (ruling #125). Real auth user (so the class report counts them as their own
 * student), a probe session minted the way /start mints it, the name written the way
 * the first chat turn writes it, and a report persisted the way scoring persists it.
 * Every write is a db.js function the server itself uses.
 */
async function seedFinishedStudent(baseUrl, { materialId, name, scores = [80, 60] }) {
  const db = stagingDb();
  const tag = crypto.randomBytes(4).toString('hex');
  const { userId } = await createReadyAccount(baseUrl, {
    email: (process.env.PILOT_EMAIL_TEMPLATE || 'summit-pilot+{tag}@example.com').replace('{tag}', `seed-${tag}`),
    password: process.env.PILOT_PASSWORD || 'pilot-pass-123',
  });
  const material = await db.getProbePayload(materialId);
  if (!material) throw new Error(`seed: no probe material ${materialId}`);
  const principleIds = Object.keys(require('../../../lib/probe-legacy-view.js').principleLabelsFor(material.payload) || {});
  const sessionId = `probe-v2-${crypto.randomUUID()}`;

  await db.mintProbeV2Session({ sessionId, userId, materialId, disclosedMode: material.reportMode });
  // The name rides the first chat exchange (write-once). recordChatExchange is
  // fire-and-forget, so waitForSeededNames below is what confirms it landed.
  db.recordChatExchange({ sessionId, testerName: name, consent: true, userContent: '[seeded]', assistantContent: '[seeded]', systemPromptChars: 0, agent: null });
  await db.persistProbeReports(sessionId, {
    student: '[seeded] finished student',
    prof: '[seeded]',
    principleGaps: principleIds.map((id, i) => ({ principle_id: id, score: scores[i % scores.length] })),
    lectureScore: 75,
  });
  return { userId, sessionId };
}

/** Wait until the owner's class report lists every seeded name (bounded). */
async function waitForSeededNames(materialId, ownerUserId, names, timeoutMs = 20_000) {
  const db = stagingDb();
  const deadline = Date.now() + timeoutMs;
  let seen = [];
  while (Date.now() < deadline) {
    const data = await db.getProbeReportsForMaterial(materialId, ownerUserId);
    seen = (data && data.sessions || []).filter((s) => s.completion === 'complete').map((s) => s.name);
    if (names.every((n) => seen.includes(n))) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`seeded students never all appeared on the class report (saw: ${seen.join(', ') || 'none'})`);
}

module.exports = { canMakeAccountsDirectly, createReadyAccount, signInToken, materialIsPublished, seedFinishedStudent, waitForSeededNames };
