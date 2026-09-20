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
const sentryDisabled = OFF_VALUES.has(String(process.env.SENTRY_ENABLED ?? '').trim().toLowerCase());

if (!sentryDisabled) {
  const Sentry = require("@sentry/node");
  const { nodeProfilingIntegration } = require("@sentry/profiling-node");

  Sentry.init({
    // AUDIT: a Sentry DSN is public by design — write-only, and shipped in browser
    // bundles on client-side installs. Not a secret. SENTRY_DSN overrides it so a second
    // environment can report somewhere else without a code change.
    dsn: process.env.SENTRY_DSN || "https://7e3d8cf486ea6a400eb35bd8567e9c1d@o4512114638061568.ingest.us.sentry.io/4512114669912064",
    integrations: [nodeProfilingIntegration()],
    tracesSampleRate: 1.0,
    profileSessionSampleRate: 1.0,
    profileLifecycle: "trace",
    // AUDIT: inert on SDK 10.x — a v7/v8-era flag. Logs and metrics are both ON by
    // default there (@sentry/core client.js reads enableLogs/enableMetrics, defaulting
    // true). Kept because it is harmless and it is what the original brief specified.
    _experiments: { metricsAggregator: true },
  });
}
