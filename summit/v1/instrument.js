const Sentry = require("@sentry/node");
const { nodeProfilingIntegration } = require("@sentry/profiling-node");

Sentry.init({
  dsn: "https://7e3d8cf486ea6a400eb35bd8567e9c1d@o4512114638061568.ingest.us.sentry.io/4512114669912064",
  integrations: [nodeProfilingIntegration()],
  tracesSampleRate: 1.0,
  profileSessionSampleRate: 1.0,
  profileLifecycle: "trace",
  _experiments: { metricsAggregator: true },
});
