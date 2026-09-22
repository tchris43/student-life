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
  // ---- 2026-09-22: the fall pilot's own path. Taylor ruled these in after a check
  // found 20 of 107 tag families allowlisted and NONE of them on probe-v2, which is
  // what the pilot actually runs. Every line under these tags was read first and is
  // the vetted shape — `[tag] <operation> failed <ids>: err.message`. Same category
  // CES SOC was told about ("a filtered copy of our own operational logs"), so this
  // widening owes no new disclosure. DENY_MARKERS still outranks all of it.
  'probe-chat',
  'awaiting_close',
  'close-detector',
  'chat',
  'decompose-gate',
  'decompose-retry',
  'decompose-progress',
  'auth',
  // A bug report that fails to persist is the one report we most need and the one we
  // were least likely to hear about — the endpoint returns 200 either way by design.
  'feedback',
  // probe-v2 routes, named one by one. These were a `probe-v2/` PREFIX for about an
  // hour; Taylor ruled the prefix out on 2026-09-22 because it auto-admitted lines
  // nobody had read, and the very first such line turned out to log an uploaded
  // filename. Adding a new route here is a deliberate edit, which is the point.
  'probe-v2/accept-text',
  'probe-v2/configure',
  'probe-v2/course',
  'probe-v2/material-delete',
  'probe-v2/material-payload',
  'probe-v2/material-publish',
  'probe-v2/material-reports',
  'probe-v2/material-seed-edit',
  'probe-v2/material-status',
  'probe-v2/materials',
  'probe-v2/materials-completion',
  'probe-v2/review',
  'probe-v2/start',
  'probe-v2/title',
]);

// Prefix families — EMPTY, deliberately.
//
// AUDIT: kept as a named, tested extension point rather than deleted, so the next person
// who reaches for one finds this note first. A prefix admits log lines that nobody has
// read, and the one prefix we tried (`probe-v2/`) admitted a line logging an uploaded
// filename within the hour. If you add one, read every current call site under it AND
// accept that you are pre-approving the ones written after you.
const ALLOWED_TAG_PREFIXES = [];

// A line whose text matches any of these is NEVER forwarded, even under an
// allowlisted tag. `raw=` is how both known payload dumps are written
// (lib/curriculum-designer.js tool-input parse, lib/fluency-drill.js drill parse);
// the rest are belt-and-braces against a future line that interpolates a learner
// field into an otherwise-operational log.
//
// AUDIT: the extension list is UPLOAD types only — deliberately not .md/.txt/.html,
// because our own prompt files are logged by name (`[awaiting_close] agent4.md read
// failed`) and that is an alert we want. A learner's document is what is being blocked;
// `Taylor Christensen HW3.pdf` is a human name, which the header AUDIT forbids outright.
// server.js:11706 keeps printing it locally on purpose — the ruling above that line
// wanted the filename for debugging while refusing to retain it in the DB. Blocking it
// HERE rather than deleting the log line is what lets both of those stay true.
const DENY_MARKERS = [
  /\braw=/i,
  /\btranscript=/i,
  /@[a-z0-9.-]+\.[a-z]{2,}\b/i,
  /\.(pdf|docx?|pptx?|odt|rtf|csv|xlsx?)\b/i,
  /rejected unusable extraction/i,
];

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
  const allowed = ALLOWED_TAGS.has(tag) || ALLOWED_TAG_PREFIXES.some((p) => tag.startsWith(p));
  if (!allowed) return { forward: false, reason: 'tag-not-allowed', message: null };
  const message = buildMessage(args);
  for (const re of DENY_MARKERS) {
    if (re.test(message)) return { forward: false, reason: 'deny-marker', message: null };
  }
  return { forward: true, reason: 'allowed', message };
}

/**
 * Collapse the variable parts of a message so every occurrence of the SAME failure
 * groups into ONE Sentry issue.
 *
 * AUDIT: without this, Sentry groups on the raw string and `session=<uuid>` gives one
 * new issue per learner — which is indistinguishable from an alert storm and is how a
 * monitoring setup gets muted. UUIDs, hex runs and digits become placeholders.
 *
 * AUDIT: the result IS TRANSMITTED. `fingerprint` is a top-level field of the event, so
 * up to 200 chars of the message leave the process here a second time, in a field that
 * does not look like a payload. It is a redacted copy of a string already being sent, so
 * it adds no new category — but do not treat this function as process-local.
 */
function fingerprintShape(message) {
  return message
    // UUIDs first: the generic hex rule below would otherwise eat them a chunk at a time.
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
    .replace(/\b[0-9a-f]{8,}\b/gi, '<id>')
    .replace(/\d+/g, '<n>')
    .slice(0, 200);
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

  // AUDIT: error and warn become ISSUES, not logs. This is the whole point of the
  // 2026-09-22 change — Sentry's alert rules fire on issues, and `logger.*` lines sit
  // in the Logs view where nothing watches them. That is why a failed carve and a
  // failed probe start went unreported for weeks. console.log stays a log: it is
  // informational by definition and would be pure alert noise as an issue.
  // [console method, Sentry EVENT level, Sentry LOGGER method, raise an issue?]
  // AUDIT: the event level and the logger method name are NOT the same string —
  // captureMessage wants 'warning', sentry.logger exposes 'warn'. Collapsing them made
  // the fallback path unreachable for console.warn.
  const levels = [
    ['error', 'error', 'error', true],
    ['warn', 'warning', 'warn', true],
    ['log', 'info', 'info', false],
  ];

  for (const [method, level, loggerMethod, asIssue] of levels) {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      original(...args);
      try {
        const verdict = decide(args);
        if (!verdict.forward || !sentry) return;
        if (asIssue && typeof sentry.captureMessage === 'function') {
          const tag = extractTag(args[0]);
          sentry.captureMessage(verdict.message, {
            level,
            // Group by family + shape, so a thousand sessions hitting one bug is one
            // issue with a count rather than a thousand issues nobody opens.
            fingerprint: [tag, fingerprintShape(verdict.message)],
            tags: { ops_tag: tag },
          });
          return;
        }
        // Fallback: no captureMessage on this client (unit tests, or an SDK that
        // dropped it) — a log line is still better than silence.
        if (sentry.logger && sentry.logger[loggerMethod]) sentry.logger[loggerMethod](verdict.message);
      } catch {
        // Deliberately silent: a telemetry failure is not worth a second console line
        // per occurrence, and the passthrough above already succeeded.
      }
    };
  }
}

module.exports = { install, decide, extractTag, buildMessage, fingerprintShape, ALLOWED_TAG_PREFIXES, ALLOWED_TAGS, DENY_MARKERS, MAX_ARG_CHARS, MAX_MESSAGE_CHARS };
