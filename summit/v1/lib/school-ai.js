// ==== School AI setting — which AI vendor and key each school uses ====
// PUBLIC API
//   resolveSchoolAi({ userId, sessionId }) — Summit's AI, or { source:'school', schoolId, vendor, apiKey }
//   SchoolAiUnavailableError — thrown when a school's AI can't be used (code 'school_ai_unavailable', 503)
//   SUMMIT_AI — the default answer
//   settingsEnabled() — whether SCHOOL_AI_SETTINGS_ENABLED is on
// USED BY: lib/ai-gateway.js
// TO CHANGE: configure a school → the SCHOOL_AI_SETTINGS env JSON + the key env var it names
//   move the setting into Schools & access → readSettings() / schoolForUser() here
// =====================================================================
// school-ai.js — "which AI vendor and key does this learner's school use?"
// =====================================================================
//
// IN ONE LINE: the ONE function the AI gateway asks before every model call
// (ruling #117). Default answer, for everyone, is Summit's own AI.
//
//   resolveSchoolAi({ userId, sessionId })
//     -> SUMMIT_AI                                  (Summit's Anthropic account)
//     -> { source: 'school', schoolId, vendor, apiKey }   (the school's own vendor)
//     -> throws SchoolAiUnavailableError            (the school chose its own vendor
//                                                    but it cannot be used right now)
//
// TEMPORARY HOME, CLEARLY MARKED. Design B puts a school's vendor choice in the
// "Schools & access" module (refactor step 6, not built yet — membership will come
// from the school's access code, ruling #120). Until then the setting is a config map
// in two env vars, so nothing about it lives in the database:
//
//   SCHOOL_AI_SETTINGS_ENABLED=1        the switch. OFF (unset) = Summit's AI for
//                                       everyone, no parsing, no lookups — exactly
//                                       today's production behavior.
//   SCHOOL_AI_SETTINGS='{"schools":[{"id":"demo","vendor":"anthropic",
//       "apiKeyEnv":"SCHOOL_AI_KEY_DEMO","userIds":["<uuid>", ...]}]}'
//
// When step 6 lands, replace the body of schoolForUser() with the real membership
// lookup; the gateway's question does not change.
//
// SECRETS — THE STORE-AT-REST APPROACH. A school's API key is stored the same way
// Summit's own ANTHROPIC_API_KEY is: as an environment variable in the host's secret
// store (Render). The setting only NAMES that variable (apiKeyEnv). A setting that
// carries a literal key is REFUSED (fails closed), so a key can never end up in a
// config blob that gets pasted, logged or committed. Keys are never logged, never put
// on an error, never written to token_usage; the resolved `apiKey` is a
// NON-ENUMERABLE property so a stray JSON.stringify / console.log of the descriptor
// prints no key. A self-serve "paste your key" screen would need encryption at rest
// or a vault — that is an open fork for Taylor, deliberately not built here.
//
// AUDIT (ruling #122, deferred to step 6): every refusal below — key_missing,
// literal_key_in_setting, unknown_vendor, vendor_not_enabled — is a PERMANENT
// misconfiguration, but the learner sees the same "try again shortly" as a transient
// outage, so a misconfigured school's learners retry forever and the only signal is
// the console.error line. The distinct "this school's AI isn't set up — tell your
// instructor" message belongs in the school admin UI (Schools & access, step 6),
// which is where a school's vendor gets configured. Build it there.
//
// FAILS CLOSED. Once the switch is on, anything that stops a configured school's
// vendor from being used (unreadable settings, a literal key, a missing key, an
// unknown vendor) is an error — never a quiet hop to Summit's account (#117).
// =====================================================================
'use strict';

const db = require('../db.js');

const SUMMIT_AI = Object.freeze({ source: 'summit', vendor: 'anthropic' });
const KNOWN_VENDORS = new Set(['anthropic', 'openai']);
// The only env var names a school's setting may point its key at.
const SCHOOL_KEY_ENV = /^SCHOOL_AI_KEY_[A-Z0-9_]+$/;

