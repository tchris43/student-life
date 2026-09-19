'use strict';

// ONE chokepoint deciding which console lines reach Sentry.
//
// IN ONE LINE: console.error/warn/log still print exactly as before; a copy is
// forwarded to Sentry ONLY when the line's leading [tag] is on the allowlist
// below AND it survives the redaction guard.
//
// WHY A CHOKEPOINT AND NOT ~80 EDITED CALL SITES
// There are 685 console.* calls in server.js, db.js and lib/. Every one of the
// operational ones already opens with a `[tag]`, so one interceptor can read that
// tag and decide. Editing call sites instead would mean 80 diffs through scoring
// and paywall code, would not cover a `[db]` line someone writes next month, and
// would leave no single place to put the guard.
//
// THE LINE THIS DRAWS
// Forward "the machine failed the learner". Never forward what the learner said.
// The allowlisted families are all of the shape
//     [tag] <operation> failed <ids>: err.message
// — identifiers plus an error string, no prose and no model output.
//
// AUDIT: the allowlisted lines DO carry identifiers — session ids, project ids, and
// in the [db] family `user=<supabase uuid>`. Those are pseudonymous, not names or
// emails, and they are what makes an alert actionable at all. They are still ids that
// resolve to a student inside our own database, which is why this is written down in
// notes/legal/ rather than left as a code comment. Do not add an email, a name, or any
// learner-authored text to an allowlisted log line.

const ALLOWED_TAGS = new Set([
  // Persistence — transcript persist drift has silently lost transcripts three times.
  'PERSIST-FAILURE',
  'db',
  // Stranded scoring — a learner closes the tab and their session is never scored.
  'sweep',
  'runScoringTrigger',
  'claimProbeRecoverySlot',
  'resetProbeRecoverySlot',
  'touchProbeScoringLease',
  // Decompose / carve — roughly one carve in three fails on identical input.
  'curriculum-designer',
  'concept-tagger',
  'architect-mode2',
  // Money.
  'stripe/webhook',
  'stripe/create-checkout',
  'stripe/billing-portal',
  'redeem-code',
  'me/credits',
  // Boot and configuration — wrong flags, missing migration.
  'boot',
  'schema-check',
  'access',
  // Scoring degraded instead of failing loudly.
  'score',
  'a5',
  'GENERATION-FAILURE',
]);

// A line whose text matches any of these is NEVER forwarded, even under an
// allowlisted tag. `raw=` is how both known payload dumps are written
// (lib/curriculum-designer.js tool-input parse, lib/fluency-drill.js drill parse);
// the rest are belt-and-braces against a future line that interpolates a learner
// field into an otherwise-operational log.
const DENY_MARKERS = [/\braw=/i, /\btranscript=/i, /@[a-z0-9.-]+\.[a-z]{2,}\b/i];

// Hard caps. An allowlisted line is ids plus an err.message and never approaches
// these; anything that does is not the shape we vetted, so it gets cut rather than
// forwarded whole.
const MAX_ARG_CHARS = 200;
const MAX_MESSAGE_CHARS = 1000;

/** The leading [tag] of a console line, or null when there isn't one. */
function extractTag(firstArg) {
  if (typeof firstArg !== 'string') return null;
  const m = /^\[([a-zA-Z0-9/_.-]+)\]/.exec(firstArg);
  return m ? m[1] : null;
}

/**
 * Flatten console args into one bounded string.
 *
 * AUDIT: objects are JSON-stringified, then truncated like any other arg. A future
 * log that passes a whole row as its second argument therefore gets cut to 200 chars
 * rather than shipped — truncated, not safe, which is what DENY_MARKERS is for.
 */
function buildMessage(args) {
  const parts = args.map((a) => {
    let s;
    if (typeof a === 'string') s = a;
    else if (a instanceof Error) s = a.message;
    else {
      try { s = JSON.stringify(a); } catch { s = String(a); }
    }
    if (s == null) s = String(a);
    return s.length > MAX_ARG_CHARS ? `${s.slice(0, MAX_ARG_CHARS)}…[truncated]` : s;
  });
  const joined = parts.join(' ');
  return joined.length > MAX_MESSAGE_CHARS
    ? `${joined.slice(0, MAX_MESSAGE_CHARS)}…[truncated]`
    : joined;
}

/**
 * Decide whether a console line is forwarded, and what text it would carry.
 * Pure — exported so the contract test can assert the boundary without a Sentry client.
 * @returns {{forward: boolean, reason: string, message: string|null}}
 */
function decide(args) {
  if (!args.length) return { forward: false, reason: 'empty', message: null };
  const tag = extractTag(args[0]);
  if (!tag) return { forward: false, reason: 'no-tag', message: null };
  if (!ALLOWED_TAGS.has(tag)) return { forward: false, reason: 'tag-not-allowed', message: null };
  const message = buildMessage(args);
  for (const re of DENY_MARKERS) {
    if (re.test(message)) return { forward: false, reason: 'deny-marker', message: null };
  }
  return { forward: true, reason: 'allowed', message };
}

let installed = false;

/**
 * Patch console.error/warn/log once. Every call still reaches the real console
 * unchanged; allowlisted ones are additionally sent to Sentry.
 *
 * AUDIT: telemetry must never break a request or swallow a log. The forward is
 * wrapped in try/catch and the passthrough runs FIRST, so a throw inside the Sentry
 * SDK cannot cost us the console line we were actually trying to write.
 */
function install(sentry) {
  if (installed) return;
  installed = true;

  const levels = [
    ['error', 'error'],
    ['warn', 'warn'],
    ['log', 'info'],
  ];

  for (const [method, severity] of levels) {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      original(...args);
      try {
        const verdict = decide(args);
        if (verdict.forward && sentry && sentry.logger && sentry.logger[severity]) {
          sentry.logger[severity](verdict.message);
        }
      } catch {
        // Deliberately silent: a telemetry failure is not worth a second console line
        // per occurrence, and the passthrough above already succeeded.
      }
    };
  }
}

module.exports = { install, decide, extractTag, buildMessage, ALLOWED_TAGS, DENY_MARKERS, MAX_ARG_CHARS, MAX_MESSAGE_CHARS };
