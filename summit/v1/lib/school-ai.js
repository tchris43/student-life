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
// FAILS CLOSED. Once the switch is on, anything that stops a configured school's
// vendor from being used (unreadable settings, a literal key, a missing key, an
// unknown vendor) is an error — never a quiet hop to Summit's account (#117).
// =====================================================================
'use strict';

const db = require('../db.js');

const SUMMIT_AI = Object.freeze({ source: 'summit', vendor: 'anthropic' });
const KNOWN_VENDORS = new Set(['anthropic', 'openai']);

// The error a learner-facing caller turns into "try again shortly". status 503 is
// what the probe engine (_sseErrorCode) and the other SSE paths already read as
// "retryable, wait a moment". Carries NO vendor message and NO cause object: a
// vendor's error text can echo request details, and this error travels to logs and
// to the browser.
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

function settingsEnabled() {
  return process.env.SCHOOL_AI_SETTINGS_ENABLED === '1';
}

// Parsed per call: it is one small env string, and reading it live keeps tests and a
// redeploy-free config change honest. AUDIT: if this ever moves to the DB, cache it.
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

function schoolForUser(settings, userId) {
  if (!userId) return null;
  return settings.schools.find((s) => s && Array.isArray(s.userIds) && s.userIds.includes(userId)) || null;
}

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
      // AUDIT: getSessionMeta returns null on a DB error as well as on "no such
      // session", so during a Supabase outage a school learner whose caller passed
      // ONLY a sessionId resolves to Summit's AI. Known residual — callers on the
      // learner path should pass userId (the Prober does).
      const meta = await db.getSessionMeta(sessionId);
      uid = meta && meta.userId ? meta.userId : null;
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
    const apiKey = school.apiKeyEnv ? process.env[school.apiKeyEnv] : null;
    if (!apiKey) throw refuse('key_missing');

    const descriptor = { source: 'school', schoolId, vendor };
    Object.defineProperty(descriptor, 'apiKey', { value: apiKey, enumerable: false });
    return Object.freeze(descriptor);
  })();
}

module.exports = { SUMMIT_AI, SchoolAiUnavailableError, resolveSchoolAi, settingsEnabled };
