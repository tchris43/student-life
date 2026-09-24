// Sentry initialisation. Required as the very first line of server.js, before any
// other module loads, because the SDK instruments modules that load AFTER it.
//
// ON by default. Taylor ruled 2026-09-19 that Sentry runs, and that the disclosure to
// CES SOC goes out alongside rather than gating it. The kill switch is
// SENTRY_ENABLED=0 in the Render dashboard — it takes effect on restart, with no code
// deploy. Context, and the disclosure that is still owed:
//   notes/legal/to_send/CESSOC_sentry_subprocessor_disclosure.md   (drafted, NOT sent)
//   notes/legal/14_Sentry_monitoring_subprocessor_note.md
//
// AUDIT: this is deliberately NOT lib/feature-flags.js's isFlagOn/isFlagOff. Both treat
// an UNSET variable as off, and this flag defaults ON — so an unset SENTRY_ENABLED must
// mean "run", while only an explicit 0/false/no/off may disable. Using isFlagOn here
// would silently kill monitoring everywhere the variable simply is not set, which is
// every environment today.
const OFF_VALUES = new Set(['0', 'false', 'no', 'off']);
const killed = OFF_VALUES.has(String(process.env.SENTRY_ENABLED ?? '').trim().toLowerCase());

// AUDIT: a test process must NEVER reach the live Sentry project, and this outranks an
// explicit SENTRY_ENABLED=1 rather than sitting in an else-branch under it.
//
// Origin 2026-09-22: tests/run-gate.js passed SENTRY_ENABLED=0 to the SPAWNED SERVER but
// not to the unit-test child, which requires db.js in-process. The moment allowlisted
// error lines started raising Sentry ISSUES rather than logger lines, one `npm test` put
// ~200 issues into the live project — `[db] getSubscription failed user=u1`, and every
// other fixture id that fails a uuid cast. Noise in the place you go to find real
// failures is the same as no monitoring at all.
//
// NODE_TEST_CONTEXT is set by node's own test runner, so `node --test` run by hand is
// covered too, not just the gate.
const inTestProcess =
  process.env.NODE_TEST_CONTEXT !== undefined ||
  String(process.env.NODE_ENV ?? '').trim().toLowerCase() === 'test' ||
  process.env.SUMMIT_TEST_HARNESS === '1';

const sentryDisabled = killed || inTestProcess;

// Which integrations Sentry runs. Sentry.init calls this with its DEFAULT list and uses
// whatever comes back — so this function is the one place that decides what Sentry is
// allowed to wrap. Exported (and free of side effects) so a test can call it with the
// real default list without ever starting Sentry.
//
// AUDIT: Anthropic_AI is DROPPED, and must stay dropped while any code reads a model
// stream with `.toReadableStream()`. With tracing on, that integration replaces the SDK
// stream with a bare async generator (for-await only) so it can count tokens — and every
// stream reader here calls toReadableStream(), because for-await stalls inside Express on
// Node 24. Result: every streaming turn died on its first line (2026-09-22, L19). Costs us
// only Sentry's gen-AI spans; token_usage already records the same numbers.
function sentryIntegrations(defaults) {
  const { nodeProfilingIntegration } = require("@sentry/profiling-node");
  return defaults
    .filter((integration) => integration.name !== "Anthropic_AI")
    .concat(nodeProfilingIntegration());
}

if (!sentryDisabled) {
  const Sentry = require("@sentry/node");
  Sentry.init({
    // AUDIT: a Sentry DSN is public by design — write-only, and shipped in browser
    // bundles on client-side installs. Not a secret. SENTRY_DSN overrides it so a second
    // environment can report somewhere else without a code change.
    dsn: process.env.SENTRY_DSN || "https://7e3d8cf486ea6a400eb35bd8567e9c1d@o4512114638061568.ingest.us.sentry.io/4512114669912064",
    integrations: sentryIntegrations,

    // AUDIT: THE ENVELOPE, NOT JUST THE MESSAGE.
    //
    // lib/ops-log.js decides which console lines may be SENT. It has no say over what
    // Sentry staples to an event on the way out. By default the SDK attaches the last
    // ~100 console lines as breadcrumbs — including every line ops-log deliberately
    // REFUSED. One allowlisted `[db] write failed` would carry the blocked
    // `raw={"answer": ...}` line sitting behind it in the buffer.
    //
    // CES SOC was told Sentry receives "a filtered copy of our own operational logs".
    // Breadcrumbs are an unfiltered copy, so this is not a tuning preference — it is
    // what makes that sentence true. Do not remove it without re-reading
    // notes/legal/to_send/CESSOC_sentry_subprocessor_disclosure.md.
    //
    // Belt AND braces on purpose: beforeSend drops them from the payload, and the
    // console breadcrumb is switched off so it is never recorded in the first place.
    beforeSend(event) {
      delete event.breadcrumbs;
      return event;
    },
    tracesSampleRate: 1.0,
    profileSessionSampleRate: 1.0,
    profileLifecycle: "trace",
    // AUDIT: inert on SDK 10.x — a v7/v8-era flag. Logs and metrics are both ON by
    // default there (@sentry/core client.js reads enableLogs/enableMetrics, defaulting
    // true). Kept because it is harmless and it is what the original brief specified.
    _experiments: { metricsAggregator: true },
    // See the beforeSend AUDIT above — this is the other half of it.
    beforeBreadcrumb(breadcrumb) {
      return breadcrumb && breadcrumb.category === 'console' ? null : breadcrumb;
    },
  });
}

module.exports = { sentryIntegrations };