// The error a learner-facing caller turns into "try again shortly". status 503 is
// what the probe engine (_sseErrorCode) and the other SSE paths already read as
// "retryable, wait a moment". Carries NO vendor message and NO cause object: a
// vendor's error text can echo request details, and this error travels to logs and
// to the browser.
// new SchoolAiUnavailableError({ schoolId, vendor, reason, vendorStatus }) — code 'school_ai_unavailable', status 503.
// Carries no vendor message and no key, so it is safe to log and to show the learner.
class SchoolAiUnavailableError extends Error {
  constructor({ schoolId = null, vendor = null, reason, vendorStatus = null }) {
    super(`your school's AI service is unavailable right now (${reason}) — try again shortly`);
    this.name = 'SchoolAiUnavailableError';
    this.code = 'school_ai_unavailable';
    this.status = 503;
    this.schoolId = schoolId;
    this.vendor = vendor;
    this.reason = reason;
    this.vendorStatus = vendorStatus;
  }
}

// settingsEnabled() → boolean.
function settingsEnabled() {
  return process.env.SCHOOL_AI_SETTINGS_ENABLED === '1';
}

// Parsed per call: it is one small env string, and reading it live keeps tests and a
// redeploy-free config change honest. AUDIT: if this ever moves to the DB, cache it.
// internal
function readSettings() {
  const raw = process.env.SCHOOL_AI_SETTINGS;
  if (!raw) return { schools: [] };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (_) {
    // AUDIT: the raw value is NOT echoed — if someone pasted a key into it, the log
    // would carry it.
    console.error('[school-ai] SCHOOL_AI_SETTINGS is not valid JSON — every model call fails closed until it is fixed');
    throw new SchoolAiUnavailableError({ reason: 'settings_unreadable' });
  }
  const schools = parsed && Array.isArray(parsed.schools) ? parsed.schools : [];
  return { schools };
}

// internal
function schoolForUser(settings, userId) {
  if (!userId) return null;
  return settings.schools.find((s) => s && Array.isArray(s.userIds) && s.userIds.includes(userId)) || null;
}

// resolveSchoolAi({ userId, sessionId }) → SUMMIT_AI or a school descriptor (apiKey is non-enumerable).
// Surprise: synchronous SUMMIT_AI when the switch is off, a Promise when on; when on it THROWS
// (fails closed) on unreadable settings, a failed session lookup, a literal or missing key.
/**
 * Which vendor and key for this learner's school?
 * Returns SUMMIT_AI synchronously while the switch is off, so the default path adds
 * no await and no lookup. Otherwise a Promise.
 * @param {{ userId?: string|null, sessionId?: string|null }} who
 * @returns {any}
 */
function resolveSchoolAi({ userId = null, sessionId = null } = {}) {
  if (!settingsEnabled()) return SUMMIT_AI;
  return (async () => {
    const settings = readSettings();
    if (settings.schools.length === 0) return SUMMIT_AI;
    let uid = userId;
    if (!uid && sessionId) {
      // FAIL CLOSED on a lookup ERROR (ruling #122). A missing session is "no school"
      // (Summit's AI); a database error is "we cannot tell", and guessing Summit
      // there would quietly send a school learner's data to Summit's vendor.
      try {
        uid = await db.getSessionOwnerStrict(sessionId);
      } catch (_) {
        // AUDIT: the DB error text is not echoed — it can carry query details.
        console.error('[school-ai] could not look up whose session this is — failing closed');
        throw new SchoolAiUnavailableError({ reason: 'lookup_failed' });
      }
    }
    const school = schoolForUser(settings, uid);
    if (!school) return SUMMIT_AI;

    const schoolId = String(school.id || 'unnamed');
    const vendor = school.vendor;
    const refuse = (reason) => {
      console.error(`[school-ai] school=${schoolId} vendor=${vendor} cannot be used: ${reason}`);
      return new SchoolAiUnavailableError({ schoolId, vendor, reason });
    };
    if (Object.prototype.hasOwnProperty.call(school, 'apiKey')) throw refuse('literal_key_in_setting');
    if (!KNOWN_VENDORS.has(vendor)) throw refuse('unknown_vendor');
    // Only a SCHOOL_AI_KEY_* variable may be named: pointing a school at
    // ANTHROPIC_API_KEY would run it uncapped on Summit's key, and at the Supabase
    // service key would send that secret to a vendor.
    if (!SCHOOL_KEY_ENV.test(String(school.apiKeyEnv || ''))) throw refuse('key_env_not_allowed');
    const apiKey = school.apiKeyEnv ? process.env[school.apiKeyEnv] : null;
    if (!apiKey) throw refuse('key_missing');

    const descriptor = { source: 'school', schoolId, vendor };
    Object.defineProperty(descriptor, 'apiKey', { value: apiKey, enumerable: false });
    return Object.freeze(descriptor);
  })();
}

module.exports = { SUMMIT_AI, SchoolAiUnavailableError, resolveSchoolAi, settingsEnabled };
