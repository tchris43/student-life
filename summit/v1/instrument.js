// Sentry initialisation. Required as the very first line of server.js, before any
// other module loads, because the SDK instruments modules that load AFTER it.
//
// ⚠ SHIPS DARK. Sentry stays OFF unless SENTRY_ENABLED is set. Do not flip it on
// until the disclosure email to CES SOC has gone out — §3 of the artifacts PDF sent
// 2026-09-04 states Summit has no analytics vendor, and §7 commits us to disclosing
// a new subprocessor BEFORE it reaches a BYU course. The draft and the whole story:
//   notes/legal/to_send/CESSOC_sentry_subprocessor_disclosure.md
//   notes/legal/14_Sentry_monitoring_subprocessor_note.md
// To turn on: set SENTRY_ENABLED=1 in the Render dashboard. No redeploy of code needed.
//
// AUDIT: dotenv runs HERE, not just in server.js, because this file is required
// before server.js's own dotenv.config() line. Without it SENTRY_ENABLED would be
// invisible from a local .env and the flag would read off no matter what you set —
// the same silent-flag failure that produced lib/feature-flags.js. dotenv.config()
// is idempotent, so server.js calling it again below is harmless.
require('dotenv').config();

const { isFlagOn } = require('./lib/feature-flags.js');

if (isFlagOn('SENTRY_ENABLED')) {
  const Sentry = require("@sentry/node");
  const { nodeProfilingIntegration } = require("@sentry/profiling-node");

  Sentry.init({
    // AUDIT: a Sentry DSN is public by design — it is write-only and ships in browser
    // bundles on client-side installs. It is not a secret. SENTRY_DSN overrides it so a
    // second environment can report somewhere else without a code change.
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
