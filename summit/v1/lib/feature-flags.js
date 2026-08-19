// =====================================================================
// Feature flags — one reader, so a flag can't be "on" and off at once.
// =====================================================================
// IN ONE LINE: `isFlagOn('X')` is true for 1 / true / yes / on, in any case,
// with surrounding whitespace ignored — so setting a flag the reasonable way
// always works.
//
// WHY THIS EXISTS (Taylor 2026-08-19): the codebase grew TWO conventions. Nine
// flags compared against '1' and two against 'true', with nothing marking which
// was which. Setting MISCONCEPTION_CARDS_ENABLED=1 left the feature off, and the
// symptom was "the feature is broken", not "the flag is misspelled" — the failure
// is silent, and it points at the wrong thing. Claude made exactly this mistake
// reading the same .env, which is the tell that a human will too.
//
// The fix is not to pick a winner and rewrite every .env and Render dashboard —
// that migration is itself a chance to knock a flag off. It is to make the reader
// accept what people actually type.
//
// ==== WHAT THIS DELIBERATELY DOES NOT COVER ====
//
// 1. PAYWALL_DISABLED. It stays a strict `=== '1'` check, on purpose. Widening it
//    changes behavior in the UNSAFE direction: today PAYWALL_DISABLED=true leaves
//    the paywall UP (the value does not match, so the flag reads off), and after a
//    widening that same env would switch billing OFF. A parsing convenience must
//    never be able to give the product away. Changing it is Taylor's call, made
//    knowingly, not a side effect of a cleanup.
//
// 2. Test/infra switches — TEST_MOCK_ANTHROPIC, SUMMIT_TEST_AUTH, FORCE_A2_*,
//    SUMMIT_SYNTHETIC_TRAFFIC, RENDER. Nobody hand-sets these in a dashboard; they
//    are set by the gate, by the harness, or by the platform, always as one exact
//    value. They carry none of the bite this module exists to remove, and touching
//    the auth/mock switches to fix a problem they do not have is pure added risk.
// =====================================================================
'use strict';

// Everything a person plausibly types meaning "yes". Note '0', 'false', 'no',
// 'off', '' and undefined all fall through to false — including the empty string,
// which is what an env var declared-but-blank looks like and must never read as on.
const TRUTHY = new Set(['1', 'true', 'yes', 'on']);

function isFlagOn(name, env = process.env) {
  const raw = env[name];
  if (typeof raw !== 'string') return false;
  return TRUTHY.has(raw.trim().toLowerCase());
}

// The negation, spelled out. `!isFlagOn(x)` reads fine inline, but a few call
// sites are early-return guards where the intent is clearer named.
function isFlagOff(name, env = process.env) {
  return !isFlagOn(name, env);
}

module.exports = { isFlagOn, isFlagOff, TRUTHY };
