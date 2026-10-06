require('./instrument.js'); // Sentry MUST be the first require — it instruments modules loaded after it.
// AUDIT: instrument.js hardcodes its DSN and reads NO env, so sitting above dotenv.config() is safe.
// If the DSN ever moves to process.env.SENTRY_DSN, dotenv must move above this line or it reads undefined.

// The ONE chokepoint deciding which console lines are copied to Sentry. Installed
// here, second, so it is in place before any other module logs at load time.
// Learner-authored text and model output never pass it — see lib/ops-log.js.
require('./lib/ops-log.js').install(require('@sentry/node'));
const { isFlagOn, isFlagOff } = require('./lib/feature-flags.js');  // one flag reader: 1/true/yes/on all mean on
const { doorFlags, extraProbeModes } = require('./lib/door-flags.js');
const { renderSupabaseConfigScript, resolvePublicSupabaseConfig } = require('./lib/supabase-public-config.js');
// Load environment variables from .env FIRST — before any require or constant
// reads process.env. (Bug 2026-07-21: CURRICULUM_DESIGNER_ENABLED was read at
// module-eval below, but dotenv.config() ran after it, so the .env value was
// invisible and the flag silently stayed off. Any require() that reads env at
// load time also needs this to run first.)
require('dotenv').config();

const express = require('express');
const Anthropic = require('@anthropic-ai/sdk').default;
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
// pdf-parse 2.x exports a { PDFParse } class, NOT the callable function 1.x had.
// require('pdf-parse')(buffer) throws "is not a function" → every PDF upload failed
// with could_not_read_file. v2 API: new PDFParse({ data: buffer }).getText() → .text.
const { PDFParse } = require('pdf-parse');
const mammoth = require('mammoth');
const officeparser = require('officeparser');
const crypto = require('crypto');
const db = require('./db.js');
const tokenUsage = require('./token-usage.js');
const threeAgent = require('./lib/three-agent.js');
// The ONE place that reads Anthropic's stream format. See lib/model-stream.js.
const modelStream = require('./lib/model-stream.js');
const probeChat = require('./lib/probe-chat.js');
const fluencyDrill = require('./lib/fluency-drill.js');
const fluencySpeed = require('./lib/fluency-speed-runtime.js');
const fluencyPlan = require('./lib/fluency-plan.js');
const fluencyCards = require('./lib/fluency-cards.js');
const {
  ownsScope: fluencyOwnsScope,
  validScope: fluencyValidScope,
  scopeIdOf: fluencyScopeIdOf,
} = require('./lib/fluency-scope.js');
const fluencyUpload = require('./lib/fluency-upload.js');
const probeV2 = require('./lib/probe-v2.js');
const probeSpine = require('./lib/probe-spine.js');
const ocr = require('./lib/ocr.js');   // page selection + scanned-source OCR (migration 090)
const firstSessionProbe = require('./lib/first-session-probe.js');
const seedCarry = require('./lib/seed-carry.js');
const misconceptionCards = require('./lib/misconception-cards.js');
const conceptTagger = require('./lib/concept-tagger.js');
// 2026-08-31: the professor's carve had no failure record — see runDecomposeJob.
const { recordGenerationFailure, PHASE } = require('./lib/generation-failures.js');
const probeClassFraming = require('./lib/probe-class-framing.js');
const probeCarve = require('./lib/probe-carve.js');   // #344 -- Scott's Probe Decomposer
const { findVerbatimSpans } = require('./lib/verbatim-guard.js');   // L15 -- on the probe path too
const probeDesignSession = require('./lib/probe-design-session.js');
const probeDesignChat = require('./lib/probe-design-chat.js');
const probeDesignPlan = require('./lib/probe-design-plan.js');
const probeLegacyView = require('./lib/probe-legacy-view.js');
const transferClose = require('./lib/transfer-close.js');
const transferRead = require('./lib/transfer-read.js');
const probeOnProject = require('./lib/probe-on-project.js');
const { decideLanding } = require('./lib/landing.js');
const { decideMenu, MENU_ITEMS, SETTINGS_ITEMS } = require('./lib/menu.js');
const legalVersions = require('./lib/legal-versions.js');
const encodingRecord = require('./lib/encoding-record.js');
const curriculumDesigner = require('./lib/curriculum-designer.js');
// #288 item 3 — renders a compiled gameplan for the learner to confirm or correct.
const gameplanDisplay = require('./lib/gameplan-display.js');
const planOverrides = require('./lib/plan-overrides.js');
// #276 item 6 — validates in-session element defects into re-carve requests.
const elementDefectRouting = require('./lib/element-defect-routing.js');
// #276 item 6 — drains those requests to the Decomposer's scoped-recall path.
const recarveDrain = require('./lib/recarve-drain.js');
// #256: the headless at-creation Decomposer. Runs the carve from the source alone,
// before any learner conversation — see lib/decompose-runner.js.
const decomposeRunner = require('./lib/decompose-runner.js');
const masterGameplanSchema = require('./lib/master-gameplan-schema.js');
const { truncateSourceAtBoundary, truncationNotice } = require('./lib/source-truncate.js');
const { makeThinkingStripper } = require('./lib/thinking-stripper.js');
const closeDetector = require('./lib/close-detector.js');
// #328 — the elements-generated marker: parse, clamp, strip. Pure + unit-tested.
const generatedCount = require('./lib/generated-count.js');
// #321 — the session score, computed from A4's emitted counts. Pure + unit-tested.
const { computeSessionScore, RUBRIC_VERSION_LEGACY } = require('./lib/computed-score.js');
const { isProjectTrackSession } = require('./lib/project-track.js');
const subscriptionAccess = require('./lib/subscription-access.js');
const outboundWrites = require('./lib/outbound-writes.js');
const projectSessionContext = require('./lib/project-session-context.js');

// Is Scott's project-mode Agent 3 prompt published? (#305 spec F7.)
// NOT cached at module load: prompts are synced into the repo and the process may
// be running when that lands. Re-checked per project-track turn — an existsSync on
// a hot local path, against a live-session refusal it would otherwise cause.
// A DEV DRAFT DOES NOT SATISFY THIS GATE. Corrected 2026-08-21 — the comment here
// used to claim it did. readProjectA3Prompt reads the published file and nothing
// else, so saving a draft for agent3_project leaves project sessions refused; only
// Publish clears the gate. The turn below still PREFERS a draft once past the gate.
// Scott's project-mode Agent 3 prompt (#305 spec F7) — returns its text, or null
// when it has not been published yet.
//
// ONE SOURCE OF TRUTH, deliberately: the precondition gate and the prompt loader
// both call THIS. An `existsSync` gate paired with a separate `readFileSync` load
// is two checks that can disagree — and the window between them is exactly where a
// session gets past the gate and then 500s on the load.
//
// NOT cached at module load: prompts sync into the repo while the process runs.
const readProjectA3Prompt = () => {
  try {
    return fs.readFileSync(path.join(__dirname, 'prompts', 'agent3_project.md'), 'utf8');
  } catch {
    return null;
  }
};
let _projectA3Prompt = readProjectA3Prompt;
const PROJECT_A3_PROMPT = () => _projectA3Prompt();

// Test seam, mirroring db.__setMockClient. The alternative — having tests WRITE a
// stub prompts/agent3_project.md — would let a crashed test leave a file behind
// that silently satisfies the precondition this gate exists to enforce.
// Pass null to restore the real filesystem read.
function __setProjectA3Prompt(fn) {
  _projectA3Prompt = fn || readProjectA3Prompt;
}
const MASTER_GAMEPLAN_SCHEMA = require('./schemas/master_gameplan.json');
// Master Builder Phase 1 dark-ship flag. OFF → null-master projects keep the
// current A1→A2 silent master build; ON → the first turn on a null-master
// project routes to the Curriculum Designer (design session). Flip when Scott's
// #89 prompts are live-tested + E2E smoke passes (shared-todos #92).
const CURRICULUM_DESIGNER_ENABLED = isFlagOn('CURRICULUM_DESIGNER_ENABLED');
// Decompose-split dark-ship flag (todo #158). OFF → the Architect emits the whole
// decomposed_source_material INLINE in propose_curriculum (today's behavior; big
// sources truncate — the loud guard makes that visible). ON → the Architect runs a
// separate decompose turn first (writes the prose to projects.master_decomposed_source),
// then proposes a small curriculum WITHOUT the prose; approve reassembles them.
// PREREQUISITE before flipping: Scott's prompt half — a real agent_master_decomposer.md
// AND agent_master_architect.md stops emitting decomposed_source_material inline
// (shared-todos #186). With the flag ON but the old architect prompt, the propose turn
// still emits prose inline and a big source still truncates. Flip only when both land.
const DECOMPOSE_SPLIT_ENABLED = isFlagOn('DECOMPOSE_SPLIT_ENABLED');
// Lecture Mode dark-ship flag (2026-08-17). OFF → the mode is unreachable and every
// existing path behaves exactly as before (spec A8). ON → a professor can configure a
// material as one LECTURE: a copied decomposer names what the material ASSUMES the
// reader already knows, the probe covers only that assumed set, and the learner gets a
// bullet-per-topic outline with learning objectives only where a gap was found.
// Spec + plan: notes/specs/lecture_mode_spec.md · lecture_mode_plan.md (Taylor ruled
// every WHAT decision 2026-08-17).
// PREREQUISITE before flipping: the assumed-knowledge extraction is a load-bearing LLM
// judgment — silent when wrong — and has NO eval. Per CLAUDE.md that is a ship gate, not
// an afterthought. Do not flip on a real class until it has one.
const LECTURE_MODE_ENABLED = isFlagOn('LECTURE_MODE_ENABLED');
// The two doors that are not ready for the fall pilot (2026-09-17). Read ONCE at boot,
// like every other flag here, so a door cannot open halfway through a process's life.
// Both default OFF. See lib/door-flags.js for which flag covers which surface.
const DOOR_FLAGS = doorFlags();
// Proposal tool schema for the flag-on propose turn: the master schema MINUS the
// decomposed_source_material requirement (the prose comes from the decompose turn, not
// this tool call). Built once; the base require()'d schema object is left untouched.
const MASTER_GAMEPLAN_SCHEMA_NO_PROSE = JSON.parse(JSON.stringify(require('./schemas/master_gameplan.json')));
MASTER_GAMEPLAN_SCHEMA_NO_PROSE.required = (MASTER_GAMEPLAN_SCHEMA_NO_PROSE.required || [])
  .filter((k) => k !== 'decomposed_source_material');
// OPTION A (#195 item 5): under the split the propose turn ALSO drops `decomposition`
// (the Decomposer owns it — emitted in the decompose turn, stored, reassembled at approve).
// This is the propose_curriculum input_schema when the flag is on: prose + decomposition
// removed from required, and `decomposition` removed from properties so the Architect
// cannot re-author it. Base schema FILE untouched → flag-off byte-identical.
const MASTER_GAMEPLAN_SCHEMA_NO_PROSE_NO_DECOMP = JSON.parse(JSON.stringify(require('./schemas/master_gameplan.json')));
MASTER_GAMEPLAN_SCHEMA_NO_PROSE_NO_DECOMP.required = (MASTER_GAMEPLAN_SCHEMA_NO_PROSE_NO_DECOMP.required || [])
  .filter((k) => k !== 'decomposed_source_material' && k !== 'decomposition');
if (MASTER_GAMEPLAN_SCHEMA_NO_PROSE_NO_DECOMP.properties) delete MASTER_GAMEPLAN_SCHEMA_NO_PROSE_NO_DECOMP.properties.decomposition;
// The decompose_source tool's OUTPUT schema (#195 item 5) MOVED to
// lib/decompose-tool-schema.js on 2026-08-14 — unchanged, just relocated so a
// non-server caller (the Master-Decomposer diff rig) can send production's exact
// schema instead of a copy that drifts. The #258 required-shape ruling and the
// links-not-required ruling both live there now, in the same words.
const { DECOMPOSE_SOURCE_TOOL_SCHEMA } = require('./lib/decompose-tool-schema.js');
const Ajv = require('ajv');
const Stripe = require('stripe');
const Sentry = require('@sentry/node'); // already initialised by ./instrument.js at line 1

const app = express();
const PORT = process.env.PORT || 3000;

// Sentry request counter. Registered before any route so it also sees 404s.
// AUDIT: tags with the matched ROUTE TEMPLATE (`/api/probe/v2/material/:materialId/reports`),
// never req.path — a raw path carries session/material/project ids, which would both
// explode metric cardinality and ship learner-identifying ids to Sentry as tag values.
// `unmatched` covers anything no route claimed.
app.use((req, res, next) => {
  res.on('finish', () => {
    try {
      Sentry.metrics.count('http.requests', 1, {
        attributes: {
          route: (req.route && req.route.path) || 'unmatched',
          method: req.method,
          status: res.statusCode,
        },
      });
    } catch {
      // AUDIT: telemetry must never break a response. Swallow deliberately.
    }
  });
  next();
});


// AUDIT: Required for rate limiting to work behind reverse proxies (Railway, Render).
// Without this, all users share one IP (the proxy's) and hit the rate limit together.
app.set('trust proxy', 1);

// Parse JSON request bodies.
// AUDIT: Default express.json limit is 100kb — smaller than the client's
// auto-continue threshold AND smaller than our server-side char cap (600k).
// Raising to 2mb gives headroom for legit long conversations and uploaded
// system-prompt text. Still bounded to protect against abusive payloads.
// Discovered 2026-04-22 while wiring up tests/regression.sh Test B.
//
// AUDIT: The `verify` callback captures the raw request body buffer on the
// Stripe webhook URL ONLY. Stripe webhook signature verification (HMAC) is
// computed over the byte-exact body — JSON parsing re-serialization would
// change bytes (key order, whitespace, escaping) and break HMAC. `verify`
// runs BEFORE parsing, so `req.rawBody` is the original bytes Stripe signed.
// This is the standard Stripe + express.json pattern (vs registering
// express.raw() before express.json which would require route hoisting).
app.use(express.json({
  limit: '2mb',
  verify: (req, res, buf) => {
    if (req.originalUrl === '/api/stripe/webhook') {
      req.rawBody = buf;
    }
  },
}));

// AUDIT: CORS restricts which websites can call our API. Without this, any site
// on the internet could make requests if they know the URL. The origin is set to
// the deployed URL — update it when the domain changes.
const ALLOWED_ORIGINS = [
  'http://localhost:3000',
  process.env.ALLOWED_ORIGIN, // Set this in .env to your deployed URL
].filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  // AUDIT: Only set CORS headers when origin is in the allowlist. Previous
  // `origin || '*'` fallback responded with wildcard for any request missing
  // an Origin header — flagged by 2026-05-22 security audit. Requests without
  // Origin (server-to-server, curl, Stripe webhook) don't need CORS headers
  // anyway, so omitting them is safe.
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// AUDIT: Defense-in-depth response headers. Browsers honor these to block the
// classic web vectors (MIME sniffing, clickjacking via iframe embed, referer
// leaks to other origins). Doesn't replace input validation but closes off the
// browser-side attack surface a security scanner will flag. CSP intentionally
// omitted — needs per-page review of inline scripts/styles in our HTML pages
// before rolling out without breaking them.
// Origin: 2026-05-22 security audit.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// ============================================================
// AUTH MIDDLEWARE
// ============================================================
// AUDIT: Reads Supabase JWT from `Authorization: Bearer <jwt>` header,
// validates via supabase.auth.getUser(jwt), attaches req.user_id when valid.
// NON-BLOCKING — unauthed requests just have req.user_id = null. Route
// handlers decide whether to require auth (e.g. gate at /api/chat first turn,
// /api/session/score). Frontend reads the JWT from supabase.auth.getSession()
// and attaches it to fetch as the Authorization header.
//
// We use a separate Supabase client here (not db.js's service-role client)
// so auth validation is logically isolated from data operations. Same
// SUPABASE_URL + SUPABASE_SERVICE_KEY — JWT validation works with either key
// because Supabase verifies the JWT signature against the project secret,
// not the API key.
const { createClient: _createSupabaseAuthClient } = require('@supabase/supabase-js');
let _authClient = null;
function getAuthClient() {
  if (_authClient) return _authClient;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return null;
  _authClient = _createSupabaseAuthClient(url, key, {
    auth: { persistSession: false },
  });
  return _authClient;
}

app.use(async (req, res, next) => {
  req.user_id = null;
  req.user_email = null;

  // ✅ COLD-READ VERIFIED 2026-06-10 (test-auth backdoor + NODE_ENV guard)
  // AUDIT: Test-only hook. When SUMMIT_TEST_AUTH=1 is set, an X-Test-User-Id
  // header short-circuits real JWT validation. Lets unit tests inject any
  // user_id without minting Supabase JWTs. Production env never sets this var
  // AND the NODE_ENV guard below makes it inert in prod regardless — defense in
  // depth so one misconfigured env var can't enable account impersonation.
  // Pinned by tests/unit/auth-middleware.test.js. Origin: Taylor 2026-05-20
  // (hook), hardened 2026-06-10 (Ring 1 audit, node 1).
  if (
    process.env.SUMMIT_TEST_AUTH === '1' &&
    process.env.NODE_ENV !== 'production' &&
    req.headers['x-test-user-id']
  ) {
    req.user_id = req.headers['x-test-user-id'];
    return next();
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return next();

  const jwt = authHeader.slice(7).trim();
  if (!jwt) return next();

  const client = getAuthClient();
  // AUDIT: Local-dev fallback. If SUPABASE_URL/SERVICE_KEY are unset (deploy-gate
  // tests, offline dev), skip JWT validation entirely. Route handlers must still
  // gate properly when user_id is required — null user_id = unauthed regardless
  // of why.
  if (!client) return next();

  try {
    const { data, error } = await client.auth.getUser(jwt);
    if (error || !data?.user) {
      // Invalid/expired JWT — leave user_id null, let handlers decide
      return next();
    }
    req.user_id = data.user.id;
    req.user_email = data.user.email;
  } catch (err) {
    // Network error / Supabase down — log and continue unauthed
    console.error('[auth] getUser failed:', err.message);
  }
  next();
});

// ============================================================
// CAP CONFIGURATION
// ============================================================

// AUDIT: Capacity measured in CHARS, not tokens. str.length is native JS,
// avoids rounding, and the char count is ground-truth (tokens are the
// approximation). Convert to tokens only at external-API boundaries.
//
// Safety philosophy: char-to-token ratio varies by content. Plain English is
// ~4 chars/token; token-dense content (code, emoji, non-English, LaTeX) can
// be as low as 3 chars/token. We use 3 as the conservative ratio so the cap
// is safe against token-dense content — not just English. Refreshing early
// is fine; hitting Anthropic's real limit is not.
const CHARS_PER_TOKEN_CONSERVATIVE = 3;
const ANTHROPIC_TOKEN_LIMIT = 200000;  // Claude Sonnet/Opus context window
const MAX_RESPONSE_TOKENS = 4096;      // keep in sync with max_tokens in callModel()
const MAX_RESPONSE_CHARS = MAX_RESPONSE_TOKENS * CHARS_PER_TOKEN_CONSERVATIVE;  // 12288

// Server-owned output contract appended to the A1/A3 system prompt (Taylor-owned,
// NOT in Scott's agent prompt files). Pairs with lib/thinking-stripper.js: the
// model wraps any planning in <thinking>...</thinking>, and the /api/chat stream
// loop strips that range before it reaches the learner or the transcript. This
// is the backstop for reasoning leaking as ordinary answer text (2026-07-21).
const THINKING_STRIP_INSTRUCTION = `

--- OUTPUT FORMAT (system, non-negotiable) ---
Everything you write is shown directly to the learner, verbatim. If you need to
plan, decide which branch you are in, or reason about your approach before
replying, put ALL of that reasoning inside <thinking>...</thinking> tags. Only
text OUTSIDE the tags is sent to the learner. Never let planning, self-directions,
or any reference to your instructions appear outside the tags. Close every
<thinking> tag you open.
--- END OUTPUT FORMAT ---`;

// AUDIT: 500k char cap gives ~33k tokens of real headroom under Anthropic's
// 200k window. Derivation: 500,000 chars ÷ 3 chars/token = ~166k tokens max
// input (at the conservative ratio). Plus 4k response tokens = 170k total,
// which leaves 30k tokens of slop for content that's denser than our 3:1
// estimate (emoji, CJK, LaTeX). DO NOT raise this without rerunning
// tests/live_verify.sh and confirming Anthropic still accepts at the new cap.
const SERVER_CAP_CHARS = 500000;

// ============================================================
// AGENT CONFIGURATION
// ============================================================
//
// AUDIT: Per-agent settings for the 3-agent architecture. Each agent has a
// distinct role and benefits from different generation parameters:
//   - intake (Agent 1): conversational, free-form discovery — high temp
//   - synthesis (Agent 2): structured tool-use output (Gameplan) — LOW temp
//     for reproducibility (snapshot tests) + schema-drift resistance
//   - loop (Agent 3): conversational teaching — high temp
// max_tokens is bounded above by Anthropic's per-model cap.
// AUDIT: Per-agent model selection — A2 synthesis uses Haiku 4.5 (one-shot
// structured-output JSON), ~10x cheaper input + ~3x cheaper output than Sonnet,
// with ~15s latency win. A1/A3 keep the default model (Sonnet currently).
// Verified compatible 2026-05-21 via /claude-api skill: tool_use + tool_choice
// + cache_control: ephemeral patterns are identical; effort/output_config NOT
// supported on Haiku 4.5 (we don't use those for A2 anyway). One Haiku gotcha:
// minimum cacheable prefix is 4096 tokens (vs Sonnet's 2048) — when Scott's
// real A2 prompt lands it should be ≥4096 tokens to trigger prompt caching.
// Per `project_summit_per_agent_model_strategy.md` memory.
const AGENT_CONFIG = {
  intake:    { max_tokens: 4096, temperature: 0.7 },
  // AUDIT: synthesis max_tokens was 2048 until 2026-05-28. Project gameplans
  // (with decomposed_source_material + curriculum) can serialize to ~2048+
  // output tokens; hitting the cap truncates the produce_gameplan tool_use JSON
  // mid-structure → Ajv validation fails → synthesis returns failure and the
  // user must retry (Scott hit this 3× on 2026-05-28, session 913001e5).
  // max_tokens is NOT surfaced to the model, so it gets chopped with no graceful
  // wrap-up — the only fix is enough headroom. Haiku 4.5's real output ceiling
  // is 64K; the non-streaming SDK guard makes ~16K the practical ceiling for
  // this (non-streaming) call, so 8192 is safe. Don't shrink without checking
  // actual gameplan sizes: SELECT output_tokens FROM token_usage WHERE
  // endpoint='synthesis'. See DEBUGGING.md > Three-Agent Synthesis.
  synthesis: { max_tokens: 8192, temperature: 0.1, model: 'claude-haiku-4-5' },
  loop:      { max_tokens: 4096, temperature: 0.7 },
};

// ============================================================
// SESSION LOGGING
// ============================================================
// AUDIT: Sessions are written to disk under summit/v1/sessions/. On Render's
// ephemeral filesystem this means logs are LOST on every redeploy. Acceptable
// for MVP testing; pre-deploy auto-download is planned in the deploy-gate work.
// To switch to persistent storage: replace fs.appendFile/writeFile with a
// database write (Render persistent disk, Supabase, etc.).
// AUDIT: Defaults to a directory next to server.js for local dev.
// On Render with a persistent disk mounted, set SESSIONS_DIR env var
// (e.g. SESSIONS_DIR=/var/data/sessions) so logs survive instance restarts.
// See RISKS.md "Session log loss on Render restart" for context.
const SESSIONS_DIR = process.env.SESSIONS_DIR || path.join(__dirname, 'sessions');
try { fs.mkdirSync(SESSIONS_DIR, { recursive: true }); } catch {}

function sessionMetaPath(id) { return path.join(SESSIONS_DIR, `${id}.meta.json`); }
function sessionLogPath(id) { return path.join(SESSIONS_DIR, `${id}.jsonl`); }

// AUDIT: sessionId comes from the client and is a UUID generated browser-side.
// We sanitize aggressively because it becomes a filename — anything outside
// [a-zA-Z0-9_-] is rejected to prevent path traversal.
function isValidSessionId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(id);
}

function appendMessageToLog(sessionId, role, content, systemPromptChars) {
  const line = JSON.stringify({
    timestamp: new Date().toISOString(),
    role,
    content,
    systemPromptChars,
  }) + '\n';
  fs.appendFileSync(sessionLogPath(sessionId), line, 'utf-8');
}

function upsertMeta(sessionId, testerName, consent, systemPromptChars) {
  const p = sessionMetaPath(sessionId);
  let meta;
  if (fs.existsSync(p)) {
    meta = JSON.parse(fs.readFileSync(p, 'utf-8'));
  } else {
    meta = {
      sessionId,
      testerName: testerName || '',
      consent: !!consent,
      createdAt: new Date().toISOString(),
      lastActivity: null,
      messageCount: 0,
      systemPromptCharsLastSeen: 0,
    };
  }
  // Don't override testerName once set — they entered it once.
  if (!meta.testerName && testerName) meta.testerName = testerName;
  meta.lastActivity = new Date().toISOString();
  meta.messageCount += 2; // one user + one assistant per exchange
  meta.systemPromptCharsLastSeen = systemPromptChars;
  fs.writeFileSync(p, JSON.stringify(meta, null, 2), 'utf-8');
}

// ============================================================
// DEV DRAFT PROMPTS — durable, file-backed
// ============================================================
// A dev draft is a FILE: prompts/<agent>.dev.md. Durable (survives restarts) and
// gitignored, so it only exists on the machine where someone is editing —
// production (deployed from git) has none and always serves the published
// prompts/<agent>.md. The runtime reads the .dev.md when present, so "Save dev
// draft" takes effect on that server immediately; Publish promotes it to the live
// file (+ GitHub) and removes the .dev.md.
const VALID_AGENTS = new Set([
  'agent1', 'agent2', 'agent3', 'agent4',
  // Added 2026-06-03 — admin panel needs editable access for Scott's prompt iteration
  'agent1_returning',      // session 2+ of a project (lighter intake)
  'agent_probe_triage',    // Probe Mode triage (scope/breadth, replaces mislabeled agent3_probe_upward_build)
  'agent3_single_gap',     // Simplified A3 for taste-first (upward-build-on-target-gap)
  // Added 2026-07-22 — two probe MODES the learner picks before the probe (Taylor).
  // Both are Prober variants; Scott authors the real pedagogy (placeholders for now).
  'agent_gapfinder',       // Gap-Finder: quick scope, rough estimates OK, explain-the-process
  'agent_pretest',         // Pre-Test: full practice-test, show-your-work, test/licensure prep (UI hidden 2026-08-17, mode still runs)
  // Added 2026-08-17 — Lecture Mode (dark behind LECTURE_MODE_ENABLED).
  'agent_lecture',         // Lecture Probe: probes ONLY the lecture's assumed_knowledge, never what it teaches
  // Added 2026-06-15 — Probe v2 pipeline prompts (Scott's pedagogy: handoff doc)
  'agent_decomposer',      // Probe v2 Agent 2 — material → diagnostic ground truth
  'agent_prober',          // Probe v2 Agent 3 — the diagnostic conversation
  'agent_scorer',          // Probe v2 Agent 4 — transcript → two reports
  // Added 2026-06-15 — Why Summit standalone-door variant prompts
  'agent1_why_summit',     // Why Summit Agent 1 (intake variant)
  'agent2_why_summit',     // Why Summit Agent 2 (brief variant)
  'agent3_why_summit',     // Why Summit Agent 3 (session variant)
  // Added 2026-06-23 — public Demo Mode standalone pipeline (Scott's demo prompts).
  // Slash keys: the prompt loader resolves prompts/<key>.md via path.join, so these
  // map to prompts/demo/agent*_demo_standalone.md exactly where the files live.
  'demo/agent1_demo_standalone',
  'demo/agent2_demo_standalone',
  'demo/agent3_demo_standalone',
  // Added 2026-07-03 — admin editability + cookie-gated hot-swap for the Fluency +
  // Curriculum Designer prompts. Their lib loaders now honor a dev-draft passed
  // from the server (getDraftPromptForAgent) so Save-draft + DEV mode lets Scott
  // test edits live; learners keep the published file. (agent_master_intake has a
  // slot but no runtime caller yet — Scott's #89 intake/architect split.)
  'agent5',                // Fluency Agent 5 — encoding capture (lib/encoding-record.js)
  'agent_fluency_drill',   // Fluency drill tutor (lib/fluency-drill.js)
  'agent_master_architect',// Curriculum Designer — architect (lib/curriculum-designer.js)
  'agent_master_intake',   // Curriculum Designer — intake (Scott's #89, wiring pending)
  // Added 2026-07-28 (#195 item 10, carried from #186) — the decompose-split Decomposer
  // prompt. curriculum-designer.js already loads it (loadPrompt('agent_master_decomposer.md'))
  // and server.js already resolves its dev-draft (draftDecomposer, ~L1812); registering it
  // here unlocks getDraftPromptForAgent so Scott can dev-draft it in DEV mode. The decompose
  // turn is NOT persisted (persistDesignExchange skips decomposeMode), so NO messages_agent_check label.
  'agent_master_decomposer',// Curriculum Designer — decomposer (decompose-split, dark behind DECOMPOSE_SPLIT_ENABLED)
  // Added 2026-08-20 (#285/#293) — the leaf-triage judge. Scott authored it and saved it
  // to prompt_drafts on 2026-08-20; without this registration the key could not be
  // published or edited through the admin panel at all (the gap agent_transfer_close
  // still has), so his prompt existed and was unreachable. lib/leaf-triage.js reads the
  // PUBLISHED prompts/agent_leaf_triage.md. Not persisted to messages (the triage call
  // is a design-time judge, not a learner turn), so no messages_agent_check label.
  'agent_leaf_triage',      // Leaf triage judge — keep/reject minted leaves (lib/leaf-triage.js)
  // Added 2026-08-21 (#305/#309) — the two prompts Scott still has to publish before a
  // project session can run. Both are ENFORCED PRECONDITIONS: without the file the
  // backend refuses (A3) or skips loudly (Mode 2). Registering them here is what makes
  // the admin panel able to reach them at all — same gap agent_leaf_triage had.
  'agent3_project',         // Project-mode Agent 3 (server.js PROJECT_A3_PROMPT) — draft-aware
  // AUDIT: publish-only. lib/architect-mode2.js loadMode2Prompt() reads the PUBLISHED
  // file and is never handed a dev draft, so "Save dev draft" on this key stores text
  // that no run will ever use. Wire it through getDraftPromptForAgent if Scott needs to
  // test Mode 2 before publishing.
  'agent_master_architect_mode2', // Curriculum Designer — Architect Mode 2 (episode authoring)
  // Added 2026-09-01 (#344) — the PRE-PROBE DESIGN SESSION. Scott's three prompts give
  // a professor publishing a probe the same experience a learner gets before a project:
  // a silent carve, a short design conversation, a compiled plan he confirms.
  // Registering the keys FIRST is item 1 of his ten, and it is the item that has bitten
  // twice already (agent_leaf_triage, agent3_project): without it the prompt cannot be
  // published or edited from the admin panel at all, so Scott authors a file the system
  // has no way to reach.
  'agent_probe_decomposer', // Probe carve on the decompose_source contract (+ per-node seed, depth_target)
  'agent_probe_intake',     // Professor-facing: the door (mode) and the budget
  'agent_probe_architect',  // Compiles propose_scan; display → confirm → publish
]);

function livePromptPath(agent) { return path.join(__dirname, 'prompts', `${agent}.md`); }
function devPromptPath(agent) { return path.join(__dirname, 'prompts', `${agent}.dev.md`); }

// In-memory mirror of the prompt_drafts table (migration 035). Rehydrated from
// the DB at boot (rehydrateDraftCache) and updated on every save/delete, so the
// read path below stays SYNCHRONOUS — the hot chat path and probe pipeline never
// await a DB round-trip. The DB is the durable source of truth; this is the fast
// read. AUDIT: single-instance assumption — if Render ever scales to >1 web
// instance, a save on instance A won't appear in B's cache until B restarts.
// Same assumption the file-based SESSIONS_DIR path already makes; fine at current
// scale. To make multi-instance-safe, switch readDevDraft to an awaited DB read.
const _draftCache = new Map();

// Load all saved drafts into _draftCache. Called once at boot. Fail-safe: if the
// DB read errors (db.getAllDrafts catches → []), the cache stays empty and every
// browser falls back to the live prompt — a safe degrade, never a crash.
async function rehydrateDraftCache() {
  if (!db.isEnabled()) return;
  const drafts = await db.getAllDrafts();
  for (const d of drafts) _draftCache.set(d.agent, d.content);
  return drafts.length;
}

// Test-only: seed (or clear, with content === null) one agent's entry in the draft
// cache, so the draft-gating contract test can prove a saved draft does NOT reach a
// non-opted-in browser WITHOUT touching the real prompt_drafts table or writing a
// prompts/<agent>.dev.md file. Requires db.isEnabled() — pair with db.__setMockClient.
// Production code never calls this.
function __seedDraftForTest(agent, content) {
  if (content === null) _draftCache.delete(agent);
  else _draftCache.set(agent, content);
}

// The dev draft for an agent, or null if none. DB-backed via the in-memory cache
// when Supabase is configured; falls back to the local prompts/<agent>.dev.md
// file for local dev with no DB (where the filesystem is durable anyway).
function readDevDraft(agent) {
  if (db.isEnabled()) return _draftCache.has(agent) ? _draftCache.get(agent) : null;
  try { return fs.readFileSync(devPromptPath(agent), 'utf8'); }
  catch (e) { return null; }
}

// NOTE: there used to be a loadActivePrompt(agent) here — draft-if-present, else
// live, with NO notion of who is asking. It was DELETED 2026-08-05, not just
// unused: every prompt that reaches a learner must be resolved against a specific
// browser's opt-in, and an un-gated loader sitting in scope is exactly how the
// probe pipeline ended up serving unpublished drafts to real learners. Use
// loadActivePromptFor(optedIn, agent) below, or getDraftPromptForAgent(req, agent).

// Per-browser draft opt-in. A saved dev draft lives in ONE global file
// (prompts/<agent>.dev.md), but only a browser that has explicitly opted in by
// saving a draft (the summit_draft_optin cookie) gets it served as its system
// prompt. Every other browser — testers, Scott, anyone — keeps getting the
// published prompts/<agent>.md. The cookie is intentionally non-sensitive: it
// only toggles draft-vs-live for THIS browser and never exposes draft text
// (draft content stays behind the admin password at GET /api/prompt/draft), so
// a forged cookie buys an attacker nothing but the draft's runtime behavior.
function browserOptedIntoDrafts(req) {
  const raw = req.headers.cookie || '';
  // AUDIT: Minimal cookie parse — no cookie-parser dependency. The token match
  // is anchored on `;`/start/end so summit_draft_optin_x=1 can't false-match.
  return /(?:^|;\s*)summit_draft_optin=1(?:\s*;|\s*$)/.test(raw);
}

// Used by /api/chat (A1/A3) + synthesis (A2): returns the dev draft to swap in, or
// null → caller falls back to the live file. The draft is served ONLY to a browser
// that opted in (see browserOptedIntoDrafts); all other requests get live.
function getDraftPromptForAgent(req, agent) {
  if (!VALID_AGENTS.has(agent)) return null;
  if (!browserOptedIntoDrafts(req)) return null;
  return readDevDraft(agent);
}

// Resolve a whole prompt STRING for a caller that has already decided whether the
// requesting browser is opted into drafts: draft if opted in and one exists, else
// the published file. The sibling of getDraftPromptForAgent (which returns
// draft-or-null and reads the cookie itself).
//
// Takes the opt-in as a BOOLEAN, not a req, so a background job (runDecomposeJob)
// can capture the flag at fire time and still resolve correctly after its request
// object is gone.
//
// AUDIT: `optedIn` false is the safe direction — the learner sees published
// pedagogy. Never default it to true, and never resolve a learner-facing prompt
// without an opt-in in hand: that was the 2026-08-03 probe-pipeline bug, where
// agent_prober, agent_gapfinder, agent_pretest, agent_scorer and agent_decomposer
// all ran unpublished drafts for real learners, with no publish step and no signal.
function loadActivePromptFor(optedIn, agent) {
  const draft = optedIn && VALID_AGENTS.has(agent) ? readDevDraft(agent) : null;
  return draft ?? fs.readFileSync(livePromptPath(agent), 'utf8');
}

// ============================================================
// RATE LIMITING
// ============================================================

// AUDIT: Rate limiter protects API credits from abuse. 30 requests per minute
// per user is generous for a study chatbot. If testers hit this limit during
// normal use, increase windowMs or max. If deploying behind a reverse proxy
// (Railway, Render), set app.set('trust proxy', 1) so the limiter sees real IPs.
//
// PER USER, NOT PER IP (Taylor, ruling #91, 2026-10-05). A classroom on campus wifi
// reaches us from ONE public IP, so a per-IP 30/min was shared by every student in
// the room and the class stalled on 429s a minute into a probe. Signed-in requests
// are keyed by req.user_id; only signed-out requests fall back to the IP.
// AUDIT: this depends on the auth middleware (above, "AUTH MIDDLEWARE") running
// BEFORE these app.use lines so req.user_id is already set. Move the limiter above
// it and every request silently falls back to the shared IP key again.
// AUDIT: req.user_id comes from a VERIFIED Supabase JWT (or the test-only header,
// inert in production), so a client cannot mint fresh keys to dodge the limit
// without minting real accounts.
// AUDIT: the IP fallback goes through ipKeyGenerator (express-rate-limit 8.x) so
// IPv6 clients are bucketed by /56 subnet rather than by single address — without
// it one IPv6 host can rotate addresses and skip the limit, and v8 warns at boot.
// The 'user:'/'ip:' prefixes keep the two key spaces from ever colliding.
// SHARED by apiLimiter and feedbackLimiter (exported for the verify test) — one rule
// for "who is this request" so the limiters cannot drift apart again.
function userOrIpRateLimitKey(req) {
  return req.user_id ? `user:${req.user_id}` : `ip:${ipKeyGenerator(req.ip)}`;
}
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // 30 requests per minute per signed-in user (per IP when signed out)
  keyGenerator: userOrIpRateLimitKey,
  message: { error: 'Too many requests. Please wait a moment and try again.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Demo Mode mint limiter — POST /api/demo/start is PUBLIC and unauthenticated,
// and a minted demo session leads to uncharged Anthropic spend via /api/chat.
// Cap mints per IP so the open endpoint can't be used to burn API credit at
// scale. Validation-phase basic protection only — harder caps (per-session turn
// cap, captcha, etc.) deferred post-validation (Taylor 2026-06-23). Per-turn
// rate is already covered by apiLimiter on /api/chat.
const demoLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 5,                   // 5 demo sessions started per 10 min per IP
  message: { error: 'Too many demo sessions started. Please wait a few minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Apply rate limiting to all API routes that cost money
app.use('/api/chat', apiLimiter);
app.use('/api/session/summary', apiLimiter);
app.use('/api/session/score', apiLimiter);
app.use('/api/session/continue-summary', apiLimiter);

// Stricter limiter for /api/courses/join — defends against join-code
// enumeration. With a 6-char/31-char-alphabet code (~887M combos) plain
// brute-force is impractical anyway, but a tight limit is cheap defense in
// depth. skipSuccessfulRequests=true means a legitimate join never burns
// the budget. 10 failures per 5 min per IP ≈ 2880 guesses/day at the cap.
const joinLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  message: { error: 'Too many join attempts. Try again in a few minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/courses/join', joinLimiter);

// Feedback box limiter — POST /api/feedback is PUBLIC (a signed-out user hitting a
// bug is still a report worth having), writes a DB row and sends an email, so it is
// exactly the shape that gets used to spray somebody's inbox. 5 per 10 min is far
// above any honest use: nobody files six bug reports in ten minutes.
//
// PER USER, IP ONLY WHEN SIGNED OUT (2026-10-05, same rule as ruling #91). Per IP,
// a classroom on campus wifi shared those 5 — the sixth student to report a bug in
// a pilot session was refused. Signed-out reports still share their IP's budget,
// which is the spray case this limiter exists for.
// The options are a named, exported object so a test can build THIS limiter in a
// plain express app (it is skipped under the test-auth flag, which is the only way
// a test can be a signed-in user here). See
// tests/verify/feedback-limit-shared-by-classroom.test.js.
const feedbackLimiterOptions = {
  windowMs: 10 * 60 * 1000,
  max: 5,
  keyGenerator: userOrIpRateLimitKey,
  // Off under the test-auth flag, which crashes boot in production
  // (assertNoBackdoorsInProduction) — so this can never loosen the live limit.
  // Without it the endpoint's own unit tests share one IP and trip the cap.
  skip: () => process.env.SUMMIT_TEST_AUTH === '1' && process.env.NODE_ENV !== 'production',
  message: { error: 'Thanks — that is a lot of reports. Please try again in a few minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
};
const feedbackLimiter = rateLimit(feedbackLimiterOptions);
app.use('/api/feedback', feedbackLimiter);

// The result-screen face rating (2026-09-30, CS111 pilot) gets its OWN, looser limit.
// feedbackLimiter's 5 per 10 min per IP is right for a free-text inbox and wrong for
// a classroom: sixty students behind one campus IP would be refused after five.
// AUDIT: the abuse surface is rows in user_reports plus one email per rating that
// carries text — 300 per IP per 10 min bounds both.
const ratingLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 300,
  skip: () => process.env.SUMMIT_TEST_AUTH === '1' && process.env.NODE_ENV !== 'production',
  message: { error: 'Thanks — please try again in a few minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/rating', ratingLimiter);


// AUDIT: Stricter limiter for the admin prompt editor. skipSuccessfulRequests means
// only failed responses (401 wrong password, 500 errors) count against the budget —
// legitimate admin editing (200 responses) does NOT burn the limit. 10 failures per
// 15 min per IP makes password brute-force effectively impossible: even at the cap,
// an attacker gets 960 guesses/day, which is nothing against a 20+ char random password.
// If this ever locks YOU out (wrong password typed 10 times), wait 15 min or restart
// the server (in-memory counter — resets on restart).
const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  skipSuccessfulRequests: true, // only 4xx/5xx responses count against the limit
  message: { error: 'Too many failed admin attempts. Try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// AUDIT: Mount draft-status BEFORE the broad adminLimiter so cookie-based
// status checks (called by every chat-page load) don't burn the admin
// rate-limit budget. Express matches in registration order — this handler
// sends a response and never falls through to the limiter middleware.
// No password check: the cookie itself is the auth (only a browser that
// already saved a draft will have the matching id), and the response is
// a single boolean — no sensitive payload to leak.
app.get('/api/prompt/draft-status', (req, res) => {
  // Which agents have a dev draft FILE on this server. No auth needed — file
  // existence only, no content. `active` (any draft) is kept for index.html's banner;
  // the admin page reads the per-agent fields.
  const status = { active: false };
  for (const agent of VALID_AGENTS) {
    if (readDevDraft(agent) !== null) {
      status[agent] = { active: true };
      status.active = true;
    }
  }
  res.json(status);
});

// Covers /api/prompt (GET + POST), /api/prompt/publish, /api/prompt/draft,
// and /api/prompt/original. Excludes /api/prompt/draft-status (registered above).
app.use('/api/prompt', adminLimiter);
// The ops page lives OUTSIDE /api/admin/* so the A3 sweep's invariant stays literally
// true — everything under /api/admin really does require the admin password. Moving it
// out also moved it off the /api/admin limiter mount, so the limiter comes with it.
//
// AUDIT: this line is load-bearing, not tidiness. checkOpsAccess deliberately accepts a
// SHORT credential (OPS_PASSWORD), and the only thing bounding guesses against it is
// this 10-per-15-minutes cap. Delete this mount and a 7-character password becomes
// brute-forceable. Same reason /api/prompt is mounted above: DRAFT_PASSWORD is weaker
// than the admin password too.
app.use('/api/ops', adminLimiter);

// ============================================================
// FILE UPLOAD — session-based file storage
// ============================================================

// AUDIT: Uploaded file content is stored in server memory, keyed by session ID.
// Files disappear on server restart. This is intentional for v1 — no persistence.
// When switching to RAG later, replace this in-memory store with vector DB storage.
// The sessionFiles map will grow unbounded if sessions are never cleaned up.
// For 5-10 testers this is fine. At scale, add a TTL or cleanup interval.
const sessionFiles = new Map();

// Max extracted text: ~50k chars ≈ 12k tokens. Enough for ~50 pages of notes.
// AUDIT: If users hit this limit, they need RAG (retrieval), not a bigger cap.
// Increasing this cap inflates every API call's cost for the whole conversation.
// MAX_TEXT_LENGTH caps per-file parsed text. Bumped 50000 → 200000 on 2026-05-27
// to fit Summit's own source files (server.js is 179K) for the verify-AI-code
// project's triage skill. Opus 4.7 has 1M context, so 200K per file × a few files
// is well within budget. The cap still protects against runaway large pastes.
const MAX_TEXT_LENGTH = 200000;

// Max upload file size: 10MB raw. Most PDFs/PPTX under 50 pages are well under this.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// Supported text file types and their extractors
const TEXT_EXTENSIONS = ['.txt', '.md', '.csv'];
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];

// Source-code files. PILOT_SCOPE blocker #1: Reynolds' intro-CS exams include
// code-based questions, and a `.py` / `.java` / `.sql` file used to fall through
// to the final `Unsupported file type` leg. Nothing else was needed to read them
// — a source file IS plain UTF-8 text, so they join the branch `.txt` already
// used rather than getting a parser of their own.
//
// AUDIT — WHY THERE IS NO SANITIZING HERE, AND WHY ADDING SOME WOULD BE A BUG.
// An uploaded file is never executed: the buffer becomes a STRING, and the only
// two places it goes are (a) a `<textarea>.value` on the professor's review page
// (public/probe-text-review.html:222) and (b) a model prompt. It is never eval'd,
// never require'd, and never assigned through innerHTML — verified 2026-08-31.
// So there is nothing here to escape, and escaping WOULD corrupt the exam:
// `#include <vector>`, `a < b`, and `List<String>` all become nonsense. If a
// future edit ever renders source text as HTML, THAT render is where escaping
// belongs — this function must keep returning the file's bytes verbatim.
// (Prompt injection via uploaded text is a real standing concern, but it is
// identical for .txt and .pdf and is not changed by this list.)
const CODE_EXTENSIONS = [
  '.py', '.java', '.c', '.h', '.cpp', '.cc', '.hpp', '.cs', '.js', '.jsx',
  '.ts', '.tsx', '.go', '.rb', '.rs', '.php', '.swift', '.kt', '.scala',
  '.r', '.m', '.pl', '.lua', '.sh', '.sql', '.json', '.yaml', '.yml',
  '.xml', '.html', '.css', '.ipynb',
];

// The single list of extensions read straight off the wire as UTF-8 text.
const READABLE_TEXT_EXTENSIONS = [...TEXT_EXTENSIONS, ...CODE_EXTENSIONS];

// Human-readable extension list for the refusal message. Kept short on purpose —
// naming all 35 would bury the point.
const SUPPORTED_TYPES_SENTENCE =
  '.pdf, .docx, .pptx, .txt, .md, .csv, and source-code files ' +
  '(.py, .java, .c, .cpp, .js, .sql, and similar)';

// The professor-facing sentence for a file type Summit cannot read.
//
// AUDIT — WHAT MAY AND MAY NOT CROSS THIS BOUNDARY (Taylor ruled 2026-08-31:
// a detail is fine "if it doesn't give a hacking clue"). What crosses: the
// rejected extension and the supported-type list — both already public in the
// upload control's `accept=` attribute, so this reveals nothing new. What must
// NEVER cross: parser error text, module names, stack frames, or filesystem
// paths. Those stay in console.error, server-side. Note this takes only the
// EXTENSION off the name, never echoing the caller-controlled filename back.
function unsupportedFileTypeMessage(filename) {
  const ext = path.extname(filename || '').toLowerCase();
  const named = ext ? `${ext} files` : 'files without an extension';
  return `Summit cannot read ${named}. Send the exam as ${SUPPORTED_TYPES_SENTENCE} ` +
    `— or paste the text directly. If it is a Word .doc, open it and "Save As" .docx; ` +
    `if it is a .zip, upload the individual files.`;
}

async function extractTextRaw(buffer, filename) {
  const ext = path.extname(filename).toLowerCase();

  if (READABLE_TEXT_EXTENSIONS.includes(ext)) {
    return buffer.toString('utf-8');
  }

  if (ext === '.pdf') {
    // AUDIT: pdf-parse 2.x — must instantiate PDFParse and call getText(); the
    // 1.x callable-module API no longer exists. destroy() frees the worker/buffers.
    // Image-scanned PDFs still yield empty text (no OCR) — caller treats empty
    // source as source_material_required, see /api/probe/v2/configure.
    const parser = new PDFParse({ data: buffer });
    try {
      const data = await parser.getText();
      return data.text;
    } finally {
      await parser.destroy();
    }
  }

  if (ext === '.docx') {
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  if (ext === '.pptx') {
    // AUDIT: officeparser.parseOffice works on buffers for pptx, docx, xlsx.
    // If it fails on certain pptx files, check if the file uses embedded images
    // for text (common in heavily designed slides) — those won't be extracted.
    //
    // AUDIT: officeparser v6 resolves an OBJECT ({ type, metadata, content,
    // attachments, toText }), NOT the plain string earlier majors returned.
    // Returning it straight through made every .pptx look empty downstream and
    // told the professor their slides were images (see the 2026-08-28 fix and
    // tests/unit/extract-text-pptx.test.js). Read .toText() when the library
    // offers it, and keep the string case working so a downgrade inside the
    // `^6.0.7` range does not re-break this.
    const parsed = await officeparser.parseOffice(buffer);
    if (typeof parsed === 'string') return parsed;
    if (parsed && typeof parsed.toText === 'function') return parsed.toText();
    if (parsed && typeof parsed.content === 'string') return parsed.content;
    throw new Error(
      `officeparser returned an unreadable shape for ${ext} (${typeof parsed}) — its API changed`,
    );
  }

  // AUDIT: tagged with `.code` and `.detail` so a call site can tell "the
  // professor sent the wrong kind of file" (his to fix, say so) apart from "a
  // parser library broke" (ours to fix, stays internal). Before this they were
  // the same anonymous Error and both surfaced as a bare `could_not_read_file`,
  // which is exactly why blocker #1 read as a mystery. Keep the message prefix
  // — tests/unit/extract-text.test.js pins it.
  const err = new Error(`Unsupported file type: ${ext || '(none)'}`);
  err.code = 'unsupported_file_type';
  err.detail = unsupportedFileTypeMessage(filename);
  throw err;
}

// The invariant every caller of extractText relies on: it resolves a STRING or
// it throws. Nothing in between.
//
// WHY THIS WRAPPER EXISTS: twice now a parser library has silently changed its
// return shape under a caret range (pdf-parse 1.x -> 2.x, officeparser 5 -> 6).
// Both times the wrong type did NOT crash — `unusableSourceReason` coerces a
// non-string to '' and then reports "no readable text", which reads to the
// uploader as an accusation about THEIR file. Failing loudly here converts that
// silent, misleading rejection into a 400 could_not_read_file with the real
// cause in the server log, at every call site at once.
async function extractText(buffer, filename) {
  const text = await extractTextRaw(buffer, filename);
  if (typeof text !== 'string') {
    throw new Error(
      `extractText produced ${typeof text} for ${filename} — a parser library changed its return shape`,
    );
  }
  return text;
}

// Minimum trimmed chars a PDF must yield before we believe it has a real text
// layer. A photographed/scanned chapter often extracts a handful of page
// numbers and running heads, which sails past a bare !trim() check.
// AUDIT: PDF-only on purpose — a legitimately tiny .txt/.docx/.pptx must not
// be rejected. Raising this floor starts rejecting real one-page PDFs.
const MIN_PDF_TEXT_LENGTH = 200;

// The binary-content floor for the readable-text leg. Everything in
// READABLE_TEXT_EXTENSIONS is read with buffer.toString('utf-8') and has NO
// parser to reject foreign bytes, so before this an .exe renamed .txt became
// non-empty "source material", passed this guard, and was carved at full Opus
// cost — with the failure then reported as though the professor's document were
// the problem. (.pdf/.docx/.pptx never had the hole: their parsers refuse a
// foreign container outright. See tests/unit/upload-hardening-l6.test.js, which
// characterized this before it was closed.)
//
// WHAT COUNTS AS NON-TEXT, AND WHY IT IS NOT JUST U+FFFD. A lossy utf-8 decode
// leaves U+FFFD, and the obvious check is "too many of those". That check MISSES
// A REAL .exe: a PE header is ~75% NUL bytes, and NUL is perfectly valid utf-8,
// so a measured DOS stub scores 11% on replacement characters alone and sails
// straight through. Measured while building this — the fixture in
// tests/unit/binary-upload-guard.test.js is that exact header. So the numerator
// is U+FFFD PLUS NUL and the other C0 control characters, excluding tab,
// newline and carriage return. Real documents contain none of those, so
// widening it this way adds no false-positive risk; the same header scores 92%.
//
// WHAT DOES AND DOES NOT SIT SAFELY UNDER THE FLOOR — measured, not assumed:
//   .exe / binary                     92%   refused
//   UTF-16LE text (ASCII content)     50%   REFUSED — see the AUDIT below
//   Windows-1252 accented exam         4%   accepted
//   clean UTF-8                        0%   accepted
//
// AUDIT — UTF-16 IS THE KNOWN FALSE REFUSAL, AND IT IS NOT HYPOTHETICAL. A
// UTF-16LE file with ASCII content is ~50% NUL bytes, so it trips this guard.
// That is what SSMS writes for .sql by default, what Notepad's "Unicode" option
// writes for .txt, and what Excel's "Unicode Text" export writes. Such a file is
// genuinely unreadable as utf-8 and the refusal message does tell the professor
// to re-save as UTF-8 — so this is a correct refusal, not a crash — but it is a
// real document being turned away, which is the expensive failure per Taylor's
// ruling. THE FIX IF IT BITES: sniff the BOM (FF FE / FE FF) in extractTextRaw's
// readable-text leg and decode as 'utf16le' instead, which converts the refusal
// into a successful upload. Not done here: it is a change to what extraction
// ACCEPTS, not to this guard, and it wants its own decision.
//
// AUDIT — WHICH WAY THIS THRESHOLD SHOULD ERR, AND WHY. 0.20 sits far above real
// accented text and far below binary ON PURPOSE. A false refusal blocks a real
// professor's upload, which is the expensive failure; what the guard prevents is
// one wasted carve and a misleading error. LOWER THIS AND YOU START REFUSING
// REAL EXAMS. Taylor ruled the floor 2026-09-09.
const BINARY_NON_TEXT_RATIO = 0.20;

// Is one character 'non-text'? U+FFFD (an unmappable byte), NUL, or a C0
// control other than tab / newline / carriage return.
//
// AUDIT - WHY THIS IS ARITHMETIC AND NOT A REGEX. The natural way to write this
// is a character class, and it was written that way first. Two problems, both
// silent: (a) a literal U+FFFD in the class survives only while every tool
// touching this file agrees it is UTF-8, and one save as CP1252 turns it into
// mojibake and switches HALF THIS GUARD OFF with no error and no failing test;
// (b) the escapes for the control characters kept getting round-tripped back
// into real control bytes by ordinary tooling while this was being written,
// which is the same failure wearing a different hat. Comparing code points
// cannot be mangled by an encoding change, so it is the version that survives.
// A module-level /g regex would also have carried a mutable lastIndex, which is
// a third silent trap for anyone who later reaches for .test() instead of
// .match(). None of those exist here.
function isNonTextCharCode(code) {
  if (code === 0xFFFD) return true;          // unmappable byte from a lossy decode
  if (code === 9 || code === 10 || code === 13) return false; // tab, newline, CR
  return code < 32;                          // NUL and the rest of C0
}

// Below this many characters the ratio is noise — one bad byte in a 3-char file
// is 33% — and the standing rule that a legitimately tiny .txt is valid still
// holds. [ASSUMED] 32 is a plumbing default, not a measured value.
const MIN_BINARY_SAMPLE = 32;

// looksLikeBinary — does this decoded string carry more non-text characters than
// any real document would? PURE. Readable-text leg only; the caller scopes it.
function looksLikeBinary(trimmed) {
  if (trimmed.length < MIN_BINARY_SAMPLE) return false;
  let nonText = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    if (isNonTextCharCode(trimmed.charCodeAt(i))) nonText += 1;
  }
  // STRICTLY greater, not >=, and the boundary test pins it: exactly at the
  // floor is ACCEPTED. That direction is the err-toward-accepting ruling.
  return nonText / trimmed.length > BINARY_NON_TEXT_RATIO;
}

// Classify an extraction result as unusable. Returns a user-facing reason
// string, or null when the text is fine.
//
// AUDIT: this is the only thing standing between an image-only PDF and a
// session whose "source material" is the empty string. Before this guard both
// upload paths returned success with charCount 0 — the failure was completely
// silent to the user. Keep all three extractText call sites routed through it.
function unusableSourceReason(text, filename) {
  const ext = path.extname(filename || '').toLowerCase();
  const trimmed = typeof text === 'string' ? text.trim() : '';
  const isPdf = ext === '.pdf';

  if (!trimmed || (isPdf && trimmed.length < MIN_PDF_TEXT_LENGTH)) {
    const name = filename || 'That file';
    if (isPdf) {
      return `${name} looks like a scanned or photographed PDF — its pages are images, ` +
        `so there is no text for Summit to read. Run it through OCR first ` +
        `(Adobe Acrobat's Scan & OCR, or upload it to Google Drive and open it ` +
        `with Google Docs), then upload the OCR'd copy.`;
    }
    // AUDIT: .pptx/.docx hit this for the same underlying reason as a scanned
    // PDF — text baked into embedded images (see the officeparser AUDIT in
    // extractText). A bare "no readable text" is a dead end there, so name the
    // cause and give the same next step. Plain .txt/.md/.csv genuinely just
    // are empty, so they get the plain sentence.
    if (ext === '.pptx' || ext === '.docx') {
      return `${name} had no readable text — its content is probably baked into ` +
        `images rather than real text (common in image-heavy slides and scans). ` +
        `Export or OCR it to a text-based file, then re-upload.`;
    }
    return `${name} contained no readable text.`;
  }

  // The binary check runs AFTER the empty/scan check on purpose, so an empty
  // file keeps its own wording rather than being told it looks like a program.
  // Scoped to the readable-text leg: those extensions are the only ones with no
  // parser between the wire and the string.
  if (READABLE_TEXT_EXTENSIONS.includes(ext) && looksLikeBinary(trimmed)) {
    const name = filename || 'That file';
    // The likeliest reader of this sentence is a professor with an encoding
    // problem, not someone renaming an .exe — so it names the encoding fix
    // first and the wrong-file case second.
    return `${name} does not look like text — most of it could not be read as ` +
      `characters. If it is a real document with accents or special characters, ` +
      `re-save it as UTF-8 and upload it again. If it is a program, image, or ` +
      `archive that was renamed, send the original document instead.`;
  }
  return null;
}

// GET /supabase-config.js — which Supabase project the browser signs in to, taken from
// this server's own SUPABASE_URL so page and server can never name different projects.
// Every page loads it first thing in <head>. See lib/supabase-public-config.js.
// AUDIT: must stay ABOVE express.static and must stay public (no auth) — the sign-in
// page itself needs it before anyone is signed in.
// AUDIT: no-store, because a cached copy from before an env change would pin the browser
// to the old project — the exact mismatch this route exists to prevent.
app.get('/supabase-config.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(renderSupabaseConfigScript());
});

// Serve static files (index.html, intro.html, etc.) from the public folder
// HTML is served with no-cache (2026-08-20). Not a performance decision: three
// separate "the fix didn't ship" rounds turned out to be the browser holding an
// older copy of probe.html while the file on disk was correct, which is expensive
// to diagnose because it looks exactly like a bug in the code you just changed.
// Assets keep their normal caching; only the documents revalidate.
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  },
}));

// ============================================================
// API KEY CHECK
// ============================================================

// AUDIT: If switching to Vertex AI (Google Cloud) or AWS Bedrock, this check
// and the Anthropic client initialization below will need to change.
// Vertex AI uses Google Cloud auth (service account JSON), not an API key.
// AWS Bedrock uses IAM credentials, not an API key.
// See DEBUGGING.md for details on switching API providers.
function hasApiKey() {
  // AUDIT: TEST_MOCK_ANTHROPIC=1 short-circuits API-key checks across every
  // hasApiKey() call site (chat, summary, continue-summary, audit endpoints).
  // Without this, endpoints 503 BEFORE reaching their mock-mode branches and
  // the deploy gate requires a real ANTHROPIC_API_KEY in the env to pass —
  // which makes the gate environment-dependent and silently flakes in any
  // clean shell. The real Anthropic client init at L320 gates on
  // ANTHROPIC_API_KEY directly (not on this function), so mock mode never
  // tries to call the real SDK.
  if (process.env.TEST_MOCK_ANTHROPIC === '1') return true;
  return process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY !== 'your-api-key-here';
}

// How many times the SDK re-sends a request that came back 408/409/429/5xx
// before the error reaches our code. The SDK's own backoff does the waiting:
// exponential from 500ms, capped at 8s, 25% jitter, and it obeys a
// `retry-after` / `retry-after-ms` header over its own schedule when Anthropic
// sends one (node_modules/@anthropic-ai/sdk/client.js, retryRequest).
//
// AUDIT: the SDK DEFAULT is 2, and until 2026-09-19 this client never set the
// option — so a 429 burst had three total attempts before the learner saw
// "Too many requests" mid-conversation and lost the turn.
//
// AUDIT: HOW LONG 4 RETRIES ACTUALLY TAKE IS NOT BOUNDED BY US. Against the
// SDK's own schedule the added wait is ~7.5s. But retryRequest applies a
// `retry-after` / `retry-after-ms` header VERBATIM — `await sleep(timeoutMillis)`
// with no clamp (client.js:380-407) — so under real burst load the wait is four
// times whatever Anthropic asks for, which can be tens of seconds each. The
// learner sees a dead cursor for all of it: this branch is not heartbeated
// (startSseHeartbeat has one call site, the A2 synthesis path), and the client
// has no AbortController on the chat fetch. That exposure is ACCEPTED, not
// solved — a stalled turn that eventually answers beats a dropped one — but it
// is the reason not to raise this number without first measuring what
// Anthropic's retry-after actually says at 50-100 concurrent learners.
//
// AUDIT: this covers a 429/529 returned BEFORE the stream opens, which is the
// shape a rate-limit burst takes. It does NOT cover a connection that dies
// mid-stream — by then bytes are already on the learner's screen and a retry
// would restart generation, duplicating text. That gap is real and unhandled.
//
// AUDIT: applied per-request at the /api/chat call site ONLY, never on the
// client. See ANTHROPIC_CLIENT_OPTIONS below for why a global bump was reverted:
// every other consumer of anthropicClient either wraps it in its own retry loop
// (which multiplies) or calls it once per page in a serial loop (which adds up).
// The chat stream is the one path with no outer loop and a learner mid-sentence.
const CHAT_STREAM_MAX_RETRIES = 4;

// Hoisted out of the `new Anthropic(...)` call ONLY so a unit test can assert
// what the client is built with, without the assertion depending on whether the
// machine running it happens to have ANTHROPIC_API_KEY set.
//
// AUDIT: this object holds the live API key, so it is NOT exported. The test
// reads ANTHROPIC_CLIENT_OPTION_KEYS below instead — the key names alone are
// all it needs to prove maxRetries is absent, and exporting the object itself
// would put the key on server.js's public module surface where any future
// config dump or error serializer would print it.
//
// AUDIT: maxRetries is deliberately ABSENT here, leaving the SDK default of 2
// for every caller. It was set to 4 globally for about an hour on 2026-09-19 and
// reverted: `anthropicClient` is shared, and four of its consumers wrap it in
// their OWN retry loops (A4 scoring 2x, A2 synthesis 2x, the probe Scorer 3x),
// so a global bump MULTIPLIES rather than adds -- 3 x 5 = 15 HTTP attempts on the
// Scorer. Worse, lib/ocr.js calls it once PER PAGE, serially, up to PAGE_CEILING
// = 50 pages, inside a synchronous upload request: at 4 retries a rate-limited
// burst could hold a professor's upload open for roughly six extra minutes where
// it used to fail cleanly. The budget now lives at the ONE call site that needed
// it (the /api/chat stream) -- see CHAT_STREAM_MAX_RETRIES.
const ANTHROPIC_CLIENT_OPTIONS = {
  apiKey: process.env.ANTHROPIC_API_KEY,
};
const ANTHROPIC_CLIENT_OPTION_KEYS = Object.keys(ANTHROPIC_CLIENT_OPTIONS);

// Only create the Anthropic client if we have a real API key
let anthropicClient = null;
// (The local Ollama provider that used to be swapped in here was deleted
// 2026-09-26, ruling #59. Anthropic is the only provider.)
if (hasApiKey()) {
  anthropicClient = new Anthropic(ANTHROPIC_CLIENT_OPTIONS);
}

// Test-only: override the Anthropic client with a mock. Pass null to clear.
// Mirrors __setMockStripeClient — lets endpoints that call
// anthropicClient.messages.create directly (e.g. /api/session/score, which has
// no TEST_MOCK_ANTHROPIC short-circuit of its own) be driven end-to-end in
// tests. Guarded in production by assertNoBackdoorsInProduction.
function __setMockAnthropicClient(mockClient) {
  anthropicClient = mockClient;
}

// ============================================================
// PROMPT LOADING
// ============================================================

// Reads the system prompt fresh on every request so edits via SSH
// take effect immediately without restarting the server
function loadSystemPrompt() {
  // AUDIT: If prompt.md is missing, this will crash.
  const promptPath = path.join(__dirname, 'prompt.md');
  return fs.readFileSync(promptPath, 'utf-8');
}

// ============================================================
// MODEL CALL (the one function to swap when changing providers)
// ============================================================

// AUDIT: This is the single abstraction point for the LLM provider.
// To switch from Anthropic direct to Vertex AI or Bedrock:
//   1. Change the client initialization above (line ~34)
//   2. Change this function (method names and params may differ)
//   3. The streaming workaround below (toReadableStream) may not exist on
//      other SDKs — test streaming thoroughly after any provider swap
//   4. If switching to Vertex AI, also update the route's ReadableStream
//      parser — Vertex may send chunks in a different format
// Returns a streaming response from the Anthropic API.
//
// AUDIT: Uses messages.create({ stream: true }) instead of messages.stream().
// messages.stream() returns a MessageStream with a custom async iterator that
// hangs inside Express 5 route handlers on Node 24. The create() variant
// returns a raw Stream whose toReadableStream() works reliably.
// If Node or the SDK is upgraded, test whether messages.stream() works again.
async function callModel(systemPrompt, messages, options = {}) {
  // (The Probe v2 Prober's test mock moved to streamModel below, 2026-09-26 — the
  // Prober reads turns now, not this raw stream.)
  // AUDIT: options.model was IGNORED here until 2026-08-12, so every caller that
  // passed one silently ran on process.env.MODEL instead. callModelWithTool has
  // always honored it (see its resolution order), so half the codebase's model
  // config worked and half was dead — and the dead half included the Prober /
  // Gap-Finder, which recorded claude-sonnet-4-6 in token_usage for every session
  // while agent_models claimed (verified: true) it ran claude-haiku-4-5.
  // Resolution order matches callModelWithTool: explicit call-site override first,
  // then env, then the default.
  // AUDIT: only lib/probe-v2.js passes options.model into THIS function today
  // (fluency-drill, curriculum-designer and both probe-chat phases pass tools /
  // max_tokens only), so this fix changes exactly one agent's model.
  const model = options.model || process.env.MODEL || 'claude-opus-4-6';

  // AUDIT: max_tokens controls the maximum response length.
  // Default 4096 is generous for a single conversational response.
  // Override via options.max_tokens for call sites with different caps.
  //
  // AUDIT: temperature is only set if explicitly provided via options. The
  // SDK's default suits conversational chat (Agents 1 and 3); Agent 2 uses
  // callModelWithTool which pulls temperature from AGENT_CONFIG.synthesis.
  //
  // AUDIT: System prompt is passed as an array with cache_control so
  // Anthropic caches it across messages in the same session. The system
  // prompt (~5k tokens) is identical on every call — caching saves ~90%
  // on that portion after the first call. cache_control goes on the last
  // block of the content you want cached.
  // AUDIT: Top-level cache_control (2026-07-31) caches the CONVERSATION, not just
  // the system prompt. Anthropic auto-places this breakpoint on the last cacheable
  // block in the request — i.e. the newest turn — so the entire prior transcript is
  // re-read at ~10% of input price instead of full price on every turn.
  // Without it, per-turn cost grows linearly with turn count and total session cost
  // grows QUADRATICALLY: a 68-turn session paid ~300k uncached input tokens for text
  // it had already sent 67 times (measured on session 192b8ff9, 2026-07-29).
  // Top-level (rather than attaching cache_control to the last message) is deliberate:
  // it never mutates the `messages` array, so none of callModel's six callers can be
  // broken by a changed message shape.
  // AUDIT: Ephemeral cache TTL is 5 minutes. Turns further apart than that miss the
  // cache and pay full price — correct behavior (an abandoned session shouldn't hold
  // a cache), but it means cost savings scale with session liveness, not turn count.
  // AUDIT: Anthropic allows max 4 cache_control breakpoints per request. This is the
  // second (system prompt is the first). Adding more than two here will 400.
  const max_tokens = options.max_tokens ?? 4096;
  const requestBody = {
    model: model,
    max_tokens,
    stream: true,
    cache_control: { type: 'ephemeral' },
    system: [
      {
        type: 'text',
        text: systemPrompt,
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages: messages,
  };
  if (options.temperature !== undefined) {
    requestBody.temperature = options.temperature;
  }

  // AUDIT: Native extended thinking (2026-07-22). When options.thinking is set
  // (the A1/A3 chat path passes { type: 'adaptive' }), the model gets a real
  // reasoning channel that streams as `thinking` content blocks — structurally
  // separate from the visible `text` blocks. The /api/chat stream loop forwards
  // ONLY text_delta, so thinking never reaches the learner or the transcript.
  // This replaces the honor-system <thinking>-tag backstop as the primary defense
  // against reasoning leaking as ordinary answer text (the tag stripper stays as
  // belt-and-suspenders). Adaptive thinking requires a 4.6+ model (Opus 4.6 /
  // Sonnet 4.6 and later) — sending it to an older model 400s. The codebase's
  // model default and AGENT_CONFIG are all 4.6-family, so this holds unless
  // process.env.MODEL is overridden to a pre-4.6 model.
  // AUDIT: temperature is NOT set on the A1/A3 chat path (callOptions carries
  // tools + thinking + output_config + max_tokens, no temperature), so there is
  // no thinking↔temperature sampling conflict to reconcile here.
  if (options.thinking !== undefined) {
    requestBody.thinking = options.thinking;
  }

  // AUDIT: tools + tool_choice support added 2026-05-12 for Agent 1's
  // end_intake signal (intake phase). A1 attaches the end_intake tool but
  // does NOT set tool_choice — A1 decides when to call it. Forcing tool_use
  // would make A1 call end_intake immediately, defeating intake.
  if (options.tools !== undefined) {
    requestBody.tools = options.tools;
  }
  if (options.tool_choice !== undefined) {
    requestBody.tool_choice = options.tool_choice;
  }
  // AUDIT: output_config carries the effort knob (2026-07-25). The A1/A3 chat
  // path passes { effort: 'low' } to cap adaptive-thinking depth so the first
  // visible token streams sooner (default effort is 'high' → long dead-cursor
  // pause while the model reasons). Effort lives INSIDE output_config, not
  // top-level. Supported on Opus/Sonnet 4.6+; a pre-4.6 MODEL override would 400
  // (same 4.6-family assumption as thinking above).
  if (options.output_config !== undefined) {
    requestBody.output_config = options.output_config;
  }

  // AUDIT: options.maxRetries is a PER-REQUEST override of the client's retry
  // budget (SDK default 2), and it is opt-in on purpose. Only /api/chat passes
  // it. Every other caller of callModel sits inside its own retry loop -- the
  // probe Scorer retries 3x (lib/probe-v2.js), A2 synthesis 2x
  // (lib/three-agent.js) -- where raising the inner budget multiplies the total
  // HTTP attempts rather than adding to them. Do not make this a default.
  //
  // AUDIT: the second argument is the SDK's REQUEST-OPTIONS object, not more
  // request body. Putting maxRetries in requestBody instead would send it to
  // Anthropic as an unknown body field and change nothing locally -- silent, and
  // exactly the failure tests/unit/anthropic-retry-budget.test.js pins.
  const requestOptions = options.maxRetries !== undefined
    ? { maxRetries: options.maxRetries }
    : undefined;
  return anthropicClient.messages.create(requestBody, requestOptions);
}

// ============================================================
// streamModel — callModel, handed back as a Summit TURN (the model-stream border).
// ============================================================
// Same arguments as callModel. Resolves to `{ read(), usage, firstContentAt, stats }`
// whose read() yields Summit's own events (text / thinking / tool / done) — never the
// SDK object, never Anthropic's event types. Consumers migrated to this in stage 1 of
// the border refactor (2026-09-26): probe-chat, probe-v2, fluency-drill,
// curriculum-designer, probe-design-chat. /api/chat still reads callModel's raw
// stream until stage 2.
//
// AUDIT: options.idleTimeoutMs arms the border's idle watchdog (ruling #58) and
// options.endpoint labels its log line; callModel ignores both, so passing them
// through changes nothing about the request itself.
const _openModelTurn = modelStream.makeStreamModel(callModel);
async function streamModel(systemPrompt, messages, options = {}) {
  // Test-only Prober mock, gated on the end_probe tool exactly as callModel's is, so
  // it can never touch the /api/chat conversational path (A1/A3 don't pass that tool).
  if (process.env.TEST_MOCK_ANTHROPIC === '1'
      && Array.isArray(options.tools)
      && options.tools.some((t) => t && t.name === 'end_probe')) {
    return _mockProberTurn(messages);
  }
  return _openModelTurn(systemPrompt, messages, options);
}

// The Prober mock as Summit events — the border's own shape, so a mock-mode run
// exercises exactly the consumer code a real turn does, minus the SDK.
function _mockProberTurn(messages) {
  const last = messages[messages.length - 1];
  const wantEnd = !!(last && typeof last.content === 'string' && last.content.includes('__END_PROBE__'));
  const events = [
    { type: 'text', text: '[mock prober] ' },
    { type: 'text', text: wantEnd ? "that's everything I need; results coming." : "what's the consumer surplus here?" },
  ];
  if (wantEnd) events.push({ type: 'tool', id: 'toolu_mock_end_probe', name: 'end_probe', input: {} });
  events.push({ type: 'done', stopReason: wantEnd ? 'tool_use' : 'end_turn', usage: null });
  return modelStream.turnFromEvents(events);
}

// AUDIT: getGameplanTool returns the Anthropic tool-use definition for
// Agent 2's structured Gameplan output. Hot-reloads the schema from disk on
// every call (matches the prompt.json hot-reload pattern) so iterating on
// summit/v1/schemas/gameplan.json doesn't require a server restart.
//
// strict: true WAS enabled here but had to be dropped on 2026-05-27 after
// the v2.1.0 schema additions (curriculum, decomposed_source_material,
// session_index, prior_session_summaries, gaps_from_previous) pushed the
// compiled grammar past Anthropic's size limit:
//   "The compiled grammar is too large, which would cause performance
//    issues. Simplify your tool schemas or reduce the number of strict tools."
//
// Mitigation: synthesizeAndStore already runs Ajv validation post-tool-call
// and retries up to 2× on invalid output. We lose Anthropic's grammar-
// constrained guarantee (model could produce schema-invalid JSON, caught
// by Ajv on attempt 1), but the retry path was already exercised and
// proven in production. Trade-off: ~10% more retries, ~minor latency
// bump on synthesis. Schema-shape drift would now be caught on retry
// rather than prevented at sampling time.
//
// Strict-mode-compatibility notes still apply if we ever re-enable:
// minLength removed, oneOf replaced with anyOf, top-level allOf/oneOf/anyOf
// stripped before sending. If the v3 schema simplifies, consider strict
// again, but verify against current grammar-size limit first.
function getGameplanTool() {
  const schemaPath = path.join(__dirname, 'schemas', 'gameplan.json');
  const fullSchema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  // Strip top-level allOf/oneOf/anyOf. Belt-and-suspenders: the schema as
  // authored only has top-level allOf (the mode↔course_id conditional) — no
  // top-level oneOf/anyOf — but the destructure protects against future drift.
  // Ajv still enforces the cross-field rule server-side via validateGameplan.
  const { allOf, oneOf, anyOf, ...schemaForAnthropic } = fullSchema;
  // x-backend-written (#276 item 3): `scoring_path` and `scoring_n` exist on
  // principle_hierarchy items for AJV — the backend forward-copies them off the
  // master decomposition after synthesis (lib/element-substrate-brief.js) and the
  // stored gameplan must validate with them present. Agent 2 must NOT see them.
  // Scott's spec is explicit that this is a forward-copy and not a re-derivation,
  // and a model that can see the field is a model that can author a competing
  // one — two answer keys for one principle is worse than none, and the wrong one
  // would silently become Agent 4's denominator. `unit_id` deliberately STAYS: it
  // is the one part of this A2 does emit (#297).
  try {
    const stripped = schemaForAnthropic.properties?.principle_hierarchy?.items?.properties;
    //
    // #320 (Scott 2026-08-25) — `open_question` joins the strip, for the SAME
    // reason and it is the sharper case: the minted open question IS the entry to
    // the principle, so an A2 that can see the field can author a competing entry,
    // and A3 would open on whichever one won. Scott's rule is that the question is
    // minted once, offline, by the Decomposer — a model authoring one live is the
    // exact failure #320 closes. The field stays declared in schemas/gameplan.json
    // (that object is additionalProperties:false and the backend writes the field
    // after synthesis); it is only hidden from the model.
    if (stripped) {
      delete stripped.scoring_path;
      delete stripped.scoring_n;
      delete stripped.open_question;
    }
  } catch { /* a shape change here must never break the tool definition */ }
  return {
    name: 'produce_gameplan',
    description: 'Produce a structured Gameplan for Agent 3 to teach against. The Gameplan is the entire interface between Agent 1 (intake) and Agent 3 (core loop). It must capture topic and motivation (why the learner is here), the background_landscape Agent 1 surfaced (with verification status), observed_relationship_to_material (the learner\'s opening production on the topic), what_didnt_surface (Agent 1\'s note on what was notably absent), analogical_domain (the domain Agent 3 can reach for during analogical reasoning, or null), mastery_archetype (the intended FORM of mastery for this project — produce_the_artifact / apply / master_the_artifact / living_analogy — persisted on the master so it recurs to Agent 1 every returning session), spine (the committed world or lens the session\'s episode lives inside, with its current state — formerly bridging_world), posture (free-text descent calibration for Agent 3 per Scott\'s 2026-06-30 overhaul — every learner enters Tier 4 and A2 hands forward where descent has landed, it does NOT commit a starting tier), principle_hierarchy (ordered sub-principles with depends_on, per-principle analogical_rating, and optional trunk/leaf type), close_spec (the session\'s transfer-problem spec Agent 3 EXECUTES rather than improvises — form by archetype, scope, and the 2-4 operational rubric bullets Agent 4 grades against), and source_material_refs.',
    input_schema: schemaForAnthropic,
  };
}

// AUDIT: getEndIntakeTool returns the Anthropic tool-use definition for the
// signal Agent 1 uses to mark intake complete. The server detects the tool_use
// block in A1's stream, runs Agent 2 (synthesis) synchronously, stores the
// gameplan, and transitions the session phase from 'intake' to 'loop'.
// AUDIT: Description text is also referenced by Agent 1's system prompt
// (belt-and-suspenders). If Scott rewords the prompt's reference, keep this
// description aligned or A1 may hesitate to call the tool.
//
// 2026-07-17 — end_intake now carries a `handoff` string arg (was signal-only).
// A1's structured handoff to A2 USED to be written as visible text and thus
// leaked to the learner (streamed + persisted). It now rides in this tool arg
// instead, so the only text A1 writes in its final turn is the learner-facing
// closing line. `handoff` is INTENTIONALLY not required — if A1 omits it (or the
// input fails to parse, see the stream loop), synthesis still fires and A2 works
// from the intake transcript alone. Never block synthesis over a missing
// distillation — that would strand a learner who already finished intake.
function getEndIntakeTool() {
  return {
    name: 'end_intake',
    description: 'Call this tool when intake is complete — i.e. you have surfaced the analogical domain (if applicable), identified any misconceptions, and found the ceiling (where the learner\'s genuine knowledge ends). Calling this signals the system to synthesize a Gameplan and transition to the core teaching loop. Only call this when intake is genuinely complete — calling too early means the Gameplan is built from incomplete information.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        handoff: {
          type: 'string',
          description: 'Your structured handoff to Agent 2 — the handoff fields your prompt specifies. This is routed to Agent 2 only and is NEVER shown to the learner. Put the entire handoff here as plain text; do not write it in your visible reply.',
        },
      },
    },
  };
}

// end_loop is A3's structured close signal — analog of end_intake for the core
// loop. A3 calls it when the session reaches a designed finish line (per the
// "The Close" section of prompts/agent3.md). Two modes:
//   - transfer_problem: A3 just posed an unaided application problem. Backend
//     waits for ONE more user message (the unaided response), then fires A4.
//   - incomplete_session: session ended without testable ground (Tier 1 build
//     only, fatigue close, etc.). Backend fires A4 immediately with no
//     application response.
// AUDIT: application_problem is required by behavior when close_type is
// 'transfer_problem' but Anthropic input_schema can't express conditional
// required — backend enforces this after the tool fires (graceful soft-fail:
// log + stay in phase=loop, A3 retries next turn).
// AUDIT: description is also referenced by A3's system prompt; if Scott
// rewords the prompt's reference, keep this description aligned or A3 may
// hesitate to call.
function getEndLoopTool() {
  return {
    name: 'end_loop',
    description: 'Call this tool when the session is ending. Use close_type="transfer_problem" when you have just posed the closing application problem to the learner (the unaided test described in your prompt). Use close_type="incomplete_session" when the session ends without reaching testable ground (Tier 1 progress finish, fatigue close, etc.). Calling this signals the system to score the session.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['close_type'],
      properties: {
        close_type: {
          type: 'string',
          enum: ['transfer_problem', 'incomplete_session'],
          description: 'transfer_problem when posing the unaided closing application problem; incomplete_session for a designed-progress finish or fatigue close.',
        },
        application_problem: {
          type: 'string',
          description: 'When close_type=transfer_problem, the exact application problem you just posed to the learner. Backend uses this as a separate tagged input to the scoring agent. Omit when close_type=incomplete_session.',
        },
        tier: {
          type: 'integer',
          minimum: 1,
          maximum: 4,
          description: 'The scaffolding tier the session closed at (1-4, per Scott\'s 2026-06-30 dial: Tier 4 = minimal scaffolding / entry default, descending to Tier 1 = full Guided Reading). Used as scoring context.',
        },
        brief_summary: {
          type: 'string',
          description: 'One short paragraph naming what was built in this session. Used as scoring context.',
        },
        // #276 item 6 — element-decomposition defects noticed IN SESSION. OPTIONAL,
        // and inert until Scott's A3 prompt emits it (same posture as world_state).
        // Reported, never repaired mid-session: A3 re-cutting its own denominator
        // would change what k/n means halfway through the session.
        element_defects: {
          type: 'array',
          description: 'Optional. Principles whose element set did not hold up in session — a step '
            + 'boundary cut in the wrong place, a step the learner had to make that is not in the set, '
            + 'or one step split into two. Report it; do NOT try to fix the set yourself. The '
            + 'Decomposer re-carves it before the next session.',
          items: {
            type: 'object',
            properties: {
              unit_id: { type: 'string', description: 'The principle whose element set is wrong.' },
              kind: {
                type: 'string',
                enum: ['boundary_miscut', 'element_missing', 'element_falsely_split'],
              },
              note: { type: 'string', description: 'One sentence on what did not hold up.' },
            },
            required: ['unit_id'],
          },
        },
        world_state: {
          type: 'string',
          description: 'Optional (todo #121 W3): the CURRENT state of the session\'s world — a free-form note the NEXT session opens from (where the artifact / live case / analogy-correspondence-map now stands after this session). Persisted per project and delivered to the next synthesis, overwriting the prior note. Omit if there is no world to carry.',
        },
      },
    },
  };
}

// AUDIT: callModelWithTool is the sibling of callModel for Agent 2's
// structured-output call. Returns a single (non-streaming) tool-use response
// rather than a stream. Different from callModel because (a) the response
// shape is a tool_use block, not a text stream, (b) the consumer parses
// `input` rather than forwarding tokens to the browser via SSE.
async function callModelWithTool(systemPrompt, messages, toolOrTools, options = {}) {
  // ONE TOOL OR SEVERAL (2026-09-08). Every caller before this passed a single tool
  // object and got it FORCED via tool_choice, which is right when there is exactly one
  // legal answer. The scoped re-carve is the first call with TWO legal answers: emit
  // the addition, or report that the source does not contain it. Forcing
  // decompose_source there would make refusal impossible to express — the schema
  // requires a non-empty decomposition — so "not in your material" could only come
  // back as an invented node, which is the precise failure the refusal exists to stop.
  //
  // PROVABLY INERT for the existing call sites: an object still becomes [tool] with
  // tool_choice forced to its name, byte-identical to before. An ARRAY switches to
  // tool_choice {type:'any'} — still obliged to call SOMETHING, just free to pick
  // which. `tool` below stays bound to the FIRST entry so every mock branch and the
  // usage-row endpoint fallback keep working unchanged.
  const toolList = Array.isArray(toolOrTools) ? toolOrTools : [toolOrTools];
  const tool = toolList[0];
  // TODO(phase2b-cleanup): DELETE these two FORCE_* env-var branches once the
  // mock-mode scenario extension lands. Temporary smoke-test helpers for
  // verifying the refund branches in /api/chat's end_intake decrement hook.
  // Origin: Taylor 2026-05-20 — pre-push verification of A2-fail refund path
  // without burning 10 min crafting prompts that break tool_choice override.
  if (process.env.FORCE_A2_THROW === '1') {
    throw new Error('FORCE_A2_THROW: simulated A2 throw for refund-branch smoke test');
  }
  if (process.env.FORCE_A2_FAIL === '1') {
    // Returns tool_use with schema-invalid input. synthesizeAndStore's Ajv
    // validation rejects, retries once (same canned response), returns
    // { success: false } → refund branch fires in /api/chat.
    return {
      id: 'mock_msg_id',
      type: 'message',
      role: 'assistant',
      model: process.env.MODEL || 'claude-opus-4-6',
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id: 'mock_tool_use_id',
          name: tool.name,
          input: { schema_version: 'invalid_test_value' }, // missing required fields → Ajv fail
        },
      ],
      usage: { input_tokens: 0, output_tokens: 0 },
    };
  }

  // AUDIT: Mock-mode short-circuit. Bypasses Anthropic so deploy-gate tests
  // don't burn API credits. Returns an Anthropic-shaped tool_use response with
  // a valid Gameplan (standalone mode + null course_id satisfies the schema's
  // allOf if/then conditional). Same env-var gate as the chat endpoint.
  if (process.env.TEST_MOCK_ANTHROPIC === '1') {
    // Tool-aware mock: the Probe Scorer (emit_reports) gets a canned two-report
    // response; every other forced-tool caller (A2 gameplan) gets the default below.
    if (tool.name === 'emit_reports') {
      return {
        id: 'mock_msg_id',
        type: 'message',
        role: 'assistant',
        model: process.env.SCORER_MODEL || 'claude-sonnet-4-6',
        content: [
          {
            type: 'tool_use',
            id: 'mock_tool_use_id',
            name: tool.name,
            input: {
              student_report: '[mock] You reached a wall connecting elasticity to revenue.',
              prof_report: '[mock] Gap: did not produce the elasticity→total-revenue mechanism.',
              principle_gaps: [
                { principle_id: 'p1', score: 82 },
                { principle_id: 'p2', score: 45 },
              ],
              lecture_score: 64,
            },
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 100 },
      };
    }
    // Tool-aware mock: the Decomposer (decompose_material) gets a canned, schema-
    // valid payload so configure → start → probe smoke-tests run without a real call.
    if (tool.name === 'decompose_material') {
      return {
        id: 'mock_msg_id',
        type: 'message',
        role: 'assistant',
        model: process.env.DECOMPOSER_MODEL || 'claude-sonnet-4-6',
        content: [
          {
            type: 'tool_use',
            id: 'mock_tool_use_id',
            name: tool.name,
            input: {
              principle_hierarchy: [
                { id: 'p1', label: 'Price elasticity of demand', depends_on: [], kind: 'conceptual' },
                { id: 'p2', label: 'Elasticity sets the direction of total revenue', depends_on: ['p1'], kind: 'conceptual' },
              ],
              seeds: [
                {
                  problem: '[mock] A firm cuts the price of an inelastic good by 10%. What happens to total revenue?',
                  answer: 'Total revenue falls — for an inelastic good quantity rises proportionally less than price falls.',
                  rubric: 'Must connect elasticity<1 to the revenue direction, not just restate the formula.',
                  extensions: [
                    { condition: 'Learner says revenue rises', answer: 'Revenue falls', rubric: 'Probe the elasticity→quantity link directly.' },
                  ],
                },
              ],
              depth_target: 'Apply elasticity to predict the direction of total revenue on an unseen good.',
            },
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 200 },
      };
    }
    // Tool-aware mock: the headless Decomposer (#256, decompose_source) gets a canned
    // payload in the #258 REQUIRED shape — canonical_branch + leaves on every node, kind
    // on every leaf, and a links array. Kept schema-valid on purpose: a mock that skipped
    // the required fields would make the runner's validator reject in mock mode, which
    // would look like a runner bug on every smoke test.
    if (tool.name === 'decompose_source') {
      return {
        id: 'mock_msg_id',
        type: 'message',
        role: 'assistant',
        model: process.env.MODEL || 'claude-sonnet-4-6',
        content: [
          {
            type: 'tool_use',
            id: 'mock_tool_use_id',
            name: tool.name,
            input: {
              decomposed_source_material: '[mock] Teaching material for the source.',
              decomposition: [
                {
                  unit_id: 'u1',
                  label: 'First unit',
                  depends_on: [],
                  canonical_branch: { label: 'First unit', canonical_text: '[mock] the kernel' },
                  leaves: [{ leaf_key: 'u1.a', label: 'a term', kind: 'conceptual' }],
                },
                {
                  unit_id: 'u2',
                  label: 'Second unit',
                  depends_on: ['u1'],
                  canonical_branch: { label: 'Second unit', canonical_text: '[mock] the second kernel' },
                  leaves: [{ leaf_key: 'u2.a', label: 'a date', kind: 'recall' }],
                },
              ],
              links: [{ from_unit_id: 'u1', to_unit_id: 'u2', statement: '[mock] one grounds two' }],
            },
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 200 },
      };
    }
    // Tool-aware mock: the encoding-record extractor (A5, record_encoding) gets
    // two canned nodes — one rich (p1) + one thin (p2) — so the close-path +
    // dedup/versioning/thin/metadata plumbing runs without a real model call.
    // (Verbatim-ness, AC4, is a live-API tier check — the mock text isn't in
    // the transcript by construction.)
    if (tool.name === 'record_encoding') {
      return {
        id: 'mock_msg_id',
        type: 'message',
        role: 'assistant',
        model: process.env.A5_MODEL || 'claude-sonnet-4-6',
        content: [
          {
            type: 'tool_use',
            id: 'mock_tool_use_id',
            name: tool.name,
            input: {
              nodes: [
                {
                  node_key: 'p1',
                  verbatim_snippet: '[mock] it felt like the last hut standing after everyone left',
                  reasoning_trace: '[mock] isolation → besieged-watchman image',
                  is_thin: false,
                  analogy_landed: "a besieged watchman's hut in a stripped field",
                  correction: null,
                },
                {
                  node_key: 'p2',
                  verbatim_snippet: null,
                  reasoning_trace: null,
                  is_thin: true,
                  analogy_landed: null,
                  correction: null,
                },
              ],
            },
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 100 },
      };
    }
    // Tool-aware mock: the close-detector (todo #121 W6) gets a benign "not a
    // close" verdict so the deploy-gate chat path never mis-arms awaiting_close
    // under TEST_MOCK_ANTHROPIC. (Without this it would fall through to the
    // gameplan mock below, whose shape detectClose already rejects — but an
    // explicit no-op is clearer and keeps mock usage tokens sane.)
    if (tool.name === 'report_close_detection') {
      return {
        id: 'mock_msg_id',
        type: 'message',
        role: 'assistant',
        model: process.env.MODEL || 'claude-opus-4-6',
        content: [
          {
            type: 'tool_use',
            id: 'mock_tool_use_id',
            name: tool.name,
            input: { is_closing_transfer_problem: false, application_problem: '', confidence: 'low' },
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 5 },
      };
    }
    return {
      id: 'mock_msg_id',
      type: 'message',
      role: 'assistant',
      model: process.env.MODEL || 'claude-opus-4-6',
      content: [
        {
          type: 'tool_use',
          id: 'mock_tool_use_id',
          name: tool.name,
          input: {
            schema_version: '2.2.0',
            mode: 'standalone',
            course_id: null,
            topic: 'JavaScript closures',
            motivation: 'Wants to read AI-written JS confidently.',
            background_landscape: {
              items: [
                { name: 'carpentry', kind: 'interest', depth_notes: 'Has framed houses.' },
              ],
              verified_item: 'carpentry',
              verification_status: 'verified',
            },
            observed_relationship_to_material: 'Understands functions as values and basic scope; has not connected lexical scoping to closures.',
            what_didnt_surface: '',
            analogical_domain: { domain: 'carpentry', depth_notes: 'Has framed houses.' },
            posture: 'no history — start at Tier 4',
            principle_hierarchy: [
              { id: 'p1', label: 'Functions are values', depends_on: [], analogical_rating: 'workable', type: 'trunk' },
              { id: 'p2', label: 'Closures capture enclosing scope', depends_on: ['p1'], analogical_rating: 'strong', type: 'leaf' },
            ],
            source_material_refs: null,
          },
        },
      ],
      stop_reason: 'tool_use',
      stop_sequence: null,
      usage: { input_tokens: 100, output_tokens: 200 },
    };
  }

  // AUDIT: Real-API branch — covered by manual / live-API tier tests, not the
  // deploy gate. tool_choice forces the model to use the specified tool;
  // without it the model might return free text instead of a tool_use block.
  // max_tokens + temperature default to AGENT_CONFIG.synthesis (low temp for
  // structured-output reproducibility); options arg lets callers override.
  //
  // AUDIT: Model resolution priority:
  //   1. options.model      — explicit override at the call site (rare)
  //   2. process.env.A2_MODEL — env-var override (rollback/experiment hatch;
  //      e.g. set A2_MODEL=claude-sonnet-4-6 to roll back to the stronger model)
  //   3. AGENT_CONFIG.synthesis.model — the per-agent default (claude-haiku-4-5).
  //      History: Haiku -> Sonnet 2026-06-24 per Scott (synthesis is the hardest
  //      reasoning job; a weak gameplan silently degrades every downstream agent),
  //      then back to Haiku 2026-08-06 on Taylor's call for cost/latency. The
  //      Scott risk still stands and is UNMEASURED — gameplan quality regression
  //      is silent, so watch A3 teaching quality after this lands.
  //   4. process.env.MODEL  — legacy global model (kept for backward compat)
  //   5. 'claude-opus-4-6'  — defensive fallback if all else fails
  const model = options.model
    || process.env.A2_MODEL
    || AGENT_CONFIG.synthesis.model
    || process.env.MODEL
    || 'claude-opus-4-6';
  const max_tokens = options.max_tokens ?? AGENT_CONFIG.synthesis.max_tokens;
  const temperature = options.temperature ?? AGENT_CONFIG.synthesis.temperature;

  // AUDIT: `temperature` is REMOVED from the API on Opus 4.7 and every model after
  // it (Opus 4.8 / Opus 5 / Sonnet 5 / Fable 5) — sending it is a hard 400 before
  // the request is even attempted, not a warning. This wrapper had always attached
  // AGENT_CONFIG.synthesis.temperature unconditionally, which was correct for the
  // whole 4.6-family era and becomes a call-breaker the moment any call site points
  // at a newer model. The gate is an ALLOW-list, not a deny-list, and that direction
  // is the load-bearing part: omitting temperature is always safe (the SDK default
  // applies), while sending it to an unrecognized future model 400s the whole call.
  // So an unknown model silently loses temperature rather than silently breaking.
  // Consequence worth knowing: on a sampling-free model the synthesis temperature of
  // 0.1 stops applying, so structured-output reproducibility now rests on the forced
  // tool_choice + schema alone, not on low-temperature sampling.
  const MODELS_ACCEPTING_TEMPERATURE = /^claude-(opus-4-[56]|sonnet-4-[56]|haiku-4-5|3)/;
  const acceptsTemperature = MODELS_ACCEPTING_TEMPERATURE.test(model);

  // AUDIT: Token usage + latency are captured HERE, inside the wrapper, rather
  // than at each call site. That is deliberate and load-bearing: when recording
  // was every caller's job, seven call sites forgot — close-detector, the
  // probe-v2 decomposer and scorer, encoding-record A5, the fluency-cards judge,
  // fluency-drill, curriculum-designer and probe-chat all made real, billed
  // Anthropic calls that never appeared in `token_usage` at all. Cost analysis
  // ran on a partial table without anything indicating it was partial. Capturing
  // in the wrapper makes a NEW call site instrumented by default; forgetting is
  // no longer possible on this path.
  //
  // AUDIT: `endpoint` labels the OPERATION, not an HTTP route (the column
  // predates this and kept its name). Callers pass options.endpoint; absent
  // that, buildUsageRow falls back to the forced tool's name, which is always
  // present here and always distinctive — so an unlabeled caller still lands in
  // its own attributable bucket instead of collapsing into 'unknown'.
  //
  // AUDIT: the timer wraps ONLY the network call. It is started after model
  // resolution so config work doesn't inflate the measurement.
  const startedAt = Date.now();
  const params = {
    model,
    max_tokens,
    ...(acceptsTemperature ? { temperature } : {}),
    system: [
      {
        type: 'text',
        text: systemPrompt,
        // AUDIT: caching is OPT-OUT (2026-08-14). Every caller keeps it unless it
        // passes `cache: false`, so the eight existing call sites send a
        // byte-identical request. The opt-out exists because a cache WRITE costs
        // 1.25x normal input and only pays for itself on a read inside the 5-minute
        // ephemeral TTL. A call site that fires once and then not again for minutes
        // — the headless carve is the clear case — pays the premium every single
        // time and never once reads it back. Measured on a real carve: 10,534
        // cache_creation tokens, 0 cache_read, on every run. That is a pure 25%
        // surcharge on input for nothing.
        //   Do NOT flip the default. Most callers here are conversational and DO
        // hit the TTL; turning caching off globally would raise cost on all of them
        // to fix one.
        ...(options.cache === false ? {} : { cache_control: { type: 'ephemeral' } }),
      },
    ],
    messages,
    tools: toolList,
    // Forced to the single tool when there is one; 'any' when the caller offered a
    // choice. Never 'auto': every caller here needs structured output, and 'auto'
    // lets the model answer in prose that no downstream parser reads.
    tool_choice: toolList.length === 1 ? { type: 'tool', name: tool.name } : { type: 'any' },
  };

  // AUDIT: thinking + output_config pass-through (2026-08-13). callModel has carried
  // both since the A1/A3 chat path needed them; this wrapper never did, so a tool
  // call site had no way to ask for a reasoning channel or an effort level. Both stay
  // OPT-IN — omitted unless the caller passes them — so the seven existing call sites
  // send a byte-identical request and are untouched.
  //   `effort` lives INSIDE output_config, not top-level: {effort:'medium'} sent at the
  //   top level is ignored silently, which is the failure that looks like "the knob did
  //   nothing" rather than an error.
  //   On Opus 5 thinking is ON by default, so a caller wanting it need not pass
  //   `thinking` at all — but thinking tokens and response tokens share ONE max_tokens
  //   budget, so any call site that turns this on must re-check its cap.
  //   Forced tool_choice (which every caller of this wrapper uses) is compatible with
  //   thinking on the first-party API; it is Bedrock that requires thinking disabled
  //   alongside a forced tool, and Summit does not call through Bedrock.
  if (options.thinking !== undefined) {
    params.thinking = options.thinking;
  }
  if (options.output_config !== undefined) {
    params.output_config = options.output_config;
  }

  // AUDIT: opt-in streaming, for ONE reason — the non-streaming ceiling.
  //   The SDK refuses a non-streaming request whose projected duration exceeds its
  //   10-minute default timeout: it throws client-side, before the network call,
  //   when 3600 * max_tokens / 128000 > 600 — i.e. above 21,333 max_tokens
  //   (node_modules/@anthropic-ai/sdk/client.js, _calculateNonstreamingTimeout).
  //   The headless Decomposer shipped at 32000 and therefore NEVER completed a
  //   single call (#256 → fixed 2026-08-12). Streaming has no such guard, so a
  //   caller that genuinely needs a big carve opts in here instead of shrinking it.
  //
  //   The response shape is IDENTICAL either way — finalMessage() returns the same
  //   assembled Message, so every consumer (extractToolInput, the token-usage
  //   wrapper below, stop_reason checks) is untouched. That is what makes this safe
  //   to add to a wrapper with seven other call sites: nobody who doesn't pass
  //   `stream: true` sees any change at all.
  //
  //   AUDIT: this is NOT SSE-to-the-browser. The stream is consumed entirely here
  //   and only the finished message is returned — the caller never sees a chunk.
  //   Forced tool_choice streams fine; the tool_use block is assembled from
  //   input_json_delta events by the SDK, not by us.
  // AUDIT: per-call idle timeout, OPT-IN (2026-09-04). Omitted unless the caller passes
  // options.idleTimeoutMs, so every existing call site is byte-identical and untouched.
  //
  // WHY AN IDLE TIMEOUT AND NOT THE SDK's `timeout` OPTION — this distinction is the
  // whole point, and getting it wrong looks like a fix while changing nothing:
  //   * The SDK's request timeout defaults to 600000ms already
  //     (BaseAnthropic.DEFAULT_TIMEOUT, client.js), so passing 10 minutes passes the
  //     default and does nothing.
  //   * Worse, that timer covers the FETCH ONLY. client.js's fetchWithTimeout arms
  //     setTimeout(abort, ms) and clears it in a `finally` around `await fetch(...)` —
  //     which resolves as soon as RESPONSE HEADERS arrive, before a single byte of the
  //     SSE body. A stream that opens and then stalls mid-body — the 2026-09-04 shape on
  //     project 650df0e5 — is therefore unbounded no matter what `timeout` is set to.
  // So the watchdog has to live on the EVENTS, not on the request: every stream event
  // resets it, and silence for idleTimeoutMs aborts the stream. That converts an
  // indefinite hang into a named, retryable failure.
  //
  // AUDIT: abort() ends the underlying request, so unlike a Promise.race this does not
  // leave a paid Opus call generating in the background while the caller retries on top
  // of it. The rejection surfaces as APIUserAbortError.
  const idleMs = Number.isFinite(options.idleTimeoutMs) && options.idleTimeoutMs > 0
    ? options.idleTimeoutMs
    : null;
  // ==== A TRUNCATED TOOL INPUT MUST BE NAMED, AND MUST STILL BE BILLED (2026-09-22) ====
  //
  // Measured live: a carve that hit max_tokens came back as a RAW V8 SyntaxError
  // ("Expected double-quoted property name in JSON at position 24492") and left no row
  // in token_usage at all, after ~10 minutes of fully-billed Opus 5 streaming.
  //
  // WHY. The SDK re-parses the accumulated tool input on every input_json_delta using
  // partialParse (_vendor/partial-json-parser/parser.js:225), which is literally
  // JSON.parse(generate(unstrip(strip(tokenize(input))))). Its repair heuristic usually
  // closes an open object, but at some truncation points it emits something JSON.parse
  // still rejects -- and then it throws a bare SyntaxError out of finalMessage(). That
  // is UPSTREAM of the recordFromResponse call below, so the spend vanished, and it is
  // upstream of probe-carve.js's stop_reason === 'max_tokens' guard, so the clean
  // 'truncated' reason that guard exists to return was never reached.
  //
  // WHAT THIS DOES, AND DELIBERATELY DOES NOT DO. It still THROWS -- every call site
  // sharing this wrapper keeps the control flow it has today, which is what makes this
  // safe to add here rather than at one call site. It adds exactly two things: a stable
  // `code` so a caller can recognise the failure without string-matching a V8 message
  // that changes between Node versions, and a usage row built from the last snapshot
  // the SDK assembled before it blew up.
  //
  // AUDIT: the snapshot's output_tokens is the last CUMULATIVE count the stream
  // reported, so on a truncation it is at or just under the real figure -- an
  // underestimate at worst, never a phantom charge. Far better than the zero it records
  // today. If the SDK ever renames `currentMessage`, this silently goes back to
  // recording nothing; buildUsageRow's own warn line is what would show it.
  //
  // AUDIT: gated on a JSON SyntaxError specifically. A network error, an abort, or a
  // 429 must keep propagating untouched and unrecorded -- there is no usage to
  // attribute on a call that never completed, and mislabelling one of those as a
  // truncation would send a caller looking at its max_tokens for no reason.
  const awaitFinalMessage = async (activeStream) => {
    try {
      return await activeStream.finalMessage();
    } catch (err) {
      const looksTruncated = err instanceof SyntaxError && /JSON/i.test((err && err.message) || '');
      if (!looksTruncated) throw err;
      const snapshot = activeStream && activeStream.currentMessage;
      try {
        tokenUsage.recordFromResponse(snapshot, {
          endpoint: options.endpoint,
          sessionId: isValidSessionId(options.sessionId) ? options.sessionId : null,
          userId: options.userId || null,
          latencyMs: Date.now() - startedAt,
          fallbackModel: model,
        });
      } catch (recordErr) {
        console.error('[token-usage] truncated-stream capture failed:', recordErr.message);
      }
      console.error(
        `[callModelWithTool] tool input truncated endpoint=${options.endpoint || tool.name}`
        + ` -- the model hit max_tokens (${max_tokens}) and its JSON did not close`,
      );
      const tagged = new Error(
        `output truncated: the tool input JSON did not parse (${err.message})`,
      );
      tagged.code = 'output_truncated';
      tagged.cause = err;
      throw tagged;
    }
  };

  let response;
  if (options.stream === true) {
    const stream = anthropicClient.messages.stream(params);
    if (idleMs) {
      let watchdog = null;
      // Stall forensics (2026-09-11, shared-todo #361). An abort tells you the stream
      // went quiet; it does not tell you WHEN, and "when" is the whole diagnosis — a
      // stream that died at 3 seconds is a broken connection, one that died at 210
      // seconds mid-generation is something else entirely. Counting events and stamping
      // the last one costs two assignments per SSE frame and is the only way the caller
      // can tell those apart after the fact. Callers that pass no onIdleAbort pay for
      // the counters and never read them, which is cheaper than a second code path.
      const streamStartedMs = Date.now();
      let lastEventMs = streamStartedMs;
      let eventCount = 0;
      // THE LONGEST SILENCE THIS CALL SURVIVED. Tracked on every call, not only on an
      // abort, because it is the only thing that can answer "was the window doing any
      // work?" from a run that SUCCEEDED. Without it a green carve is silent about
      // whether it ever came close to the limit, so raising or lowering the window stays
      // guesswork forever: you can only ever learn from failures, and failures of a flaky
      // step are ambiguous. With it, one successful run settles it — max_gap_ms above the
      // old 90s means the old window would have killed this exact call.
      let maxGapMs = 0;
      const disarm = () => { if (watchdog) clearTimeout(watchdog); watchdog = null; };
      const arm = () => {
        disarm();
        watchdog = setTimeout(() => {
          const streamedMs = lastEventMs - streamStartedMs;
          console.error(
            `[callModelWithTool] stream idle >${idleMs}ms endpoint=${options.endpoint || tool.name}`
            + ` after ${streamedMs}ms / ${eventCount} events — aborting`,
          );
          // AUDIT: fault-isolated on purpose. This runs inside a timer with no caller on
          // the stack, so a throwing callback would surface as an unhandled exception in
          // a detached process rather than as a failed carve. Diagnostics may never take
          // the process down, and they may never prevent the abort below.
          if (typeof options.onIdleAbort === 'function') {
            try {
              options.onIdleAbort({ streamedMs, events: eventCount, idleMs });
            } catch (_) { /* diagnostics never break the abort */ }
          }
          try { stream.abort(); } catch (_) { /* already settled */ }
        }, idleMs);
        // Never hold the process open on a watchdog. Same posture as every other timer
        // in this codebase.
        if (typeof watchdog.unref === 'function') watchdog.unref();
      };
      // `streamEvent` fires for every SSE frame, including the periodic pings, so a
      // healthy-but-slow generation keeps re-arming and is never cut short.
      // AUDIT: if the SDK ever stops emitting this event the watchdog fires on every
      // call — which is why it is opt-in and why its failure is retryable rather than
      // fatal. A stream with no emitter (a wrapped or mocked SDK) is skipped.
      if (typeof stream.on === 'function') {
        // Stamp BEFORE re-arming, so lastEventMs is the moment the last frame actually
        // arrived rather than the moment the next window opened. The two differ by
        // microseconds here, but the field is read as "how long did it stream before it
        // went quiet" and that reading has to stay literally true.
        const onStreamEvent = () => {
          const nowMs = Date.now();
          const gap = nowMs - lastEventMs;
          if (gap > maxGapMs) maxGapMs = gap;
          lastEventMs = nowMs;
          eventCount += 1;
          arm();
        };
        arm();
        stream.on('streamEvent', onStreamEvent);
        try {
          response = await awaitFinalMessage(stream);
        } finally {
          disarm();
          // Reported on success AND on failure, and fault-isolated like onIdleAbort:
          // a throwing stats callback must not turn a good carve into a failed one, nor
          // mask the real error on the way out of a failing one.
          if (typeof options.onStreamStats === 'function') {
            try {
              options.onStreamStats({
                maxGapMs,
                events: eventCount,
                streamedMs: lastEventMs - streamStartedMs,
                idleMs,
              });
            } catch (_) { /* diagnostics never change the outcome */ }
          }
        }
      } else {
        response = await awaitFinalMessage(stream);
      }
    } else {
      response = await awaitFinalMessage(stream);
    }
  } else {
    response = await anthropicClient.messages.create(params);
  }

  // AUDIT: fault-isolated and fire-and-forget. recordFromResponse never throws,
  // but the try is belt-and-braces: a telemetry failure must never turn a
  // successful model call into a thrown error for the learner. A failed API
  // call throws above and records nothing — deliberate, since there is no usage
  // to attribute (error-rate tracking is a separate concern, not this table's).
  try {
    tokenUsage.recordFromResponse(response, {
      endpoint: options.endpoint,
      sessionId: isValidSessionId(options.sessionId) ? options.sessionId : null,
      // Migration 100: forwarded for EVERY caller, so a session-less call site
      // (the headless carve) counts against its owner's spend cap. Callers with
      // a session leave it undefined and are attributed through the join.
      userId: options.userId || null,
      latencyMs: Date.now() - startedAt,
      fallbackModel: model,
    });
  } catch (err) {
    console.error('[token-usage] callModelWithTool capture failed:', err.message);
  }

  return response;
}

// ============================================================
// ROUTES
// ============================================================

// Check if a session's uploaded file still exists in server memory
// AUDIT: This is called on page load when sessionStorage has an old sessionId.
// If the server was restarted (deploy), the file is gone but the browser still
// shows the indicator. This endpoint lets the frontend detect that and clean up.
app.get('/api/session-files/:sessionId', (req, res) => {
  const session = sessionFiles.get(req.params.sessionId);
  if (session && ((session.texts && session.texts.length > 0) || session.images.length > 0)) {
    const filenames = [
      ...(session.texts || []).map(t => t.filename),
      ...session.images.map(i => i.filename),
    ];
    res.json({ hasFile: true, filenames });
  } else {
    res.json({ hasFile: false });
  }
});

// ============================================================
// Fluency encoding-record status (Spec A / migration 036)
// ============================================================
// Drives the post-Close loading bar, AND is the Option-B record-pending RETRY
// trigger (Plan A §5): if the session closed but the record is missing/failed,
// re-fire A5 here on the learner's next visit/poll. Single re-fire — the
// synchronous setEncodingStatus('pending') makes subsequent polls return
// 'pending' instead of re-triggering.
app.get('/api/session/:id/encoding-status', async (req, res) => {
  const sessionId = req.params.id;
  if (!isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }
  if (!db.isEnabled()) {
    return res.json({ status: null });
  }
  const meta = await db.getSessionMeta(sessionId);
  if (!meta) {
    return res.status(404).json({ error: 'session_not_found' });
  }
  // Ownerless (anonymous/legacy) sessions have no encoding record → status null.
  if (!meta.userId) {
    return res.json({ status: null });
  }
  // LOAD-BEARING: a session with an owner is readable only by that owner.
  if (meta.userId !== req.user_id) {
    return res.status(403).json({ error: 'not_session_owner' });
  }

  const status = await db.getEncodingStatus(sessionId);

  // Option B retry: closed + (failed OR never-ran) → re-fire, return 'pending'.
  // Feature-flagged like the close-path fire. The atomic claim inside
  // runEncodingRecord dedups against a close-path fire still in flight.
  if (isFlagOn('FLUENCY_ENCODING_ENABLED')
      && meta.phase === 'closed' && (status === 'failed' || status == null)) {
    encodingRecord.runEncodingRecord(sessionId, {
      db, callModelWithTool, a5Prompt: getDraftPromptForAgent(req, 'agent5'),
    }).catch((e) =>
      console.error(`[encoding-status] re-fire crashed session=${sessionId}:`, e.message));
    return res.json({ status: 'pending' });
  }

  return res.json({ status });
});

// Health check endpoint — verifies server + DB reachability.
// AUDIT: No auth — health checks should be cheap and accessible to monitoring tools.
// Returns server: 'ok' always (we got here), db: { status, message? } from db.healthCheck().
// db.status === 'disabled' means SUPABASE_URL is unset (file-based fallback in use).
app.get('/api/health', async (req, res) => {
  const dbStatus = await db.healthCheck();
  res.json({
    server: 'ok',
    db: dbStatus,
    timestamp: new Date().toISOString(),
  });
});

// GET /api/door-flags — the door flags, as the client-safe boolean shape.
//
// WHY A DEDICATED ENDPOINT. probe-design.html gets DOOR_FLAGS free, riding a payload
// response it already awaits. onboarding/dashboard.html has no such response: nothing it
// fetches on the project-creation path is a natural carrier, and bolting the field onto
// /api/projects or /api/me/credits would widen a shared surface with several consumers to
// deliver two booleans. This is the smaller blast radius.
//
// AUDIT: no auth, deliberately. The body is two booleans describing which UI doors the
// deployment offers — the same information any signed-in learner would read off the page
// a second later. It carries no user data and grants nothing; the runtime gates that
// actually matter (mode validation, the paywall) are elsewhere and are NOT this flag.
//
// AUDIT: DOOR_FLAGS is read once at boot, so this answer is constant for a process's
// life. Turning a door off is a redeploy, not a dashboard toggle. See lib/door-flags.js.
app.get('/api/door-flags', (req, res) => {
  res.json(DOOR_FLAGS);
});

// Setup instructions endpoint — returns what's needed to get the API working
app.get('/api/setup-status', (req, res) => {
  if (hasApiKey()) {
    res.json({
      ready: true,
      model: process.env.MODEL || 'claude-opus-4-6',
    });
  } else {
    res.json({
      ready: false,
      instructions: [
        '1. Get an Anthropic API key from https://console.anthropic.com',
        '   OR set up Google Cloud Vertex AI for Claude access',
        '   OR set up AWS Bedrock for Claude access',
        '2. Copy .env.example to .env',
        '3. Paste your API key into the .env file',
        '4. Restart the server (npm start)',
        '',
        'Note: If using Vertex AI or Bedrock, the server code will need',
        'modification in server.js — see the AUDIT comments and DEBUGGING.md',
      ],
    });
  }
});

// ============================================================
// FILE UPLOAD ENDPOINT
// ============================================================

// AUDIT: Multer throws MulterError for files over 10MB before the route runs.
// This wrapper catches it and returns a clear error message instead of a 500.
const handleUpload = (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File too large. Maximum size is 10MB.' });
      }
      return res.status(400).json({ error: `Upload error: ${err.message}` });
    }
    next();
  });
};

app.post('/api/upload', handleUpload, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const { sessionId } = req.body;
  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId is required' });
  }

  const filename = req.file.originalname;
  const ext = path.extname(filename).toLowerCase();
  const buffer = req.file.buffer;

  // Handle image files — store as base64 for Claude vision
  if (IMAGE_EXTENSIONS.includes(ext)) {
    const mimeTypes = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
    };

    // AUDIT: Images are stored as base64 in memory. A large image (5MB) becomes
    // ~6.7MB in base64. For 5-10 testers this is fine. At scale, store on disk or S3.
    const imageData = {
      type: 'image',
      filename: filename,
      mediaType: mimeTypes[ext],
      base64: buffer.toString('base64'),
    };

    // Get or create session entry
    if (!sessionFiles.has(sessionId)) {
      sessionFiles.set(sessionId, { texts: [], images: [] });
    }
    sessionFiles.get(sessionId).images.push(imageData);

    console.log(`Image uploaded: ${filename} for session ${sessionId}`);
    return res.json({ success: true, filename, type: 'image' });
  }

  // Handle text-based files — extract text
  try {
    let text = await extractText(buffer, filename);

    // Reject a silently-empty extraction BEFORE it reaches session state.
    // A scanned PDF used to land here as "" and still report success.
    const unusable = unusableSourceReason(text, filename);
    if (unusable) {
      console.log(`[POST /api/upload] rejected unusable extraction: ${filename} (${(text || '').trim().length} chars)`);
      return res.status(400).json({ error: 'no_readable_text', detail: unusable });
    }

    // Enforce the text length cap — boundary-aware, and LOUD.
    // AUDIT: was a bare slice() whose log printed the POST-slice length ("from
    // 200000 to 200000" — useless) and whose response reported `truncated:
    // text.length >= MAX_TEXT_LENGTH`, true even for a file exactly at the cap
    // that lost nothing. Both fixed in lib/source-truncate.js (2026-07-29).
    const cut = truncateSourceAtBoundary(text, MAX_TEXT_LENGTH);
    text = cut.text;
    const truncationMessage = truncationNotice(cut, filename);
    if (truncationMessage) {
      console.log(`[POST /api/upload] ${truncationMessage} (boundary=${cut.boundary})`);
    }

    // Get or create session entry
    if (!sessionFiles.has(sessionId)) {
      sessionFiles.set(sessionId, { texts: [], images: [] });
    }

    // Multiple files are supported — each one is stored separately.
    // AUDIT: Watch the total text size across all files. If combined text exceeds
    // MAX_TEXT_LENGTH, earlier files get crowded out. For large multi-file use
    // cases, RAG is the right solution.
    sessionFiles.get(sessionId).texts.push({ filename, content: text });

    console.log(`File uploaded: ${filename} (${text.length} chars) for session ${sessionId}`);
    res.json({
      success: true,
      filename,
      type: 'text',
      charCount: text.length,
      truncated: cut.truncated,
      // Resume info — only meaningful when something was actually dropped.
      // The frontend shows `truncationMessage` verbatim; the structured fields
      // are there so a future UI can render it richer without a server change.
      ...(cut.truncated
        ? {
            truncationMessage,
            totalChars: cut.totalChars,
            droppedChars: cut.droppedChars,
            lastSectionKept: cut.lastKept,
            resumeAt: cut.resumeAt,
          }
        : {}),
    });
  } catch (err) {
    // THE TRACE (PILOT blocker #1) — log the extension so a refusal is
    // diagnosable. See the matching block in /api/probe/v2/configure.
    const failedExt = path.extname(filename || '').toLowerCase() || '(none)';
    console.error(
      `File extraction error for ${filename} ext=${failedExt} code=${err.code || 'parser_error'}:`,
      err.message,
    );
    // AUDIT: this path historically echoed err.message — internal parser text —
    // straight into the response. It now follows the same convention as the other
    // two upload endpoints and the one this endpoint's own consumer documents
    // (public/index.html:3037): `error` is the machine code, `detail` is the
    // human sentence. An unsupported type gets the actionable sentence; a parser
    // failure's message stays in the log above and never crosses the wire.
    res.status(400).json({
      error: 'could_not_read_file',
      detail: err.code === 'unsupported_file_type'
        ? err.detail
        : `Could not extract text from ${filename}. It may be corrupted.`,
    });
  }
});

// Delete uploaded files for a session
app.delete('/api/upload/:sessionId', (req, res) => {
  const { sessionId } = req.params;
  if (sessionFiles.has(sessionId)) {
    sessionFiles.delete(sessionId);
    console.log(`Files cleared for session ${sessionId}`);
  }
  res.json({ success: true });
});

// =====================================================================
// Project context helpers — Day 3 of projects/memory feature build
// =====================================================================
//
// Used by /api/chat to compose A1 and A2 system prompts with the right
// project context. Each helper handles the no-project-context case
// gracefully so standalone sessions are unaffected.

// Selects which A1 prompt file to load based on project state.
//   - No project_id                       → 'agent1' (full intake — standalone session)
//   - project_id set, master_gameplan NULL → 'agent1' (session 1 of project; full intake produces master)
//   - project_id set, master_gameplan SET  → 'agent1_returning' (session 2+; lighter intake)
// Falls back to 'agent1' on any error (safe default).
//
// AUDIT: switched 2026-05-27 from countClosedSessions() to master_gameplan
// existence check. The closed-count signal was wrong: if session 1 was
// stuck in 'loop' (never formally closed) and the user opened session 2,
// we'd run fresh-mode A1 again — even though the project HAS a master
// gameplan and the learner has been through full intake. master_gameplan
// presence is the cleaner semantic: "has A2 ever synthesized a master
// for this project? if yes, this is a returning session regardless of
// prior-session phase."
async function selectAgent1Prompt(sessionMeta) {
  // Why Summit free taste runs the variant A1 — checked BEFORE the projectId
  // branch because a free-taste session is standalone (no projectId).
  // Public Demo Mode runs the standalone demo A1 — checked first, like why_summit
  // (a demo session is standalone, no projectId).
  if (sessionMeta?.tasteVariant === 'demo') return 'demo/agent1_demo_standalone';
  if (sessionMeta?.tasteVariant === 'why_summit') return 'agent1_why_summit';
  // Everything below — no project, no gameplan yet, standalone-in-project (a
  // learner declaring a topic OUTSIDE the curriculum still needs a fresh intake),
  // and every degradation path — is now the one shared discriminator in
  // lib/project-track.js. Extracted 2026-08-20 for #305, which needs the SAME
  // answer at four new call sites (session routing, the A4 branch, the A5 branch,
  // the Architect Mode 2 trigger). Behavior here is unchanged: 'agent1_returning'
  // corresponds exactly to the project track, and every other case falls to
  // 'agent1' just as it did when the branches lived inline.
  return (await isProjectTrackSession(sessionMeta, { db }))
    ? 'agent1_returning'
    : 'agent1';
}

// =====================================================================
// buildProjectA3Context — the project track's replacement for the A2 brief (#305)
// =====================================================================
// Loads what Scott listed as project Agent 3's input and hands it to the pure
// assembler in lib/project-session-context.js. This function is the I/O half; the
// SHAPE of the payload is that module's contract and is tested there.
//
// session_index is derived the same way A2 derives it — closed-session count + 1 —
// so the two tracks agree on which session of the arc this is. AUDIT: that means a
// session abandoned without closing does NOT advance the index, which is the
// intended behavior (an abandoned session is re-run, not skipped) and is also the
// open question on #308 q2.
//
// FAIL-SOFT: on any load failure Agent 3 still opens, with whatever context did
// load. Refusing to open the session would be worse than opening it thinner — and
// what to do about a MISSING EPISODE specifically is Scott's ruling (#308 q1),
// deliberately not decided here.
async function buildProjectA3Context(basePrompt, sessionMeta, sessionId) {
  const projectId = sessionMeta && sessionMeta.projectId;
  if (!projectId || !db.isEnabled()) {
    return projectSessionContext.buildProjectA3SystemPrompt(basePrompt, {});
  }
  try {
    const [master, memories, gaps, closedCount, episode, styleNodes] = await Promise.all([
      db.getProjectMasterGameplan(projectId),
      db.listProjectMemories({
        userId: sessionMeta.userId, projectId, scope: 'project', limit: 20,
      }),
      db.getMostRecentScoreGaps(projectId),
      db.countClosedSessions({ projectId }),
      db.getProjectNextEpisode(projectId),
      db.listActiveStyleNodes({ userId: sessionMeta.userId }),
    ]);

    const { context, warnings } = projectSessionContext.buildProjectSessionContext({
      master,
      sessionIndex: (closedCount || 0) + 1,
      episode,
      crossSession: {
        priorSummaries: (memories || []).map((m) => m.memoryText),
        gaps: gaps || [],
        learnerStyle: (styleNodes || []).map((n) => n.styleText || n.style_text).filter(Boolean),
      },
    });

    // Logged, not thrown. Each warning is a real condition someone will need to
    // find in production — above all "no episode authored", which is the tell that
    // the Architect's Mode 2 did not run after the previous session.
    for (const w of warnings) {
      console.warn(`[project-track] session=${sessionId} project=${projectId}: ${w}`);
    }
    return projectSessionContext.buildProjectA3SystemPrompt(basePrompt, context);
  } catch (err) {
    console.error(`[project-track] context load failed session=${sessionId}:`, err.message);
    return projectSessionContext.buildProjectA3SystemPrompt(basePrompt, {});
  }
}

// Loads the user's global learner memories (project_id IS NULL rows)
// and formats them as a system-prompt block for A1. Returns empty string
// when no globals exist (brand-new learner) or DB is unavailable.
async function loadGlobalLearnerContextBlock(userId) {
  if (!userId || !db.isEnabled()) return '';
  try {
    const memories = await db.listProjectMemories({
      userId,
      projectId: null,
      scope: 'global',
      limit: 10,
    });
    if (!memories || memories.length === 0) return '';
    const payload = memories.map((m) => m.memoryText).join('\n\n');
    return `\n\n--- GLOBAL LEARNER CONTEXT ---\n${payload}\n--- END OF GLOBAL LEARNER CONTEXT ---`;
  } catch (err) {
    console.error(`[loadGlobalLearnerContextBlock] failed user=${userId}:`, err.message);
    return '';
  }
}

// Bug #91 — cross-project learner-style carry. A4 writes a "how this learner
// learns" note into each project's memory, but it stays project-scoped and is
// never promoted to global — so a NEW project's A1/A2 re-derives the learner's
// style (e.g. "text-first, goes verse by verse") from scratch every time.
// This surfaces the learner's 2 most-recent style notes from their OTHER
// projects as a labeled block appended to A1 intake + A2 synthesis.
// Returns '' for new users / no other projects / DB down (zero behavior change).
// AUDIT: the block label is purely descriptive — it carries no behavioral
// directive. Whether A1 should *confirm* the style ("last time you went verse
// by verse — same today?") vs A2 silently seeding it is a prompt hook = Scott's
// lane (shared-todo #148). The current project is excluded so its own memories
// (already flowing via buildA1/A2ProjectContextBlock scope='project') aren't
// duplicated here.
async function buildCrossProjectStyleBlock(sessionMeta) {
  const userId = sessionMeta?.userId;
  if (!userId || !db.isEnabled()) return '';
  try {
    // Preferred path (#163): the durable, promoted style-node table. Once A4
    // (#178) emits style ops and nodes accumulate, this carries just the clean
    // durable traits — no per-session noise.
    const nodes = await db.listActiveStyleNodes({ userId });
    if (nodes && nodes.length > 0) {
      // AUDIT: cap the block into A1/A2 (intent-check #163, 2026-07-25). Active
      // nodes accumulate for a learner's whole tenure with no natural bound
      // (delete only fires when A4 explicitly drops a trait), and this block
      // rides in BOTH the A1 and A2 system prompts every session. Uncapped it
      // bloats tokens, churns the prompt-cache prefix, and dilutes the load-
      // bearing recent traits under stale ones. Keep the most-recent 15: nodes
      // arrive created_at ASC, so slice(-N) = newest N, still oldest-first for
      // display. NOTE: A4's own op-targeting injection (the LEARNER STYLE NODES
      // block in the scoring message) is deliberately NOT capped here — it needs
      // every node_key to update/delete rather than mint a duplicate.
      const STYLE_BLOCK_CAP = 15;
      const capped = nodes.slice(-STYLE_BLOCK_CAP);
      const payload = capped.map((n) => `- ${n.styleText}`).join('\n');
      return `\n\n--- LEARNER STYLE (durable preferences this learner has shown across Summit sessions) ---\n${payload}\n--- END OF LEARNER STYLE ---`;
    }
    // Transition fallback: until the node table fills, keep the interim carry
    // (the 2 most-recent OTHER-project per-session notes) so style-carry never
    // goes dark mid-cutover. Retire this branch once #178 lands + nodes flow.
    const memories = await db.listCrossProjectStyleMemories({
      userId,
      excludeProjectId: sessionMeta?.projectId || null,
      limit: 2,
    });
    if (!memories || memories.length === 0) return '';
    const payload = memories.map((m) => m.memoryText).join('\n\n---\n\n');
    return `\n\n--- LEARNER STYLE (how this learner has worked in prior Summit sessions on OTHER topics) ---\n${payload}\n--- END OF LEARNER STYLE ---`;
  } catch (err) {
    console.error(`[buildCrossProjectStyleBlock] failed user=${userId}:`, err.message);
    return '';
  }
}

// Why Summit seed (spec A6/A7, plan §1.3 option 1): inject the learner-facing
// report from the user's most recent completed probe into agent1_why_summit's
// system prompt, plus a directive to SHORTEN A1's own Probe phase (the gaps are
// already diagnosed). A1 maps the prose into its a/d/f handoff fields itself.
// Returns '' when there's no completed probe (F3) — A1 then falls back to its
// normal "didn't surface" machinery. FIREWALL: getLatestCompletedProbeReport
// returns only the learner-facing prose, never the answer-key payload.
async function buildWhySummitSeedBlock(userId) {
  if (!userId || !db.isEnabled()) return '';
  try {
    const report = await db.getLatestCompletedProbeReport(userId);
    if (!report || !report.studentReport) return '';
    // NOTE (interim): this directive nudges A1 to use the injected findings
    // proactively. The PROPER fix is a "consume probe findings" hook inside
    // agent1_why_summit.md (Scott's lane) — A1's prompt currently has no
    // instruction to read this block, and its designed flow opens with a fresh
    // first-contact intake, so without a prompt hook A1 may still re-elicit.
    return `\n\n--- PROBE FINDINGS (this learner JUST completed a diagnostic probe) ---\n`
      + `${report.studentReport}\n\n`
      + `DIRECTIVE: Do NOT open as if you've never met this learner. OPEN by reflecting `
      + `these findings back — acknowledge the topic and where they landed — then move `
      + `forward. Do NOT ask them to re-state their topic or re-run your generative opening `
      + `(Rule 3 Probe) as a fresh diagnostic; it is already done. Use the findings to seed `
      + `Handoff fields a (topic & scope), d (observed relationship to the material), and `
      + `f (what didn't surface).\n--- END OF PROBE FINDINGS ---`;
  } catch (err) {
    console.error(`[buildWhySummitSeedBlock] failed user=${userId}:`, err.message);
    return '';
  }
}

// Post-score REVIEW guardrail (2026-07-17). Appended to A3's system prompt when
// a message arrives on an already-scored ('closed') session — the learner is
// asking a follow-up about the closing problem or their score. This is a
// mechanical guardrail, NOT pedagogy: it stops A3 from re-posing a closing
// problem or trying to end/score a session that is already scored (the scoring
// action is also code-gated on phase === 'loop', so this is belt-and-suspenders
// on top of that). The closing problem A3 posed and the learner's answer are
// already in the transcript, so no extra context is injected here.
// NOTE (Scott's lane): A3's prompt has no dedicated post-score review beat yet.
// This ships on the existing prompt + this guardrail per Taylor 2026-07-17;
// Scott can author a real review beat (how A3 should coach after the score)
// later. See DEBUGGING.md § Three-Agent Synthesis.
function buildA3ReviewBlock() {
  return `\n\n--- POST-SCORE REVIEW MODE ---\n`
    + `This session is already COMPLETE and has been scored. The learner is now `
    + `asking a follow-up question about the closing problem they were given, their `
    + `answer, or their score. The closing problem and their answer are earlier in `
    + `this transcript. Answer their question in your normal teaching voice.\n`
    + `Do NOT pose a new closing problem, do NOT try to end or re-score the session, `
    + `and do NOT call any tool to close it — it is already closed.\n`
    + `--- END OF POST-SCORE REVIEW MODE ---`;
}

// Builds the PROJECT CONTEXT block for A1. Two shapes:
//   - Returning (curriculum continuation):
//       { project_id, session_index, master_gameplan, prior_session_summaries[], gaps_from_previous[] }
//   - Standalone-in-project (bypassProjectCurriculum — focused off-curriculum
//     session that still draws on prior project work), mirrors A2's bypass block:
//       { project_id, standalone_in_project: true, scope_description, prior_session_summaries[] }
// Returns empty string when no project context applies (session 1 with no master,
// or DB unavailable) — A1 will run standard intake in that case.
async function buildA1ProjectContextBlock(sessionMeta) {
  if (!sessionMeta || !sessionMeta.projectId || !db.isEnabled()) return '';
  const projectId = sessionMeta.projectId;
  try {
    // Standalone-in-project: mirror buildA2ProjectContextBlock's bypass branch.
    // Emit ONLY scope_description + prior_session_summaries — NO master_gameplan,
    // NO curriculum, NO gaps. The learner wants a FOCUSED session on a topic
    // outside the project's curriculum but still drawing on prior project work;
    // injecting the curriculum would pull them back onto the arc, which is exactly
    // what bypass exists to avoid. Runs regardless of master existence (matches A2).
    //
    // NOTE (2026-07-17): agent1.md has no section yet instructing A1 how to consume
    // this STANDALONE block — its context boundary routes any PROJECT CONTEXT to
    // returning mode (a separate prompt). Prompt treatment sent to Scott (shared-todo).
    // Until that lands the memory is PRESENT for A1 but not yet pedagogically wired.
    if (sessionMeta.bypassProjectCurriculum) {
      const [project, memories] = await Promise.all([
        db.getProject(sessionMeta.userId, projectId),
        db.listProjectMemories({
          userId: sessionMeta.userId,
          projectId,
          scope: 'project',
          limit: 20,
        }),
      ]);
      const context = {
        project_id: projectId,
        standalone_in_project: true,
        scope_description: project ? project.scopeDescription : null,
        prior_session_summaries: (memories || []).map((m) => m.memoryText),
      };
      return `\n\n--- PROJECT CONTEXT (STANDALONE) ---\n${JSON.stringify(context, null, 2)}\n--- END OF PROJECT CONTEXT ---`;
    }

    const master = await db.getProjectMasterGameplan(projectId);
    if (!master) return '';  // session 1 — no master yet; standard A1 runs

    // AUDIT: These three fetches are independent — run them in parallel.
    // They were sequential awaits until 2026-07-17; on Supabase free tier
    // that stacked ~3 round-trips of latency onto every returning-session
    // context build. master must resolve first (it gates the early return above).
    const [memories, gaps, closedCount] = await Promise.all([
      db.listProjectMemories({
        userId: sessionMeta.userId,
        projectId,
        scope: 'project',
        limit: 10,
      }),
      db.getMostRecentScoreGaps(projectId),
      db.countClosedSessions({ projectId }),
    ]);
    const context = {
      project_id: projectId,
      session_index: closedCount + 1,
      master_gameplan: master,
      prior_session_summaries: (memories || []).map((m) => m.memoryText),
      gaps_from_previous: gaps || [],
    };
    return `\n\n--- PROJECT CONTEXT ---\n${JSON.stringify(context, null, 2)}\n--- END OF PROJECT CONTEXT ---`;
  } catch (err) {
    console.error(
      `[buildA1ProjectContextBlock] failed project=${projectId}:`,
      err.message,
    );
    return '';
  }
}

// Builds the PROJECT CONTEXT block for A2 synthesis. Two shapes depending
// on whether master_gameplan already exists:
//   - Session 1: { project_id, scope_description, source_material, session_index: 1 }
//   - Session N+: { project_id, session_index, master_gameplan, prior_session_summaries[], gaps_from_previous[] }
// Returns empty string for standalone sessions or on error.
async function buildA2ProjectContextBlock(sessionMeta) {
  if (!sessionMeta || !sessionMeta.projectId || !db.isEnabled()) return '';
  const projectId = sessionMeta.projectId;
  try {
    // Standalone-in-project: emit a minimal context block with ONLY
    // scope_description + prior_session_summaries. No master, no
    // curriculum, no decomposed_source_material — A2 produces a fresh
    // topic-driven gameplan (mode='standalone' effectively) but still
    // gets learner-context carryover from prior project memories.
    if (sessionMeta.bypassProjectCurriculum) {
      const [project, memories] = await Promise.all([
        db.getProject(sessionMeta.userId, projectId),
        db.listProjectMemories({
          userId: sessionMeta.userId,
          projectId,
          scope: 'project',
          limit: 20,
        }),
      ]);
      const context = {
        project_id: projectId,
        standalone_in_project: true,
        scope_description: project ? project.scopeDescription : null,
        prior_session_summaries: (memories || []).map((m) => m.memoryText),
      };
      return `\n\n--- PROJECT CONTEXT (STANDALONE) ---\n${JSON.stringify(context, null, 2)}\n--- END OF PROJECT CONTEXT ---`;
    }

    const master = await db.getProjectMasterGameplan(projectId);

    if (!master) {
      // Master not built yet — provide source + scope description so A2 produces
      // master_gameplan + curriculum + session-1 gameplan in one shot.
      // AC3 (first-session-probe): when session 1 ran the PROBE instead of A2, the
      // master is still null here BUT a probe-diagnostic memory exists. Include it
      // so A2 builds the master INFORMED by the probe (the learner starts at level).
      // For a normal project's first session there are no memories yet → empty →
      // zero behavior change. See notes/plans/first_session_probe_plan.md (AC3).
      const [project, sourceText, memories] = await Promise.all([
        db.getProject(sessionMeta.userId, projectId),
        db.getProjectSourceText(projectId),
        db.listProjectMemories({
          userId: sessionMeta.userId,
          projectId,
          scope: 'project',
          limit: 20,
        }),
      ]);
      const context = {
        project_id: projectId,
        scope_description: project ? project.scopeDescription : null,
        source_material: sourceText,
        session_index: 1,
        prior_findings: (memories || []).map((m) => m.memoryText),
      };
      return `\n\n--- PROJECT CONTEXT ---\n${JSON.stringify(context, null, 2)}\n--- END OF PROJECT CONTEXT ---`;
    }

    // Session N+ — provide master + memories + gaps. A2 will refine
    // master.curriculum into today's per-session gameplan.
    // AUDIT: master already fetched above (gates the branch); these three are
    // independent — parallelized 2026-07-17 (were sequential awaits).
    const [memories, gaps, closedCount, worldState] = await Promise.all([
      db.listProjectMemories({
        userId: sessionMeta.userId,
        projectId,
        scope: 'project',
        limit: 20,
      }),
      db.getMostRecentScoreGaps(projectId),
      db.countClosedSessions({ projectId }),
      db.getProjectWorldState(projectId),
    ]);
    const context = {
      project_id: projectId,
      session_index: closedCount + 1,
      master_gameplan: master,
      prior_session_summaries: (memories || []).map((m) => m.memoryText),
      gaps_from_previous: gaps || [],
    };
    // W3: deliver the world's CURRENT state ONLY when one exists, so A2 opens the
    // episode where the world stood. Omitted entirely when empty → the context is
    // byte-identical to pre-W3 (spec A3 / inert until Scott's A3 prompt emits it).
    if (worldState) context.world_state = worldState;
    return `\n\n--- PROJECT CONTEXT ---\n${JSON.stringify(context, null, 2)}\n--- END OF PROJECT CONTEXT ---`;
  } catch (err) {
    console.error(
      `[buildA2ProjectContextBlock] failed project=${projectId}:`,
      err.message,
    );
    return '';
  }
}

// Master Builder Phase 0 — pure predicate for the "past the last rung" gate.
// A project whose curriculum arc is fully taught must not spin a fresh teaching
// session (Scott's Master Builder scope §4b — the wander fix). Returns true ONLY
// when a valid, non-empty curriculum has been fully consumed by closed sessions.
// FAIL-OPEN by design: a null / non-array / empty curriculum returns false, so a
// project with no master yet (session 1) or a malformed arc can never brick a
// learner mid-project. Pure + exported so the gate's behavior is unit-tested
// without booting the /api/chat handler.
function isProjectPastLastRung(closedCount, curriculum) {
  if (!Array.isArray(curriculum) || curriculum.length === 0) return false;
  return closedCount >= curriculum.length;
}

// GUARD (#126): on a transfer_problem close, did A3 actually POSE the problem in
// its VISIBLE turn text, or only stash it in the hidden tool field? In session
// 306364ef A3 streamed a bare lead-in ("Now — the close.") + end_loop with the
// problem only in application_problem; the learner saw nothing to answer, typed
// "ok", and A4 scored the "ok". agent3.md:358 requires pose-then-end_loop in ONE
// turn — the visible message IS the posed problem.
//
// Length proxy: if the learner-facing text is shorter than the tool's problem
// copy, it cannot have contained the problem → not posed. FAIL-OPEN: any doubt
// (equal-or-longer visible text) returns true so a genuine close is never blocked;
// a false pass only reproduces pre-guard behavior. String() coerces a non-string
// tool field (endLoopInput is parsed but not schema-validated) so .trim() can't
// throw. Pure + exported so the boundary is unit-tested without the SSE stream.
function posedProblemVisible(visibleText, applicationProblem) {
  const visibleLen = String(visibleText == null ? '' : visibleText).trim().length;
  const problemLen = String(applicationProblem == null ? '' : applicationProblem).trim().length;
  return visibleLen >= problemLen;
}

// GUARD (#176): is this a loop-phase (A3) turn that produced ZERO visible text?
// An empty A3 turn is the abrupt-close bug: A3 occasionally returns 0 chars of
// learner-facing text (native adaptive thinking consumed the turn, a tool-only
// end_loop, or a max_tokens/filter stop leaving no text_delta — see DEBUGGING).
// Persisting it silently SCORES the session at 0 (a tool-only end_loop reaches
// the incomplete_session close) or shows the learner a blank turn. Both live
// failures on 2026-07-22 (0d5160d7 first-turn → 0-score, 7d2f0126 close-moment →
// application problem never posed) share this signature. Callers treat a true
// result as recoverable: skip close/score, skip persist, keep phase='loop', tell
// the learner to resend.
//
// Loop-phase ONLY. Intake (A1) empties are LEGITIMATE — the handoff rides the
// end_intake tool arg and the visible final turn is intentionally blank; guarding
// them would break every A1 handoff. Pure + exported so the boundary is
// unit-tested without booting the SSE handler.
function isEmptyA3Turn(phase, visibleText) {
  if (phase !== 'loop') return false;
  return String(visibleText == null ? '' : visibleText).trim().length === 0;
}

// ============================================================
// #328 — record one turn's within-principle generation progress
// ============================================================
// The I/O shell around lib/generated-count.js: read the previous accepted count,
// reconcile this turn's marker against it, append the row. All the judgment is in
// the pure module and unit-tested there; this function only fetches and writes.
//
// EVERY PATH RETURNS RATHER THAN THROWS. It is called fire-and-forget after
// res.end() — the learner already has their turn, and a progress bar must never
// be able to surface as an error on a session that went fine.
//
// AUDIT: the read and the write are not atomic, so two concurrent A3 turns on one
// session could both read the same floor and append out of order. That is
// tolerable here and only here: a session is one learner typing one message at a
// time, the rows are append-only with an id ordering, and the cost of a rare
// out-of-order row is a bar that lags one turn. Do NOT reuse this pattern for
// anything where the read is a gate.
async function recordGenerationProgress({ sessionId, userId, text }) {
  const parsed = generatedCount.parseGeneratedCount(text);
  // No marker: every prompt older than #328 and every salvaged turn. Silence, not
  // a warning — the same posture the ⟦n/N⟧ marker already takes when absent.
  if (!parsed) return;

  const marker = generatedCount.parsePrincipleMarker(text);
  const prevRow = await db.getLatestPrincipleGeneration(sessionId);

  // A principle ADVANCE is the only thing that distinguishes a legitimate reset
  // from a count running backwards. Both look identical from the numbers alone.
  // Unknown on either side (no marker this turn, or no prior row) => NOT advanced,
  // which leaves the monotonic floor in force. That is the conservative direction:
  // the worst case is a bar that lags, versus one that visibly runs backwards.
  const principleAdvanced = !!(marker && prevRow
    && Number.isInteger(prevRow.principle_index)
    && marker.index > prevRow.principle_index);

  const result = generatedCount.reconcileGeneratedCount({
    prev: prevRow && Number.isInteger(prevRow.g) ? prevRow.g : 0,
    parsed,
    principleAdvanced,
  });
  if (!result) return;

  if (result.adjusted) {
    // The clamp is a floor, not a cure (Taylor ruled 2026-08-25). A RUN of these
    // means Scott's A3 prompt is emitting a falling count and needs the real fix —
    // which is only visible if the disagreement is logged rather than swallowed.
    console.warn(
      `[generation-progress] CLAMPED session=${sessionId} `
      + `emitted=${parsed.g}/${parsed.n} stored=${result.g}/${result.n} reason=${result.reason}`,
    );
  }

  await db.insertPrincipleGeneration({
    sessionId,
    userId,
    principleIndex: marker ? marker.index : null,
    principleTotal: marker ? marker.total : null,
    g: result.g,
    n: result.n,
    gEmitted: parsed.g,
    reason: result.reason,
  });
}

// SALVAGE (2026-08-05): should this empty A3 turn's posed problem be promoted from
// the end_loop tool payload into the visible turn — and if so, what text?
//
// The failure it rescues: A3 emits thinking + end_loop(transfer_problem) and NO
// text_delta, so the learner-facing turn is blank while the posed problem sits in
// the tool's application_problem field. isEmptyA3Turn then rejects the whole turn,
// the close never takes, and the session runs in 'loop' forever (Scott, 08-04/05).
//
// Returns the trimmed problem text to promote, or null to leave the turn alone.
// Deliberately NARROW — every condition is load-bearing:
//   - phase 'loop'              → A3 only; A1 intake empties are legitimate (#176).
//   - !clientDisconnected       → never write to a stream the learner already left.
//   - endLoopDetected + parsed input + stop_reason 'tool_use' + validSessionId
//                               → mirrors the close gate EXACTLY (server.js close
//                                 gate: phase/!empty/detected/input/tool_use/
//                                 !disconnected/isValidSessionId), so salvaging can
//                                 never open a close the ordinary gate would refuse.
//   - dbEnabled                 → arming pending_close requires the DB. Without it
//                                 the close cannot take.
//     AUDIT: these last two terms are why the salvage must NOT be a bare "promote
//     the text" — showing the learner a final unaided problem that the close then
//     refuses to arm is STRICTLY WORSE than the "please resend" it replaces: they
//     answer a question that is never routed to A4 and never scored, with no error
//     shown. Silent + expensive. If salvage cannot end in an armed close, it must
//     not run at all and the empty-turn guard keeps its rejection.
//   - close_type transfer_problem → the ONLY close type carrying learner-facing text.
//                                 An empty incomplete_session has nothing to promote;
//                                 salvaging it reproduces #176 (blank turn + abrupt
//                                 0-score). Do not widen without re-reasoning it.
//   - non-empty string problem  → never promote a blank/non-string tool field.
//   - visible text EMPTY        → salvage is strictly a rescue for the blank turn. If
//                                 A3 wrote anything at all, the existing #126
//                                 posedProblemVisible guard owns that case; running
//                                 both would double-post the problem.
// Pure + exported so the boundary is unit-tested without booting the SSE handler.
function salvageCloseProblem({
  phase, clientDisconnected, endLoopDetected, endLoopInput, streamStopReason, visibleText,
  validSessionId, dbEnabled,
} = {}) {
  if (phase !== 'loop') return null;
  if (clientDisconnected === true) return null;
  if (validSessionId !== true) return null;
  if (dbEnabled !== true) return null;
  if (endLoopDetected !== true) return null;
  if (streamStopReason !== 'tool_use') return null;
  if (endLoopInput === null || typeof endLoopInput !== 'object') return null;
  if (endLoopInput.close_type !== 'transfer_problem') return null;
  if (typeof endLoopInput.application_problem !== 'string') return null;
  const problem = endLoopInput.application_problem.trim();
  if (problem.length === 0) return null;
  if (String(visibleText == null ? '' : visibleText).trim().length !== 0) return null;
  return problem;
}

// GATE (#198): should the close-detector safety net run on this finished A3 turn?
// The load-bearing term is `closeArmedOrScored` — "did a close ACTUALLY take" —
// NOT "did A3 emit end_loop". Those diverge on every soft-fail path (missing
// application_problem, problem-not-visible, unknown close_type, outer-gate miss),
// where A3 fired the tool, the close did not take, the session stranded in 'loop',
// and the old `!endLoopDetected` gate switched the net off precisely when it was
// needed (session 16f7144d, 2026-07-28).
//
// Suppressed when a close DID take, so the net can never double-arm or race a real
// close. Also loop-phase only, never on an empty turn (no text to classify), never
// without a valid session id + DB (the arm is a DB write), and never on a turn the
// learner's client disconnected before receiving (#198 follow-up, 2026-07-28) — a
// disconnected client never SAW the posed problem, so arming would route the
// learner's next (unrelated) message into scoring as an answer to a problem they
// never read. Same harm class #126's posedProblemVisible guards against, just via
// the transport instead of the content.
// Pure + exported so the gate is unit-tested without booting the SSE handler.
function shouldRunCloseNet({
  enabled, phase, a3EmptyTurn, closeArmedOrScored, validSessionId, dbEnabled,
  clientDisconnected, turnAgent,
} = {}) {
  return enabled === true
    && phase === 'loop'
    // Both of the net's deterministic gates read A3's ⟦n/N⟧ marker, and the taste,
    // Why Summit and demo A3 variants never emit one — so on those the net could
    // only ever classify (and bill) without being able to arm. Skip it there
    // outright, so "no safety net on this surface" is explicit rather than an
    // accident of prompt wording. Taylor ruled 2026-09-03.
    && closeDetector.emitsProgressMarker(turnAgent) === true
    && a3EmptyTurn !== true
    && closeArmedOrScored !== true
    && validSessionId === true
    && dbEnabled === true
    && clientDisconnected !== true;
}

// Deps bundle for the Curriculum Designer handler (Master Builder Phase 1).
// The tool input_schema is the locked master_gameplan contract; validateMaster
// is the shape + dependency-completeness gate.
// #344 — the probe design session's deps. Deliberately SMALLER than the project
// designer's: no credit gate, no schema validators threaded through (the probe ones
// live in lib and are imported there), no decompose-split machinery. The handler
// owns a plain two-phase loop and needs exactly this much.
function buildProbeDesignDeps(req) {
  return {
    db,
    isValidSessionId,
    // Streamed conversational turns, as model-stream TURNS (lib/model-stream.js).
    streamModel,
    // The SCOPED RE-CARVE needs a forced-tool, non-streaming call to the Decomposer —
    // a different shape from the streamed conversational turns above, and the same
    // wrapper the at-creation carve uses. Injected rather than imported inside the
    // handler so a test can drive the whole re-carve path without a live model.
    callModelWithTool,
    runScopedRecarve: probeCarve.runScopedRecarve,
    // Draft-aware, same as every other prompt loader here: Scott can dev-draft the
    // Intake and the Architect and test them before publishing, which is the whole
    // point of registering the keys in VALID_AGENTS (item 1).
    loadPrompt: (agent) => {
      const draft = req ? getDraftPromptForAgent(req, agent) : null;
      if (draft) return draft;
      try { return fs.readFileSync(livePromptPath(agent), 'utf8'); } catch (_) { return null; }
    },
  };
}

function buildDesignerDeps(req) {
  return {
    db,
    isValidSessionId,
    // The interactive design turns read model-stream TURNS (lib/model-stream.js).
    streamModel,
    // #256: the headless at-creation decompose is NOT streamed (there is no client to
    // stream to), so it needs the non-streaming forced-tool call. The interactive design
    // turns use streamModel above.
    callModelWithTool,
    PROPOSE_CURRICULUM_TOOL_SCHEMA: MASTER_GAMEPLAN_SCHEMA,
    validateMaster: masterGameplanSchema.validateMaster,
    // Decompose-split (todo #158, dark behind DECOMPOSE_SPLIT_ENABLED). When on, the
    // architect branch runs a decompose turn first, then proposes with the no-prose
    // schema validated by validateMasterProposal. All undefined/false when the flag is
    // off → the handler takes the exact current path.
    decomposeSplitEnabled: DECOMPOSE_SPLIT_ENABLED,
    PROPOSE_CURRICULUM_TOOL_SCHEMA_NO_PROSE: MASTER_GAMEPLAN_SCHEMA_NO_PROSE,
    validateMasterProposal: masterGameplanSchema.validateMasterProposal,
    // OPTION A (#195 item 5): the Decomposer owns the decomposition. The propose turn uses
    // the no-prose-no-decomp schema/validator (shape-only; dependency-completeness runs at
    // approve on the reassembled whole); the decompose turn emits prose + decomposition via
    // DECOMPOSE_SOURCE_TOOL_SCHEMA and stores both atomically.
    PROPOSE_CURRICULUM_TOOL_SCHEMA_NO_PROSE_NO_DECOMP: MASTER_GAMEPLAN_SCHEMA_NO_PROSE_NO_DECOMP,
    validateMasterProposalNoDecomp: masterGameplanSchema.validateMasterProposalNoDecomp,
    // #195 item 9: decompose-turn integrity gate — validates the Decomposer's decomposition
    // (internal invariants only) BEFORE storing, so an invalid one routes back to the
    // Decomposer (re-decompose) instead of dead-ending at approve.
    validateDecompositionIntegrity: masterGameplanSchema.validateDecompositionIntegrity,
    // #258: the strict Decomposer-payload gate. Supersedes validateDecompositionIntegrity
    // on the decompose turn (it runs those same internal invariants plus the required-shape
    // and link checks); the older one stays wired as the fallback.
    validateDecomposePayload: masterGameplanSchema.validateDecomposePayload,
    // PROPOSE-TIME DEPENDENCY GATE (2026-07-31): the propose validator is shape-only on the
    // flag-on path, so orphan/missing-dependency curricula used to reach the learner's
    // Approve button and 409 there with no route back. The architect branch now reassembles
    // the stored decomposition and runs THIS — the same check approve runs — before the
    // draft is persisted or an Approve button is surfaced.
    checkDependencyCompleteness: masterGameplanSchema.checkDependencyCompleteness,
    DECOMPOSE_SOURCE_TOOL_SCHEMA,
    // Admin dev-draft override (cookie-gated): the Intake/Architect/Decomposer prompt
    // drafts when the caller's browser is in DEV mode, else undefined → published files.
    // Lets Scott test a Curriculum-Designer prompt edit live without publishing.
    draftArchitect: req ? getDraftPromptForAgent(req, 'agent_master_architect') : undefined,
    draftIntake: req ? getDraftPromptForAgent(req, 'agent_master_intake') : undefined,
    draftDecomposer: req ? getDraftPromptForAgent(req, 'agent_master_decomposer') : undefined,
  };
}

// AUDIT: SSE keepalive for long non-streaming server work. Agent 2 synthesis
// (and the Architect curriculum call / probe scoring) blocks for 30-200s while
// writing NOTHING to the open SSE connection. Idle-watching intermediaries
// (Render/Cloudflare/corporate proxies, sometimes the browser) then cut the
// connection as dead; the client never receives its terminal 'done' event and
// the "Building your gameplan" loader spins forever even though the server
// already finished and advanced the session phase in the DB. Emitting a tiny
// {type:'ping'} every intervalMs keeps the connection warm and doubles as a
// client-side liveness signal (the client no-ops on it). Returns a stop()
// that clears the timer — ALWAYS call it in a finally so it clears on success,
// the error branch, AND a throw. Origin: Taylor 2026-07-17 — a returning-session
// gameplan build hung at 89s synthesis; the server had finished (phase=loop).
function startSseHeartbeat(res, isDisconnected, intervalMs = 15000) {
  const timer = setInterval(() => {
    // AUDIT: never write after the response ended or the client vanished —
    // that throws ERR_STREAM_WRITE_AFTER_END / writes to a dead socket. The
    // timer self-clears here too, so a missed finally can't leak it forever.
    if (res.writableEnded || (typeof isDisconnected === 'function' && isDisconnected())) {
      clearInterval(timer);
      return;
    }
    res.write(`data: ${JSON.stringify({ type: 'ping' })}\n\n`);
  }, intervalMs);
  // AUDIT: unref so a stray timer never keeps the process alive on shutdown.
  if (typeof timer.unref === 'function') timer.unref();
  return function stopSseHeartbeat() { clearInterval(timer); };
}

// Chat endpoint — receives messages, streams response back via SSE
app.post('/api/chat', async (req, res) => {
  // Check for API key before attempting a call
  if (!hasApiKey()) {
    return res.status(503).json({
      error: 'API not configured',
      message: 'No API key found. Visit /api/setup-status for instructions.',
    });
  }

  // AUDIT: testerName + consent come from the chat homepage. consent gates
  // server-side session logging; testerName is optional metadata. Both default
  // to safe values if missing — no logging if consent is not explicitly true.
  const { messages, sessionId, testerName, consent } = req.body;

  // AUDIT: Auth posture — NEW sessions are gated at the first-turn paywall gate
  // below (401 sign_in_required when db is enabled); CONTINUING an owned session
  // is gated by the ownership re-check just after isFirstTurn is computed (404 on
  // mismatch). Unowned legacy sessions + db-disabled dev mode remain open by
  // design. (Was "// No auth on this endpoint" — stale since the Phase 2B gate.)
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  // ---- Message validation (prevents fake conversation history injection) ----
  // AUDIT: The client controls the message history. Without validation, someone
  // could inject fake assistant messages via dev tools to bypass prompt defenses.
  // This checks: (1) first message is from user, (2) messages alternate roles,
  // (3) conversation isn't absurdly long. See DEBUGGING.md "Prompt Security".
  //
  // ── STABLE CODES + A LOG LINE (2026-08-28) ──────────────────────────────
  // These two rejections used to answer with a prose sentence and nothing else, and
  // that cost a walk. A client cannot branch on prose, so probe.html printed the same
  // "(Something went wrong. Please try again.)" it prints for every non-200 — over a
  // 400 that was DETERMINISTIC, where retry and refresh could never work. The scan
  // read as dead and nothing said why.
  //
  // It was also invisible from this side: a gate rejection never reaches the probe
  // handler, so it writes no `generation_failures` row and left no trace at all. The
  // warn line is the whole record that this fired.
  //
  // `error` is now a CODE, and the human sentence moves to `message`.
  //
  // ⚠ `message`, NOT a new field — that is a BLAST-RADIUS finding, not a style choice.
  // index.html:1940 builds its thrown Error as `err.message || err.error || 'API request
  // failed'`, so it never compared against the prose (the only other mentions of these
  // strings in the repo are comments at index.html:480 and :2926 describing the rule).
  // But it DISPLAYS whichever it finds first, so moving the sentence anywhere except
  // `message` would have put a raw `message_sequence_invalid` in front of a learner in
  // the main chat. With the sentence on `message`, index.html shows exactly what it
  // showed before and probe.html branches on `error` — no client change needed, and
  // any future client that ignores the body is unaffected either way.
  const rejectSequence = (code, message) => {
    console.warn(`[chat] ${code} session=${sessionId || 'none'} len=${messages.length} `
      + `roles=${messages.slice(0, 4).map((m) => (m && m.role) || '?').join(',')}`);
    return res.status(400).json({ error: code, message });
  };
  // #344: THE PROBE DESIGN SESSION IS MODEL-FIRST, and that is not a bug to fix on
  // the client. The Intake OPENS the conversation — it is handed the carve's counts
  // and asks the professor what kind of check he wants — so his transcript legitimately
  // begins with an assistant turn. Every other flow on this endpoint is learner-first,
  // which is what this rule protects.
  //
  // Discriminated the same way the dispatch below is: a material and no project. That
  // keeps ONE definition of "this is a probe design request" rather than two that can
  // drift. The rest of the sequence rules (no two same-role turns in a row) still
  // apply — only the FIRST-ROLE rule is lifted.
  const isProbeDesignRequest = !!(req.body && req.body.materialId && !req.body.projectId);
  if (!isProbeDesignRequest && messages.length > 0 && messages[0].role !== 'user') {
    return rejectSequence('first_message_not_user', 'First message must be from user');
  }
  for (let i = 1; i < messages.length; i++) {
    if (messages[i].role === messages[i - 1].role) {
      return rejectSequence('message_sequence_invalid', 'Invalid message sequence');
    }
  }

  // 3-agent: read session phase from DB → load matching agent prompt.
  // See lib/three-agent.js for resolvePhase + buildA3SystemPrompt;
  // see summit/v1/notes/Three_agent_design.md for the architecture.
  //
  // For LOOP phase, the gameplan from sessions.gameplan is appended to A3's
  // system prompt via buildA3SystemPrompt (stringified JSON between sentinels).
  //
  // Admin draft override: per-agent. If the admin's cookie has a draft for the
  // agent that would load THIS turn (A1 for intake, A3 for loop), that draft
  // replaces the live prompts/agent{N}.md file. A2's draft is consumed
  // separately at the synthesis call site below. Lets Scott iterate any agent
  // without git-commit cycles.
  //
  // Phase 2B paywall: this read also drives the session-start gate below.
  // existingSessionMeta === null means "first turn of this session" → gate
  // enforces auth + credit/bypass and stub-inserts the row with user_id +
  // is_bypass_session stamped. Subsequent turns don't re-ga
  // te.
  let existingSessionMeta = null;
  if (sessionId && db.isEnabled()) {
    try {
      existingSessionMeta = await db.getSessionMeta(sessionId);
    } catch (err) {
      console.error('Failed to read session meta:', err.message);
      // Fail safe: existingSessionMeta stays null → gate treats as first turn,
      // phase defaults to 'intake'.
    }
  }
  const isFirstTurn = (existingSessionMeta === null);

  // ✅ COLD-READ VERIFIED 2026-06-12 (subsequent-turn ownership re-check)
  // AUDIT — SECURITY (IDOR): the first-turn gate below authenticates NEW
  // sessions, but CONTINUING an existing session was previously un-gated —
  // anyone with a sessionId could POST turns to another user's session (burn
  // API spend + pollute the transcript). Enforce ownership whenever the session
  // has an owner. Legacy pre-paywall sessions (userId=null) have no owner to
  // check, so they stay open. 404 (not 403) to avoid leaking session existence,
  // mirroring /api/session/score L2 + requireProjectOwnership. Pinned by
  // tests/unit/chat-ownership.test.js.
  if (
    existingSessionMeta &&
    existingSessionMeta.userId &&
    existingSessionMeta.userId !== req.user_id
  ) {
    return res.status(404).json({ error: 'session_not_found' });
  }

  // ---- Freemium routing (2026-06-03) ----
  // Credit-less non-bypass users → Probe Mode (free diagnostic + free first
  // taste). Paid/bypass users → existing Full Summit flow (unchanged).
  //
  // Routing strategy minimizes DB reads:
  //   - Resumed session in any PROBE_PHASES value → handleProbeChat (NO profile
  //     read needed; phase alone disambiguates because probe-chat.js stamps
  //     `probe_intake` on first turn instead of generic `intake`).
  //   - First turn (no session row) → read profile, decide route.
  //   - Resumed Full Summit session → falls through to existing gate (which
  //     does its own profile read on its own first-turn path).
  //
  // Net DB cost vs no-Probe: 1 extra profile read on the first turn of a NEW
  // probe session, which the existing gate also reads on first turn — so
  // effectively zero overhead.
  if (db.isEnabled() && req.user_id) {
    // AUDIT: skip routing when first turn has invalid sessionId — let the
    // existing gate's 400 invalid_session_id response fire without
    // unnecessary DB work (paywall-gate.test.js spec 2 pins this).
    const sessionIdInvalidOnFirstTurn = isFirstTurn && (!sessionId || !isValidSessionId(sessionId));
    if (!sessionIdInvalidOnFirstTurn) {
      if (existingSessionMeta && probeChat.PROBE_PHASES.has(existingSessionMeta.phase)) {
        return probeChat.handleProbeChat(req, res, {
          db,
          isValidSessionId,
          streamModel,
          PROBE_REPORT_TOOL_SCHEMA,
          MARK_GAP_CLOSED_TOOL_SCHEMA,
          validateProbeReportFn,
          validateMarkGapClosedFn,
        });
      }
      // Probe v2: any probe_v2_* session routes to the Prober (handleProbeV2Chat
      // 409s the non-active phases itself). The session was minted by
      // POST /api/probe/v2/start (the entry gate), so it's never a first turn here.
      if (existingSessionMeta && probeV2.PROBE_V2_PHASES.has(existingSessionMeta.phase)) {
        return probeV2.handleProbeV2Chat(req, res, buildProberDeps(req));
      }
      // #344: a PROBE DESIGN session routes on phase, like every branch above it.
      // Placed before the Curriculum Designer branch because the two phase sets are
      // disjoint and the probe one is cheaper to test; order is not load-bearing.
      // The session is minted by this handler's own first turn, so there is no
      // separate entry gate to keep in step.
      // A RESUMED probe design session routes on phase, like every branch above it.
      if (existingSessionMeta && probeDesignSession.DESIGN_PHASES.has(existingSessionMeta.phase)) {
        return probeDesignChat.handleProbeDesignChat(req, res, buildProbeDesignDeps(req));
      }
      // ...and its FIRST turn routes on the body, because there is no session yet to
      // route on. The handler mints it.
      //
      // THIS LINE IS THE BUG THIS BLOCK EXISTS TO FIX (2026-09-01). The phase guard
      // above was the whole dispatch, and its own comment claimed "the session is
      // minted by this handler's own first turn" — which the guard made impossible.
      // A first turn fell straight past it into the project first-turn block below,
      // which has no projectId to work with on a probe, and reached Anthropic with an
      // empty message array: 400 "messages: at least one message is required". The
      // comment and the code contradicted each other and both read fine.
      //
      // Discriminated on materialId WITHOUT projectId: a probe design session is the
      // only first turn on this endpoint that carries a material and no project. The
      // learner probe mints its session at /api/probe/v2/start, so it is never a
      // first turn here.
      if (isFirstTurn && req.body && req.body.materialId && !req.body.projectId) {
        return probeDesignChat.handleProbeDesignChat(req, res, buildProbeDesignDeps(req));
      }
      // Curriculum Designer (Master Builder Phase 1): a resumed design session
      // routes to the design handler purely on phase (like the probe branches).
      if (existingSessionMeta && curriculumDesigner.DESIGN_PHASES.has(existingSessionMeta.phase)) {
        return curriculumDesigner.handleDesignChat(req, res, buildDesignerDeps(req));
      }
      if (isFirstTurn) {
        // ---- PROBE-FIRST + Curriculum Designer (first turn of a project) ----
        // For a project whose curriculum has NOT been designed yet (null master),
        // decide in order (Taylor 2026-07-21): (1) run the diagnostic PROBE if the
        // project opted into one that's published & not-yet-taken; (2) BLOCK if
        // that probe is still being prepared; (3) hand to the Curriculum Designer
        // to author the arc. The probe runs BEFORE the designer so the arc is
        // designed already informed by the learner's gaps.
        //
        // Gated behind CURRICULUM_DESIGNER_ENABLED (the designer era): with the flag
        // OFF this whole block is skipped and project probes still run via the legacy
        // end_intake fork (agent1 intake → fork at end_intake), so the flag-off path
        // is unchanged. bypassCurriculum (standalone-in-project) skips all of this.
        if (CURRICULUM_DESIGNER_ENABLED && req.body && req.body.projectId && !req.body.bypassCurriculum) {
          const startMaster = await db.getProjectMasterGameplan(req.body.projectId);
          if (!startMaster) {
            const startProj = await db.getProject(req.user_id, req.body.projectId);
            if (!startProj) return res.status(404).json({ error: 'project_not_found' });

            // Resolve the project's probe: its OWN published probe wins; else a
            // legacy course-wide published material (pre-040 projects).
            let ownProbe = null;
            if (startProj.probeOptIn && startProj.probeMaterialId) {
              const st = await db.getProbeMaterialStatusById(startProj.probeMaterialId);
              if (st) ownProbe = { materialId: startProj.probeMaterialId, reportMode: st.reportMode, status: st.status };
            }
            let courseProbe = null;
            if ((!ownProbe || ownProbe.status !== 'published') && startProj.courseId) {
              courseProbe = await db.getPublishedProbeMaterialByCourse(startProj.courseId);
            }
            const probeRoute = firstSessionProbe.resolveFirstSessionProbeRoute({
              stage: startProj.stage, ownProbe, courseProbe,
            });

            // (2) Probe still decomposing/awaiting-publish → BLOCK the start. The
            // whole-project gate on the session-start path (below) is unreachable
            // once probe/designer return early, so enforce it here.
            if (probeRoute.kind === 'preparing') {
              return res.status(409).json({ error: 'probe_preparing', status: ownProbe && ownProbe.status });
            }

            // (1) Probe-first: mint (or resume) the diagnostic and redirect the
            // client to the probe UI. FREE — the probe precedes teaching and
            // consumes no credit, mirroring the Curriculum Designer. onScored (the
            // first-session bridge) later writes the findings memory + flips stage
            // to 'normal', so the next open falls through to the designer.
            if (probeRoute.kind === 'probe') {
              let probeSid = null;
              // AGREEMENTS BEFORE A NEW PROBE — this door too (ruling #103, mirroring
              // #94 on /api/probe/v2/start). A course first-session probe reports to
              // the professor exactly like a standalone one, so it is not minted
              // without a terms acceptance AND a consent record. Refusal is the same
              // 403 agreements_required JSON, sent BEFORE any SSE header, and
              // index.html sends the student to /legal/accept.html with a return path
              // to this project. A probe the student already has here still resumes.
              // AUDIT: set inside the try below but answered AFTER it, so the
              // existing "mint failed -> fall through to the designer" degrade can
              // never swallow a refusal (a refusal is not a failure to degrade from).
              let agreementsRefusal = null;
              try {
                const existing = await db.getActiveProbeSessionForProject(req.user_id, req.body.projectId);
                if (existing && existing.sessionId) probeSid = existing.sessionId; // resume-guard (F1)
                if (!probeSid) {
                  let agreements = null;
                  try {
                    agreements = await db.getProbeStartAgreements(req.user_id);
                  } catch (agreeErr) {
                    console.error(`[probe-first] agreements check failed — refusing to mint project=${req.body.projectId}:`, agreeErr.message);
                    agreementsRefusal = { status: 503, body: { error: 'agreements_check_failed' } };
                  }
                  if (agreements) {
                    const missing = ['terms', 'consent'].filter((k) => !agreements[k]);
                    if (missing.length) agreementsRefusal = { status: 403, body: { error: 'agreements_required', missing } };
                  }
                }
                if (!probeSid && !agreementsRefusal) {
                  probeSid = 'probe-v2-' + require('crypto').randomUUID();
                  await db.mintProbeV2Session({
                    sessionId: probeSid,
                    userId: req.user_id,
                    materialId: probeRoute.materialId,
                    disclosedMode: probeRoute.disclosedMode,
                    projectId: req.body.projectId,
                  });
                }
              } catch (err) {
                // Safe-degrade: mint/resume failed → fall through to the designer so
                // the learner still gets a working session (the probe is skipped for
                // this project rather than dead-ending). Rare; logged for diagnosis.
                console.error(`[probe-first] mint/resume failed project=${req.body.projectId}:`, err.message);
                probeSid = null;
              }
              if (agreementsRefusal) return res.status(agreementsRefusal.status).json(agreementsRefusal.body);
              if (probeSid) {
                res.setHeader('Content-Type', 'text/event-stream');
                res.setHeader('Cache-Control', 'no-cache');
                res.setHeader('Connection', 'keep-alive');
                res.flushHeaders();
                const probeStart = { type: 'probe_start', sessionId: probeSid };
                // Surface the disclosure notice when the prof set a non-'none' mode
                // (learner is told before probing) — mirrors /api/probe/v2/start.
                if (probeRoute.disclosedMode && probeRoute.disclosedMode !== 'none') {
                  probeStart.disclosure = {
                    mode: probeRoute.disclosedMode,
                    notice: probeV2.DISCLOSURE_NOTICES[probeRoute.disclosedMode],
                  };
                }
                res.write(`data: ${JSON.stringify(probeStart)}\n\n`);
                res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
                res.end();
                return;
              }
              // else: degraded (probeSid null) → fall through to designer/normal ↓
            }

            // (2b) DECOMPOSE GATE (#263, Taylor 2026-08-11). The Architect designs
            // FROM the carve, so a project whose background decompose has not landed
            // is not designable yet. Before #263 the handler carved on demand and a
            // dead background run cost only latency; Taylor ruled the session should
            // wait for a real carve instead, which makes a silent failure a lockout —
            // hence the status row, the auto-retry and the retry endpoint.
            //
            // PLACED AFTER THE PROBE BRANCH ON PURPOSE: the diagnostic is a separate
            // pipeline (probe_materials) that does not read the carve, so a learner
            // can still take their probe while the decompose is running. Only the
            // DESIGN step actually depends on it.
            //
            // Scope, all three required (AC2):
            //   - the split flag is ON. With it off the Architect emits the
            //     decomposition inline and no background carve ever runs, so gating
            //     would lock out every project on the flag-off path.
            //   - this project has no master_gameplan (guaranteed by !startMaster).
            //   - this project HAS source. A source-less project is a legitimate
            //     design shape and there is nothing to carve.
            if (DECOMPOSE_SPLIT_ENABLED) {
              const startRow = {
                status: startProj.decomposeStatus,
                reason: startProj.decomposeReason,
                attempts: startProj.decomposeAttempts,
                updatedAt: startProj.decomposeUpdatedAt,
                diag: startProj.decomposeDiag,
              };
              const dstate = decomposeRunner.deriveDecomposeState(
                startRow,
                {
                  hasSource: Array.isArray(startProj.sourceFiles) && startProj.sourceFiles.length > 0,
                  // INTENT-CHECK FIX (2026-08-11): this was hardcoded false on the
                  // reasoning that !startMaster guarantees it. It does not —
                  // getProjectMasterGameplan collapses a QUERY ERROR to null
                  // (db.js:2037-2040), so a read blip on a DESIGNED pre-#256 project
                  // fell into the gate and 409'd a live learner out of their own
                  // course (the AC2 hole). startProj carries the real value.
                  hasMasterGameplan: !!startProj.masterGameplan,
                },
              );
              // #274 — same reap as the project read path. This one matters more: the
              // learner is standing at the gate right now, so this is the read most
              // likely to be the one that finds a dead row.
              decomposeRunner.reapStaleRunning({
                projectId: req.body.projectId, row: startRow, derived: dstate, deps: { db },
              });
              if (dstate.state !== 'ready') {
                // A 'not_started' project with a source means the debounce never fired
                // or a deploy unref'd it away before the run began — there is no
                // row-level trace of either. Kick one off so the learner's wait is
                // actually progressing rather than waiting on nothing.
                if (dstate.state === 'not_started') {
                  // INTENT-CHECK FIX (2026-08-11): this used to call
                  // scheduleProjectDecompose, which CLEARS the stored carve before
                  // running (it is built for the source-changed case). Since the status
                  // write swallows its own failures, a project whose carve stored fine
                  // but whose 'ready' write failed reads as not_started — and the kick
                  // would have deleted good work and repaid the whole forced-32k run,
                  // invisibly. The retry wrapper has an already-decomposed pre-check and
                  // clears nothing, and !startMaster already covers the designed-project
                  // guard that scheduleProjectDecompose was adding.
                  const kickDeps = buildDesignerDeps(req);
                  decomposeRunner.runProjectDecomposeWithRetry({
                    projectId: req.body.projectId,
                    userId: req.user_id,
                    deps: kickDeps,
                  }).catch((e) => console.error('[decompose-gate] kick failed:', e && e.message));
                }
                return res.status(409).json({ error: 'decompose_pending', decompose: dstate });
              }
            }

            // (3) No pending probe (none opted in, a failed probe, or it already
            // ran and stage flipped to 'normal') → hand to the Curriculum Designer
            // to author the arc (informed by the probe findings when one ran).
            return curriculumDesigner.handleDesignChat(req, res, buildDesignerDeps(req));
          }
        }
        // Route to Probe when EITHER (a) the caller explicitly asked for it via
        // the Probe button — paid/bypass on-demand diagnosis (spec cl. 7a/16/AC11),
        // FREE because handleProbeChat never decrements — OR (b) the user is a
        // free-tier explorer (0 credits, non-bypass). The explicit flag matters
        // only on the first turn; turn 2+ routes via the phase-based branch above.
        //
        // BANDAID 2026-06-24 (Scott todo #13): a first turn carrying a projectId
        // is an explicit PROJECT-session start (deep-linked from /?projectId=…).
        // The freemium auto-probe (branch b) must NOT hijack it — doing so minted
        // a project-less, sourceless probe_triage session that loaded no source
        // and stonewalled the learner asking for material already attached to the
        // project. A project start instead falls through to the normal session-
        // start gate, which paywalls a truly credit-less user (402) rather than
        // dead-ending them in a sourceless probe. The EXPLICIT Probe button
        // (branch a) still routes to Probe from anywhere, project or not.
        // AUDIT: proper fix (logged) — first-session-probe should run from the
        // project's OWN published probe material, not the freemium topicless
        // probe; until then project starts simply skip the freemium probe.
        const explicitProbe = !!(req.body && req.body.probe === true);
        const startingProjectSession = !!(req.body && req.body.projectId);
        const routingProfile = await db.getProfile(req.user_id);

        // Migration 099 — a SUBSCRIBER IS NOT A FREE-TIER EXPLORER.
        // This branch reads creditBalance === 0 as "free tier", which was true
        // while credits were the only paid path. A $7.99/mo subscriber holds
        // ZERO credits by design, so without this check every subscriber is
        // hijacked into the freemium probe and never reaches the paid session
        // they are being billed for — silently, since the probe works fine.
        //
        // Read only in the case that would otherwise be hijacked (0 credits,
        // non-bypass), so the common paths cost no extra query.
        let routingHasSubscription = false;
        if (routingProfile && routingProfile.creditBalance === 0 && !routingProfile.isBypass) {
          const routingSub = await db.getSubscription(req.user_id);
          routingHasSubscription = !!(routingSub && routingSub.isActive);
        }

        if (
          explicitProbe
          || (!startingProjectSession
            && routingProfile && routingProfile.creditBalance === 0 && !routingProfile.isBypass
            && !routingHasSubscription)
        ) {
          return probeChat.handleProbeChat(req, res, {
            db,
            isValidSessionId,
            streamModel,
            PROBE_REPORT_TOOL_SCHEMA,
            MARK_GAP_CLOSED_TOOL_SCHEMA,
            validateProbeReportFn,
            validateMarkGapClosedFn,
          });
        }
      }
    }
  }

  // ---- Session-start gate (Phase 2B paywall) ----
  // First turn requires (a) auth via Bearer JWT, (b) credit > 0 OR is_bypass.
  // Stub-inserts the session row so:
  //   1. end_intake decrement can read is_bypass_session from the row
  //   2. credit_refunds_owed FK to sessions has a row to point at
  //   3. recordChatExchange's UPDATE branch (post-SSE) finds the existing row
  //
  // AUDIT: Gate only fires when db.isEnabled(). Local dev / deploy-gate tests
  // run without Supabase, so paywall isn't enforced there — that's intentional.
  // In production SUPABASE_URL is always set, so the gate always fires.
  //
  // AUDIT: sessionUserId + sessionIsBypass tracked at request scope so the
  // end_intake decrement hook below can read them without re-querying the DB.
  // On first turn they come from the gate; on subsequent turns from the
  // existing session row.
  let sessionUserId = null;
  let sessionIsBypass = false;
  // Migration 099. 'bypass' | 'subscription' | 'credits'. Decides whether the
  // credit decrement fires later in this request — a subscriber holds no
  // credits, so charging them would 402 a paying user mid-session.
  let sessionAccessMode = 'credits';
  if (isFirstTurn && db.isEnabled()) {
    if (!req.user_id) {
      return res.status(401).json({
        error: 'sign_in_required',
        message: 'Please sign in to start a session.',
      });
    }
    if (!sessionId || !isValidSessionId(sessionId)) {
      // Frontend must generate a valid session_id on load. Without it we
      // can't track which session got the credit / FK refund rows to it.
      return res.status(400).json({
        error: 'invalid_session_id',
        message: 'A valid session_id is required.',
      });
    }
    const profile = await db.getProfile(req.user_id);
    if (!profile) {
      // The handle_new_auth_user trigger on auth.users INSERT auto-creates
      // the profile — missing profile means either trigger failure or a
      // pre-trigger user. Either way we can't gate safely without the row.
      console.error(`[gate] profile missing for authenticated user ${req.user_id}`);
      return res.status(500).json({
        error: 'profile_missing',
        message: 'Account state error — please contact support.',
      });
    }
    // TEMPORARY: PAYWALL_DISABLED env-var override treats everyone as bypass.
    // Set in Render env vars during the window between paywall code shipping
    // and Stripe Checkout landing (Phase 2C/Stripe queued Thu) — users can
    // session freely without seeing the 402 paywall before "Link your card"
    // is a working button. Unset (or remove the env var entirely) the moment
    // Stripe is wired so credit math becomes load-bearing again. Cleaner
    // than SQL-bypassing all profiles because: (a) no DB state to selectively
    // un-bypass later, (b) auditable in code, (c) one-toggle in Render.
    // Origin: Taylor 2026-05-20.
    // ---- Access decision (migration 099: subscription | credits | bypass) ----
    // Order and rationale live in lib/subscription-access.js so the gate, the
    // status endpoint, and the tests cannot drift apart on a money rule.
    //
    // SOFT BLOCK: the spend cap is enforced HERE, and this whole block runs on
    // the FIRST TURN ONLY. That is what makes the block soft — a session already
    // under way is never re-gated, so a learner who crosses the cap mid-session
    // finishes it and meets the wall at their next session start (Taylor ruled
    // 2026-09-01). Moving this onto every turn would silently make it hard.
    if (process.env.PAYWALL_DISABLED === '1' || profile.isBypass) {
      sessionIsBypass = true;
      sessionAccessMode = 'bypass';
    } else {
      const access = await subscriptionAccess.resolveAccess({
        userId: req.user_id, profile, db,
      });
      if (!access.allowed) {
        if (access.reason === 'spend_cap_reached') {
          // 429, not 402: they HAVE paid. A 402 here would send a paying
          // subscriber to the buy page, which is both wrong and insulting.
          return res.status(429).json({
            error: 'spend_cap_reached',
            message: "You've hit this month's usage limit. It resets when your next billing period starts.",
            resetAt: access.resetAt,
          });
        }
        return res.status(402).json({
          error: 'no_access',
          reason: access.reason,
          message: access.reason === 'subscription_inactive'
            ? 'Your subscription is not active. Visit /onboarding/paywall.html to restart it.'
            : 'No sessions remaining. Visit /onboarding/paywall.html to subscribe.',
        });
      }
      sessionIsBypass = false;
      sessionAccessMode = access.mode;   // 'subscription' | 'credits'
    }
    sessionUserId = req.user_id;
    // AUDIT: project_id is optional on session creation. Frontend passes
    // it in the first /api/chat body when the user started this session
    // from a project. Null/undefined → standalone session.
    const projectIdFromBody = (req.body && req.body.projectId) || null;

    // ✅ COLD-READ VERIFIED 2026-06-15 (project ownership at session-start gate)
    // AUDIT — SECURITY (IDOR / FERPA): verify ownership of a body-supplied
    // projectId BEFORE storing it on the session. The downstream A1/A2 context
    // builders fetch this project's source-file text + master gameplan + score
    // gaps by projectId on the service-role client (no RLS), so an unverified
    // projectId would let a user start a session with a VICTIM's projectId and
    // leak their data. The sessions.project_id FK validates existence, not
    // ownership. db.getProject is owner-scoped (.eq user_id) and returns null
    // for not-found OR not-owned → 404 either way (no existence leak), mirroring
    // requireProjectOwnership. Pinned by tests/unit/chat-project-ownership.test.js.
    if (projectIdFromBody) {
      const ownedProject = await db.getProject(req.user_id, projectIdFromBody);
      if (!ownedProject) {
        return res.status(404).json({ error: 'project_not_found' });
      }
      // WHOLE-PROJECT GATE (migration 040, plan §2.4): a project that opted into a
      // probe is not usable until the probe is PUBLISHED. Block session start while
      // it is still decomposing / awaiting prof review, so the learner can't begin a
      // session that would silently fall through to a normal (non-probe) flow.
      // 'failed' does NOT gate (Taylor 2026-06-25) — the project stays usable.
      if (ownedProject.probeOptIn && ownedProject.probeMaterialId) {
        const probeStatus = await db.getProbeMaterialStatusById(ownedProject.probeMaterialId);
        if (probeStatus && probeOnProject.isProbeStatusGating(probeStatus.status)) {
          return res.status(409).json({ error: 'probe_preparing', status: probeStatus.status });
        }
      }
      // ---- Master Builder Phase 0: past-last-rung completion gate ----
      // A project whose curriculum arc is fully taught must not spin a fresh
      // teaching session (Scott Master Builder scope §4b — the wander fix).
      // Skip standalone-in-project sessions (they bypass the curriculum). The
      // predicate fails open on a null/empty/malformed arc, so session 1 (no
      // master yet) and any garbage curriculum proceed normally — only a valid,
      // fully-consumed arc returns 409.
      if (!(req.body && req.body.bypassCurriculum)) {
        const projMaster = await db.getProjectMasterGameplan(projectIdFromBody);
        const projArc = projMaster ? projMaster.curriculum : null;
        if (Array.isArray(projArc) && projArc.length > 0) {
          const closedCount = await db.countClosedSessions({ projectId: projectIdFromBody });
          if (isProjectPastLastRung(closedCount, projArc)) {
            return res.status(409).json({ error: 'project_complete', rungs: projArc.length });
          }
        }
      }
    }
    // AGREEMENTS BEFORE A SESSION THAT WILL BECOME A PROBE (ruling #104). A
    // project's first session with a published probe starts as an intake chat and
    // is converted into a probe at end_intake (convertSessionToProbeV2, below).
    // Refusing at that hand-off would strand the student mid-chat after a credit
    // charge, so the terms+consent check (#94/#103) runs HERE, on the first turn,
    // before the session row exists or anything is charged — same 403
    // agreements_required that index.html turns into /legal/accept.html?next=.
    // SCOPE: only a first turn that can reach the hand-off — the project is in its
    // first_session stage and resolves to a published probe (the same resolver the
    // probe-first door uses). Plain tutoring sessions are untouched, and a session
    // already under way never reaches this block (first turn only).
    // ONE PREDICATE (ruling #108): this check and the hand-off (probeForkPromise)
    // both call firstSessionProbe.resolveIntakeProbeFork, so they cannot drift.
    // Pinned cell-by-cell in tests/contracts/intake-probe-fork-predicate.test.js.
    // No curriculum / master-gameplan term: the hand-off has none, and adding one
    // here alone would let curriculum-present probe sessions slip past.
    // AUDIT: getProjectProbeRouting reads a read error as "no probe", so this check
    // does not gate then — the hand-off gate (#106) still stops the conversion.
    // AUDIT: any read error here refuses (503); it never creates the session.
    if (projectIdFromBody) {
      let agreementsRefusal = null;
      try {
        const forkMaterial = await firstSessionProbe.resolveIntakeProbeFork(db, req.user_id, projectIdFromBody);
        if (forkMaterial) {
          const agreements = await db.getProbeStartAgreements(req.user_id);
          const missing = ['terms', 'consent'].filter((k) => !agreements[k]);
          if (missing.length) agreementsRefusal = { status: 403, body: { error: 'agreements_required', missing } };
        }
      } catch (agreeErr) {
        console.error(`[gate] intake-probe agreements check failed — refusing project=${projectIdFromBody}:`, agreeErr.message);
        agreementsRefusal = { status: 503, body: { error: 'agreements_check_failed' } };
      }
      if (agreementsRefusal) return res.status(agreementsRefusal.status).json(agreementsRefusal.body);
    }
    // Standalone-in-project signal — when set with projectId, session
    // belongs to the project (memories flow) but bypasses curriculum and
    // decomposed source during A2 synthesis.
    const bypassCurriculumFromBody = !!(req.body && req.body.bypassCurriculum);
    try {
      await db.insertSessionStub({
        sessionId,
        userId: req.user_id,
        isBypassSession: sessionIsBypass,
        accessMode: sessionAccessMode,
        projectId: projectIdFromBody,
        bypassProjectCurriculum: bypassCurriculumFromBody,
      });
    } catch (err) {
      console.error(
        `[gate] insertSessionStub failed user=${req.user_id} session=${sessionId} project=${projectIdFromBody}:`,
        err.message,
      );
      return res.status(500).json({ error: 'session_init_failed' });
    }
    // Re-read the freshly-inserted stub so the REST of this first-turn request
    // sees the session's project context (projectId, bypassProjectCurriculum,
    // userId). Without this, existingSessionMeta stayed null for all of turn 1,
    // so selectAgent1Prompt() couldn't see projectId and always loaded
    // agent1.md (full intake → Priming) — even for a returning project session
    // that should open with agent1_returning (WelcomeBack). isFirstTurn was
    // captured above the gate, so credit/decrement logic is unaffected; phase
    // resolves to 'intake' for the fresh stub (resolvePhase defaults to intake).
    existingSessionMeta = await db.getSessionMeta(sessionId);
  } else {
    // Not first turn — read paywall state from the existing row.
    // Pre-paywall (legacy) sessions have userId=null + isBypassSession=false;
    // end_intake decrement skips the credit math when userId is null.
    sessionUserId = existingSessionMeta?.userId ?? null;
    sessionIsBypass = !!existingSessionMeta?.isBypassSession;
    // Migration 099. Defaults to 'credits' in _sessionRowToMeta for pre-099
    // rows, so a resumed legacy session charges exactly as it did before.
    sessionAccessMode = existingSessionMeta?.accessMode ?? 'credits';
  }

  const resolvedPhase = threeAgent.resolvePhase(existingSessionMeta);
  const sessionGameplan = existingSessionMeta?.gameplan ?? null;

  // ---- PROJECT TRACK (#305) — the A1/A2 cut ----------------------------------
  // A project session with a committed master gameplan skips intake entirely:
  // no Agent 1, no Agent 2, no end_intake. Agent 3 opens the session itself,
  // reading the master gameplan directly (spec: notes/specs/project_mode_a1a2_cut_spec.md).
  //
  // The flip happens HERE rather than at session creation because session rows
  // are minted in several places (start, gate, resume, why-summit) and a phase
  // written at creation would have to be right in all of them. Resolving it on
  // the turn keeps one owner for the decision.
  //
  // AUDIT: the phase is flipped in memory first and persisted below, so a crash
  // between the two just re-flips on the next turn (idempotent — the flip reads
  // the same master gameplan and reaches the same answer).
  // ---- WHERE THE CREDIT IS CHARGED ON THIS TRACK (Taylor ruled 2026-08-20) ----
  // A standalone session commits its credit at end_intake — "the learner finished
  // intake, they are committed." The project track has NO intake, so that line is
  // never reached and every project session would run FREE, silently: no error, the
  // credit math simply never happens. Scott's spec does not mention billing; this
  // falls out of the cut.
  //
  // The charge moves to the phase flip, which is the project track's equivalent
  // commitment point: Agent 3 opens the session, and there is no intake to abandon.
  // Same exemptions as end_intake — bypass sessions, legacy/pre-paywall rows with
  // no userId, and the Why Summit free taste (entitlement-funded, consumed at
  // end_loop).
  //
  // ORDER IS LOAD-BEARING: decrement, then persist the flip, and REFUND if the
  // persist fails. The flip is what makes the charge once-per-session — it is
  // guarded on phase === 'intake', which is only true before the write lands. If we
  // charged and the write failed, the next turn would re-enter this branch and
  // charge the learner a SECOND time for the same session. Refunding on a failed
  // persist is what keeps that impossible.
  const projectTrack = await isProjectTrackSession(existingSessionMeta, { db });
  let phase = resolvedPhase;

  // ---- PRECONDITION: Scott's project-mode prompt must be published (spec F7) ----
  // The project track needs its OWN Agent 3 — one that opens the session itself and
  // reads the gameplan directly. The standalone prompt expects an Agent-2 brief it
  // will never receive, so falling back to it would produce a fluent, confident,
  // WRONG session: the failure would look like ordinary tutoring.
  //
  // Taylor ruled: refuse loudly instead. He accepted that project sessions break
  // until Scott publishes (Summit has no users; standalone is unaffected), and a
  // visible refusal is what makes that acceptance honest rather than silent.
  //
  // ⚠ CHECKED BEFORE THE CHARGE, deliberately. Refusing after the decrement would
  // bill the learner for a session that never ran.
  if (projectTrack && PROJECT_A3_PROMPT() === null) {
    console.error(
      `[project-track] REFUSED session=${sessionId}: prompts/agent3_project.md is not published`,
    );
    return res.status(503).json({
      error: 'project_mode_prompt_missing',
      message: 'Project sessions are unavailable until the project-mode tutor prompt is published.',
    });
  }

  if (projectTrack && phase === 'intake') {
    const chargeable = sessionUserId
      && !sessionIsBypass
      // Migration 099: subscribers hold no credits; charging them would fail
      // the decrement and 402 a paying user mid-session.
      && sessionAccessMode !== 'subscription'
      && existingSessionMeta?.tasteVariant !== 'why_summit';
    let charged = false;

    if (chargeable) {
      try {
        const dec = await db.atomicDecrementCredit(sessionUserId);
        if (!dec.success) {
          // The paywall gate confirmed credit > 0 at first turn, so this is a
          // two-tab race or DB drift — the same conditions end_intake surfaces
          // rather than swallowing. Refuse the turn; nothing has been mutated.
          console.warn(
            `[project-track] decrement failed user=${sessionUserId} session=${sessionId} reason=${dec.reason}`,
          );
          return res.status(402).json({ error: 'insufficient_credits', reason: dec.reason });
        }
        charged = true;
      } catch (err) {
        console.error(`[project-track] decrement threw session=${sessionId}:`, err.message);
        return res.status(500).json({ error: 'credit_check_failed' });
      }
    }

    try {
      await db.updateSessionPhase({ sessionId, phase: 'loop' });
      phase = 'loop';
    } catch (err) {
      console.error(`[project-track] phase flip failed session=${sessionId}:`, err.message);
      if (charged) {
        // Give it back. Without this the learner is charged for a session that
        // did not start, and is charged AGAIN when they retry.
        await db.refundCreditAndLog(
          sessionUserId, sessionId, 'project_track_phase_flip_failed',
        ).catch((e) => console.error(`[project-track] refund failed session=${sessionId}:`, e.message));
      }
      return res.status(503).json({ error: 'session_start_failed' });
    }
  }

  // ============================================================
  // PHASE: awaiting_close_response → fire A4 directly (Slice D)
  // ============================================================
  //
  // Set by the end_loop transfer_problem branch on the previous turn. The
  // user's current message IS the unaided application response. Route to A4
  // (scoreSession) instead of A3, transition to phase='closed', send SSE
  // score event, and end.
  //
  // AUDIT: Skip A3 prompt loading, gameplan injection, char-cap check, and
  // image processing — none apply to a scoring turn.
  if (phase === 'awaiting_close_response') {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const pendingClose = existingSessionMeta?.pendingClose ?? null;

    // Defensive: phase says awaiting but pending_close was cleared somehow.
    // Shouldn't happen — setSessionCloseState writes them together. If it does,
    // roll back to loop so the user can keep chatting.
    if (!pendingClose || !pendingClose.application_problem) {
      console.error(
        `[awaiting_close] phase=awaiting_close_response but pending_close missing session=${sessionId}`,
      );
      try {
        await db.setSessionCloseState({ sessionId, phase: 'loop', pendingClose: null });
      } catch (err) {
        console.error(`[awaiting_close] rollback to loop failed: ${err.message}`);
      }
      res.write(`data: ${JSON.stringify({
        type: 'error',
        message: 'Session state was lost — please continue or click Finished.',
      })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      res.end();
      return;
    }

    // The last message in `messages` should be the user's application response.
    if (!messages.length || messages[messages.length - 1].role !== 'user') {
      console.warn(
        `[awaiting_close] no trailing user message session=${sessionId} — rolling back to loop`,
      );
      try {
        await db.setSessionCloseState({ sessionId, phase: 'loop', pendingClose: null });
      } catch (err) {
        console.error(`[awaiting_close] rollback failed: ${err.message}`);
      }
      res.write(`data: ${JSON.stringify({
        type: 'error',
        message: 'No application response found — please send your answer to the transfer problem.',
      })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      res.end();
      return;
    }

    // Combine any uploaded file(s) with the typed reply so the Scorer (A4) grades
    // the learner's PRODUCED artifact (e.g. a pivot-table file) against the
    // application_problem (Mechanism C). No upload → typedText unchanged.
    // AUDIT: an uploaded artifact can be large (up to MAX_TEXT_LENGTH); this path
    // skips the chat char-cap check (see the top-of-handler AUDIT), so a very large
    // file could exceed A4's context. Fine for the small-file pivot-table use case;
    // revisit if big artifacts get scored here.
    const sessionUploads = sessionFiles.get(sessionId);
    const applicationResponse = firstSessionProbe.buildApplicationResponse(
      messages[messages.length - 1].content,
      sessionUploads && sessionUploads.texts,
    );

    // (The application response IS persisted now — see the recordChatExchange in
    // the result.success branch below. It is written AFTER scoring rather than
    // here, so a failed score that rolls back to phase='loop' doesn't leave a
    // scored-looking exchange in a session the learner is still chatting in.)

    res.write(`data: ${JSON.stringify({ type: 'scoring' })}\n\n`);

    // Load A4 prompt (admin draft override wins).
    let agent4Prompt;
    const draftPrompt = getDraftPromptForAgent(req, 'agent4');
    if (draftPrompt) {
      agent4Prompt = draftPrompt;
    } else {
      try {
        agent4Prompt = fs.readFileSync(
          path.join(__dirname, 'prompts/agent4.md'),
          'utf-8',
        );
      } catch (err) {
        console.error(`[awaiting_close] agent4.md read failed: ${err.message}`);
        res.write(`data: ${JSON.stringify({
          type: 'error',
          message: 'Scoring prompt failed to load — try the Finished button.',
        })}\n\n`);
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
        res.end();
        return;
      }
    }

    // Pull the full session (meta + messages) from DB. The transcript includes
    // every prior turn including A3's close paragraph from the previous /api/chat
    // call (persisted via recordChatExchange at end of that turn). The current
    // user message (the application response) is NOT in the DB transcript —
    // we pass it separately to scoreSession as applicationResponse, which A4
    // sees as a tagged input distinct from the transcript per A4's prompt.
    let fullSession;
    try {
      fullSession = await db.getSession(sessionId);
    } catch (err) {
      console.error(`[awaiting_close] getSession failed: ${err.message}`);
      res.write(`data: ${JSON.stringify({
        type: 'error',
        message: 'Session load failed — try the Finished button.',
      })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      res.end();
      return;
    }
    if (!fullSession || !fullSession.meta) {
      res.write(`data: ${JSON.stringify({
        type: 'error',
        message: 'Session not found.',
      })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      res.end();
      return;
    }

    try {
      const result = await scoreSession({
        session: fullSession,
        agent4Prompt,
        a5DraftPrompt: getDraftPromptForAgent(req, 'agent5'),
        applicationProblem: pendingClose.application_problem,
        applicationResponse,
      });

      if (result.success) {
        // Transition to closed + clear pending_close atomically.
        if (db.isEnabled()) {
          try {
            await db.setSessionCloseState({
              sessionId,
              phase: 'closed',
              pendingClose: null,
            });
          } catch (err) {
            console.error(
              `[awaiting_close] close transition failed session=${sessionId}: ${err.message}`,
            );
            // Don't block the user-facing score — they can see their score.
            // Worst case: phase is still awaiting_close_response. Frontend
            // (Slice E) handles by treating closed-state as "session ended."
          }
        }
        // Why Summit: consume the free taste on GENUINE completion (phase→closed,
        // A4 succeeded). On A4 failure the code rolls back to loop/retry and never
        // reaches here, so the taste stays in_progress (resumable) per the F8
        // ruling (Taylor 2026-06-17). Idempotent (consume_free_session only flips
        // in_progress) + non-fatal: the learner already has their score.
        if (existingSessionMeta?.tasteVariant === 'why_summit' && existingSessionMeta?.userId) {
          try {
            await db.consumeFreeSession(existingSessionMeta.userId);
            await db.recordExperimentEvent({
              userId: existingSessionMeta.userId,
              cohort: 'why_summit',
              eventType: 'session_completed',
              sessionId,
            });
          } catch (e) {
            console.error(`[awaiting_close] why_summit consume failed session=${sessionId}: ${e.message}`);
          }
        }
        // PERSIST THE CAPSTONE (2026-08-03). The learner's transfer-problem answer
        // is the one unaided attempt the whole session builds toward, and until now
        // it was scored and then DROPPED — the old TODO above reasoned that the
        // score row was canonical. It isn't, for two consumers that both read
        // `messages`: (1) any later A3 turn, which without this genuinely cannot see
        // the answer and will tell the learner they never answered (live 2026-08-03,
        // session c2f6dadf — "You haven't answered it yet" to a learner who had);
        // (2) the learner re-reading their own transcript.
        //
        // Deliberately AFTER scoring + the phase→closed transition, so the failure
        // branch below (which rolls back to phase='loop') never leaves a
        // scored-looking exchange in a session the learner is still chatting in.
        //
        // Assistant side = a SHORT human line, not the score JSON: this row is
        // replayed as conversation context on later turns, and pasting a scoring
        // payload in as if the tutor had said it would corrupt that context. The
        // score itself already has a canonical home (the `scores` row + the SSE
        // event above); this is the transcript's record that the exchange happened.
        // AUDIT: fire-and-forget like every other recordChatExchange — a persist
        // failure must never block a learner from seeing the score they earned. The
        // [PERSIST-FAILURE] log is the signal. Label 'agent4' requires migration 065;
        // without it applied this is silently dropped (checkAgentLabelDrift shouts at
        // boot, and tests/live_messages_agent_constraint.js is the regression guard).
        db.recordChatExchange({
          sessionId,
          testerName: existingSessionMeta?.testerName,
          consent: existingSessionMeta?.consent,
          userContent: applicationResponse,
          assistantContent: 'Session closed — your transfer answer was scored. See your report card for the full read.',
          agent: 'agent4',
        });
        res.write(`data: ${JSON.stringify({
          type: 'score',
          payload: result.scoreInput,
          score_id: result.scoreRowId,
          persisted: result.persisted,
          rubric_version: result.rubricVersion,
          // Server-decided, never model-authored: 'prior_session' | 'probe' | 'estimated'.
          // The card draws a delta only off a MEASURED baseline (2026-08-03).
          baseline_source: result.baselineSource,
        })}\n\n`);
      } else {
        // Scoring failed. Roll back to phase=loop so the user isn't stuck —
        // they can either continue chatting or use the Finished button. The
        // pending_close is gone (acceptable cost vs being stuck).
        console.warn(
          `[awaiting_close] scoring failed session=${sessionId} error=${result.error}`,
        );
        try {
          await db.setSessionCloseState({ sessionId, phase: 'loop', pendingClose: null });
        } catch (err) {
          console.error(`[awaiting_close] rollback after fail: ${err.message}`);
        }
        res.write(`data: ${JSON.stringify({
          type: 'error',
          message: existingSessionMeta?.tasteVariant === 'why_summit'
            ? 'The agent failed to summarize — you can try again.'
            : 'Scoring failed — you can try again from the Finished button or keep chatting.',
        })}\n\n`);
      }
    } catch (err) {
      // Unexpected throw — same rollback so user isn't stuck.
      console.error(`[awaiting_close] scoreSession threw session=${sessionId}: ${err.message}`);
      try {
        await db.setSessionCloseState({ sessionId, phase: 'loop', pendingClose: null });
      } catch (e) {
        console.error(`[awaiting_close] rollback after throw: ${e.message}`);
      }
      res.write(`data: ${JSON.stringify({
        type: 'error',
        message: existingSessionMeta?.tasteVariant === 'why_summit'
          ? 'The agent failed to summarize — you can try again.'
          : 'Scoring failed unexpectedly — you can try again from the Finished button.',
      })}\n\n`);
    }

    res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
    res.end();
    return;
  }

  // ============================================================
  // PHASE: closed → tell user the session is done (Slice D bonus, frontend lock = Slice E)
  // ============================================================
  //
  // POST-SCORE REVIEW (2026-07-17, Taylor): a scored session stays in phase
  // 'closed'. This USED to short-circuit with a `session_closed` dead-end signal.
  // Now it FALLS THROUGH to the Agent 3 path below so the learner can keep the
  // composer open and ask follow-up questions about the closing problem or their
  // score (buildA3ReviewBlock appends the guardrail; gameplan injected below).
  // Safe because:
  //   - end_loop's scoring/close ACTION is gated on phase === 'loop' (~line 2555),
  //     so A3 physically cannot re-score or re-close a 'closed' session even if it
  //     emits the tool; and
  //   - the full transcript already carries the closing problem + the learner's
  //     answer, so A3 has the context to discuss it.
  // (No early return here anymore — the old session_closed SSE signal is retired;
  // the frontend's enterScoreReviewUI keeps the composer live instead of locking.)

  // ---- GUARD (todo #142): only a session carrying A2's handoff may reach A3.
  // A3 (the teaching loop) can run only once A2 has produced the session gameplan.
  // The ONLY non-intake phases that legitimately reach this line are 'loop' and
  // the post-score 'closed' review (both always carry a gameplan — synthesizeAndStore
  // writes gameplan + phase atomically). Every other phase not dispatched above —
  // a terminal/non-teaching phase like 'design_closed' (the curriculum-design setup
  // session), or any future/unknown phase — has no TEACHING brief and must be
  // refused, not routed to A3. A3 otherwise wakes with no brief and leaks an internal
  // "Waiting on the brief from Agent 2…" message to the learner (real repro 2026-07-17,
  // session c1227c98).
  //
  // ⚠ Why an allowlist on PHASE, not `!sessionGameplan` (the original ec2df65 guard):
  // a 'design_closed' session DOES carry a gameplan (the DESIGN arc — verified in prod,
  // all design_closed rows have gameplan IS NOT NULL), so the null-gameplan check could
  // never fire on it. The phase allowlist catches it because of WHAT the phase is, not
  // whether a gameplan happens to be present. The `|| !sessionGameplan` clause is kept
  // as defense-in-depth for a corrupt loop/closed row with a missing brief.
  // Pinned by tests/unit/design-closed-guard.test.js.
  //
  // ⚠ #305: the `|| !sessionGameplan` clause is skipped on the PROJECT TRACK. A
  // project-track session legitimately has NO session gameplan — that is the whole
  // point of cutting Agent 2 — and Agent 3 reads the master gameplan instead. The
  // phase allowlist still applies, so a design_closed or unknown phase is refused
  // exactly as before; only the missing-brief clause is relaxed, and only for the
  // track that is defined by not having one.
  const A3_RESUMABLE_PHASES = new Set(['loop', 'closed']);
  if (phase !== 'intake'
      && (!A3_RESUMABLE_PHASES.has(phase) || (!sessionGameplan && !projectTrack))) {
    return res.status(409).json({
      error: 'This session has already ended. Start a new session to continue.',
      code: 'session_not_resumable',
      phase,
    });
  }

  // ---- Choose the right A1 prompt for intake phase ----
  // Standalone OR first session of a project → 'agent1' (full intake)
  // Session 2+ in a project → 'agent1_returning' (shorter, knows the learner)
  let turnAgent;
  if (projectTrack) {
    // #305: the project track never runs A1, at any phase, and always runs Scott's
    // project-mode Agent 3 — a different prompt from the standalone one. Its
    // presence was already enforced above (the session is refused without it), so
    // there is no fallback here on purpose.
    turnAgent = 'agent3_project';
  } else if (phase === 'intake') {
    turnAgent = await selectAgent1Prompt(existingSessionMeta);
  } else {
    // Variant A3 in the loop phase: Demo Mode and Why Summit each run their own.
    const loopVariant = existingSessionMeta?.tasteVariant;
    turnAgent = loopVariant === 'demo' ? 'demo/agent3_demo_standalone'
      : loopVariant === 'why_summit' ? 'agent3_why_summit'
      : 'agent3';
  }
  // AUDIT: draft-prompt override only applies to the 4 agents in VALID_AGENTS.
  // agent1_returning isn't in the set, so Scott edits the file directly during
  // the placeholder phase. If we later add admin-draft support for the
  // returning prompt, add 'agent1_returning' to VALID_AGENTS.
  let systemPrompt = getDraftPromptForAgent(req, turnAgent);
  if (!systemPrompt && projectTrack) {
    // #305: read through the SAME accessor the precondition gate used, so the gate
    // and the load cannot disagree about whether the prompt exists. Non-null here
    // is already guaranteed by the gate above; this is the read, not a second check.
    systemPrompt = PROJECT_A3_PROMPT();
  }
  if (!systemPrompt) {
    try {
      systemPrompt = fs.readFileSync(
        path.join(__dirname, 'prompts', `${turnAgent}.md`),
        'utf8',
      );
    } catch (err) {
      console.error('Failed to load agent prompt:', err.message);
      return res.status(500).json({ error: 'Failed to load agent prompt' });
    }
  }

  // ---- Inject project + global context into A1's system prompt ----
  // For project sessions (returning), A1 needs the project context (master
  // gameplan, prior memories, gaps). For ANY A1 session, if the learner has
  // global memories from prior sessions, A1 receives them and skips Op 1+2.
  if (phase === 'intake') {
    // agent1_returning (curriculum continuation) OR standalone-in-project (focused
    // off-curriculum session — buildA1ProjectContextBlock emits the trimmed
    // STANDALONE block for bypassProjectCurriculum so prior project memory still
    // reaches A1). Non-bypass agent1 paths (first-ever, new-project) return '' here.
    if (turnAgent === 'agent1_returning' || existingSessionMeta?.bypassProjectCurriculum) {
      const projCtx = await buildA1ProjectContextBlock(existingSessionMeta);
      if (projCtx) systemPrompt += projCtx;
    }
    const globalCtx = await loadGlobalLearnerContextBlock(existingSessionMeta?.userId);
    if (globalCtx) systemPrompt += globalCtx;
    // Bug #91: carry the learner's style from their other projects into intake.
    const a1StyleCtx = await buildCrossProjectStyleBlock(existingSessionMeta);
    if (a1StyleCtx) systemPrompt += a1StyleCtx;
    // Why Summit free taste: seed A1 with the completed-probe findings + the
    // shorten-Probe-phase directive (plan §1.3 option 1).
    if (existingSessionMeta?.tasteVariant === 'why_summit') {
      const seed = await buildWhySummitSeedBlock(existingSessionMeta?.userId);
      if (seed) systemPrompt += seed;
    }
  }

  // For LOOP phase, inject the gameplan into A3's system prompt. Post-score
  // REVIEW ('closed') reuses the same A3 prompt + gameplan so A3 keeps the
  // session's principle context, plus a mechanical guardrail (buildA3ReviewBlock)
  // that stops it from re-closing/re-scoring an already-scored session.
  if (phase === 'loop' || phase === 'closed') {
    if (projectTrack) {
      // #305: no Agent-2 brief exists. Assemble the master gameplan itself as
      // Agent 3's context — spine, this session's curriculum entry, archetype, the
      // filtered decomposition, the authored episode, and the cross-session record.
      // Delivered as SYSTEM CONTEXT (Taylor's ruling): a synthetic first user
      // message would land in the stored transcript, which also feeds A4's scoring
      // and Scott's research views.
      systemPrompt = await buildProjectA3Context(systemPrompt, existingSessionMeta, sessionId);
    } else {
      systemPrompt = threeAgent.buildA3SystemPrompt(systemPrompt, sessionGameplan);
    }
    if (phase === 'closed') {
      systemPrompt += buildA3ReviewBlock();
    }
  }

  // ---- Output-format backstop (2026-07-21) ----
  // Tell the model to wrap planning in <thinking>...</thinking>; the stream loop
  // below strips that range so reasoning can't leak to the learner as answer
  // text. Constant string → stable cache prefix. Only the A1/A3 chat path;
  // Probe/Fluency stream through their own handlers and are unaffected.
  systemPrompt += THINKING_STRIP_INSTRUCTION;

  // ---- Append uploaded file content to system prompt ----
  // AUDIT: File text is appended to the system prompt so Anthropic's automatic
  // prompt caching kicks in — the system prompt (including file) stays identical
  // across messages, so subsequent calls pay ~10% for the cached portion.
  // When switching to RAG, replace this block with a retrieval call that fetches
  // only relevant chunks instead of the whole document.
  const session = sessionId ? sessionFiles.get(sessionId) : null;
  if (session && session.texts && session.texts.length > 0) {
    for (const file of session.texts) {
      systemPrompt += `\n\n--- STUDENT'S UPLOADED STUDY MATERIAL: ${file.filename} ---\n${file.content}\n--- END OF STUDY MATERIAL ---`;
    }
  }

  // ---- PROJECT source material is deliberately NOT injected here ----
  // REMOVED 2026-07-29 (Taylor ruled). This block used to append the ENTIRE
  // project_source_files text to the system prompt on EVERY turn of a project
  // session — A1 intake turns included, since it was never phase-gated. It was
  // added so A3 could Push Back with line-level pointers ("look at line N of
  // getProject") on the verify-AI-code project.
  //
  // AUDIT: it contradicted the gameplan contract. schemas/gameplan.json's
  // decomposed_source_material says the per-session gameplan carries "the
  // relevant slice for today's principles" and that "A3 never re-reads the raw
  // source." The raw dump bypassed that slice entirely, so context grew with
  // TOTAL source size instead of per-session size — on a large multi-chapter
  // source (Isaiah 36-66, ~200k chars) raw + decomposed prose exceeds
  // SERVER_CAP_CHARS and the turn is rejected outright.
  //
  // A3 now teaches from the sliced decomposed_source_material only, which is
  // what the schema always specified. db.getProjectSourceText is UNCHANGED and
  // still used by the paths that genuinely need whole-source reads: the design
  // context (~L1712), the Curriculum Designer decompose turn
  // (lib/curriculum-designer.js), and the Probe source endpoint (~L6252).
  //
  // If line-level source pointers are wanted again, they should come back
  // SCOPED to the session's units, not as a whole-corpus dump.

  // ---- Char cap check ----
  // AUDIT: Reject payloads that would exceed Anthropic's context window after
  // budgeting for MAX_RESPONSE_CHARS of headroom. The client's shouldAutoContinue()
  // predictive check should prevent this from firing under normal operation —
  // if it fires in production, either the formula drifted or the cap needs
  // recalibration (run tests/live_verify.sh to check against real Anthropic).
  // The error text keeps the word "too long" so the client UI can detect it
  // and show the manual "Continue in a new session" button.
  const messagesChars = messages.reduce(
    (sum, m) => sum + (typeof m.content === 'string' ? m.content.length : 0),
    0,
  );
  const totalInputChars = messagesChars + systemPrompt.length;
  if (totalInputChars + MAX_RESPONSE_CHARS > SERVER_CAP_CHARS) {
    return res.status(400).json({
      error: `Conversation too long (${totalInputChars} input chars + ${MAX_RESPONSE_CHARS} max response > ${SERVER_CAP_CHARS} cap). Please start a new session.`,
    });
  }

  // ---- Handle uploaded images in messages ----
  // AUDIT: Images are sent as part of the first user message using Claude's
  // vision API. They are NOT cached like the system prompt text — each call
  // re-sends the image. Keep image count low to control costs.
  let processedMessages = messages;
  if (session && session.images.length > 0) {
    processedMessages = messages.map((msg, i) => {
      if (i === 0 && msg.role === 'user') {
        // Attach images to the first user message
        const content = [
          ...session.images.map(img => ({
            type: 'image',
            source: {
              type: 'base64',
              media_type: img.mediaType,
              data: img.base64,
            },
          })),
          { type: 'text', text: msg.content },
        ];
        return { role: 'user', content };
      }
      return msg;
    });
  }

  // Set up SSE headers — this keeps the connection open for streaming
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  // AUDIT: flushHeaders() is required in Express 5 to prevent buffering.
  // Without it, SSE events get buffered and the client receives nothing.
  res.flushHeaders();

  // AUDIT: Do NOT use req.on('close') before the streaming loop.
  // On Node 24 + Express 5, registering a close listener before await
  // causes the async call to hang indefinitely.
  let clientDisconnected = false;

  try {
    // AUDIT: Test-mode short-circuit. Bypasses Anthropic and emits a canned
    // SSE stream so the deploy gate does not require a paid API call. Only
    // enabled when TEST_MOCK_ANTHROPIC=1 is set — the env check means this
    // can never leak into production. Mock also exercises the new done-event
    // contract (total_chars_used, server_side_context_chars) so integration
    // tests can pin it down.
    if (process.env.TEST_MOCK_ANTHROPIC === '1') {
      const mockReply = 'MOCK_REPLY';
      res.write(`data: ${JSON.stringify({ type: 'token', content: mockReply })}\n\n`);
      res.write(`data: ${JSON.stringify({
        type: 'done',
        fullResponse: mockReply,
        total_chars_used: totalInputChars + mockReply.length,
        server_side_context_chars: systemPrompt.length,
      })}\n\n`);
      res.end();
      // AUDIT: Mock-mode token-usage write so the deploy gate exercises the
      // capture path. Synthetic counts approximate real Anthropic billing
      // shape (input ≈ chars/3, output ≈ reply chars/3) so downstream cost
      // math has non-zero numbers to chew on. Real Anthropic provides exact
      // counts via SSE — see message_start / message_delta handlers above.
      try {
        tokenUsage.recordTokenUsage({
          sessionId: isValidSessionId(sessionId) ? sessionId : null,
          endpoint: 'chat',
          model: process.env.MODEL || 'claude-opus-4-6',
          inputTokens: Math.ceil(totalInputChars / 3),
          outputTokens: Math.ceil(mockReply.length / 3),
          cacheCreationInputTokens: 0,
          cacheReadInputTokens: 0,
        });
      } catch (err) {
        console.error('Token usage write failed (mock):', err.message);
      }
      return;
    }

    // 3-agent: per phase, attach the structured-close tool so the agent can
    // signal an end-of-phase transition.
    //   - intake phase → end_intake (A1 → triggers A2 synthesis)
    //   - loop phase   → end_loop   (A3 → triggers A4 scoring; Slice B = detect only)
    // No tool_choice — the agent decides when to call. Optional tools change
    // the cached prefix; first request after this ships rewrites the loop-phase
    // cache (one-time, not a correctness issue).
    // 3-agent: native extended thinking (2026-07-22). Adaptive thinking gives
    // A1/A3 a real reasoning channel (streams as `thinking` blocks the loop below
    // ignores — only text_delta is forwarded), so planning can no longer leak as
    // visible answer text. max_tokens is bumped from the 4096 default because
    // thinking tokens count against the cap; the extra headroom keeps thinking +
    // a full reply + a trailing end_intake/end_loop tool call from tripping the
    // "A1 hit max_tokens mid-tool-call → synthesis skipped" path (see DEBUGGING).
    // effort: 'low' caps adaptive-thinking depth (2026-07-25) — default 'high'
    // made A1/A3 sit on a blank cursor while the model reasoned before any
    // visible token. Adaptive still decides per turn (soft cap, not off), so the
    // thinking channel that keeps reasoning from leaking as answer text stays.
    // AUDIT: hoisted to a const so the level SENT and the level RECORDED are the
    // same expression. Duplicating the literal at the recordTokenUsage call
    // below is how telemetry silently starts describing a different request than
    // the one that ran (intent-check 2026-08-05: chat was recording NULL, which
    // the column defines as "never set the parameter" — false, and it hid the
    // one endpoint whose effort had actually been tuned for perceived speed).
    const chatEffort = 'low';
    // AUDIT: maxRetries is set HERE and nowhere else. A 429/529 on this path
    // costs a learner their turn mid-conversation with no outer retry to catch
    // it -- the error surfaced straight to them as "Too many requests" (see the
    // handler below). The SDK's own exponential backoff does the waiting.
    let callOptions = { thinking: { type: 'adaptive' }, output_config: { effort: chatEffort }, max_tokens: 8192, maxRetries: CHAT_STREAM_MAX_RETRIES };
    if (phase === 'intake') {
      callOptions.tools = [getEndIntakeTool()];
    } else if (phase === 'loop') {
      callOptions.tools = [getEndLoopTool()];
    }
    // #176: turn start for empty-turn latency diagnostics (short = immediate
    // refusal/error; long = thinking-token exhaustion). Cheap; recorded only on
    // an empty turn.
    const turnStartMs = Date.now();

    // PERCEIVED-LATENCY: speculatively resolve the first-session-probe fork
    // CONCURRENTLY with A1's stream instead of after it. These reads used to run
    // between A1's last token and the `synthesizing` event, so on a project
    // session the learner watched a dead screen for a Supabase round-trip or two
    // before any loading state appeared. Nothing here writes; the worst case is
    // 1-2 wasted reads on a turn where A1 never calls end_intake.
    // AUDIT: started AFTER the TEST_MOCK_ANTHROPIC early-return above so the mock
    // path never leaves a dangling promise. The IIFE swallows its own errors (it
    // is never awaited on the non-synthesis paths) — an unhandled rejection here
    // would take down the process, so it must not be able to reject.
    // AUDIT: reads are now ~one A1 stream stale (10-30s). The only writer that
    // can land inside that window is a learner re-minting a failed probe from the
    // project tab (POST /api/projects/:id/probe) DURING their own intake stream.
    // That loses them the diagnostic for this session only — `stage` stays
    // 'first_session', so the next session routes to the probe correctly.
    // AUDIT: getProjectProbeRouting, NOT getProject — getProject additionally
    // pulls `parsed_text` for every uploaded source file, which this decision
    // never reads and which would now be fetched on every intake turn.
    const probeForkPromise = (phase === 'intake' && existingSessionMeta?.projectId)
      ? (async () => {
        try {
          // The ONE predicate shared with the first-turn agreements check (#104/#108):
          // stage first_session + own published probe, else the course-wide one.
          // Moved verbatim into lib/first-session-probe.js resolveIntakeProbeFork.
          return await firstSessionProbe.resolveIntakeProbeFork(db, sessionUserId, existingSessionMeta.projectId);
        } catch (err) {
          // AUDIT: any failure resolving the fork → fall through to normal A2
          // (safe degrade — learner gets a normal session, never a hang/dead-end).
          // AUDIT: err?.message, not err.message — this promise is NOT awaited on
          // the common path (A1 never calls end_intake), so a TypeError thrown
          // from inside this catch would surface as a process-level unhandled
          // rejection with no request context. The catch must be total.
          console.error(`[end_intake] probe-fork check failed session=${sessionId}:`, err?.message);
          return null;
        }
      })()
      : Promise.resolve(null);

    const stream = await callModel(systemPrompt, processedMessages, callOptions);

    // AUDIT: Node 24 has a bug where for-await on the Anthropic SDK's Stream
    // class stalls inside Express route handlers. Workaround: convert to a
    // Web ReadableStream and parse the raw SSE chunks manually.
    const readable = stream.toReadableStream();
    const reader = readable.getReader();
    const decoder = new TextDecoder();
    let fullResponse = '';
    // Strips <thinking>...</thinking> from streamed text before it reaches the
    // learner OR fullResponse (the stored transcript). See lib/thinking-stripper.js.
    const thinkingStripper = makeThinkingStripper();

    // AUDIT: Token usage is reported by Anthropic across two SSE event types:
    //   - message_start: initial usage with input_tokens + cache_* counts.
    //   - message_delta: final cumulative output_tokens.
    // We capture both so we can record the row after the stream closes.
    // If the SDK changes the event shape, this capture silently records zeros —
    // the chat itself still works.
    let usageInput = 0;
    let usageOutput = 0;
    let usageCacheCreate = 0;
    let usageCacheRead = 0;
    let usageModel = process.env.MODEL || 'claude-opus-4-6';

    // 3-agent: track end_intake signal + final stop_reason during the stream.
    // After the stream closes we check these to decide whether to enter the
    // synthesis path (see lib/three-agent.js / Three_agent_design.md §4).
    let endIntakeDetected = false;
    let streamStopReason = null;

    // 3-agent: accumulate end_intake's `handoff` tool input (2026-07-17). Like
    // end_loop below, the input streams as input_json_delta fragments that
    // concatenate to valid JSON by content_block_stop. UNLIKE end_loop, a parse
    // failure here does NOT cancel the signal — synthesis must still fire (the
    // learner finished intake); we just lose the handoff and A2 uses the transcript.
    let endIntakeInputJsonAcc = '';
    let endIntakeInput = null;

    // 3-agent: track end_loop signal + accumulate the tool's structured input.
    // Unlike end_intake (no input — flag only), end_loop carries a JSON payload
    // (close_type, application_problem, tier, brief_summary) streamed across
    // multiple content_block_delta events with delta.type='input_json_delta'.
    // Concatenate partial_json chunks; parse the full string at content_block_stop.
    // AUDIT: relies on Anthropic streamed-tool-use SSE shape — verified via
    // /claude-api skill 2026-05-26. partial_json fragments concatenate to valid
    // JSON; small inputs MAY arrive in one delta but don't assume that.
    let endLoopDetected = false;
    let endLoopInputJsonAcc = '';
    let endLoopInput = null;
    // Sticky twin of endLoopDetected for LOG PROVENANCE only: never reset, so the
    // malformed-JSON path (which resets endLoopDetected to re-enter the no-close
    // flow) still reports "A3 fired the tool" in the close-detector reason field.
    // Nothing gates on this — provenance only.
    let endLoopEverEmitted = false;

    // Did this turn ACTUALLY reach a close — armed awaiting_close_response, or
    // scored + closed? Distinct from `endLoopDetected`, which only says A3 emitted
    // the tool. The two diverge on every soft-fail path (missing application_problem,
    // problem-not-visible, unknown close_type, outer-gate miss such as
    // stop_reason !== 'tool_use'): A3 fired end_loop, the close did NOT take, and the
    // session stays in 'loop'. The close-detector net gates on THIS, not on
    // endLoopDetected — see the net block for why (#198).
    let closeArmedOrScored = false;

    // #176: empty-turn forensic counters. Distinguish the ways a turn can end up
    // with 0 visible text: native thinking consumed it (thinkingBlockSeen +
    // thinkingDeltaChars > 0), the model produced no text channel at all
    // (textDeltaCount === 0), or the thinking-stripper swallowed everything
    // (textDeltaCount > 0 but fullResponse empty → honor-system <thinking>).
    // Only read when a turn comes back empty; otherwise inert.
    let thinkingBlockSeen = false;
    let thinkingDeltaChars = 0;
    let textDeltaCount = 0;

    // Migration 067: time-to-first-token. Stamped once, at the moment the FIRST
    // visible token is actually written to the learner's SSE stream — not on the
    // first text_delta off the wire. Those differ: the thinking-stripper can
    // swallow leading deltas whole (an honor-system <thinking> block), and a
    // delta the learner never sees is not the moment their wait ended. Null
    // until then, so a turn that streams nothing visible reports "not measured"
    // rather than a fabricated first-token time.
    let chatTtftMs = null;
    // Extracted rather than inlined because visible text reaches the learner
    // from THREE places, not one: the drain loop, the thinking-stripper flush,
    // and the close-salvage promotion. The first two of those run AFTER the
    // loop exits, and the original inline version stamped only inside the loop —
    // so a turn whose only visible text arrived via flush or salvage recorded
    // "not measured" despite the learner plainly having seen text. Those are
    // also the worst-feeling turns (long dead cursor, then one blob), so
    // dropping them biased the dataset optimistic exactly where the measurement
    // was supposed to be looking. Found by intent-check 2026-08-05.
    // `=== null`, not falsy: a real 0ms stamp must not be re-stamped.
    const stampChatTtft = () => {
      if (chatTtftMs === null) chatTtftMs = Date.now() - turnStartMs;
    };

    // Now safe to listen for disconnect since the stream is already open
    req.on('close', () => {
      clientDisconnected = true;
    });

    while (true) {
      const { done, value } = await reader.read();
      if (done || clientDisconnected) break;

      const chunk = decoder.decode(value, { stream: true });

      // Each chunk is a JSON object from the Anthropic SSE stream
      try {
        const event = JSON.parse(chunk);
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          // Strip <thinking> ranges before emitting/storing. Only the visible
          // (post-strip) text streams to the client and lands in fullResponse.
          textDeltaCount++;  // #176: count text deltas (0 = no text channel at all)
          const visible = thinkingStripper.push(event.delta.text);
          if (visible) {
            stampChatTtft();
            fullResponse += visible;
            res.write(`data: ${JSON.stringify({ type: 'token', content: visible })}\n\n`);
          }
        } else if (event.type === 'content_block_start' && event.content_block
                   && event.content_block.type === 'thinking') {
          // #176: native adaptive-thinking block streamed. The loop deliberately
          // does NOT forward thinking to the learner or fullResponse (that's the
          // whole point of native thinking) — we only NOTE that it happened, so an
          // empty turn can be attributed to "thinking consumed the turn."
          thinkingBlockSeen = true;
        } else if (event.type === 'content_block_delta'
                   && event.delta && event.delta.type === 'thinking_delta') {
          // #176: measure thinking volume (paired with output_tokens, tells us the
          // turn burned its budget reasoning). delta.thinking is the token text.
          if (typeof event.delta.thinking === 'string') {
            thinkingDeltaChars += event.delta.thinking.length;
          }
        } else if (event.type === 'content_block_start' && event.content_block
                   && event.content_block.type === 'tool_use'
                   && event.content_block.name === 'end_intake') {
          // A1 emitted end_intake — set flag; post-stream code will trigger synthesis.
          // AUDIT: reset the handoff accumulator (defends against a stray second
          // end_intake block; cheap insurance, mirrors the end_loop reset).
          endIntakeDetected = true;
          endIntakeInputJsonAcc = '';
        } else if (event.type === 'content_block_delta'
                   && event.delta && event.delta.type === 'input_json_delta'
                   && endIntakeDetected && endIntakeInput === null) {
          // Accumulate end_intake's streamed `handoff` input (2026-07-17). Same
          // partial_json concatenation contract as end_loop. Guarded by
          // `endIntakeInput === null` so a delta after parse can't corrupt it.
          if (typeof event.delta.partial_json === 'string') {
            endIntakeInputJsonAcc += event.delta.partial_json;
          }
        } else if (event.type === 'content_block_stop'
                   && endIntakeDetected && endIntakeInput === null
                   && endIntakeInputJsonAcc !== '') {
          // All partial_json for end_intake has arrived — parse the handoff.
          // AUDIT: on parse failure we DELIBERATELY leave endIntakeDetected true
          // (≠ end_loop, which resets). Synthesis must still fire — the learner
          // has finished intake; aborting would hang them. We just drop the
          // handoff and A2 synthesizes from the transcript alone. The
          // `!== ''` guard means an end_intake with NO handoff arg (empty input,
          // valid per the optional schema) skips this block and stays null.
          try {
            const parsed = JSON.parse(endIntakeInputJsonAcc);
            endIntakeInput = (parsed && typeof parsed === 'object') ? parsed : null;
          } catch (err) {
            console.error(
              `[end_intake] malformed handoff input: ${err.message}`,
              `acc=${endIntakeInputJsonAcc.slice(0, 200)}`,
            );
            endIntakeInput = null;
          }
        } else if (event.type === 'content_block_start' && event.content_block
                   && event.content_block.type === 'tool_use'
                   && event.content_block.name === 'end_loop') {
          // A3 emitted end_loop — start accumulating its structured input JSON.
          // The JSON arrives across multiple content_block_delta events.
          // AUDIT: Reset the accumulator even though the var defaults to ''.
          // Defense against an A3 response that somehow emits end_loop twice
          // (shouldn't happen with Anthropic's streaming, but cheap insurance).
          endLoopDetected = true;
          endLoopEverEmitted = true;
          endLoopInputJsonAcc = '';
        } else if (event.type === 'content_block_delta'
                   && event.delta && event.delta.type === 'input_json_delta'
                   && endLoopDetected && endLoopInput === null) {
          // Accumulate end_loop's streamed tool input. Per Anthropic SSE spec,
          // partial_json fragments concatenate to form valid JSON by content_block_stop.
          // AUDIT: Guard with `endLoopInput === null` so a stray input_json_delta
          // AFTER content_block_stop (shouldn't happen, but defensive) doesn't
          // corrupt the parsed value.
          if (typeof event.delta.partial_json === 'string') {
            endLoopInputJsonAcc += event.delta.partial_json;
          }
        } else if (event.type === 'content_block_stop'
                   && endLoopDetected && endLoopInput === null) {
          // All partial_json for end_loop has arrived — parse and validate.
          // On parse failure: log + reset endLoopDetected so post-stream code
          // treats this as if end_loop didn't fire. Phase stays 'loop', A3
          // will close cleanly on a future turn (soft-fail per design 2026-05-26).
          try {
            const parsed = JSON.parse(endLoopInputJsonAcc);
            if (!parsed || typeof parsed !== 'object') {
              throw new Error('end_loop input is not an object');
            }
            endLoopInput = parsed;
          } catch (err) {
            console.error(
              `[end_loop] malformed tool input: ${err.message}`,
              `acc=${endLoopInputJsonAcc.slice(0, 200)}`,
            );
            endLoopDetected = false;
          }
        } else if (event.type === 'message_start' && event.message && event.message.usage) {
          const u = event.message.usage;
          usageInput = u.input_tokens || 0;
          usageCacheCreate = u.cache_creation_input_tokens || 0;
          usageCacheRead = u.cache_read_input_tokens || 0;
          // output_tokens here is partial (often 0 or 1) — final number arrives
          // in message_delta. Capture it as a safety net only.
          if (u.output_tokens) usageOutput = u.output_tokens;
          if (event.message.model) usageModel = event.message.model;
        } else if (event.type === 'message_delta') {
          // message_delta carries cumulative output_tokens + final stop_reason at stream end.
          if (event.usage && typeof event.usage.output_tokens === 'number') {
            usageOutput = event.usage.output_tokens;
          }
          if (event.delta && event.delta.stop_reason) {
            streamStopReason = event.delta.stop_reason;
          }
        }
      } catch {
        // Non-JSON chunk (e.g. empty line), skip
      }
    }

    // AUDIT: stamp the END of the A1/A3 model stream, here and not later.
    // The token_usage row for this turn is written much further down, AFTER the
    // A2 synthesis block — so measuring latency at that point would fold the
    // whole synthesis call into the `chat` row on every end_intake turn. That
    // would double-count the same wall-clock time (synthesis records its own
    // row) and put a fat tail on `chat` p95 made of a DIFFERENT operation,
    // breaking the one question the column exists to answer: which part of a
    // session is slow. Measured here, `chat` latency is the chat call only.
    const chatLatencyMs = Date.now() - turnStartMs;

    // Flush any text held back by the thinking-stripper (a trailing partial tag,
    // or an unclosed <thinking> block surfaced as fallback per D3). Must run
    // before fullResponse is consumed below (posedProblemVisible) and before the
    // 'done' event, so the learner gets the tail and the transcript is complete.
    if (!clientDisconnected) {
      const tail = thinkingStripper.flush();
      if (tail) {
        // Visible text — counts as the first token if nothing streamed before it.
        stampChatTtft();
        fullResponse += tail;
        res.write(`data: ${JSON.stringify({ type: 'token', content: tail })}\n\n`);
      }
    }

    // SALVAGE (2026-08-05): A3 fires end_loop(transfer_problem) with a real
    // application_problem but streams ZERO visible text — thinking block + tool
    // call, no text_delta (stop_reason=tool_use, end_loop_detected=true; 19 such
    // turns in two of Scott's sessions on 08-04/08-05, both permanently stuck in
    // 'loop'). The #176 empty-turn guard below then rejects the turn and tells the
    // learner to resend, so the close can NEVER take and the session runs forever.
    //
    // The posed problem is not lost — it is sitting in the tool's
    // application_problem field. Promote it into the visible turn: stream it to the
    // learner and append it to fullResponse. Everything downstream then runs the
    // ORDINARY close path unchanged — a3EmptyTurn computes false, the close gate
    // opens, posedProblemVisible passes (visible text IS the problem, equal length),
    // pending_close is armed, and the turn persists to the transcript.
    //
    // AUDIT: transfer_problem ONLY, and only when the tool actually carries problem
    // text. An empty incomplete_session close has NO text to promote — salvaging it
    // would reproduce the exact #176 harm (blank final message + session scored
    // abruptly), so it stays blocked by the guard below. Do not widen this branch to
    // other close types without re-reasoning that case.
    //
    // AUDIT: this is a BACKSTOP for a prompt-side defect, not the fix. The real fix
    // is A3 posing the problem in its visible turn (agent3.md § The Close, Scott's
    // prompt). The diagnostic row below still records EVERY salvaged turn with
    // metadata.salvaged=true so the underlying rate stays visible instead of being
    // permanently masked — query it before assuming the prompt defect is gone.
    //
    // AUDIT: the salvaged text carries no ⟦n/N⟧ progress marker (A3 emits that at
    // the head of its own visible text, which is exactly what is missing here). The
    // frontend strips the marker when present and renders normally when absent, so
    // the learner sees clean copy; the progress bar simply does not advance on this
    // turn. Acceptable — the alternative is fabricating a principle index.
    const salvagedProblem = salvageCloseProblem({
      phase,
      clientDisconnected,
      endLoopDetected,
      endLoopInput,
      streamStopReason,
      visibleText: fullResponse,
      validSessionId: isValidSessionId(sessionId),
      dbEnabled: db.isEnabled(),
    });
    if (salvagedProblem !== null) {
      // Visible text — and on this path it is the ONLY visible text, so without
      // the stamp the slowest-feeling turns in the system record no TTFT at all.
      stampChatTtft();
      fullResponse += salvagedProblem;
      res.write(`data: ${JSON.stringify({ type: 'token', content: salvagedProblem })}\n\n`);
      console.warn(
        `[close-salvage] empty A3 turn carried a transfer_problem session=${sessionId} ` +
        `problemLen=${salvagedProblem.length} — promoted tool text to the visible turn, ` +
        `close proceeding (A3 prompt defect: problem posed in tool, not in text)`,
      );
      // Forensics parity with the empty-turn path: the model still returned an empty
      // turn, so record it. metadata.salvaged distinguishes "rescued" from "rejected"
      // rows, which is what makes the prompt-side rate measurable after this ships.
      db.recordEmptyTurnDiag({
        sessionId: isValidSessionId(sessionId) ? sessionId : null,
        agent: 'agent3',
        stopReason: streamStopReason,
        outputTokens: usageOutput,
        inputTokens: usageInput,
        model: usageModel,
        thinkingBlockSeen,
        textDeltaCount,
        latencyMs: Date.now() - turnStartMs,
        endLoopDetected,
        metadata: { thinkingDeltaChars, phase, salvaged: true },
      });
    }

    // GUARD (#176): did this A3 (loop-phase) turn come back with zero visible
    // text? If so it must NEVER close/score/persist — see isEmptyA3Turn + the
    // recoverable-error branch at the 'done' event below. Computed here, after the
    // stripper flush (so the final visible length is known) and before the close
    // handler that would otherwise let a tool-only empty turn score the session.
    // NOTE: the salvage above may have just filled fullResponse — a salvaged turn is
    // deliberately NOT empty by this point, so it takes the ordinary close path.
    const a3EmptyTurn = isEmptyA3Turn(phase, fullResponse);
    if (a3EmptyTurn) {
      // INSTRUMENT (#176 item 3): capture WHY A3 returned empty for forensics —
      // stderr for live tailing + a durable empty_turn_diagnostics row (migration
      // 052) so a rare empty can still be diagnosed weeks later, after Render's
      // logs roll off. Fire-and-forget: a diag-write failure never affects the
      // learner (who already got the retryable error below).
      const emptyTurnLatencyMs = Date.now() - turnStartMs;
      console.warn(
        `[a3-empty] empty A3 turn session=${sessionId} ` +
        `stop_reason=${streamStopReason} output_tokens=${usageOutput} ` +
        `thinking_block=${thinkingBlockSeen} thinking_chars=${thinkingDeltaChars} ` +
        `text_deltas=${textDeltaCount} latency_ms=${emptyTurnLatencyMs} ` +
        `endLoopDetected=${endLoopDetected} — recoverable, staying in loop (no close/score/persist)`,
      );
      db.recordEmptyTurnDiag({
        // AUDIT: this `isValidSessionId(...) ? : null` is the ONLY thing honoring
        // migration 052's "malformed/blank id → NULL not dropped" guarantee — the
        // FK (session_id REFERENCES sessions ON DELETE SET NULL) would otherwise
        // 23503-reject a bad id, and recordEmptyTurnDiag swallows the error to
        // stderr, so the diag row silently vanishes. Any FUTURE direct writer to
        // empty_turn_diagnostics that skips this conversion loses the guarantee.
        // Separately: a VALID-format id that isn't a committed sessions row (demo
        // / flat-file / persist-drift paths) still FK-fails here and is lost —
        // exactly the anomalous case the durable table exists to capture (golden
        // intent-check case 1). Same latent FK-drop lives in migration 019's
        // experiment_events, but that isn't a rare-failure-capture table.
        sessionId: isValidSessionId(sessionId) ? sessionId : null,
        agent: 'agent3',
        stopReason: streamStopReason,
        outputTokens: usageOutput,
        inputTokens: usageInput,
        model: usageModel,
        thinkingBlockSeen,
        textDeltaCount,
        latencyMs: emptyTurnLatencyMs,
        endLoopDetected,
        metadata: { thinkingDeltaChars, phase },
      });
    }

    // 3-agent: END_LOOP HANDLER — A3's structured close signal.
    //
    // Gate mirrors the end_intake synthesis gate (phase + detected + valid input
    // + stop_reason=tool_use + connected client + valid session_id). Soft-fail
    // on any branch we can't handle cleanly — phase stays 'loop' so A3 retries
    // next turn. Origin: Taylor 2026-05-26.
    //
    // GUARD (#176): `!a3EmptyTurn` is the blocker fix — a 0-visible-text turn
    // (e.g. a tool-only end_loop(incomplete_session)) can no longer reach the
    // close/score branches at all. This subsumes, for the empty case, the
    // per-branch posedProblemVisible guard below (which still handles the
    // non-empty "posed in tool but not in text" case).
    //
    // Branches:
    //   - close_type=incomplete_session         → fire scoreSession, set phase=closed (Slice C)
    //   - close_type=transfer_problem (no prob) → log + stay in loop (soft-fail)
    //   - close_type=transfer_problem (valid)   → log "Slice D pending" (no action this slice)
    //   - malformed input / parse failure       → log + stay in loop (handled above at content_block_stop)
    if (
      phase === 'loop'
      && !a3EmptyTurn
      && endLoopDetected
      && endLoopInput !== null
      && streamStopReason === 'tool_use'
      && !clientDisconnected
      && isValidSessionId(sessionId)
    ) {
      const closeType = endLoopInput.close_type;
      const applicationProblem = endLoopInput.application_problem || null;

      // W3 (todo #121): capture the world's CURRENT state if A3 emitted one on the
      // close signal, so the next session opens where the world stood. Defined here,
      // CALLED only from the two REAL-close branches below — never on a soft-failed
      // end_loop that stays in loop (spec A1 "reaches close"). Fail-soft +
      // fire-and-forget (spec F2): setProjectWorldState never throws and a miss keeps
      // the prior note — a save problem must NEVER block the close or the score.
      // Curriculum project sessions only: skip standalone-in-project so a topic-driven
      // side session can't OVERWRITE the main world (F4 + Taylor 2026-07-25). INERT
      // until Scott's A3 prompt emits world_state.
      const worldStateNote = typeof endLoopInput.world_state === 'string'
        ? endLoopInput.world_state.trim()
        : '';
      const saveWorldStateOnClose = () => {
        const pid = existingSessionMeta && existingSessionMeta.projectId;
        if (!worldStateNote || !pid || !db.isEnabled()
            || existingSessionMeta.bypassProjectCurriculum) {
          return;
        }
        db.setProjectWorldState(pid, worldStateNote)
          .then((r) => {
            if (r && r.updated) {
              console.log(`[world-state] saved project=${pid} session=${sessionId}`);
            }
          })
          .catch((err) => {
            console.error(`[world-state] save error session=${sessionId}: ${err && err.message}`);
          });
      };

      // #276 item 6 — park any element-decomposition defect for the Decomposer.
      // Mirrors saveWorldStateOnClose exactly: project-scoped, fire-and-forget, and
      // INERT until Scott's A3 prompt emits the field. Routing validates each defect
      // against the persisted carve (lib/element-defect-routing.js) and refuses
      // anything naming a unit that no longer exists, so a stale A3 cannot spend the
      // re-carve attempt cap on a node nobody can find.
      const saveElementDefectsOnClose = () => {
        const pid = existingSessionMeta && existingSessionMeta.projectId;
        if (!pid || !db.isEnabled() || !elementDefectRouting.hasElementDefects(endLoopInput.element_defects)) {
          return;
        }
        db.getProjectDecomposition(pid)
          .then((decomposition) => {
            const routed = elementDefectRouting.routeElementDefects(
              endLoopInput.element_defects, decomposition,
            );
            if (routed.rejected.length) {
              // Surfaced, never silent — a rejected defect usually means A3 is
              // reasoning about a stale or renamed carve, which is worth seeing.
              console.warn(
                `[element-defect] project=${pid} session=${sessionId} rejected `
                + routed.rejected.map((x) => x.reason).join(','),
              );
            }
            if (routed.truncated) {
              console.warn(`[element-defect] project=${pid} truncated ${routed.truncated} over cap`);
            }
            if (!routed.requests.length) return null;
            return db.appendPendingRecarveRequests(pid, routed.requests);
          })
          .then((parked) => {
            // #276 item 6, the trigger. DRAIN AT CLOSE, right after parking — not at
            // the next session's start.
            //
            // Scott's requirement is that the set is corrected "next session". Draining
            // here meets that with no cost to anyone: the learner has finished, so
            // nothing is waiting on the scoped-recall call, and the corrected carve is
            // already in place before the next session reads it.
            //
            // The session-start alternative forced a choice between two bad options —
            // await it and add a model call to the learner's wait, or fire it and have
            // the brief built from the OLD carve, leaving the fix a session late.
            if (!parked) return null;
            return recarveDrain.drainPendingRecarves({ db, callModelWithTool }, { projectId: pid });
          })
          .catch((err) => {
            console.error(`[element-defect] save error session=${sessionId}: ${err && err.message}`);
          });
      };

      if (closeType === 'transfer_problem' && !applicationProblem) {
        // Backend-enforced conditional required: application_problem MUST be
        // present when close_type=transfer_problem. Soft-fail per design.
        console.warn(
          `[end_loop] transfer_problem without application_problem session=${sessionId} — staying in loop`,
        );
      } else if (
        closeType === 'transfer_problem'
        && !posedProblemVisible(fullResponse, applicationProblem)
      ) {
        // GUARD (#126): A3 called end_loop(transfer_problem) but never posed the
        // problem in its VISIBLE text (see posedProblemVisible above for the full
        // rationale + the 306364ef incident). Soft-fail — stay in 'loop', write NO
        // pending_close — so A3's next turn re-poses. Silent (no client event): the
        // next A3 turn is the fix; the escape hatch if A3 loops on it is the
        // learner's Finished button (manual incomplete_session close).
        console.warn(
          `[end_loop] transfer_problem posed in tool but not in visible text ` +
          `session=${sessionId} visibleLen=${fullResponse.trim().length} ` +
          `problemLen=${String(applicationProblem).trim().length} — staying in loop`,
        );
      } else if (closeType === 'transfer_problem') {
        // W3: a real transfer-problem close was reached → capture the world state.
        saveWorldStateOnClose();
        saveElementDefectsOnClose();   // #276 item 6 — same two close paths as world_state
        // Slice D: A3 posed a transfer problem and called end_loop. The next
        // user message will be the unaided application response. Persist the
        // close state + transition phase to awaiting_close_response so the
        // next /api/chat call knows to route directly to A4 instead of A3.
        //
        // AUDIT: Atomic phase + pending_close write via setSessionCloseState.
        // Important — if these two writes raced (e.g. separate updates), a
        // user retrying mid-transition could land in awaiting_close_response
        // with no application_problem, or land in loop with a stale
        // pending_close. One UPDATE prevents that.
        //
        // AUDIT (Lightning Watch 2026-05-27 Finding 1 fix): only emit the
        // awaiting_close_response SSE event when state was actually persisted.
        // Emitting on every path produced an inconsistent client signal (error
        // event AND ready-for-response event both fire on save failure).
        let stateSaved = false;
        if (db.isEnabled()) {
          try {
            await db.setSessionCloseState({
              sessionId,
              phase: 'awaiting_close_response',
              pendingClose: {
                application_problem: applicationProblem,
                tier: typeof endLoopInput.tier === 'number' ? endLoopInput.tier : null,
                brief_summary: typeof endLoopInput.brief_summary === 'string'
                  ? endLoopInput.brief_summary
                  : null,
              },
            });
            stateSaved = true;
          } catch (err) {
            console.error(
              `[end_loop] setSessionCloseState failed session=${sessionId}: ${err.message}`,
            );
            // Phase didn't transition — A3's transfer problem text already
            // streamed to the user, but the system isn't ready to receive the
            // application response. Surface an error so the user knows to
            // refresh or click Finished manually.
            res.write(`data: ${JSON.stringify({
              type: 'error',
              message: 'Session state save failed — try the Finished button.',
            })}\n\n`);
          }
        } else {
          // Local dev without Supabase — log only. Don't emit awaiting_close_response
          // because there's no DB to fire A4 against — the signal would mislead.
          console.warn(
            `[end_loop] transfer_problem received but DB disabled session=${sessionId}`,
          );
        }
        if (stateSaved) {
          // The close TOOK — awaiting_close_response is armed in the DB. Suppresses
          // the close-detector net below (it would only re-arm what's already armed).
          closeArmedOrScored = true;
          // Tell the client we're waiting for the application response. Slice E
          // will use this hint to render a subtle UI cue (or not — pedagogy call
          // deferred to Scott). For now, frontend just sees the event and may
          // ignore it; A3's transfer problem text is already on screen.
          res.write(`data: ${JSON.stringify({ type: 'awaiting_close_response' })}\n\n`);
        }
      } else if (closeType === 'incomplete_session') {
        // W3: a real incomplete-session close was reached → capture the world state.
        saveWorldStateOnClose();
        saveElementDefectsOnClose();   // #276 item 6 — same two close paths as world_state
        // Slice C: incomplete close — fire A4 with no application context,
        // transition session to phase=closed. Per A4 prompt: "application
        // response often absent — normal case, not an error."
        res.write(`data: ${JSON.stringify({ type: 'scoring' })}\n\n`);

        // Load agent4 prompt with admin draft override (mirrors /api/session/score
        // at L2207). Without the override, Scott can't iterate the scoring prompt
        // via the per-agent admin editor.
        let agent4Prompt;
        const draftPrompt = getDraftPromptForAgent(req, 'agent4');
        if (draftPrompt) {
          agent4Prompt = draftPrompt;
        } else {
          try {
            agent4Prompt = fs.readFileSync(
              path.join(__dirname, 'prompts/agent4.md'),
              'utf-8',
            );
          } catch (err) {
            console.error(`[end_loop] agent4.md read failed: ${err.message}`);
            res.write(`data: ${JSON.stringify({
              type: 'error',
              message: 'Scoring prompt failed to load — try the Finished button.',
            })}\n\n`);
            // Fall through to 'done' — phase stays 'loop'.
            agent4Prompt = null;
          }
        }

        if (agent4Prompt) {
          // Build the session shape scoreSession expects. The DB has earlier
          // exchanges; the current turn's user message + A3's response aren't
          // persisted yet (recordChatExchange fires below, after the 'done'
          // event). Compose in-memory from req.body + fullResponse to avoid a
          // read-after-write race on the DB.
          // AUDIT: meta.consent uses req.body consent (matches recordChatExchange
          // pattern at L1447). meta.sessionId is the canonical field
          // _sessionRowToMeta emits (see db.js:212).
          const transcriptForScoring = [
            ...messages,
            { role: 'assistant', content: fullResponse },
          ];
          const syntheticSession = {
            meta: {
              sessionId,
              consent: !!consent,
              // Carry the variant so scoreSession's indictment exclusion (A22) fires.
              tasteVariant: existingSessionMeta?.tasteVariant ?? null,
            },
            messages: transcriptForScoring,
          };

          try {
            const result = await scoreSession({
              session: syntheticSession,
              agent4Prompt,
              a5DraftPrompt: getDraftPromptForAgent(req, 'agent5'),
              applicationProblem: null,
              applicationResponse: null,
            });

            if (result.success) {
              // The close TOOK — session is scored. Suppresses the close-detector
              // net below. Deliberately NOT set on the failure branch: A4 failing
              // leaves phase='loop', and an incomplete_session close has no transfer
              // problem for the net to find, so letting the net run there is inert.
              closeArmedOrScored = true;
              // Transition phase to 'closed' so the next /api/chat call sees
              // session is done (Slice E will lock input on the frontend).
              if (db.isEnabled()) {
                try {
                  await db.updateSessionPhase({ sessionId, phase: 'closed' });
                } catch (err) {
                  console.error(
                    `[end_loop] phase update failed session=${sessionId}: ${err.message}`,
                  );
                  // Don't block the user-facing score — phase update is a
                  // session-state concern, not a correctness one. Frontend
                  // can still render the score; worst case is the next
                  // /api/chat call lets the user continue (Slice E handles).
                }
              }
              // Why Summit: consume the free taste on genuine completion
              // (phase→closed). A4 failure above does NOT reach here (no phase
              // transition), so the taste stays in_progress (resumable) per the
              // F8 ruling. Idempotent + non-fatal.
              if (existingSessionMeta?.tasteVariant === 'why_summit' && existingSessionMeta?.userId) {
                try {
                  await db.consumeFreeSession(existingSessionMeta.userId);
                  await db.recordExperimentEvent({
                    userId: existingSessionMeta.userId,
                    cohort: 'why_summit',
                    eventType: 'session_completed',
                    sessionId,
                  });
                } catch (e) {
                  console.error(`[end_loop] why_summit consume failed session=${sessionId}: ${e.message}`);
                }
              }
              res.write(`data: ${JSON.stringify({
                type: 'score',
                payload: result.scoreInput,
                score_id: result.scoreRowId,
                persisted: result.persisted,
                rubric_version: result.rubricVersion,
                baseline_source: result.baselineSource,
              })}\n\n`);
            } else {
              // A4 failed (Anthropic error, Ajv fail, etc.). Don't transition
              // phase — let user retry via Finished button.
              // AUDIT: A4 does NOT decrement credits, so no refund needed
              // (unlike end_intake's A2 path which mirrors synthesis_failed_validation).
              console.warn(
                `[end_loop] scoring failed session=${sessionId} error=${result.error}`,
              );
              res.write(`data: ${JSON.stringify({
                type: 'error',
                message: existingSessionMeta?.tasteVariant === 'why_summit'
                  ? 'The agent failed to summarize — you can try again.'
                  : 'Scoring failed — you can try again from the Finished button.',
              })}\n\n`);
            }
          } catch (err) {
            // Defense: scoreSession returns {success: false} on Anthropic
            // failure, but an unexpected throw (e.g. DB connection mid-call)
            // would bubble here.
            console.error(
              `[end_loop] scoreSession threw session=${sessionId}: ${err.message}`,
            );
            res.write(`data: ${JSON.stringify({
              type: 'error',
              message: existingSessionMeta?.tasteVariant === 'why_summit'
                ? 'The agent failed to summarize — you can try again.'
                : 'Scoring failed unexpectedly — you can try again from the Finished button.',
            })}\n\n`);
          }
        }
      } else {
        // Unknown close_type. Shouldn't happen — schema enum should reject.
        // Defensive log just in case A3 emits something unexpected.
        console.warn(
          `[end_loop] unknown close_type=${closeType} session=${sessionId} — staying in loop`,
        );
      }
    }

    // 3-agent: SYNTHESIS PATH — only when A1 emitted end_intake during INTAKE.
    // Runs synchronously between A1's stream end and the SSE 'done' event so
    // the next /api/chat request sees phase='loop' in the DB. On failure: send
    // SSE 'error' event; phase stays 'intake' so A1 runs again next turn.
    // (See lib/three-agent.js#synthesizeAndStore and Three_agent_design.md §4.)
    if (
      phase === 'intake'
      && endIntakeDetected
      && streamStopReason === 'tool_use'
      && !clientDisconnected
      && isValidSessionId(sessionId)
    ) {
      // ============================================================
      // First-session-probe fork (Mechanism A) — decide BEFORE any A2/credit work.
      // When this is the FIRST session of a project whose course has a PUBLISHED
      // probe material, run the diagnostic probe INSTEAD of A2: convert the session
      // + emit probe_start, then FALL THROUGH to the normal done/persist flow below
      // (the intake turn must still be recorded — that lives outside this block).
      // See notes/plans/first_session_probe_plan.md.
      // ============================================================
      // Already in flight since before A1's stream (see probeForkPromise above) —
      // on a warm result this await is free, so the `synthesizing` loader now
      // reaches the browser immediately after A1's last token instead of a
      // round-trip later. Resolution logic and its safe-degrade are unchanged;
      // only WHEN it runs moved.
      // AGREEMENTS AT THE HAND-OFF (ruling #106). Even a session that resolved to a
      // probe is converted ONLY if the student has terms + consent on file at this
      // moment; otherwise it simply continues as plain tutoring (A2 below) — no
      // refusal, no strand, no probe row, and no probe credit (the decrement below is
      // inside the probe branch). Covers sessions the first-turn check never saw:
      // mid-intake at deploy, resumed via /?sessionId=, probe published later.
      const forkMaterial = await probeForkPromise;
      const probeMaterial = await firstSessionProbe.gateIntakeProbeFork(
        forkMaterial, db, sessionUserId,
      );   // shape: { materialId, reportMode } | null
      // The fork resolved to a probe but the gate skipped it (missing terms/consent,
      // or the read failed). Read by the master-gameplan write below (ruling #109).
      const probeSkippedForAgreements = !!forkMaterial && !probeMaterial;
      const isFirstSessionProbe = !!probeMaterial;

      if (isFirstSessionProbe) {
        // Probe fork: convert this in-intake session to a probe-v2 session and
        // SKIP A2 entirely. CHARGE a credit — the probe IS session 1 of the project,
        // so it consumes a session like a normal one would (Taylor 2026-06-16; may
        // change later). Bypass/legacy users skip the math. Kept SEPARATE from the
        // A2 decrement below so the tested A2 credit/refund path stays untouched.
        let probeCreditDecremented = false;
        let canStartProbe = true;
        // Migration 099: subscribers are not charged a credit (they hold none).
        if (sessionUserId && !sessionIsBypass && sessionAccessMode !== 'subscription') {
          try {
            const decResult = await db.atomicDecrementCredit(sessionUserId);
            if (decResult.success) {
              probeCreditDecremented = true;
            } else {
              console.warn(
                `[end_intake] probe decrement failed user=${sessionUserId} session=${sessionId} reason=${decResult.reason}`,
              );
              res.write(`data: ${JSON.stringify({
                type: 'error',
                message: 'Sorry, we hit a snag starting your session. Please refresh and try again.',
              })}\n\n`);
              canStartProbe = false;
            }
          } catch (err) {
            console.error(`[end_intake] probe decrement threw user=${sessionUserId}:`, err.message);
            res.write(`data: ${JSON.stringify({
              type: 'error',
              message: 'Service error during session start — please retry.',
            })}\n\n`);
            canStartProbe = false;
          }
        }

        // AUDIT: TERMS+CONSENT FOR THIS DOOR are enforced twice, neither by refusing
        // here: (1) on the session's FIRST turn (ruling #104, the "AGREEMENTS BEFORE A
        // SESSION THAT WILL BECOME A PROBE" block in the session-start gate), and
        // (2) just above, by firstSessionProbe.gateIntakeProbeFork (ruling #106),
        // which skips this conversion — the session stays tutoring — if either record
        // is missing at this moment. Both resolve "is this a probe-bound session" with
        // the same firstSessionProbe.resolveIntakeProbeFork (ruling #108).
        if (canStartProbe) {
          try {
            await db.convertSessionToProbeV2({
              sessionId,
              materialId: probeMaterial.materialId,
              disclosedMode: probeMaterial.reportMode,
            });
            const probeStart = { type: 'probe_start' };
            // Mirror /api/probe/v2/start: surface the disclosure notice when the prof
            // set a non-'none' report mode (the learner is told before probing).
            if (probeMaterial.reportMode && probeMaterial.reportMode !== 'none') {
              probeStart.disclosure = {
                mode: probeMaterial.reportMode,
                notice: probeV2.DISCLOSURE_NOTICES[probeMaterial.reportMode],
              };
            }
            res.write(`data: ${JSON.stringify(probeStart)}\n\n`);
          } catch (err) {
            // Conversion failed → refund (charged but no probe started), leave
            // phase=intake; tell the client to retry.
            console.error(`[end_intake] convert-to-probe failed session=${sessionId}:`, err.message);
            if (probeCreditDecremented) {
              await db.refundCreditAndLog(
                sessionUserId,
                sessionId,
                `convert_to_probe_failed: ${err.message.slice(0, 200)}`,
              );
            }
            res.write(`data: ${JSON.stringify({
              type: 'error',
              message: "We couldn't start your probe — please refresh and try again.",
            })}\n\n`);
          }
        }
      } else {
      // Tell the client a loading state is appropriate while A2 runs.
      res.write(`data: ${JSON.stringify({ type: 'synthesizing' })}\n\n`);

      // Build intake transcript for A2: all messages PLUS A1's text response.
      // A1's end_intake tool_use itself is not included — A2 only needs the prose.
      //
      // AUDIT: Sonnet 4.6+ rejects conversations ending with an assistant message
      // ("does not support assistant message prefill"). When we append A1's response,
      // the array ends assistant → we MUST append a synthetic trailing user message.
      // Content is plumbing — tool_choice forces produce_gameplan regardless of what
      // this user message says. Matches the pattern in /api/session/summary,
      // /api/session/continue-summary, /api/session/score. See DEBUGGING.md.
      // 2026-07-17: A1's handoff now rides in the end_intake tool arg, not in
      // fullResponse (which is only the learner-facing closing line). Reconstruct
      // the assistant turn A2 sees = closing line + handoff. Behaviorally identical
      // to the pre-fix state where the handoff was embedded in fullResponse, minus
      // the learner-facing leak. If handoff is absent (omitted or parse soft-fail),
      // A2 falls back to closing-line + transcript.
      const a1Handoff = (endIntakeInput && typeof endIntakeInput.handoff === 'string')
        ? endIntakeInput.handoff
        : '';
      const assistantForA2 = [fullResponse, a1Handoff].filter(Boolean).join('\n\n');
      const intakeMessages = assistantForA2
        ? [
            ...processedMessages,
            { role: 'assistant', content: assistantForA2 },
            { role: 'user', content: 'Please synthesize the gameplan now.' },
          ]
        : processedMessages; // already ends with user from /api/chat validation

      // Admin A2 draft override mirrors the A1/A3 path above. Without this,
      // Scott can't iterate synthesis prompts via the admin editor — he'd have
      // to git-commit + redeploy to test a huge_vein-guidance tweak.
      // Why Summit free taste runs the variant A2 (brief). agent2_why_summit is
      // in VALID_AGENTS, so the admin draft override works for it too.
      const a2Variant = existingSessionMeta?.tasteVariant;
      const a2Agent = a2Variant === 'demo' ? 'demo/agent2_demo_standalone'
        : a2Variant === 'why_summit' ? 'agent2_why_summit'
        : 'agent2';
      let agent2Prompt = getDraftPromptForAgent(req, a2Agent);
      if (!agent2Prompt) {
        agent2Prompt = fs.readFileSync(
          path.join(__dirname, 'prompts', `${a2Agent}.md`),
          'utf8',
        );
      }

      // Append project context to A2's system prompt when this session
      // belongs to a project. The block carries either source + scope
      // (session 1, building master) or master + memories + gaps
      // (session 2+, refining for today). Empty string for standalone.
      // AUDIT: Capture master existence BEFORE A2 runs so we know whether
      // to persist master after success (only when master was null pre-A2).
      const masterBeforeA2 = existingSessionMeta?.projectId
        ? await db.getProjectMasterGameplan(existingSessionMeta.projectId)
        : null;
      const a2ProjectContext = await buildA2ProjectContextBlock(existingSessionMeta);
      if (a2ProjectContext) agent2Prompt += a2ProjectContext;

      // Give A2 the cross-project learner landscape (mirrors A1 at the intake
      // inject above) so it authors master_gameplan.analogical_domain from the
      // learner's VERIFIED cross-domain landscape — not just project-local
      // material. Without this, A2 only saw scope:'project' memories and picked
      // a within-text analogical bridge (e.g. "Isaiah 1–23 structure"), which A1
      // then faithfully bridges from every returning session.
      // AUDIT: only affects NEW master builds. An existing master's
      // analogical_domain is frozen (persisted once when master was null,
      // ~line 2827), so this does NOT retro-fix projects with a master already
      // built. Empty string for new learners / null userId / DB unavailable.
      const a2GlobalCtx = await loadGlobalLearnerContextBlock(existingSessionMeta?.userId);
      if (a2GlobalCtx) agent2Prompt += a2GlobalCtx;

      // Bug #91: carry the learner's style from their OTHER projects into the
      // gameplan build so a new project isn't shaped as if the learner's
      // approach (e.g. text-first / verse-by-verse) were unknown.
      const a2StyleCtx = await buildCrossProjectStyleBlock(existingSessionMeta);
      if (a2StyleCtx) agent2Prompt += a2StyleCtx;

      const gameplanTool = getGameplanTool();
      // Wrap callTool to record A2 synthesis token usage on each Anthropic call.
      // Without this, A2 costs are invisible in token_usage — pricing decisions
      // would be made on incomplete data. Each retry attempt records separately
      // because each is a real Anthropic call (synthesizeAndStore retries up to
      // 2× on Ajv schema-validation failure).
      const callTool = async ({ messages: msgs }) => {
        // AUDIT: recording moved INTO callModelWithTool (migration 066). The
        // hand-rolled block that used to live here was removed to avoid
        // double-counting every synthesis call — the wrapper now writes the row,
        // and it also captures latency, which this block never did. Passing
        // endpoint/sessionId here just labels what the wrapper records.
        const response = await callModelWithTool(agent2Prompt, msgs, gameplanTool, {
          endpoint: 'synthesis',
          sessionId,
        });
        return response;
      };

      // ---- Phase 2B credit decrement (end_intake = "commit the credit") ----
      // Bypass + legacy/pre-paywall sessions (userId=null) skip the math.
      // On decrement failure (race between 2 tabs both at end_intake, or DB
      // drift), abort synthesis — phase stays 'intake' on the DB, user sees
      // an SSE error explaining the state. Refund on any A2 fail path so the
      // user isn't charged for a session that didn't produce a gameplan.
      let creditDecremented = false;
      let canSynthesize = true;

      // AUDIT: the Why Summit free taste is NOT charged a credit at end_intake —
      // it's "paid for" by the free-taste entitlement, flipped to 'consumed' at
      // end_loop (consume hook). taste_variant is SERVER-STAMPED on the row by
      // /api/why-summit/start, never read from the request body, so this skip
      // cannot be forged to get free *standard* sessions.
      // Migration 099: a SUBSCRIBER is never charged a credit — they hold none,
      // so decrementing would fail and 402 a paying user mid-session.
      if (sessionUserId && !sessionIsBypass && sessionAccessMode !== 'subscription' && existingSessionMeta?.tasteVariant !== 'why_summit') {
        try {
          const decResult = await db.atomicDecrementCredit(sessionUserId);
          if (decResult.success) {
            creditDecremented = true;
          } else {
            // Gate at first turn confirmed credit > 0. Hitting this means
            // either a 2-tab race or DB drift — surface to user, abort.
            console.warn(
              `[end_intake] decrement failed user=${sessionUserId} session=${sessionId} reason=${decResult.reason}`,
            );
            res.write(`data: ${JSON.stringify({
              type: 'error',
              message: 'Sorry, we hit a snag starting your session. Please refresh and try again.',
            })}\n\n`);
            canSynthesize = false;
          }
        } catch (err) {
          console.error(
            `[end_intake] decrement threw user=${sessionUserId}:`,
            err.message,
          );
          res.write(`data: ${JSON.stringify({
            type: 'error',
            message: 'Service error during session start — please retry.',
          })}\n\n`);
          canSynthesize = false;
        }
      }

      if (canSynthesize) {
        // AUDIT: synthesizeAndStore is the long non-streaming blocking call
        // (avg ~48s, p90 ~99s, max 204s in prod). Keep the SSE connection warm
        // while it runs so proxies don't idle-cut it and orphan the client on
        // the "Building your gameplan" loader. Stopped in the finally below.
        const stopSynthHeartbeat = startSseHeartbeat(res, () => clientDisconnected);
        try {
          const result = await threeAgent.synthesizeAndStore({
            intakeMessages,
            sessionId,
            callTool,
            db,
            // #276 item 3: the master A2 sliced today's brief out of. Used only
            // to forward-copy each principle's element set (scoring_path /
            // scoring_n) into the brief, keyed by the unit_id A2 emits (#297).
            // Null on standalone and on project session 1 — both correct: there
            // is no master to copy from, so the pass is a no-op.
            masterGameplan: masterBeforeA2,
          });
          // ---- Master gameplan persistence (project session 1 only) ----
          // When this is the FIRST session of a project (project_id set,
          // master was null before A2), persist A2's gameplan as the
          // project's master_gameplan. Subsequent sessions read this as
          // the curriculum source-of-truth and refine per-session
          // gameplans from it. Non-fatal: master persistence failure
          // doesn't undo the session-level gameplan write — A3 still
          // runs; we just lose the master reference for next session.
          // AUDIT (ruling #109): NOT written when the probe conversion was skipped for
          // missing agreements — the project must stay eligible for its diagnostic.
          // Consequence: this session's remaining turns stay on the STANDALONE track
          // (standard A3 + its session gameplan, standalone scoring/memory), because
          // isProjectTrackSession keys on the master existing.
          if (firstSessionProbe.shouldPersistProjectMaster({
            synthesisSucceeded: result.success,
            projectId: existingSessionMeta?.projectId,
            masterBeforeA2,
            probeSkippedForAgreements,
          })) {
            try {
              await db.setProjectMasterGameplan({
                projectId: existingSessionMeta.projectId,
                gameplan: result.gameplan,
              });
              console.log(
                `[synthesis] master_gameplan persisted project=${existingSessionMeta.projectId} session=${sessionId}`,
              );
            } catch (err) {
              console.error(
                `[synthesis] master_gameplan persist failed project=${existingSessionMeta.projectId} session=${sessionId}:`,
                err.message,
              );
              // Don't fail the response — session gameplan is already
              // written; learner gets a working session. Master can be
              // backfilled later if needed.
            }
          }
          if (!result.success) {
            // A2 validation failed twice. Refund (idempotent if no decrement happened).
            if (creditDecremented) {
              await db.refundCreditAndLog(
                sessionUserId,
                sessionId,
                'synthesis_failed_validation',
              );
            }
            res.write(`data: ${JSON.stringify({ type: 'error', message: result.error })}\n\n`);
          }
        } catch (err) {
          console.error('Synthesis failed unexpectedly:', err.message);
          if (creditDecremented) {
            await db.refundCreditAndLog(
              sessionUserId,
              sessionId,
              `synthesis_threw: ${err.message.slice(0, 200)}`,
            );
          }
          res.write(`data: ${JSON.stringify({
            type: 'error',
            message: 'Synthesis failed — please continue the conversation.',
          })}\n\n`);
        } finally {
          // AUDIT: clears on success, the !result.success branch, AND a throw.
          stopSynthHeartbeat();
        }
      }
      } // end else — normal A2 synthesis path (the probe fork above skips A2)
    }

    // Send the complete response as a final event (for debug sidebar).
    // AUDIT: total_chars_used and server_side_context_chars are the contract
    // the client uses to keep its predictive auto-continue formula calibrated
    // with reality. Don't remove these fields without updating index.html
    // and the tests in tests/unit/should-auto-continue.test.js.
    if (!clientDisconnected) {
      if (a3EmptyTurn) {
        // GUARD (#176): recoverable empty A3 turn — end the stream with a
        // retryable error instead of 'done'. Phase was left at 'loop' (the close
        // gate above was skipped), and the empty turn is NOT persisted (the
        // session-logging block below is gated on !a3EmptyTurn), so the learner
        // can resend their last message and A3 gets a fresh turn. Token usage is
        // still recorded — the cost was incurred. `retryable` lets the frontend
        // offer a resend affordance instead of treating it as a fatal error.
        res.write(`data: ${JSON.stringify({
          type: 'error',
          retryable: true,
          message: 'That response came back blank — please resend your last message.',
        })}\n\n`);
        res.end();
      } else {
      res.write(`data: ${JSON.stringify({
        type: 'done',
        fullResponse: fullResponse,
        total_chars_used: totalInputChars + fullResponse.length,
        server_side_context_chars: systemPrompt.length,
      })}\n\n`);
      res.end();
      }

      // AUDIT: Session logging — writes for EVERY session (consent flag now
      // tagged on the row, not used as a write gate). Users always get their
      // own data (history, scoring, cross-device resume) regardless of consent.
      // Consent governs DOWNSTREAM read access (research export, prof analytics,
      // future bulk endpoints) which MUST filter `WHERE consent = true` at the
      // query site. Origin: Taylor 2026-05-23 — discovered consent-gate was
      // blocking own-data access + breaking scoring for non-consenting users.
      // Still gated on sessionId path-traversal validation. Logging failures are
      // swallowed (logged to stderr) so a disk problem can never break the chat.
      // Order matters: response is already res.end()'d above, so even a sync
      // write that throws can't affect the client.
      // GUARD (#176): `!a3EmptyTurn` — never persist a 0-visible-text A3 turn.
      // Persisting it is what let the empty turn score the session at 0 and show
      // the learner a blank message; skipping the write keeps the transcript
      // clean and the phase resumable (still 'loop').
      if (!a3EmptyTurn && isValidSessionId(sessionId)) {
        try {
          const userMsg = messages[messages.length - 1];
          const userContent = userMsg && userMsg.role === 'user'
            && typeof userMsg.content === 'string' ? userMsg.content : '';

          if (db.isEnabled()) {
            // DB path: single fire-and-forget call (session upsert + both messages).
            // Errors are logged inside db.recordChatExchange — never block chat response.
            // AUDIT: `agent` tag based on phase at REQUEST ENTRY (local `phase` var) —
            // not the post-synthesis DB phase. THIS turn's messages were produced by
            // agent1 if we entered as intake, agent3 if we entered as loop.
            // AUDIT: consent passed through verbatim from req.body — recorded as a
            // signal on the row, not used to gate the write itself.
            db.recordChatExchange({
              sessionId,
              testerName,
              consent: !!consent,
              userContent,
              assistantContent: fullResponse,
              systemPromptChars: systemPrompt.length,
              agent: phase === 'intake' ? 'agent1' : 'agent3',
            });
          } else {
            // File path (preserved for local dev without SUPABASE_URL + deploy-gate tests).
            if (userContent) {
              appendMessageToLog(sessionId, 'user', userContent, systemPrompt.length);
            }
            appendMessageToLog(sessionId, 'assistant', fullResponse, systemPrompt.length);
            upsertMeta(sessionId, testerName, !!consent, systemPrompt.length);
          }
        } catch (err) {
          console.error('Session log write failed:', err.message);
        }
      }

      // ============================================================
      // #328 — within-principle generation progress
      // ============================================================
      // Read Agent 3's elements-generated marker off this turn, refuse to let it
      // run backwards, and append it to the session's series.
      //
      // FIRE-AND-FORGET, after res.end(), and gated on the same !a3EmptyTurn +
      // valid-session conditions as the transcript write above. A progress bar is
      // worth nothing next to the learner's turn: every failure path here logs
      // and returns. It also runs on the LOOP phase only — an intake turn has no
      // principle to be partway through.
      //
      // NOT A SCORE: this is A3's live best-read and A4 may discount at close an
      // element A3 credited. See migration 093's header before wiring it anywhere
      // near scoring.
      if (!a3EmptyTurn && phase !== 'intake' && isValidSessionId(sessionId) && db.isEnabled()) {
        recordGenerationProgress({
          sessionId,
          userId: req.user_id || null,
          text: fullResponse,
        }).catch((e) => console.error(`[generation-progress] session=${sessionId}:`, e && e.message));
      }

      // Close-detector safety-net (todo #121 W6). Fire-and-forget AFTER 'done'
      // (res already ended above) so the classifier NEVER adds latency to a
      // tutoring turn. Runs ONLY when A3 did NOT fire end_loop this turn
      // (!endLoopDetected — the exact 02eb10e7 "posed a transfer problem but the
      // tool never fired" signature) and the turn had visible text. If the
      // classifier judges this turn to be the session-ending unaided transfer
      // problem (behind the 3 gates in shouldArmClose), it arms the SAME
      // awaiting_close_response state a real end_loop(transfer_problem) would
      // have — so the learner's next message routes to A4 via the existing
      // awaiting_close handler. No new scoring path.
      //
      // AUDIT (known, accepted race): the arm is written in the gap between this
      // 'done' and the learner's next message. If the learner answers within the
      // classifier's latency (~1-2s), the next /api/chat still reads phase='loop'
      // and treats the answer as a normal A3 turn — reproducing the current
      // unscored-until-manual-close behavior for that one session (recoverable:
      // the Finished button still scores). Chosen over awaiting the classifier
      // before 'done', which would tax EVERY loop turn with ~1-2s of latency.
      // AUDIT (#198, 2026-07-28 — WIDENED GATE): this used to gate on
      // `!endLoopDetected`, i.e. "run only if A3 never fired the tool." That was
      // wrong, and it is the hole session 16f7144d fell through. `endLoopDetected`
      // only means A3 EMITTED end_loop — it does not mean the close TOOK. Four paths
      // set it true, leave phase='loop', and used to suppress the net entirely:
      //   1. transfer_problem with no application_problem  (soft-fail above)
      //   2. transfer_problem posed in tool but not visible (posedProblemVisible)
      //   3. unknown close_type                             (defensive else)
      //   4. the outer end_loop gate not entered at all — stop_reason !== 'tool_use'
      //      — with endLoopDetected already true. (a3EmptyTurn also skips that gate,
      //      but the net correctly still stands down there — no visible text to
      //      classify. clientDisconnected also skips it, but is handled separately —
      //      see the clientDisconnected term below, added same day.)
      // In every one, A3 fired the tool, the session stranded in 'loop', and the net
      // — the exact safety net for a stranded close — stood down. Only a malformed
      // JSON parse reset the flag, so only that one narrow case was covered.
      //
      // The gate is now `!closeArmedOrScored`: run unless a close ACTUALLY took
      // (awaiting_close armed, or scored + closed). That is the honest condition —
      // it still excludes every real close (so the net can never double-arm or race
      // one), and it now covers all four soft-fail paths plus any future one, because
      // it asks "is this session still open?" rather than enumerating failure modes.
      //
      // AUDIT (#198 follow-up, same day): also gated on `!clientDisconnected`. A
      // disconnected client never received fullResponse — arming a close the learner
      // never saw would route their next (unrelated) message into scoring as if it
      // answered a problem they never read. Same #126 harm, different cause (missed
      // transport vs. missed content).
      // AUDIT (golden intent-check case 7, secondary): on a malformed-end_loop
      // turn the net's classifier fires fire-and-forget and is still async in
      // flight; if A3 re-fires a VALID end_loop(transfer_problem) on its NEXT turn
      // and arms awaiting_close first, this earlier classifier can resolve later
      // and setSessionCloseState-overwrite pending_close with its own
      // source:'close_detector' payload. Same phase either way (no phase clobber),
      // so low-stakes, but the two arms race on pending_close contents. Revisit if
      // the backtest shows malformed-end_loop turns arming non-trivially.
      // DARK by default — ships behind CLOSE_DETECTOR_ENABLED so a commit/deploy
      // does NOT make the net live. Flip to '1' only AFTER the backtest
      // (tests/backtest_close_detector.js) shows a ≈0 false-positive arm rate on
      // real transcripts. Flag off = current behavior, byte-for-byte (this whole
      // block is skipped, so no classifier calls and no arming).
      if (shouldRunCloseNet({
        enabled: isFlagOn('CLOSE_DETECTOR_ENABLED'),
        phase,
        a3EmptyTurn,
        closeArmedOrScored,
        validSessionId: isValidSessionId(sessionId),
        dbEnabled: db.isEnabled(),
        clientDisconnected,
        turnAgent,
      })) {
        // Provenance for the logs: did A3 forget the tool entirely (the original
        // 02eb10e7 signature), or fire it and have the close fail to take (#198)?
        // Same handling either way — this only makes the two distinguishable in
        // production logs, so a recurring soft-fail path can be found and fixed at
        // the source instead of being permanently masked by the net.
        const netReason = endLoopEverEmitted ? 'end_loop_did_not_take' : 'no_end_loop';
        const priorUserMsg = messages[messages.length - 1];
        const priorLearnerText = priorUserMsg && priorUserMsg.role === 'user'
          && typeof priorUserMsg.content === 'string' ? priorUserMsg.content : '';
        // Session-depth gate (2026-09-03, session e2bf08a8). The net may not arm
        // before A3 has run MIN_LOOP_TURNS_FOR_CLOSE loop turns — a close is a
        // structural finish line and turn 2 cannot be one. Counted from A3's own
        // ⟦n/N⟧ markers rather than from user messages, because `messages` is ONE
        // continuous history that includes the intake turns: counting those let a
        // full-intake session clear the floor while still on A3's second turn,
        // which is the exact incident shape. Intake carries no marker.
        // computeLoopDepth adds the +1 for the turn being classified (A3's
        // current turn is not yet in `messages`) and credits a context-overflow
        // continuation up to the floor — those start a brand-new session id with a
        // two-message history, so the raw count restarts at 1 on exactly the
        // longest sessions.
        // AUDIT: `messages` is CLIENT-SUPPLIED (validated for alternation at the
        // top of this handler, not for provenance), so a crafted client could pad
        // it with marker-bearing assistant turns to clear this gate. Accepted: the
        // only thing that buys is ending YOUR OWN session early — no privilege,
        // paywall, or other learner's data is reachable through it, and the learner
        // can already end the session with the Finished button. It is not a
        // security boundary; it is a floor under a classifier.
        const loopTurns = closeDetector.computeLoopDepth(messages);
        closeDetector.detectClose({
          callModelWithTool,
          turnText: fullResponse,
          priorLearnerText,
          sessionId, // cost attribution only (migration 066)
        }).then((verdict) => {
          const armed = closeDetector.shouldArmClose(verdict, fullResponse, { loopTurns });
          // Log EVERY decision (arm or not) so production false-positives are
          // auditable and feed back into the backtest eval set. stderr only.
          if (verdict.ran) {
            console.log(
              `[close-detector] session=${sessionId} reason=${netReason} ` +
              `isClose=${verdict.isClose} confidence=${verdict.confidence} ` +
              `loopTurns=${loopTurns} armed=${armed}`,
            );
          }
          if (!armed) return null;
          return db.setSessionCloseState({
            sessionId,
            phase: 'awaiting_close_response',
            pendingClose: {
              application_problem: verdict.applicationProblem,
              tier: null,
              brief_summary: null,
              // Provenance: distinguishes a net-armed close from an end_loop one
              // in the DB (harmless extra key; the awaiting_close handler ignores it).
              source: 'close_detector',
            },
          }).then(() => {
            console.log(`[close-detector] ARMED awaiting_close session=${sessionId}`);
          });
        }).catch((err) => {
          // Fire-and-forget: response already ended, so this never reaches the
          // learner. A classifier/DB failure just leaves the session in 'loop'
          // (the pre-existing behavior) — the safe degradation.
          console.error(`[close-detector] session=${sessionId} failed: ${err && err.message}`);
        });
      }

      // AUDIT: Token-usage capture runs regardless of consent. Token cost is
      // a server-operating-cost record, not a research artifact tied to the
      // learner's transcript. session_id is recorded only if it's a valid
      // shape (so a malformed/blank id doesn't leak into the table) — null
      // otherwise. Fire-and-forget; errors are caught inside recordTokenUsage.
      try {
        tokenUsage.recordTokenUsage({
          sessionId: isValidSessionId(sessionId) ? sessionId : null,
          endpoint: 'chat',
          model: usageModel,
          inputTokens: usageInput,
          outputTokens: usageOutput,
          cacheCreationInputTokens: usageCacheCreate,
          cacheReadInputTokens: usageCacheRead,
          // AUDIT: for a STREAMED turn this is total time to the LAST token,
          // not time-to-first-token. That's deliberate — it's the number that
          // matches what the learner actually waited through. It is therefore
          // NOT comparable to the non-streaming endpoints' latency, which have
          // no progressive output to soften the wait.
          // Stamped at stream end (see chatLatencyMs above), NOT here — taking
          // Date.now() at this line would include the A2 synthesis call, which
          // runs in between and records its own row.
          latencyMs: chatLatencyMs,
          // Migration 067: the number that actually governs whether the learner
          // experiences this turn as fast. Stamped mid-stream at the first
          // visible token (see chatTtftMs above), so unlike latencyMs it IS
          // comparable across streamed endpoints. Null when the turn streamed
          // no visible text at all — the empty-turn case, which has its own
          // diagnostics row and must not report a fabricated first token.
          ttftMs: chatTtftMs,
          // Migration 068. MUST stay the same expression as callOptions above —
          // see the AUDIT there. NULL on this endpoint would assert the
          // parameter was never set, which is false.
          effort: chatEffort,
        });
      } catch (err) {
        console.error('Token usage write failed:', err.message);
      }
    }
  } catch (err) {
    console.error('Claude API error:', err.message);

    // AUDIT: If the error is a rate limit (429) or overloaded (529),
    // the user should retry. If it's auth (401), the API key is wrong.
    // If it's a 400, our request format is wrong.
    // The error message is sent as an SSE event so the UI can display it.
    if (!clientDisconnected) {
      let userMessage = err.message;
      // Provide a clearer message for common failures.
      // AUDIT: This token-limit branch is the LAST line of defense. Under
      // normal operation, the client's shouldAutoContinue() predictive check
      // + the server char cap should prevent it from firing. If it DOES fire
      // in production, the char cap is too high for the content shape —
      // rerun tests/live_verify.sh to recalibrate SERVER_CAP_CHARS. See
      // public/auto-continue.js for the predictive formula.
      if (err.status === 400 && err.message.includes('token')) {
        userMessage = 'This conversation is too long. Please start a new session.';
      } else if (err.status === 429) {
        userMessage = 'Too many requests — wait a moment and try again.';
      } else if (err.status === 529) {
        userMessage = 'The AI service is busy — try again in a minute.';
      }
      res.write(`data: ${JSON.stringify({ type: 'error', message: userMessage })}\n\n`);
      res.end();
    }
  }
});

// ============================================================
// ADMIN — Password-protected prompt editor
// ============================================================

// AUDIT: Password is stored in ADMIN_PASSWORD env var. If not set, admin
// endpoints return 503. The password is sent via X-Admin-Password header,
// not in the URL or query string, so it won't appear in server logs.
function checkAdminPassword(req, res) {
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    res.status(503).json({ error: 'Admin not configured — set ADMIN_PASSWORD env var' });
    return false;
  }
  const provided = req.headers['x-admin-password'] || '';
  // AUDIT: Constant-time compare via fixed-length sha256 hashes prevents
  // character-by-character timing oracles. Hashing both sides yields equal
  // 32-byte buffers, so timingSafeEqual never short-circuits on length and
  // takes the same time whether the first byte matches or the last.
  // The rate limiter (10/15min) already makes practical timing attacks ~impossible,
  // but this closes the code-smell that security scanners flag.
  // Origin: 2026-05-22 security audit.
  const expectedHash = crypto.createHash('sha256').update(adminPassword).digest();
  const providedHash = crypto.createHash('sha256').update(provided).digest();
  if (!crypto.timingSafeEqual(providedHash, expectedHash)) {
    // AUDIT: Log failed admin auth so brute-force probing shows up in Render logs.
    // Paired with adminLimiter — if you ever see more than a handful of these from
    // an IP you don't recognize, someone is guessing passwords. The limiter will
    // have already stopped them, but this is the signal that it happened.
    const ip = req.ip || req.headers['x-forwarded-for'] || 'unknown';
    console.warn(`[ADMIN AUTH FAIL] ${new Date().toISOString()} ip=${ip} path=${req.path}`);
    res.status(401).json({ error: 'Wrong password' });
    return false;
  }
  return true;
}

// Like checkAdminPassword, but ALSO accepts DRAFT_PASSWORD (if configured) — a
// lower-privilege credential scoped to the dev-draft endpoints (read live/original,
// read/save draft) so a prompt collaborator (Scott) can author + test drafts
// WITHOUT the admin password. Publish + delete deliberately stay on
// checkAdminPassword, so a draft credential structurally CANNOT go live or wipe
// drafts — the wall is code, not convention.
// AUDIT: Constant-time compare against each configured secret (same rationale as
// checkAdminPassword — hash both sides to fixed length, timingSafeEqual). The
// draft compare runs whenever DRAFT_PASSWORD is set, regardless of the admin
// result, so there's no admin-vs-draft timing oracle. DRAFT_PASSWORD is OPTIONAL:
// if unset, this behaves exactly like checkAdminPassword. If it's ever set equal
// to ADMIN_PASSWORD the scoping is pointless — pick a distinct value.
function checkPromptAccess(req, res) {
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    res.status(503).json({ error: 'Admin not configured — set ADMIN_PASSWORD env var' });
    return false;
  }
  const provided = req.headers['x-admin-password'] || '';
  const providedHash = crypto.createHash('sha256').update(provided).digest();
  const matches = (secret) =>
    crypto.timingSafeEqual(providedHash, crypto.createHash('sha256').update(secret).digest());

  let ok = matches(adminPassword);
  const draftPassword = process.env.DRAFT_PASSWORD;
  if (draftPassword && matches(draftPassword)) ok = true;

  if (!ok) {
    const ip = req.ip || req.headers['x-forwarded-for'] || 'unknown';
    console.warn(`[PROMPT AUTH FAIL] ${new Date().toISOString()} ip=${ip} path=${req.path}`);
    res.status(401).json({ error: 'Wrong password' });
    return false;
  }
  return true;
}

// Like checkPromptAccess, but for the ops page: ALSO accepts OPS_PASSWORD when one
// is configured. Same shape as the DRAFT_PASSWORD carve-out above and for the same
// reason — a credential scoped to one low-privilege surface, so the admin password
// does not have to be handed out to reach it.
//
// WHY OPS GETS ITS OWN CREDENTIAL (Taylor, 2026-09-09). He asked for a memorable
// password on the ops page. Setting ADMIN_PASSWORD to it would have moved prompt
// PUBLISHING and the session/token-usage endpoints behind the same short string —
// the prompts are the product's IP, so that blast radius is the thing this function
// exists to avoid. Ops reads ids, timestamps and counts; publishing changes what
// every learner sees. Different value, different surface.
//
// AUDIT: OPS_PASSWORD is OPTIONAL and the admin password ALWAYS works here. Deleting
// OPS_PASSWORD from the environment reverts this route to admin-only with no code
// change — which is the rollback if the weaker credential ever turns out to be a
// mistake.
//
// AUDIT: this is a genuinely weaker gate than the rest of /api/admin/*. What sits
// behind it is user_ids, session ids, spend figures and failure counts — no names, no
// transcripts, no learner content (db.getOpsSnapshot enforces that, pinned by
// tests/unit/ops-snapshot.test.js). The adminLimiter mounted on /api/admin still caps
// guessing at 10 per 15 minutes. If OPS_PASSWORD is ever set to something short,
// those two facts are what bound the exposure — do not widen the payload without
// revisiting this comment.
//
// AUDIT: the compare runs against every configured secret regardless of the earlier
// result, so there is no admin-vs-ops timing oracle. Same rationale as
// checkPromptAccess.
function checkOpsAccess(req, res) {
  const adminPassword = process.env.ADMIN_PASSWORD;
  const opsPassword = process.env.OPS_PASSWORD;
  if (!adminPassword && !opsPassword) {
    res.status(503).json({ error: 'Admin not configured — set ADMIN_PASSWORD env var' });
    return false;
  }
  const provided = req.headers['x-admin-password'] || '';
  const providedHash = crypto.createHash('sha256').update(provided).digest();
  const matches = (secret) =>
    crypto.timingSafeEqual(providedHash, crypto.createHash('sha256').update(secret).digest());

  let ok = false;
  if (adminPassword && matches(adminPassword)) ok = true;
  if (opsPassword && matches(opsPassword)) ok = true;

  if (!ok) {
    const ip = req.ip || req.headers['x-forwarded-for'] || 'unknown';
    console.warn(`[OPS AUTH FAIL] ${new Date().toISOString()} ip=${ip} path=${req.path}`);
    res.status(401).json({ error: 'Wrong password' });
    return false;
  }
  return true;
}

// GET /api/prompt?agent=agent1 — read the live file for that agent. Reads from
// prompts/agent{N}.md fresh each time so admin always sees what's deployed.
// AUDIT: This does NOT prefer the draft over the live file — the admin's
// editor calls this to load the LIVE prompt as a baseline; the draft (if any)
// is what their browser already has in its textarea after Save.
app.get('/api/prompt', (req, res) => {
  if (!checkPromptAccess(req, res)) return;
  const agent = req.query.agent;
  if (!VALID_AGENTS.has(agent)) {
    return res.status(400).json({ error: 'agent must be agent1, agent2, agent3, or agent4' });
  }
  try {
    const prompt = fs.readFileSync(
      path.join(__dirname, 'prompts', `${agent}.md`),
      'utf8',
    );
    res.json({ agent, prompt });
  } catch (err) {
    res.status(500).json({ error: `Failed to read ${agent} prompt` });
  }
});

// POST /api/prompt — save a per-admin draft for the given agent. Only the
// admin's own browser (matching summit_draft_id cookie) sees this prompt via
// /api/chat (A1/A3) or synthesis (A2). Other users continue to see the live
// prompts/agent{N}.md file.
// AUDIT: Per-agent. Body must include both `agent` and `prompt`. Saving an
// agent2 draft only affects synthesis; saving agent1 only affects intake.
app.post('/api/prompt', async (req, res) => {
  if (!checkPromptAccess(req, res)) return;
  const { agent, prompt } = req.body;
  if (!VALID_AGENTS.has(agent)) {
    return res.status(400).json({ error: 'agent must be agent1, agent2, agent3, or agent4' });
  }
  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'prompt string is required' });
  }
  try {
    if (db.isEnabled()) {
      // Durable: persist to prompt_drafts (survives restarts) + update the
      // in-memory cache so this instance serves it immediately.
      await db.upsertDraft(agent, prompt);
      _draftCache.set(agent, prompt);
    } else {
      // Local dev with no DB — keep the file path (filesystem is durable locally).
      fs.writeFileSync(devPromptPath(agent), prompt, 'utf8');
    }
  } catch (e) {
    console.error(`[prompt] dev-draft save failed (${agent}):`, e.message);
    return res.status(500).json({ error: 'failed to save dev draft' });
  }
  console.log(`Dev draft saved (${agent}, ${prompt.length} chars)`);
  res.json({ success: true, agent, length: prompt.length });
});

// GET /api/prompt/draft?agent=agent1 — read back the saved draft content for
// this agent. 404 if no draft is active. Used by admin.html when switching
// agents in the dropdown — without this, switching A1 → A2 → A1 would have
// no way to restore the A1 draft into the textarea.
// AUDIT: Password-protected. The cookie-only draft-status endpoint deliberately
// does NOT include prompt content for the same reason — index.html calls
// draft-status without admin auth.
app.get('/api/prompt/draft', (req, res) => {
  if (!checkPromptAccess(req, res)) return;
  const agent = req.query.agent;
  if (!VALID_AGENTS.has(agent)) {
    return res.status(400).json({ error: 'agent must be agent1, agent2, agent3, or agent4' });
  }
  const prompt = readDevDraft(agent);
  if (prompt === null) {
    return res.status(404).json({ error: 'no dev draft for this agent' });
  }
  res.json({ agent, prompt });
});

// DELETE /api/prompt/draft?agent=agent1 — clear ONE agent's draft. The other
// agents' drafts stay active. Pass ?agent=all to clear all three at once.
// AUDIT: Cookie is only cleared when all three slots are empty after this
// delete — otherwise the cookie stays so the remaining drafts keep matching.
app.delete('/api/prompt/draft', async (req, res) => {
  // AUDIT: Intentionally checkAdminPassword, NOT checkPromptAccess — a draft-only
  // credential (DRAFT_PASSWORD) must not be able to wipe drafts (esp. ?agent=all).
  if (!checkAdminPassword(req, res)) return;
  const agent = req.query.agent;
  if (agent !== 'all' && !VALID_AGENTS.has(agent)) {
    return res.status(400).json({ error: 'agent must be agent1, agent2, agent3, agent4, or all' });
  }
  const targets = agent === 'all' ? [...VALID_AGENTS] : [agent];
  try {
    for (const a of targets) {
      if (db.isEnabled()) {
        await db.deleteDraft(a);
        _draftCache.delete(a);
      } else {
        try { fs.unlinkSync(devPromptPath(a)); } catch (e) { /* no dev draft file — fine */ }
      }
    }
  } catch (e) {
    console.error(`[prompt] dev-draft delete failed:`, e.message);
    return res.status(500).json({ error: 'failed to clear dev draft' });
  }
  res.json({ success: true });
});

// GET /api/prompt/original — read the bundled original/default prompt from
// summit/v1/prompt-versions/original.md. Used by the admin page to seed an
// "Original Default" snapshot on first login.
// AUDIT: original.md is committed to the repo and never modified by the admin
// editor. If it's missing (e.g. someone deleted prompt-versions/), we 404 and
// the admin page silently skips seeding.
app.get('/api/prompt/original', (req, res) => {
  if (!checkPromptAccess(req, res)) return;
  try {
    const p = path.join(__dirname, 'prompt-versions', 'original.md');
    res.json({ prompt: fs.readFileSync(p, 'utf-8') });
  } catch (err) {
    res.status(404).json({ error: 'original.md not found' });
  }
});

// Prompt snapshots are stored in the admin page's localStorage (client-side),
// not on the server. This avoids Render's ephemeral filesystem wiping them on deploy.

// POST /api/prompt/publish — commit prompts/agent{N}.md to GitHub, which
// triggers a Render redeploy. Per-agent: body must include both `agent` and
// `prompt`. Publishing A1 doesn't touch A2 or A3.
// AUDIT: Requires GITHUB_TOKEN env var (personal access token with repo scope).
// The prompt is committed to the repo so it survives future deploys.
app.post('/api/prompt/publish', async (req, res) => {
  // AUDIT: Intentionally checkAdminPassword, NOT checkPromptAccess — publishing
  // goes live to ALL learners, so a draft-only credential (DRAFT_PASSWORD) must
  // never reach here. This is the code wall behind "Scott can test but not publish."
  if (!checkAdminPassword(req, res)) return;

  const githubToken = process.env.GITHUB_TOKEN;
  if (!githubToken) {
    return res.status(503).json({ error: 'GITHUB_TOKEN not configured' });
  }

  const { agent, prompt } = req.body;
  if (!VALID_AGENTS.has(agent)) {
    return res.status(400).json({ error: 'agent must be agent1, agent2, agent3, or agent4' });
  }
  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'prompt string is required' });
  }

  // AUDIT: Repo details are hardcoded. If the repo moves, update these.
  const owner = process.env.GITHUB_OWNER || 'tchris43';
  const repo = process.env.GITHUB_REPO || 'student-life';
  const filePath = `summit/v1/prompts/${agent}.md`;
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${filePath}`;

  try {
    // Step 1: Get the current file's SHA (required for updates)
    const getRes = await fetch(apiUrl, {
      headers: {
        'Authorization': `Bearer ${githubToken}`,
        'Accept': 'application/vnd.github.v3+json',
      },
    });

    let sha = undefined;
    if (getRes.ok) {
      const fileData = await getRes.json();
      sha = fileData.sha;

      // AUDIT: No-op guard (2026-07-31). GitHub happily accepts a PUT whose content
      // matches the current file — it creates an EMPTY commit and returns 200, so the
      // success path below ran and DELETED the agent's dev draft having promoted
      // nothing. That is how Scott's 2026-07-31 architect edit was lost (commit
      // d9bc9ed, zero file changes, "published!" shown, draft row gone).
      // Bail out BEFORE the PUT so neither the commit nor the draft delete happens.
      // Compared against GitHub's copy (not the local file) because GitHub is what
      // the commit would actually diff against; the local file can lag a redeploy.
      // AUDIT: fileData.content is base64 WITH embedded newlines — Buffer ignores
      // them, so no pre-strip is needed. Guarded by the encoding check because the
      // contents API omits `content` for files over 1MB (returns a git-blob pointer
      // instead); in that case we skip the comparison and publish as before.
      if (fileData.encoding === 'base64' && typeof fileData.content === 'string') {
        const liveContent = Buffer.from(fileData.content, 'base64').toString('utf-8');
        if (liveContent === prompt) {
          console.log(`Publish skipped — ${agent} already matches live (no-op, draft kept)`);
          return res.json({ success: true, agent, noop: true });
        }
      }
    }

    // Step 2: Commit the new content
    // AUDIT: Content must be base64-encoded for the GitHub API.
    const content = Buffer.from(prompt, 'utf-8').toString('base64');
    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${githubToken}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: `Update ${agent} prompt via Summit admin`,
        content: content,
        sha: sha,
      }),
    });

    if (putRes.ok) {
      // Also save locally so it takes effect before the redeploy finishes.
      const localPath = path.join(__dirname, 'prompts', `${agent}.md`);
      fs.writeFileSync(localPath, prompt, 'utf-8');
      console.log(`Prompt published to GitHub (${agent}, ${prompt.length} chars)`);
      // Promotion done: live now equals what was published, so remove this agent's
      // dev draft (else it would keep overriding the freshly-published live prompt).
      try {
        if (db.isEnabled()) { await db.deleteDraft(agent); _draftCache.delete(agent); }
        else fs.unlinkSync(devPromptPath(agent));
      } catch (e) { /* no dev draft to remove — fine */ }
      res.json({ success: true, agent });
    } else {
      const err = await putRes.json();
      console.error('GitHub API error:', err.message);
      res.status(500).json({ error: `GitHub commit failed: ${err.message}` });
    }
  } catch (err) {
    console.error('Publish error:', err.message);
    res.status(500).json({ error: 'Failed to publish to GitHub' });
  }
});

// ============================================================
// ADMIN — Session log viewer
// ============================================================

// AUDIT: All /api/admin routes share the admin rate limiter. /api/admin/sessions
// is a distinct namespace from /api/prompt — registering this app.use here keeps
// the limiter scoped to admin endpoints only and avoids burning the budget on
// chat traffic. checkAdminPassword still runs per route to enforce auth.
app.use('/api/admin', adminLimiter);

// GET /api/admin/sessions — list all sessions, newest first.
app.get('/api/admin/sessions', async (req, res) => {
  if (!checkAdminPassword(req, res)) return;

  // DB path
  if (db.isEnabled()) {
    const sessions = await db.listSessions();
    if (sessions === null) {
      return res.status(500).json({ error: 'Failed to list sessions' });
    }
    return res.json({ sessions });
  }

  // File path (preserved for local dev + tests when SUPABASE_URL is unset)
  try {
    const files = fs.readdirSync(SESSIONS_DIR).filter(f => f.endsWith('.meta.json'));
    const metas = files
      .map(f => {
        try { return JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, f), 'utf-8')); }
        catch { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => (b.lastActivity || '').localeCompare(a.lastActivity || ''));
    res.json({ sessions: metas });
  } catch (err) {
    console.error('Sessions list failed:', err.message);
    res.status(500).json({ error: 'Failed to list sessions' });
  }
});

// NOTE: GET /api/admin/sessions/download-all.csv, GET /api/admin/sessions/:id,
// and DELETE /api/admin/sessions/:id were removed 2026-05-23 (security audit).
// They were the only paths that returned full transcripts or bulk session
// dumps to admin auth — surfaced no-consent-filter FERPA risk + were dead
// (only admin-sessions.html consumed them, which was also deleted).
// GET /api/admin/sessions (list, metadata only) is preserved — Scott's Agent 4
// testbed in admin.html still uses it for the session picker.

// GET /api/admin/token-usage — aggregate stats or per-session breakdown.
// No query params: returns totals + per-model + per-endpoint + session counts.
// ?session_id=X: returns the breakdown for that one session, including the
// list of individual calls.
//
// ?include_test=1: also count synthetic/eval rows (is_test), which are excluded
// by default so a harness run can't read as a user surge. See migration 063.
//
// SEPARATE NUMBERS, NOT ONE (migrations 073 + 074 / #229). The response carries
// a `traffic` object splitting every counted row into five buckets —
// real / anonymous / internal / unknown / synthetic:
//   - signed-in outside usage   -> traffic.real.sessionCount
//   - signed-out taste path     -> traffic.anonymous.sessionCount (Demo Mode)
//   - what did we spend         -> totals.totalCostUsd (every counted row —
//                                  billed regardless of attribution)
// AUDIT: every sessionCount here is DISTINCT SESSIONS, not people. token_usage
// has no user_id, so one prof running six sessions reads as six. Never quote one
// of these as a user count without joining sessions.user_id first.
// `totals` and `sessionCount` are UNCHANGED all-in figures, so nothing that read
// this endpoint before means something different now. Read the wrong one and you
// reproduce #227/#229: as of 2026-08-11 the all-in count is ~5,800 rows while the
// confirmed-outside-user count is 60.
//
// AUDIT: Cost is calculated at READ time from model-prices.json — historical
// rows aren't pinned to whatever prices were in effect when the row was written.
// Edit model-prices.json to re-cost the entire history without re-deploying.
// ============================================================
// GET /api/admin/version — what commit is actually running here?
// ============================================================
//
// IN ONE LINE: turns "is my fix deployed?" from a question only the Render
// dashboard can answer into one curl.
//
// WHY IT EXISTS. The $7.99 subscription + spend-cap work merged to main
// 2026-09-03 23:13 UTC. Production kept serving the previous build until about
// 2026-09-04 21:58 UTC, when an unrelated commit triggered the deploy that
// finally shipped it. For ~22 hours every token_usage row landed with
// cost_usd NULL and the spend cap metered nothing — and the only reason that was
// caught at all is that someone happened to query the table. Nothing in this repo
// could report the deployed SHA, so "merged" and "live" were indistinguishable.
//
// ADMIN-GATED ON PURPOSE, not public. A commit SHA tells an outsider precisely
// which published fixes a host has not picked up. Summit is mid-security
// assessment with BYU CES SOC; a public build fingerprint is the kind of finding
// that costs more to explain than the endpoint saves.
//
// AUDIT: the payload is an ALLOWLIST and must stay one. This handler sits inside
// arm's reach of process.env, and anyone reading this route holds the admin
// password — spreading env into the response would hand them every secret at
// once. tests/unit/admin-version.test.js pins the exact key set; widening it
// requires editing that assertion deliberately.
//
// AUDIT: bootedAt is the PROCESS start, not the deploy time. Render restarts a
// service for reasons other than a deploy (OOM, host migration, a manual
// restart), so a fresh bootedAt with an unchanged commit means "restarted", not
// "redeployed". Reading it as a deploy signal is the mistake this comment exists
// to prevent.
const SERVER_BOOTED_AT = new Date().toISOString();

app.get('/api/admin/version', (req, res) => {
  if (!checkAdminPassword(req, res)) return;

  res.json({
    // 'unknown' rather than undefined or a guess: a missing SHA must read as
    // "this host does not report one" (local dev, any non-Render runtime), never
    // as a value someone could mistake for proof of what is deployed.
    commit: process.env.RENDER_GIT_COMMIT || 'unknown',
    branch: process.env.RENDER_GIT_BRANCH || 'unknown',
    service: process.env.RENDER_SERVICE_NAME || 'local',
    bootedAt: SERVER_BOOTED_AT,
  });
});

// ============================================================
// GET /api/ops — is anything wrong right now?
// ============================================================
//
// IN ONE LINE: five reads against tables that already record every way Summit
// fails a user, and that until 2026-09-09 nothing had ever read.
//
// WHY IT EXISTS. Summit's verification is thorough up to the moment code ships
// and blind afterward: every gate in the repo is a pre-merge gate. The cost was
// measured, not theorized — three sessions sat in `probe_v2_scoring` for 23, 75
// and 81 days, three people who finished a scan and received nothing, while
// risk-register row S1 sat on a list looking like a hypothetical. Built for the
// Gap-Finder pilot, where the failure that actually bites will be one nobody
// predicted and thirty students will meet it before Taylor does.
//
// GATED AT THE FUNCTION HEAD, before any read (Tier 3 of the pre-demo review).
// Accepts the admin password, and ALSO an optional OPS_PASSWORD scoped to this one
// route — see checkOpsAccess for why ops gets its own credential rather than the
// admin password being lowered to reach it.
//
// WHY IT IS /api/ops AND NOT /api/admin/ops (2026-09-11). tests/unit/admin-route-gate-
// sweep.test.js asserts every handler under /api/admin/* opens with checkAdminPassword,
// so nobody can quietly swap a weaker gate onto an admin route. A route using
// checkOpsAccess cannot satisfy that and should not be exempted from it — widening the
// sweep would weaken exactly what it protects. So the route moves out of the namespace
// instead, following the DRAFT_PASSWORD precedent, which lives at /api/prompt for the
// same reason. The limiter was re-mounted with it; see the AUDIT at that mount. The
// page shell at
// public/ops.html is static like admin.html — the shell is public, the data is
// not, and that is the same trust model admin.html has always had.
//
// AUDIT: the payload carries ids, timestamps and counts — never learner content.
// No transcript, no answer text, no score body, only the NAMES of degraded
// fields. An operator needs to know THAT a session is stuck, not what was said
// in it. Widening any select in db.getOpsSnapshot turns this into a research
// surface with no consent gate in front of it. tests/unit/ops-snapshot.test.js
// pins the boundary.
//
// AUDIT: it does not alert, and that is deliberate for v1. Someone has to look.
// During a two-hour class window looking is enough, and an alerting path nobody
// has tuned generates noise that teaches everyone to ignore it.
app.get('/api/ops', async (req, res) => {
  if (!checkOpsAccess(req, res)) return;

  try {
    const [snapshot, growth, cleared] = await Promise.all([
      db.getOpsSnapshot(),
      db.getGrowthSnapshot().catch((err) => ({ error: true, message: err.message })),
      db.readOpsDismissals().catch(() => []),
    ]);
    if (!snapshot) {
      // Distinct from an empty snapshot ON PURPOSE: "the database is not
      // configured" and "nothing is wrong" must never render the same, or a
      // misconfigured host reads as a healthy one.
      return res.status(503).json({ error: 'Database not configured' });
    }
    // `cleared` is sent rather than applied server-side: the page needs to show
    // "N cleared" with an undo, which it cannot do if the rows never arrive.
    res.json({ ...snapshot, growth, cleared });
  } catch (err) {
    console.error('[admin/ops] snapshot failed:', err.message);
    res.status(500).json({ error: 'Failed to read ops snapshot' });
  }
});

// POST /api/ops/dismiss — clear ops items from view, or put them back.
//
// Body: { keys: string[], undo?: boolean }. Keys are the page's own identity
// strings ('carves:<id>', 'stranded:<session_id>', ...).
//
// AUDIT: this NEVER deletes anything. It writes to ops_dismissals (migration
// 104) only, and the failed carves, stranded sessions and degraded scores stay
// exactly where they are — they are the post-mortem evidence. It also does not
// touch ops_alert_watermark, so clearing the page never silences an alert email
// for the same item. Both of those are the whole design; see the migration.
app.post('/api/ops/dismiss', express.json(), async (req, res) => {
  if (!checkOpsAccess(req, res)) return;

  const keys = Array.isArray(req.body && req.body.keys) ? req.body.keys : null;
  if (!keys || keys.some((k) => typeof k !== 'string')) {
    return res.status(400).json({ error: 'keys must be an array of strings' });
  }
  // Bounded so a malformed client cannot write an unbounded blob into the row.
  // The snapshot caps at 50 per section across five sections, so 500 is slack.
  if (keys.length > 500) {
    return res.status(400).json({ error: 'too many keys in one request' });
  }

  try {
    if (req.body.undo) {
      await db.removeOpsDismissals(keys);
    } else {
      // Re-read the snapshot to get the CURRENT live key set. Pruning against a
      // stale set would silently un-dismiss items that are still on screen.
      const snapshot = await db.getOpsSnapshot();
      if (!snapshot) return res.status(503).json({ error: 'Database not configured' });
      await db.addOpsDismissals(keys, opsSnapshotKeys(snapshot));
    }
    res.json({ ok: true, cleared: await db.readOpsDismissals() });
  } catch (err) {
    console.error('[ops/dismiss] failed:', err.message);
    res.status(500).json({ error: 'Could not save that. Nothing was changed.' });
  }
});

/**
 * Every key the ops page can currently show, in the same shape the browser
 * builds them. Kept next to the route rather than in the page so the prune and
 * the render cannot drift apart — if these two ever disagree, clearing silently
 * stops working and the only symptom is a row that will not go away.
 */
function opsSnapshotKeys(s) {
  const keys = [];
  const push = (section, rows, id) => {
    if (!rows || rows.error || !Array.isArray(rows.rows)) return;
    rows.rows.forEach((r) => keys.push(`${section}:${id(r)}`));
  };
  push('stranded', s.stranded, (r) => r.sessionId);
  push('carves', s.carves, (r) => r.id);
  push('failures', s.failures, (r) => `${r.agent || r.endpoint || 'unknown'}|${r.at}`);
  push('degraded', s.degraded, (r) => r.sessionId);
  return keys;
}

// GET /api/guarantees — the coverage map that `npm run guarantees` builds.
//
// Behind checkOpsAccess, the same gate as /api/ops, because it sits on the same
// page. It is a BUILD-TIME artifact, not live state: it reports whatever the last
// local run produced, and its builtAt is what the page uses to say so. A missing
// file is reported as 404 with a message naming the command, NOT as an empty map —
// an empty map would render as "no concerns", which reads as nothing to worry about.
app.get('/api/guarantees', (req, res) => {
  if (!checkOpsAccess(req, res)) return;

  const file = path.join(__dirname, 'reports', 'guarantees.json');
  fs.readFile(file, 'utf8', (err, raw) => {
    if (err) {
      return res.status(404).json({
        error: 'No coverage map has been built yet. Run `npm run guarantees` from summit/v1.',
      });
    }
    try {
      // Parsed rather than piped so a truncated or half-written file fails loudly
      // here instead of rendering as a broken dashboard in the browser.
      res.json(JSON.parse(raw));
    } catch {
      res.status(500).json({ error: 'The coverage map on disk is not valid JSON. Rebuild it.' });
    }
  });
});

app.get('/api/admin/token-usage', async (req, res) => {
  if (!checkAdminPassword(req, res)) return;

  try {
    const rows = await tokenUsage.readAllUsage({
      includeTest: req.query.include_test === '1',
    });
    const prices = tokenUsage.loadPrices();
    if (!prices) {
      return res
        .status(500)
        .json({ error: 'model-prices.json could not be loaded — check server logs' });
    }

    const sessionId = req.query.session_id;
    if (sessionId) {
      const result = tokenUsage.aggregateForSession(rows, sessionId, prices);
      return res.json({
        sessionId,
        ...result,
        pricesUsedFrom: 'model-prices.json',
      });
    }

    const result = tokenUsage.aggregate(rows, prices);
    res.json({
      ...result,
      pricesUsedFrom: 'model-prices.json',
    });
  } catch (err) {
    console.error('Token usage read failed:', err.message);
    res.status(500).json({ error: 'Failed to read token usage' });
  }
});

// ============================================================
// Agent 4 (scoring) prompt testbed — admin-only
// ============================================================
//
// POST /api/admin/score-test
// Body: { sessionId, prompt }
// Loads a stored session transcript, runs the supplied prompt as the system
// prompt of a one-shot Anthropic call with the transcript as the user message,
// returns the raw text output. NO persistence — this is for Scott to iterate
// the Agent 4 scoring prompt against real transcripts without spinning up
// full 3-agent sessions.
//
// AUDIT: Non-streaming messages.create() instead of callModel() because
// (a) testbed doesn't need streaming UX, (b) avoids SSE consumption complexity,
// (c) the Node 24/Express 5 stream-helper hang documented at callModel doesn't
// affect non-streaming calls. max_tokens=4096 stays well within HTTP timeout.
//
// AUDIT: When the Agent 4 tool schema lands (Scott pending — Tier 1 gap #1
// per gameplan 2026-05-19), upgrade this to a tool_use call with forced
// tool_choice per scoring_tool_call_architecture_pseudocode.md decision C8.
app.post('/api/admin/score-test', async (req, res) => {
  if (!checkAdminPassword(req, res)) return;
  if (!hasApiKey()) {
    return res.status(503).json({ error: 'API not configured' });
  }

  const { sessionId, prompt } = req.body;

  if (!sessionId || typeof sessionId !== 'string') {
    return res.status(400).json({ error: 'sessionId required (non-empty string)' });
  }
  if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
    return res.status(400).json({ error: 'prompt required (non-empty string)' });
  }

  let session;
  try {
    session = await db.getSession(sessionId);
  } catch (err) {
    console.error('[score-test] getSession threw:', err.message);
    return res.status(500).json({ error: 'db_failed', detail: err.message });
  }
  if (!session || !session.meta) {
    return res.status(404).json({ error: 'session_not_found' });
  }
  if (!session.messages || session.messages.length === 0) {
    return res.status(400).json({ error: 'session_has_no_transcript' });
  }

  // Flatten transcript to a single string between markers. Agent 4 is given
  // the whole session as a document to score, not a chat to continue.
  const transcriptText = session.messages
    .map((m) => `${(m.role || '').toUpperCase()}: ${m.content || ''}`)
    .join('\n\n');

  try {
    const startedAt = Date.now();
    const response = await anthropicClient.messages.create({
      model: process.env.MODEL || 'claude-opus-4-6',
      max_tokens: 4096,
      system: [{ type: 'text', text: prompt }],
      messages: [
        {
          role: 'user',
          content:
            'Score the following session transcript per the instructions in your system prompt.\n\n' +
            '---TRANSCRIPT START---\n' +
            transcriptText +
            '\n---TRANSCRIPT END---',
        },
      ],
    });

    // AUDIT: this admin prompt-testbed call is real, billed Anthropic traffic
    // and recorded nothing before migration 066 — Scott iterating on the A4
    // prompt was invisible in the cost table. Its own 'score-test' endpoint
    // label keeps it separable from learner scoring rather than inflating it.
    try {
      tokenUsage.recordFromResponse(response, {
        endpoint: 'score-test',
        sessionId: isValidSessionId(sessionId) ? sessionId : null,
        latencyMs: Date.now() - startedAt,
        fallbackModel: process.env.MODEL || 'claude-opus-4-6',
      });
    } catch (err) {
      console.error('[score-test] token usage write failed:', err.message);
    }

    const text = response.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n');

    return res.json({
      sessionId,
      sessionLabel:
        (session.meta.testerName ? session.meta.testerName + ' — ' : '') +
        (session.meta.createdAt || '').slice(0, 10),
      messageCount: session.messages.length,
      phase: session.meta.phase,
      output: text,
      usage: response.usage,
      model: response.model,
    });
  } catch (err) {
    console.error('[score-test] Anthropic call failed:', err.message);
    return res.status(502).json({ error: 'anthropic_failed', detail: err.message });
  }
});

// ============================================================
// SESSION END — Summary + Scoring (Agent 4)
// ============================================================

// Loads a prompt from a JSON file (summary-prompt.json — legacy audit-prompt.json
// removed when /api/session/audit was replaced by /api/session/score, per
// scoring_tool_call_architecture_pseudocode.md decision A2).
function loadPromptFile(filename) {
  const filePath = path.join(__dirname, filename);
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw);
}

// ============================================================
// Agent 4 scoring — tool schema + Ajv validator (compiled once at startup)
// ============================================================
//
// AUDIT: Schema is the contract between Scott's Agent 4 prompt and the rest of
// Summit. Scott's prompt (prompts/agent4.md) says "produce a single JSON object";
// the forced tool_choice on this schema IS the production mechanism. Field
// shapes match Scott's prompt verbatim: score (0-100), starting_point (0-100),
// reasoning (text), gaps (text). additionalProperties:false locks the surface
// so Scott can't accidentally drift the schema via prompt iteration without an
// Ajv fail surfacing it.
// AUDIT: @type {any} widens the inferred 'type: string' to match Anthropic SDK's
// 'type: "object"' literal-string requirement. Matches the codebase pattern
// where gameplan.json is loaded via JSON.parse (also effectively any).
// Agent 4 reasoning effort. Configurable so the high-vs-lower tradeoff can be
// MEASURED (scoring averages 82s — the second-longest wait a learner sits
// through) instead of assumed. Default is 'high', which is what shipped, so
// leaving AGENT4_EFFORT unset changes nothing.
//
// AUDIT: whitelisted, and an unrecognized value FALLS BACK rather than being
// passed through. A typo'd env var reaching Anthropic is a 400, and a 400 here
// isn't cosmetic — it burns both scoring attempts and the learner's session
// ends with no score card at all. That's the exact "learner gets nothing"
// outcome the retry + salvage path below exists to prevent, so the config
// layer must not be able to cause it.
//
// AUDIT: 'xhigh' is deliberately NOT accepted. It only exists on Opus 4.7+;
// on claude-sonnet-4-6 (the AGENT4_MODEL default) it is rejected with a 400.
// Since the open question is whether effort can come DOWN without losing
// quality, excluding it costs nothing and removes a live footgun. If AGENT4_MODEL
// is ever moved to Opus 4.7+, revisit this list — don't just widen it blindly.
const AGENT4_EFFORT_ALLOWED = ['low', 'medium', 'high', 'max'];
function resolveAgent4Effort() {
  const raw = (process.env.AGENT4_EFFORT || '').trim().toLowerCase();
  if (!raw) return 'high';
  if (AGENT4_EFFORT_ALLOWED.includes(raw)) return raw;
  console.error(
    `[score] AGENT4_EFFORT='${process.env.AGENT4_EFFORT}' is not one of `
    + `${AGENT4_EFFORT_ALLOWED.join('|')} — falling back to 'high'. `
    + `(Scoring must never 400 on a config typo.)`,
  );
  return 'high';
}

/** @type {any} */
const SCORING_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  // #290 (Scott 2026-08-19) — `starting_point` is OPTIONAL, not required.
  //
  // The element-scorer emits a starting point ONLY when a real prior measurement
  // exists (a probe placement, or a stored prior-session score on this material).
  // Estimated baselines are dropped outright: no intake read, no opening hypothesis,
  // no "estimated — thin evidence". A4 omits the field rather than inventing a number
  // for the card to subtract from.
  //
  // WHY THIS HAS TO LAND BEFORE HIS PROMPT DOES: this is a FORCED tool call. While
  // `starting_point` is required, a prompt that correctly omits it fails validation
  // and NO SCORE IS WRITTEN AT ALL — the learner finishes a session and gets nothing,
  // for doing the right thing. That is the whole of Scott's deploy-gate condition (b).
  //
  // Moving it out of `required` also makes it salvageable: salvageScoreInput derives
  // its droppable set as (properties - required), so a malformed starting_point now
  // costs the baseline line instead of the entire score.
  required: ['score', 'reasoning', 'gaps'],
  properties: {
    score:          { type: 'integer', minimum: 0, maximum: 100 },
    starting_point: { type: 'integer', minimum: 0, maximum: 100 },
    // #276 item 4 / #300 ask 2 (Scott ruled (b), 2026-08-20) — the ELEMENT ENGINE's
    // output. One entry per principle scored: n = that principle's scoring_n (its
    // total derivable steps), k = how many the learner produced unaided AND correct
    // against each step's canonical.
    //
    // RAW INTEGER COUNTS, not 0-100. The top-level `score` stays the 0-100 average
    // across these fractions, so the two live on different scales on purpose — a k of
    // 3 is three elements, never three percent. No per-step verdicts: Scott ruled the
    // scorer reports the posture, not a transcript of it.
    //
    // OPTIONAL, and that is load-bearing rather than tidy. record_score is a FORCED
    // tool call, so a field the schema does not accept fails validation and NO SCORE
    // IS WRITTEN AT ALL — which is exactly the bug #290 fixed for starting_point. The
    // holistic A4 that is live today emits nothing here and must keep scoring; the
    // reworked element scorer emits it and must not be rejected for doing so. Both
    // have to hold across the cutover, in either order.
    principle_scores: {
      type: 'array',
      description: 'Per-principle element posture. One entry per principle scored: '
        + 'node_key, k (elements produced unaided and correct), n (the total number of '
        + 'derivable steps). Raw counts, NOT 0-100 — the top-level `score` is the 0-100 '
        + 'average across these. Omit entirely if you are not scoring against an element set.',
      items: {
        type: 'object',
        properties: {
          node_key: { type: 'string', description: 'The principle this posture belongs to.' },
          k: { type: 'integer', minimum: 0, description: 'Elements produced unaided and correct.' },
          n: { type: 'integer', minimum: 0, description: "The principle's scoring_n." },
        },
        required: ['node_key', 'k', 'n'],
      },
    },
    // #321 (Scott 2026-08-25) — the CLOSING TRANSFER PROBLEM's element posture,
    // j of m, and the 0.30 term of the computed score. Same raw-integer contract
    // as principle_scores above: j is elements the learner produced on the close,
    // m is how many it had. NOT 0-100.
    //
    // OPTIONAL, and here the optionality is not just schema hygiene — it is the
    // normal case. Scott: the transfer response is "frequently ABSENT (the
    // session ends before the close is posed) — this is normal, not an error."
    // An absent application_score renormalises the score to coverage alone; it is
    // NEVER read as 0/m, which would cut every timed-out learner's score to 70%
    // of itself for something they were never asked to do.
    //
    // And, as with every other optional field on this tool: record_score is a
    // FORCED tool call, so a field the schema does not accept fails validation
    // and NO SCORE IS WRITTEN AT ALL. This must land BEFORE Scott's new prompt
    // goes live or his scorer emits a field that takes the whole card down — the
    // #290 bug, exactly.
    application_score: {
      type: 'object',
      description: 'Element posture on the CLOSING TRANSFER PROBLEM. j = elements the '
        + 'learner produced unaided and correct; m = the total the close asked for. Raw '
        + 'counts, NOT 0-100. OMIT ENTIRELY if no transfer problem was posed or answered '
        + '— that is normal and is scored as coverage alone, not as a zero.',
      properties: {
        j: { type: 'integer', minimum: 0, description: 'Elements produced on the close.' },
        m: { type: 'integer', minimum: 0, description: 'Elements the close asked for.' },
      },
      required: ['j', 'm'],
    },
    reasoning:      { type: 'string',  pattern: '\\S' },
    gaps:           { type: 'string',  pattern: '\\S' },
    // application_read (2026-08-03) — OPTIONAL. The learner-facing read of how they
    // did on the CLOSING TRANSFER PROBLEM specifically: what landed, what was off,
    // and what to sharpen. Distinct from `reasoning` (holistic + prof-audience, and
    // collapsed behind a toggle on the card) and from `gaps` (forward-looking, next
    // session).
    //
    // WHY: Taylor's strongest reaction of the 2026-08-03 session was that the
    // teaching agent's inline correction after his transfer answer was the best
    // feedback in the whole session — it told him his discriminator logic was sound
    // but applied where the two patterns don't actually compete — and NONE of that
    // reached the score card. index.html has carried a deferred SEAM at that exact
    // slot since 2026-07-17, held up on there being no isolated field to render.
    // This is that field.
    //
    // Optional on purpose: a required field is one the model can silently omit into
    // an Ajv failure, and a scoring retry loop is an expensive place to discover
    // that. Absent → the card renders exactly as it does today (section omitted).
    application_read: { type: 'string' },
    // Optional — A4 produces this on project sessions to capture learner-
    // specific context worth remembering for future sessions in the project.
    // Standalone sessions omit it. 4000-char hard cap enforced here AND in
    // db.recordMemory (defense in depth). Day 4 of projects/memory feature.
    memory_summary: { type: 'string', maxLength: 4000 },
    // Optional — durable cross-project learner-style ops (bug #91 / #163).
    // A4 emits an op-list to mutate the learner's style-node table; the server
    // is given the learner's CURRENT active nodes in-context so update/delete
    // can target the right node_key. add/update UPSERT on (user_id,node_key);
    // delete flips is_active=false. DORMANT until Scott's A4 prompt (#178)
    // actually emits these — an omitted field is a no-op. node_key is
    // A4-assigned (mirrors fluency_nodes). AUDIT: nested additionalProperties
    // false blocks stray keys; style_text optional so delete ops validate.
    learner_style_ops: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['op', 'node_key'],
        properties: {
          op:         { type: 'string', enum: ['add', 'update', 'delete'] },
          node_key:   { type: 'string', pattern: '\\S' },
          style_text: { type: 'string', maxLength: 500 },
        },
      },
    },
    // Optional — #195 item 7. TERM / POLISH gaps (the learner holds the concept,
    // only the word or wording is missing) to ROUTE to the Fluency drill queue
    // instead of teaching depth. CONCEPT gaps stay in `gaps` (free text → next
    // session's principle selection). Each item raises the target node's due-ness
    // (sets fluency_nodes.sharpen_due). `node_key` targets a node directly; `term`
    // matches by label when the key isn't known; `class` ∈ {term, polish}. DORMANT
    // until Scott's A4 prompt emits it — an omitted/empty field is a no-op.
    fluency_gaps: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['term', 'class'],
        properties: {
          node_key: { type: 'string' },
          term:     { type: 'string', pattern: '\\S' },
          class:    { type: 'string', enum: ['term', 'polish'] },
        },
      },
    },
  },
};
const _scoringAjv = new Ajv({ allErrors: true, strict: false });
const validateScoreFn = _scoringAjv.compile(SCORING_TOOL_SCHEMA);

// clampScoreInput — trim OPTIONAL over-long string fields to their schema cap
// BEFORE validation, so a long tail on a side field can never discard the score.
//
// WHY (live outage 2026-08-04, session 275fbee9): A4 emitted a 4,756-char
// `memory_summary` against its `maxLength: 4000`. Ajv rejects the WHOLE tool
// input on any single violation, so `score`/`starting_point`/`reasoning`/`gaps`
// — all four present and valid — were thrown away with it. That happened on
// three separate scoring events in one session (six billed Sonnet calls), and
// the learner got no score at all. `memory_summary` is not even in `required`:
// an OPTIONAL field was destroying the required ones.
//
// Truncating (not dropping) is the deliberate choice: memory_summary is prose
// carried into the learner's future sessions, so the first 4,000 chars are worth
// far more than nothing. The cap is a storage bound, not a correctness bound —
// db.recordMemory throws above 4,000 too, so clamping here fixes that write as
// well. Only fields with a schema maxLength are touched; nothing else is
// rewritten, so a valid input passes through byte-identical.
//
// AUDIT: reads the caps off SCORING_TOOL_SCHEMA rather than hardcoding 4000 —
// if the schema's cap moves, this follows it. Non-string / absent values are
// left alone so an unexpected shape still reaches Ajv and fails loudly.
// AUDIT: mutates a SHALLOW COPY, never the caller's object, so the raw model
// output stays intact for logging.
// salvageScoreInput — LAST RESORT. After both attempts have failed validation,
// drop the OPTIONAL fields Ajv is complaining about and keep the score if what
// remains is valid. Returns the salvaged object, or null if it cannot be saved.
//
// WHY: clampScoreInput fixes the one failure mode we've actually seen (a length
// overrun). It does nothing for the general shape of that bug — ANY malformed
// optional field (a bad `fluency_gaps` enum, a malformed `learner_style_ops` op,
// a non-string `application_read`) still discards four perfectly good required
// fields. The lesson of the 2026-08-04 outage generalizes: an OPTIONAL field must
// never cost the learner their score.
//
// Deliberately ordered LAST — the retry (now error-informed) gets first crack at
// producing a complete, correct score; only when that has also failed do we
// degrade to a partial one. A partial score beats no score; the learner sees
// their number and their gaps, and the side data was optional by definition.
//
// AUDIT: REQUIRED fields are never dropped — if `score`/`reasoning`/`gaps` are the
// problem, this returns null and the caller still
// reports scoring_invalid_output. A missing required field is a real A4 failure
// and must stay loud.
// AUDIT: loops because dropping one field can reveal the next error under
// allErrors:false semantics; bounded by the number of optional properties, so it
// always terminates. Any error that is not a droppable top-level optional field
// ends the attempt.
function salvageScoreInput(input) {
  if (!input || typeof input !== 'object') return null;
  const required = new Set(SCORING_TOOL_SCHEMA.required || []);
  const optional = new Set(
    Object.keys(SCORING_TOOL_SCHEMA.properties || {}).filter((k) => !required.has(k)),
  );
  let working = { ...input };
  const dropped = [];
  for (let i = 0; i <= optional.size; i += 1) {
    if (validateScoreFn(working)) {
      if (!dropped.length) return working;
      console.warn(`[score] salvaged by dropping optional field(s): ${dropped.join(', ')}`);
      return working;
    }
    // Which top-level optional fields are implicated by this round of errors?
    const toDrop = (validateScoreFn.errors || [])
      .map((e) => {
        // '/memory_summary', '/fluency_gaps/0/class' → 'memory_summary', 'fluency_gaps'
        const seg = String(e.instancePath || '').split('/')[1];
        // additionalProperties reports an empty instancePath + the key in params.
        return seg || (e.params && e.params.additionalProperty) || null;
      })
      .filter((k) => k && optional.has(k));
    if (!toDrop.length) return null; // required-field failure (or unfixable) → stay loud
    for (const k of toDrop) { delete working[k]; dropped.push(k); }
  }
  return null;
}

function clampScoreInput(input) {
  if (!input || typeof input !== 'object') return input;
  const props = SCORING_TOOL_SCHEMA.properties || {};
  let out = input;
  for (const [key, spec] of Object.entries(props)) {
    const cap = spec && spec.maxLength;
    if (typeof cap !== 'number') continue;
    const val = input[key];
    if (typeof val !== 'string' || val.length <= cap) continue;
    if (out === input) out = { ...input };
    out[key] = val.slice(0, cap);
    console.warn(`[score] clamped ${key} from ${val.length} to ${cap} chars (schema maxLength)`);
  }
  return out;
}
// Probe v2 Scorer (emit_reports) validator — the firewall contract (two string
// fields) compiled from lib/probe-v2.js's tool schema.
const validateEmitReportsFn = _scoringAjv.compile(probeV2.EMIT_REPORTS_TOOL.input_schema);
// Probe v2 Decomposer (decompose_material) validator — the Agent 2 → Prober/Scorer
// contract (principle hierarchy + seeds + answer key + depth target).
const validateDecomposePayloadFn = _scoringAjv.compile(probeV2.DECOMPOSE_TOOL.input_schema);

// ---------------------------------------------
// Probe + taste-first tool schemas (probe_taste_first_design.md)
// ---------------------------------------------
// Probe Mode report tool — called by A3 in `probe_upward_build` phase at
// the end of Upward Build (Probe stops before Push Back per Probe Mode
// summary). The `gaps` field reuses A4's text shape so the existing
// score-card UI renders the report without modification; the score block
// is conditionally hidden for cohort users per Concern A lock 2026-06-01.
// NO numeric fields — Probe is pure gap list per Taylor lock 2026-06-01.
// Triggers `probe_upward_build → probe_report` transition in the chat
// handler (persisted via db.setProbeReport from migration 019 batch 1).
const PROBE_REPORT_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['gaps'],
  properties: {
    gaps: { type: 'string', pattern: '\\S' },
  },
};
const validateProbeReportFn = _scoringAjv.compile(PROBE_REPORT_TOOL_SCHEMA);

// mark_gap_closed tool — called by A3 in `taste_loop` phase when the
// learner has demonstrated understanding of the target gap (Concern 1
// LOCKED option c in probe_taste_first_design.md — A3 single-gap variant
// makes the judgment call via this dedicated tool, not via end_loop's
// overloaded close_type machinery). Triggers `taste_loop → taste_closed`
// transition, which auto-progresses to `awaiting_conversion` and renders
// the conversion offer screen.
const MARK_GAP_CLOSED_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['close_summary'],
  properties: {
    close_summary: { type: 'string', pattern: '\\S' },
  },
};
const validateMarkGapClosedFn = _scoringAjv.compile(MARK_GAP_CLOSED_TOOL_SCHEMA);

// Rubric version string. Bumped manually when Scott's prompt encodes a
// materially different rubric (curve shift, new dimensions, etc.). Stored
// on each score row so re-score history is interpretable across revisions.
//
// #321: this is now the LEGACY value only — the version a row gets when the
// score could NOT be computed from parts. Computed rows carry
// RUBRIC_VERSION_COMPUTED instead, decided per row in scoreSession. Re-exported
// from lib/computed-score.js rather than re-typed here, because two string
// literals meaning one constant is precisely how a version stamp drifts.
const RUBRIC_VERSION = RUBRIC_VERSION_LEGACY;

// ============================================================
// scoreSession — shared A4 scoring helper
// ============================================================
//
// Pure compute + DB write. Called from two surfaces:
//   1. /api/session/score (Finished button) — applicationProblem/Response null
//   2. /api/chat end_loop auto-call — applicationProblem/Response populated when
//      A3 closed via transfer_problem; null when close_type=incomplete_session
//
// Caller MUST handle: HTTP auth (L1/L2/L3 owner check), session load,
// agent4Prompt loading (admin draft override). This function takes the
// already-validated session + already-loaded prompt as inputs.
//
// AUDIT — SECURITY BOUNDARY: scoreSession does NOT verify req.user_id matches
// session.meta.userId. The Finished button (/api/session/score) and the
// /api/chat end_loop auto-call both gate auth at their own entry. Any NEW
// caller MUST do the same — calling scoreSession without owner-check would
// allow scoring a foreign session. If this surface keeps growing, hoist the
// owner check inside.
//
// applicationProblem / applicationResponse: optional. Both null → A4 sees the
// existing "not administered" message (preserves Finished button behavior).
// Either present → A4 sees a tagged application block (auto-call path).
//
// priorMemories: future-seam for cross-session memory. Currently unused;
// threaded through so the call signature is stable when memory ships.
//
// Returns: { success: bool, scoreInput, scoreRowId, persisted, lastResponse, error, errorDetail }
// Why Summit (spec A22/F11): the Indictment Close is conviction evidence, not
// content mastery, so it must be EXCLUDED from the A4 understanding score. The
// session sequence is transfer problem → learner's unaided answer → Indictment
// (2-4 terminal turns) → end_loop, so the indictment is the tail: cut from the
// first assistant turn carrying the indictment tag to the end. The unaided
// answer (what A4 scores) comes BEFORE the indictment, so it is preserved.
// FAIL-OPEN (F11): no tag found → return messages unchanged (score the full
// transcript) rather than erroring. The regex is deliberately loose (case-
// insensitive, em-dash OR hyphen, flexible whitespace) so minor LLM tag-
// formatting drift still matches. agent3_why_summit tag: [Agent 3 — Why Summit — Indictment].
const INDICTMENT_TAG_RE = /\[\s*agent\s*3\s*[—–-]\s*why\s*summit\s*[—–-]\s*indictment/i;
function excludeIndictmentExchange(messages) {
  if (!Array.isArray(messages)) return messages;
  const i = messages.findIndex(
    (m) => m && m.role === 'assistant' && INDICTMENT_TAG_RE.test(m.content || ''),
  );
  return i === -1 ? messages : messages.slice(0, i);
}

async function scoreSession({
  session,
  agent4Prompt,
  applicationProblem = null,
  applicationResponse = null,
  // eslint-disable-next-line no-unused-vars
  priorMemories = null,
  // Optional pre-resolved admin dev-draft for A5 (cookie-gated at the call site,
  // where req is alive). Null → the background job falls back to the published
  // prompts/agent5.md. Same resolved-and-passed pattern as agent4Prompt.
  a5DraftPrompt = null,
}) {
  const sessionId = session.meta.sessionId || session.id;

  // Build the application block. Two shapes:
  //   - Default (Finished button): "not administered" placeholder, preserves
  //     pre-refactor A4 behavior. Removing this would shift the scoring model
  //     since A4 calibrates to this format.
  //   - Auto-call: tagged application_problem + learner's unaided response.
  //     When close_type=incomplete_session, applicationProblem stays null
  //     and the default placeholder is used.
  let applicationBlock;
  if (applicationProblem) {
    applicationBlock =
      '---APPLICATION PROBLEM POSED BY AGENT 3---\n' +
      applicationProblem +
      '\n---APPLICATION PROBLEM POSED BY AGENT 3 END---\n\n' +
      "---LEARNER'S UNAIDED RESPONSE---\n" +
      (applicationResponse || '(learner did not respond — session ended before application response was captured)') +
      "\n---LEARNER'S UNAIDED RESPONSE END---";
  } else {
    applicationBlock =
      '---APPLICATION PROBLEM RESPONSE---\n' +
      '(not administered in this session — application-problem mechanic not yet implemented)\n' +
      '---APPLICATION PROBLEM RESPONSE END---';
  }

  // Why Summit: drop the Indictment Close from the scored transcript (A22).
  // Standard sessions (no taste_variant) are unaffected.
  const scoredMessages = session.meta?.tasteVariant === 'why_summit'
    ? excludeIndictmentExchange(session.messages)
    : session.messages;
  const transcriptText = scoredMessages
    .map((m) => `${(m.role || '').toUpperCase()}: ${m.content || ''}`)
    .join('\n\n');

  // AUDIT: Defensive log. Opus 4.7 has 1M context — we're 2 orders of magnitude
  // under at typical session sizes. If this fires, Agent 3 cut-off broke.
  const approxInputTokens = Math.ceil(transcriptText.length / 4);
  if (approxInputTokens > 50000) {
    console.warn('[score] unusually long transcript', {
      session_id: sessionId,
      approxInputTokens,
    });
  }

  // Current durable style nodes, injected so A4 can emit update/delete ops that
  // target the right node_key (and avoid duplicate adds). Empty until #178
  // lands — A4's prompt reads this block only once Scott wires the ops field.
  // FIREWALL: user-global, ownership-filtered in db.listActiveStyleNodes.
  let styleNodesBlock = '';
  if (session.meta?.userId && db.isEnabled()) {
    try {
      const styleNodes = await db.listActiveStyleNodes({ userId: session.meta.userId });
      if (styleNodes && styleNodes.length > 0) {
        const rows = styleNodes.map((n) => `${n.nodeKey}: ${n.styleText}`).join('\n');
        styleNodesBlock =
          '\n\n---LEARNER STYLE NODES (this learner\'s current durable style; use node_key to update/delete)---\n' +
          rows +
          '\n---LEARNER STYLE NODES END---';
      }
    } catch (err) {
      console.error(`[score] style-node inject failed session=${sessionId}:`, err.message);
    }
  }

  // Stored prior score (#195 item 3): the learner's most recent score for THIS
  // project, injected as a tagged input so A4 anchors starting_point to real
  // history instead of fabricating one (agent4.md L15/L102 — "the stored prior
  // score"). Project sessions only; a standalone session (no projectId) has no
  // series, and a first project session has no prior — in both cases the block
  // is empty and A4 falls back to its "estimated — thin evidence" path. Mirrors
  // the styleNodesBlock inject above: fail-soft, a read error never blocks the
  // score. Read BEFORE createScore writes this session's row, and excludes the
  // current session, so it is genuinely the prior session's score.
  // baselineSource records WHERE the starting point came from, decided by the server
  // from what it actually injected — never model-authored. The learner-facing card
  // uses it to decide whether a delta is honest to draw (2026-08-03): 'prior_session'
  // and 'probe' are measurements; 'estimated' means A4 inferred a baseline from intake
  // prose, and "62 ↑52 starting from 10" was arithmetic on a guess presented as fact.
  let baselineSource = 'estimated';
  let priorScoreBlock = '';
  if (session.meta?.projectId && db.isEnabled()) {
    try {
      const prior = await db.getMostRecentScore({
        projectId: session.meta.projectId,
        excludeSessionId: sessionId,
      });
      if (typeof prior === 'number') {
        baselineSource = 'prior_session';
        // Neutral datum, NOT an instruction on how to weight it: Scott scoped
        // #195 item 3 to "just the missing input — separate from the anchor-
        // behavior workstream", and agent4.md (L80 "evidence-derived, never
        // back-fit"; L102 the prior is ONE of several bases) owns how the score
        // is anchored. Label states WHAT the number is; the prompt decides use.
        priorScoreBlock =
          '\n\n---STORED PRIOR SCORE (this learner\'s most recent recorded score for this topic)---\n' +
          prior +
          '\n---STORED PRIOR SCORE END---';
      } else {
        // No scored session yet — but a PROBE may have measured this learner before
        // the arc began, which is the entire point of running one. That number lives
        // on the probe session (sessions.probe_lecture_score), not in `scores`, so the
        // read above cannot see it and A4 was told "no prior score" while a real
        // measurement sat one table over (live: project d18c272c — probe 14, A4
        // estimated 10). Labelled DISTINCTLY from a stored session score: it is a
        // different instrument, taken before any teaching, and agent4.md owns how to
        // weight it — this block states what the number IS, never how to use it.
        const probePrior = await db.getMostRecentProbeScore(session.meta.projectId);
        if (typeof probePrior === 'number') {
          baselineSource = 'probe';
          priorScoreBlock =
            '\n\n---DIAGNOSTIC PROBE SCORE (this learner\'s probe result for this topic, taken BEFORE any teaching session)---\n'
            + probePrior
            + '\n---DIAGNOSTIC PROBE SCORE END---';
        }
      }
    } catch (err) {
      console.error(`[score] prior-score inject failed session=${sessionId}:`, err.message);
    }
  }

  const userMessage =
    '---SESSION TRANSCRIPT START---\n' +
    transcriptText +
    '\n---SESSION TRANSCRIPT END---\n\n' +
    applicationBlock +
    priorScoreBlock +
    styleNodesBlock +
    '\n\n' +
    'Score this session per your system prompt. Use the record_score tool.';

  const scoringTool = {
    name: 'record_score',
    description:
      'Record the score for this session per the rubric in your system prompt.',
    input_schema: SCORING_TOOL_SCHEMA,
  };

  // Anthropic call with forced tool_use + Ajv retry (up to 2 attempts).
  // Mirrors the synthesizeAndStore retry pattern in lib/three-agent.js.
  let scoreInput = null;
  let lastErrors = null;
  let lastResponse = null;
  // Last CLAMPED-but-still-invalid tool input, kept for the salvage pass below.
  let lastCandidate = null;
  // Set when attempt 2's Anthropic call itself threw. The loop BREAKS instead of
  // returning so the salvage pass below still runs (intent-check #2, 2026-08-04):
  // a network/500 on the retry used to discard a perfectly salvageable attempt-1
  // candidate — the exact "learner gets nothing" outcome this fix exists to stop.
  let anthropicFailure = null;
  // Provenance of a DEGRADED score, persisted with the row so a partial card is
  // never mistaken for a complete one (intent-check #1, 2026-08-04).
  const degraded = { clamped: [], dropped: [] };
  // AUDIT: latency of the attempt that produced lastResponse — NOT the sum
  // across retries. The recorded row describes one billed call, so its duration
  // must describe that same call. Retry overhead is visible instead as two rows
  // for one scoring event.
  let lastLatencyMs = null;
  // Conversation for the retry. Attempt 1 sends just the scoring request; if it
  // fails validation, attempt 2 is sent the rejected tool call plus the literal
  // Ajv errors so it can CORRECT the specific field.
  //
  // WHY (same 2026-08-04 outage): the retry used to re-send a byte-identical
  // request, so attempt 2 reproduced attempt 1's mistake every time — the logs
  // show the same `memory_summary` maxLength error on 1/2 and 2/2, three events
  // running. That is a guaranteed doubling of cost and latency buying nothing.
  // A retry that isn't told what was wrong is not a retry.
  /** @type {any[]} */
  const scoringMessages = [{ role: 'user', content: userMessage }];
  // Resolved ONCE, outside the retry loop, so the value sent to Anthropic and
  // the value recorded on the usage row cannot disagree — and so both attempts
  // of one scoring event are attributed to the same level. Calling the resolver
  // per-attempt would let an env change land mid-event and split it across two
  // levels, which is precisely the confounded data this column exists to avoid.
  const scoringEffort = resolveAgent4Effort();
  for (let attempt = 1; attempt <= 2; attempt++) {
    let response;
    const attemptStartedAt = Date.now();
    try {
      response = await anthropicClient.messages.create({
        model: process.env.AGENT4_MODEL || 'claude-sonnet-4-6',
        max_tokens: 4096,
        output_config: { effort: scoringEffort },
        system: [{ type: 'text', text: agent4Prompt }],
        tools: [scoringTool],
        tool_choice: { type: 'tool', name: 'record_score' },
        messages: scoringMessages,
      });
    } catch (err) {
      console.error(`[score] Anthropic call failed attempt ${attempt}/2:`, err.message);
      if (attempt === 2) {
        // BREAK, don't return — the salvage pass below may still rescue attempt 1.
        anthropicFailure = err.message;
        break;
      }
      continue;
    }
    lastResponse = response;
    lastLatencyMs = Date.now() - attemptStartedAt;

    // AUDIT: record EVERY attempt, not just the surviving one. Each iteration is
    // a separate billed Anthropic call, so an Ajv-rejected attempt 1 costs real
    // money; recording only lastResponse under-counted exactly on the failure
    // path — the path you'd be investigating — and recorded NOTHING at all when
    // both attempts failed and the function returned early. One row per billed
    // call also matches how the decomposer and probe-scorer retries behave,
    // since those go through callModelWithTool and are recorded per call.
    try {
      tokenUsage.recordFromResponse(response, {
        endpoint: 'score',
        sessionId,
        latencyMs: lastLatencyMs,
        // Migration 068: the level this call actually ran at, so the
        // high-vs-lower comparison is separable in the data later instead of
        // needing a guessed created_at cutoff.
        effort: scoringEffort,
        fallbackModel: process.env.AGENT4_MODEL || 'claude-sonnet-4-6',
      });
    } catch (err) {
      console.error('[score] token usage write failed:', err.message);
    }

    // AUDIT: @type {any} cast — TS .find() narrowing through a predicate
    // doesn't propagate to the result type. Matches three-agent.js pattern.
    const toolUseBlock = /** @type {any} */ (response.content.find(
      (b) => b.type === 'tool_use' && b.name === 'record_score',
    ));
    if (!toolUseBlock) {
      lastErrors = 'no_tool_use_block';
      console.warn(`[score] no tool_use attempt ${attempt}/2`, { session_id: sessionId });
      // Tell attempt 2 what went wrong here too (intent-check #3, 2026-08-04) —
      // this branch used to `continue` without touching scoringMessages, leaving
      // the byte-identical blind re-send the fix was written to eliminate.
      // A plain text nudge, not a tool_result: there is no tool_use_id to answer.
      // AUDIT: guarded on non-empty content — the API rejects an assistant turn
      // with an empty content array, which would turn a recoverable miss into a
      // hard 400. tool_choice stays forced, so a DIFFERENT tool cannot appear.
      if (attempt === 1 && Array.isArray(response.content) && response.content.length > 0) {
        scoringMessages.push(
          { role: 'assistant', content: response.content },
          {
            role: 'user',
            content: 'You did not call the record_score tool. Call record_score now with the '
              + 'complete score for this session — it is the only valid way to respond.',
          },
        );
      }
      continue;
    }
    // Clamp BEFORE validating: an over-long optional field is a trim, not a
    // reason to discard a complete score card. See clampScoreInput.
    const candidate = clampScoreInput(toolUseBlock.input);
    if (validateScoreFn(candidate)) {
      // Record WHICH fields were trimmed, so the persisted row carries the fact.
      // Identity-compare is exact: clampScoreInput returns the SAME object when
      // nothing needed clamping (see C3), and a fresh copy when it did.
      if (candidate !== toolUseBlock.input) {
        degraded.clamped = Object.keys(candidate).filter(
          (k) => candidate[k] !== toolUseBlock.input[k],
        );
      }
      scoreInput = candidate;
      break;
    }
    lastCandidate = candidate;
    lastErrors = validateScoreFn.errors;
    console.warn(`[score] Ajv fail attempt ${attempt}/2`, {
      session_id: sessionId,
      errors: lastErrors,
    });
    // Feed the rejection back so attempt 2 can fix the named field instead of
    // repeating the same output. Mirrors the tool_use/tool_result shape the API
    // expects: the assistant's rejected call, then a tool_result carrying the
    // validation errors. Only built when a retry actually follows.
    // AUDIT: `is_error: true` marks this a failed tool call, which is what keeps
    // the model correcting rather than treating the errors as new content to
    // summarize. Errors are JSON-stringified with a length guard so a pathological
    // allErrors list can't crowd out the transcript.
    if (attempt === 1) {
      scoringMessages.push(
        { role: 'assistant', content: response.content },
        {
          role: 'user',
          content: [{
            type: 'tool_result',
            tool_use_id: toolUseBlock.id,
            is_error: true,
            content:
              'record_score was REJECTED by schema validation. Fix ONLY what these errors name, '
              + 'keep everything else identical, and call record_score again:\n'
              + JSON.stringify(lastErrors).slice(0, 2000),
          }],
        },
      );
    }
  }

  // LAST RESORT. Both attempts failed validation — rather than hand the learner
  // nothing, drop the OPTIONAL fields Ajv objected to and keep the score if the
  // required four survive. Returns null (and we still fail) when a REQUIRED field
  // is what's broken. See salvageScoreInput.
  if (!scoreInput && lastCandidate) {
    const salvaged = salvageScoreInput(lastCandidate);
    if (salvaged) {
      degraded.dropped = Object.keys(lastCandidate).filter((k) => !(k in salvaged));
      // Clamping that happened on the salvaged candidate still counts as degraded.
      degraded.clamped = degraded.clamped.length ? degraded.clamped : [];
      console.warn(
        `[score] SALVAGED partial score after 2 failed attempts session=${sessionId} `
        + `dropped=${degraded.dropped.join(',') || 'none'}`,
      );
      scoreInput = salvaged;
    }
  }

  if (!scoreInput) {
    // An attempt-2 API error only surfaces as anthropic_failed once salvage has
    // had its chance (intent-check #2) — a rescued score outranks the error.
    if (anthropicFailure) {
      return { success: false, error: 'anthropic_failed', errorDetail: anthropicFailure };
    }
    return {
      success: false,
      error: 'scoring_invalid_output',
      errorDetail: lastErrors,
      lastResponse,
    };
  }

  // Stamp the degradation onto the score BEFORE it persists (intent-check #1).
  // WHY: without this a clamped/salvaged card is byte-identical to a clean one, so
  // (a) the learner's partial report reads as a deliberate omission, and (b) the
  // upstream A4 prompt defect that forced the degradation is invisible in prod —
  // exactly how the 2026-08-04 outage stayed hidden until someone read token_usage.
  // Queryable as `score->'_degraded'`; the card ignores unknown keys, so nothing
  // renders differently until someone chooses to surface it.
  // AUDIT: applied AFTER Ajv (SCORING_TOOL_SCHEMA is additionalProperties:false, so
  // this key would fail validation) and only when something actually degraded, so a
  // clean score row stays byte-for-byte what it is today.
  if (degraded.clamped.length || degraded.dropped.length) {
    scoreInput = { ...scoreInput, _degraded: degraded };
    console.warn(
      `[score] DEGRADED score persisted session=${sessionId} `
      + `clamped=${degraded.clamped.join(',') || 'none'} dropped=${degraded.dropped.join(',') || 'none'}`,
    );
  }

  // ============================================================
  // #321 — the backend computes the score from the parts A4 emitted
  // ============================================================
  // A4 emits per-principle element counts AND separately types a 0-100 number,
  // and the typed number drifts. Session 67eab3f1 emitted counts summing to 8/18
  // — 44% coverage — and typed 62; two other Isaiah sessions at 67% and 71%
  // coverage ALSO typed 62. The counting engine already holds the real
  // measurement, so the machine sets the number.
  //
  // This is the ONLY place the score's value is decided. Everything downstream —
  // the card, the professor's view, the history — reads scoreInput.score.
  //
  // RUNS AFTER the degradation stamp on purpose: salvage may have DROPPED
  // principle_scores, and computing from parts that are no longer there would be
  // computing from a lie. With them gone, computeSessionScore returns null and
  // the legacy path stands, already marked by `_degraded` (Taylor ruled).
  //
  // AFTER Ajv too, and necessarily: SCORING_TOOL_SCHEMA is
  // additionalProperties:false, so `_score_model_typed` cannot exist while the
  // object is being validated. Same constraint, same workaround, as `_degraded`.
  // BEHIND COMPUTED_SCORE_ENABLED, DEFAULT OFF — deploy is not cutover.
  //
  // The schema half above is unconditional and has to be: record_score is a
  // FORCED tool call, so Scott's new scorer emitting `application_score` into a
  // schema that rejects it writes NO SCORE AT ALL. That half must be live BEFORE
  // his prompt publishes. But flipping the NUMBER is a different act — it changes
  // what every learner and every professor sees, silently, on rows that look
  // identical either way, and the currently-live A4 already emits
  // principle_scores. So the computation waits for the joint cutover with his
  // prompt, and for Scott's acceptance test: hand-recompute the formula from the
  // emitted parts on the next Isaiah session and confirm the stored score matches.
  //
  // Turning this on and turning his prompt on are the same decision.
  let rubricVersionForRow = RUBRIC_VERSION;
  const computed = isFlagOn('COMPUTED_SCORE_ENABLED') ? computeSessionScore(scoreInput) : null;
  if (computed) {
    const typed = scoreInput.score;
    scoreInput = {
      ...scoreInput,
      score: computed.score,
      // A4's typed number, KEPT AND UNUSED. Nothing renders it and nothing
      // computes from it — it exists so a query weeks from now can answer "how
      // far off was the model each time?" Discarding it would mean never
      // learning that the prompt is drifting; we would simply stop looking.
      // Scott's "short shadow period"; it ends when Taylor says so, not on a timer.
      _score_model_typed: typed,
    };
    rubricVersionForRow = computed.rubricVersion;
    if (computed.malformed) {
      // Computed over a PARTIAL array: some principle entries were unreadable and
      // contributed to neither k nor n, which biases the score upward. Logged so
      // an inflated number is attributable rather than mysterious.
      console.warn(
        `[score] PARTIAL parts session=${sessionId} unreadable=${computed.malformed} `
        + `of=${scoreInput.principle_scores.length}`,
      );
    }
    if (typed !== computed.score) {
      console.warn(
        `[score] COMPUTED session=${sessionId} typed=${typed} computed=${computed.score} `
        + `coverage=${computed.sumK}/${computed.sumN}`
        + (computed.transferUsed ? ` transfer=${computed.j}/${computed.m}` : ' transfer=absent'),
      );
    }
  } else if (isFlagOn('COMPUTED_SCORE_ENABLED')) {
    // THE CUTOVER DID NOT TAKE, AND WITHOUT THIS LINE THAT IS INVISIBLE
    // (intent-check, 2026-08-25). Flag ON but nothing computable: the row
    // persists with the legacy version and A4's typed number, byte-identical to
    // a flag-off row. So a cutover that silently never fires — A4 emitting the
    // counts under a different key, every session quietly falling back — looks
    // exactly like a cutover that was never switched on, and the drift query
    // `_score_model_typed` exists to serve would return nothing to explain it.
    console.warn(
      `[score] COMPUTE SKIPPED session=${sessionId} flag=on but no usable parts `
      + `(principle_scores=${Array.isArray(scoreInput.principle_scores)
        ? `len=${scoreInput.principle_scores.length}` : typeof scoreInput.principle_scores})`,
    );
  }

  // Score ALWAYS persists. User must be able to see their own score history
  // regardless of consent state. Consent governs DOWNSTREAM read access (research
  // export, prof analytics) which must filter `WHERE consent = true` at the query
  // site. Origin: Taylor 2026-05-23 — consent-gating-persistence was breaking
  // own-data access. Aligned with /api/chat recordChatExchange change.
  let persisted = false;
  let scoreRowId = null;
  try {
    const newRow = await db.createScore({
      sessionId,
      scoreData: scoreInput,
      // PER ROW, not the global constant (Taylor ruled 2026-08-25). A global bump
      // would stamp v2-computed on rows that fell back to the legacy path and
      // were never computed — destroying the exact distinction the bump exists to
      // draw. A legacy row keeps the legacy version.
      rubricVersion: rubricVersionForRow,
      consent: !!session.meta.consent,
    });
    persisted = true;
    scoreRowId = newRow.id;
  } catch (err) {
    // Return the score to the user even if persistence failed.
    // The score IS the learner's; infra problems shouldn't deny them the result.
    console.error('[score] persistence failed (returning score anyway):', err.message);
  }

  // ============================================================
  // Day 4 — Memory writes (projects/memory feature, 2026-05-27)
  // ============================================================
  //
  // Two memory writes can fire here, both non-fatal:
  //   1. Project-scoped memory  — A4's memory_summary tool output, only
  //      when session.meta.projectId is set
  //   2. Learner-global memory  — extracted from session.meta.gameplan's
  //      background_landscape + analogical_domain, only on the user's
  //      FIRST-EVER closed session (any kind — standalone or project)
  //
  // Both gated on `persisted` — no memory writes if score didn't land.
  // Both wrapped in try/catch — score is the canonical learner artifact;
  // memory failures must never bubble up to break the user response.

  // ---- (1, 1b, 1c) The three continuity writes ----
  // Project memory, durable learner-style ops, and fluency-gap routing. Extracted
  // to lib/outbound-writes.js 2026-08-20 (#305) with no behavior change: same
  // guards, same order, same per-write try/catch, same fail-soft posture (the
  // score is the canonical artifact; a memory failure must never break the
  // response the learner is waiting on).
  //
  // WHY EXTRACTED: on the project track these three move off A4 and onto A5,
  // which becomes the project's sole outbound writer. Both authors now call ONE
  // implementation, so a future change to a consent rule or a cap cannot land in
  // only one of them. Copying the blocks into the A5 path instead would leave the
  // learner whose session took the other branch silently on the old behavior.
  await outboundWrites.applyOutboundWrites({
    fields: scoreInput,
    meta: session.meta,
    sessionId,
    persisted,
    db,
    label: 'score',
  });

  // ---- (2) Global background memory (first-ever session close) ----
  // Read existing globals; if zero, extract background + analogical
  // domain from the session's gameplan and persist as a global memory
  // (project_id = NULL). All future A1 calls — standalone OR project —
  // will read this and skip Op 1 + Op 2 re-elicitation.
  if (
    persisted
    && session.meta.userId
    && session.meta.gameplan
    && db.isEnabled()
  ) {
    try {
      const existingGlobals = await db.listProjectMemories({
        userId: session.meta.userId,
        projectId: null,
        scope: 'global',
        limit: 1,
      });
      if (existingGlobals && existingGlobals.length === 0) {
        // First-ever close for this user. Build the global memory payload
        // from the gameplan's background_landscape + analogical_domain.
        // AUDIT: only writes when the gameplan actually has landscape data.
        // If A2 couldn't surface landscape (empty items, failed verification,
        // etc.) we skip — A1 will re-attempt full intake next session, which
        // is the correct fallback rather than persisting empty context.
        const gameplan = session.meta.gameplan;
        const landscape = gameplan.background_landscape;
        const analogicalDomain = gameplan.analogical_domain;
        const hasUsefulLandscape = !!(
          landscape
          && ((Array.isArray(landscape.items) && landscape.items.length > 0)
              || landscape.verified_item)
        );
        if (hasUsefulLandscape) {
          const payload = JSON.stringify(
            {
              background_landscape: landscape,
              analogical_domain: analogicalDomain,
            },
            null,
            2,
          );
          // Defense in depth: hard cap on payload size. A normal landscape
          // is ~500-1500 chars stringified, well under 4000. If we hit the
          // cap, log and skip rather than truncate (truncating JSON would
          // break A1's parsing).
          if (payload.length <= 4000) {
            await db.recordMemory({
              userId: session.meta.userId,
              projectId: null,             // null = learner-global
              sessionId,
              memoryText: payload,
              consent: !!session.meta.consent,
            });
            console.log(
              `[score] global background memory written user=${session.meta.userId} session=${sessionId} bytes=${payload.length}`,
            );
          } else {
            console.warn(
              `[score] global memory payload exceeded cap user=${session.meta.userId} session=${sessionId} bytes=${payload.length} — skipping`,
            );
          }
        }
      }
    } catch (err) {
      console.error(
        `[score] global memory check/write failed session=${sessionId}:`,
        err.message,
      );
    }
  }

  // ---- (3) Fluency encoding record (A5, Spec A / migration 036) ----
  // Fire-and-forget server-side job (Plan A §3): the learner already has their
  // score; A5 is a second model call we don't make them wait on. The client
  // polls /api/session/:id/encoding-status for the loading bar. Captured after
  // EVERY clean close — project AND standalone. Gated on `persisted` as a
  // DB-health proxy; if skipped, the status endpoint's Option-B retry picks it
  // up via NULL status on next visit.
  // FEATURE FLAG (FLUENCY_ENCODING_ENABLED): off in prod until Scott's real
  // prompts/agent5.md + A2 type-tagging land — otherwise every real close would
  // run A5 with the engineering stub prompt. Flip to '1' to go live.
  if (isFlagOn('FLUENCY_ENCODING_ENABLED') && persisted && session.meta.userId && db.isEnabled()) {
    // AUDIT: NOT awaited (Plan A D3). runEncodingRecord never throws — it catches
    // internally and ends in a status write. The atomic claim inside it
    // (db.claimEncodingJob) flips status to 'pending' and dedups against the
    // status-endpoint retry, so we don't pre-set 'pending' here. The .catch is a
    // backstop against an unexpected synchronous throw before the promise forms.
    // Cookie-gated A5 draft: a5DraftPrompt is resolved by the caller (where req is
    // alive) and passed in — same pattern as agent4Prompt. So the fire-and-forget
    // job uses Scott's draft only when HIS browser closed the session in DEV mode;
    // learners' closes (and callers that pass null) get the published prompt.
    encodingRecord.runEncodingRecord(sessionId, {
      db, callModelWithTool, a5Prompt: a5DraftPrompt,
    }).catch((e) =>
      console.error(`[score] runEncodingRecord crashed session=${sessionId}:`, e.message));
  }

  // AUDIT: token usage for scoring is recorded per-attempt INSIDE the retry loop
  // above, not here. The block that used to live at this point recorded only the
  // final response, which silently dropped the cost of any retried attempt and
  // recorded nothing at all when every attempt failed.

  return {
    success: true,
    scoreInput,
    scoreRowId,
    persisted,
    lastResponse,
    // Server-decided provenance of the starting point (see baselineSource above).
    // Travels to the client on the score event so the card can refuse to draw a
    // delta off an estimated baseline.
    baselineSource,
    // #321 — the version stamped on THIS row: computed, or legacy when the parts
    // were absent. Returned rather than read off the global constant, because
    // the three response sites would otherwise each have to re-derive which path
    // ran — and would each be free to get it wrong.
    rubricVersion: rubricVersionForRow,
  };
}

// Session summary — visible to the learner
app.post('/api/session/summary', async (req, res) => {
  if (!hasApiKey()) {
    return res.status(503).json({ error: 'API not configured' });
  }

  const { messages, sessionId } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  try {
    const { summaryPrompt } = loadPromptFile('summary-prompt.json');
    const systemPrompt = loadSystemPrompt();

    // AUDIT: We combine the main system prompt with the summary instruction.
    // The summary prompt tells the AI to reflect on the session, not teach.
    const combinedPrompt = systemPrompt + '\n\n' + summaryPrompt;

    // AUDIT: Sonnet 4.6+ does not support "assistant message prefill" — the messages
    // array must end with a user message. This endpoint is called after the user clicks
    // Finished, so the conversation naturally ends with an assistant response. We append
    // a synthetic user message to satisfy the API. The system prompt already tells the
    // model what to do, so the content of this trigger message is mostly symbolic.
    const augmentedMessages = [
      ...messages,
      { role: 'user', content: 'Please provide the session summary now.' }
    ];

    // Non-streaming call — summary is short, no need to stream
    const startedAt = Date.now();
    const response = await anthropicClient.messages.create({
      model: process.env.MODEL || 'claude-opus-4-6',
      max_tokens: 1024,
      system: [{ type: 'text', text: combinedPrompt, cache_control: { type: 'ephemeral' } }],
      messages: augmentedMessages,
    });
    const latencyMs = Date.now() - startedAt;

    const summaryText = response.content[0].text;
    res.json({ summary: summaryText });

    // AUDIT: Token-usage capture after res.json so it never blocks the response.
    // For non-streaming calls, response.usage is the canonical source.
    try {
      const u = response.usage || {};
      tokenUsage.recordTokenUsage({
        sessionId: isValidSessionId(sessionId) ? sessionId : null,
        endpoint: 'summary',
        model: response.model || process.env.MODEL || 'claude-opus-4-6',
        inputTokens: u.input_tokens || 0,
        outputTokens: u.output_tokens || 0,
        cacheCreationInputTokens: u.cache_creation_input_tokens || 0,
        cacheReadInputTokens: u.cache_read_input_tokens || 0,
        latencyMs,
      });
    } catch (err) {
      console.error('Token usage write failed (summary):', err.message);
    }
  } catch (err) {
    console.error('Summary error:', err.message);
    res.status(500).json({ error: 'Failed to generate summary' });
  }
});

// Continuation summary — structured context for auto-continue when session gets long
app.post('/api/session/continue-summary', async (req, res) => {
  if (!hasApiKey()) {
    return res.status(503).json({ error: 'API not configured' });
  }

  const { messages, sessionId } = req.body;
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  try {
    // AUDIT: The quality of this summary determines whether the "continuation" feels
    // seamless or like Summit forgot the learner. Untested against real long sessions
    // as of 2026-04-18. Failure modes to watch for during Phase 1:
    //   (a) lost analogical domain — new session forgets what analogy was working
    //   (b) lost ceiling — Summit re-probes things the learner already demonstrated
    //   (c) lost in-progress thread — the specific concept being worked on disappears
    //   (d) generic summary — facts preserved but pedagogical nuance gone
    // If any of these appear in Phase 1 sessions, tighten the prompt below. The
    // structured format (TOPIC/CEILING/etc.) is a scaffold — real tests will reveal
    // whether it catches the right things.
    const continuationPrompt = `You are summarizing a learning session that needs to continue in a new conversation window (the old one got too long). Your summary will be injected as context so the new session picks up seamlessly.

Return a structured summary with these exact sections:
- TOPIC: What the learner is working on (1 sentence)
- CEILING: Where the learner's genuine knowledge ends — what they understand vs where they start guessing (2-3 sentences)
- CURRENT THREAD: What specific concept or question was being worked on when the session ended (1-2 sentences)
- ANALOGICAL DOMAIN: What domain from the learner's experience has been used for analogies, and how well it's working (1 sentence, or "None established" if not applicable)
- MISCONCEPTIONS NOTED: Any inaccuracies the learner stated that haven't been corrected yet (bullet list, or "None")
- PROGRESS: What the learner has genuinely built understanding of so far (2-3 sentences)

Be specific. Use the learner's actual words and concepts where possible. This summary replaces the full conversation history — anything not captured here is lost.`;

    // AUDIT: Sonnet 4.6+ requires the messages array to end with a user message.
    // Conversation history passed in here ends with an assistant response, so we
    // append a synthetic user trigger. See /api/session/summary for full context.
    const augmentedMessages = [
      ...messages,
      { role: 'user', content: 'Please provide the continuation summary now.' }
    ];

    const startedAt = Date.now();
    const response = await anthropicClient.messages.create({
      model: process.env.MODEL || 'claude-opus-4-6',
      max_tokens: 1024,
      system: [{ type: 'text', text: continuationPrompt, cache_control: { type: 'ephemeral' } }],
      messages: augmentedMessages,
    });
    const latencyMs = Date.now() - startedAt;

    res.json({ summary: response.content[0].text });

    // AUDIT: Token-usage capture for the continuation summary. Same pattern
    // as /api/session/summary — captured after res.json so it can't block.
    try {
      const u = response.usage || {};
      tokenUsage.recordTokenUsage({
        sessionId: isValidSessionId(sessionId) ? sessionId : null,
        endpoint: 'continue-summary',
        model: response.model || process.env.MODEL || 'claude-opus-4-6',
        inputTokens: u.input_tokens || 0,
        outputTokens: u.output_tokens || 0,
        cacheCreationInputTokens: u.cache_creation_input_tokens || 0,
        cacheReadInputTokens: u.cache_read_input_tokens || 0,
        latencyMs,
      });
    } catch (err) {
      console.error('Token usage write failed (continue-summary):', err.message);
    }
  } catch (err) {
    console.error('Continuation summary error:', err.message);
    res.status(500).json({ error: 'Failed to generate continuation summary' });
  }
});

// Session audit — internal only, logged to CSV
// ============================================================
// Agent 4 scoring — POST /api/session/score
// ============================================================
//
// Replaces the legacy /api/session/audit endpoint (violation-detector, now
// retired per scoring_tool_call_architecture_pseudocode.md decision A1).
//
// Flow:
//   1. Validate request (sessionId shape + auth)
//   2. Load session from DB (paywall gate, owner check, transcript check)
//   3. Load Agent 4 prompt (per-agent draft override OR prompts/agent4.md)
//   4. Build user message: tagged transcript + tagged-empty application slot
//   5. Anthropic call with forced tool_use + Ajv-validate, up to 2 attempts
//   6. Conditionally persist (always score, persist only if session.consent)
//   7. Record token usage (fault-isolated)
//   8. Return score to user
//
// Security boundaries (from 2026-05-22 pre-debug walkthrough with Taylor):
//   - L1: req.user_id null → 401 account_required_for_score
//   - L2: foreign session → 404 session_not_found (NOT 403 — avoids existence leak)
//   - L3: session has no user_id → 401 account_required_for_score
//
// Privacy boundary:
//   - L4: !session.meta.consent → score still runs + returns to user; persist skipped.
//     Mirrors db.recordChatExchange consent: !!consent pattern.
app.post('/api/session/score', async (req, res) => {
  if (!hasApiKey()) {
    return res.status(503).json({ error: 'API not configured' });
  }

  const { sessionId } = req.body;
  if (!sessionId || !isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }

  // L1 — paywall gate. Anonymous requests cannot score.
  if (!req.user_id) {
    return res.status(401).json({ error: 'account_required_for_score' });
  }

  // Load session
  let session;
  try {
    session = await db.getSession(sessionId);
  } catch (err) {
    console.error('[score] db.getSession threw:', err.message);
    return res.status(500).json({ error: 'db_failed' });
  }
  if (!session || !session.meta) {
    return res.status(404).json({ error: 'session_not_found' });
  }
  if (!session.messages || session.messages.length === 0) {
    return res.status(400).json({ error: 'session_has_no_transcript' });
  }

  // L3 — session predates Phase 2A (no user_id on session). Shouldn't happen
  // for sessions created after 2026-05-19 but defense-in-depth.
  // AUDIT: session.meta.userId is camelCase per _sessionRowToMeta in db.js.
  // req.user_id stays snake_case (set by the auth middleware from JWT). Convention
  // mismatch is intentional — meta fields are JS-side, req fields preserve the
  // header wire format. Don't unify; it'd break every existing call site.
  if (!session.meta.userId) {
    return res.status(401).json({ error: 'account_required_for_score' });
  }

  // L2 — owner check. Same 404 response as "not found" to avoid leaking
  // existence of foreign sessions. Mirrors /api/my-sessions/:id pattern
  // (commit 7108bb3 from 2026-05-21).
  if (session.meta.userId !== req.user_id) {
    console.warn('[score] foreign session access blocked', {
      session_id: sessionId,
      requester: req.user_id,
      owner: session.meta.userId,
    });
    return res.status(404).json({ error: 'session_not_found' });
  }

  // Load Agent 4 prompt — admin draft override (if Scott has a draft active in
  // the per-agent editor) wins over the on-disk file. Mirrors A2 synthesis
  // pattern at server.js end_intake call site.
  const draftPrompt = getDraftPromptForAgent(req, 'agent4');
  let agent4Prompt;
  if (draftPrompt) {
    agent4Prompt = draftPrompt;
  } else {
    try {
      agent4Prompt = fs.readFileSync(
        path.join(__dirname, 'prompts/agent4.md'),
        'utf-8',
      );
    } catch (err) {
      console.error('[score] agent4.md read failed:', err.message);
      return res.status(500).json({ error: 'prompt_load_failed' });
    }
  }

  // Delegate the A4 call + persist + token-usage to the shared helper.
  // Finished-button path → applicationProblem/Response null → A4 sees the
  // existing "not administered" message (no behavior change).
  const result = await scoreSession({
    session,
    agent4Prompt,
    a5DraftPrompt: getDraftPromptForAgent(req, 'agent5'),
    applicationProblem: null,
    applicationResponse: null,
  });

  if (!result.success) {
    if (result.error === 'anthropic_failed') {
      // AUDIT: User-facing endpoint — don't leak err.message (Anthropic SDK
      // internals, API key state, network specifics). Full error logged
      // inside scoreSession. Origin: 2026-05-22 security audit.
      return res.status(502).json({ error: 'anthropic_failed' });
    }
    if (result.error === 'scoring_invalid_output') {
      return res.status(500).json({
        error: 'scoring_invalid_output',
        detail: result.errorDetail,
      });
    }
    return res.status(500).json({ error: result.error || 'unknown_error' });
  }

  // Why Summit: the Finished button (this endpoint) is a GENUINE completion —
  // the third close path alongside end_loop's two. On a successful score, consume
  // the free taste (idempotent) + record the funnel event + mark the session
  // closed so the entitlement state matches "done." A4 failure returns above, so
  // this only runs on success (per the F8 ruling — no consume on scoring failure).
  // Non-fatal: the learner already has their score. why_summit-only; standard
  // sessions are unchanged.
  if (session.meta?.tasteVariant === 'why_summit' && session.meta?.userId) {
    try {
      await db.updateSessionPhase({ sessionId, phase: 'closed' });
      await db.consumeFreeSession(session.meta.userId);
      await db.recordExperimentEvent({
        userId: session.meta.userId,
        cohort: 'why_summit',
        eventType: 'session_completed',
        sessionId,
      });
    } catch (e) {
      console.error(`[score] why_summit completion hooks failed session=${sessionId}: ${e.message}`);
    }
  }

  return res.json({
    ok: true,
    score: result.scoreInput,
    score_id: result.scoreRowId,
    persisted: result.persisted,
    rubric_version: result.rubricVersion,
    baseline_source: result.baselineSource,
  });
});

// ============================================================
// STRIPE PAYMENTS — Checkout + Webhook (Phase 2C/Stripe)
// ============================================================
//
// Flow:
//   1. User hits paywall → clicks "Buy credits" → POST /api/stripe/create-checkout
//   2. We create a Stripe Checkout Session with client_reference_id=user_id
//   3. Browser redirects to session.url → user pays at Stripe-hosted page
//   4. Stripe redirects user back to success_url
//   5. Stripe POSTs checkout.session.completed event → /api/stripe/webhook
//   6. We verify signature → call atomic_grant_credits (idempotent + atomic) → 200
//
// SECURITY:
//   - sk_live_* must NEVER appear in git or chat. Env vars only.
//   - Webhook signature verification is MANDATORY (rejects forged events).
//   - client_reference_id links to Summit user_id (immutable). Never key on email.
//   - Logging is allow-list: only event.id, user_id, credits, payment_intent_id.
//     Full event body and customer.email are NEVER logged.
//
// IDEMPOTENCY (defense in depth):
//   - atomic_grant_credits INSERTs into processed_stripe_events as its first
//     step (migration 004). Same Postgres txn as the grant insert + balance
//     update — if any step fails, all roll back. Stripe retry safe.
//   - UNIQUE constraint on credit_grants.payment_intent_id is the secondary
//     floor — even if event_id idempotency races, payment_intent UNIQUE
//     prevents double-grant on the same payment.

let _stripeClient = null;

function getStripeClient() {
  if (_stripeClient) return _stripeClient;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  _stripeClient = new Stripe(key);
  return _stripeClient;
}

// Test-only: override the Stripe client with a mock. Pass null to clear.
function __setMockStripeClient(mockClient) {
  _stripeClient = mockClient;
}

// ============================================================
// GET /api/me/credits — authenticated user's current credit balance
// ============================================================
//
// Used by success.html (post-purchase polling) and the chat UI's
// last-credit banner. Returns only what the frontend needs — credit_balance
// + isBypass — not the full profile (don't leak user_id etc.).
//
// AUDIT: 401 if not signed in (frontend should not be calling this without
// auth). 500 if db.getProfile returns null (handle_new_auth_user trigger
// hasn't run for this user — infrastructure problem, not billing).
app.get('/api/me/credits', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  const profile = await db.getProfile(req.user_id);
  if (!profile) {
    console.error(`[me/credits] profile_missing user=${req.user_id}`);
    return res.status(500).json({ error: 'profile_missing' });
  }
  // Migration 099: subscription state rides along on the SAME endpoint rather
  // than a new one, because every caller that cares about "can I start a
  // session" already polls this. A second endpoint would mean two round trips
  // and two chances for the UI to render a stale half of the answer.
  //
  // AUDIT: read-only and best-effort. A subscription read failure degrades to
  // "no subscription" in the payload rather than 500ing — this endpoint also
  // drives the post-purchase poll on success.html, and failing it there would
  // leave a learner who just paid staring at an error.
  let subscription = null;
  try {
    const sub = await db.getSubscription(req.user_id);
    if (sub) {
      let spendUsd = null;
      if (sub.isActive) {
        spendUsd = await db.getPeriodSpendUsd(req.user_id, sub.currentPeriodStart);
      }
      const capUsd = subscriptionAccess.capForSubscription(sub);
      subscription = {
        status: sub.status,
        isActive: sub.isActive,
        // Drives the dashboard's fix-your-card warning (2026-09-09).
        inGracePeriod: sub.inGracePeriod,
        // What the learner is shown as their reset date.
        currentPeriodEnd: sub.currentPeriodEnd,
        cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
        capUsd,
        // NULL spend = unknown (read failed). The UI must render "unknown"
        // rather than 0, or a blip would tell a capped user they have full
        // headroom. atCap mirrors the gate's own fail-open behaviour.
        spendUsd,
        atCap: spendUsd == null ? false : spendUsd >= capUsd,
      };
    }
  } catch (err) {
    console.error(`[me/credits] subscription read failed user=${req.user_id}:`, err.message);
  }

  return res.json({
    creditBalance: profile.creditBalance,
    isBypass: profile.isBypass,
    subscription,
  });
});

// =====================================================================
// Per-user state + consent (migration 018)
// =====================================================================
// `consent_seen_at` is the load-bearing per-account gate that replaces the
// localStorage-based consent check. `hasActivity` is used by index.html to
// skip the pre-session brief for returning users (parallel to the
// dashboard's userIsNew gating).

// GET /api/me/state — returns { consentSeenAt, consentResearch, consentMemory, hasActivity }.
// ✅ COLD-READ VERIFIED 2026-05-30 (consent gate + activity for brief gating; 401/503/500)
app.get('/api/me/state', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  const state = await db.getMyState(req.user_id);
  if (!state) {
    return res.status(500).json({ error: 'state_load_failed' });
  }
  return res.json(state);
});

// Is this user behind on a legal document Taylor has marked as materially
// changed? Shared by the landing gate and by GET /api/me/legal-status.
//
// INERT BY DEFAULT: lib/legal-versions.js ships with MINIMUM = null for both
// documents, so this returns false for everyone until Taylor sets a floor.
//
// KILL SWITCH: LEGAL_REACCEPT_DISABLED=1 forces false regardless of the
// constants. A gate that walls every user on login is exactly the kind of thing
// that needs an off switch reachable without a deploy — set the env var in
// Render and restart rather than reverting a commit at 11pm.
async function userNeedsLegalReacceptance(userId) {
  if (process.env.LEGAL_REACCEPT_DISABLED === '1') return false;
  if (!userId || !db.isEnabled()) return false;
  const latest = await db.getLatestTermsAcceptance(userId);
  return legalVersions.needsAcceptance(latest);
}

// GET /api/me/legal-status — what the current documents are, and whether this
// user owes an acceptance. Backs /legal/accept.html, which needs the CURRENT
// versions from the SERVER (not its own hardcoded copy) so the row it writes
// names the versions the gate is actually measuring against.
app.get('/api/me/legal-status', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  const latest = await db.getLatestTermsAcceptance(req.user_id);
  return res.json({
    current: legalVersions.CURRENT,
    accepted: latest,
    behind: legalVersions.documentsNeedingAcceptance(latest),
  });
});

// GET /api/me/landing — compute where to send the user after sign-in / consent.
// =====================================================================
// Used by account-success.html (post magic-link) and intro.html (post consent)
// so the redirect target is decided in ONE place (lib/landing.js decideLanding)
// instead of being hardcoded per page. Returns { landing: '<path>' }.
//
// AUDIT: db-disabled (local dev / some deploy-gate paths) defaults to the
// dashboard rather than 503 — there's no profile state to route on, and the
// dashboard is the safe base camp. getMyState returning null (transient DB
// error) collapses to consentSeenAt=null, which routes to /intro.html; the
// first-stamp-wins consent write means a re-consent is a harmless no-op, so
// the worst case is one extra trip through the consent screen.
app.get('/api/me/landing', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.json({ landing: '/onboarding/dashboard.html' });
  }
  const profile = await db.getProfile(req.user_id);
  if (!profile) {
    console.error(`[me/landing] profile_missing user=${req.user_id}`);
    return res.status(500).json({ error: 'profile_missing' });
  }
  const state = await db.getMyState(req.user_id);
  const hasAnyCourse = await db.userHasAnyCourse(req.user_id);
  // Separate read on purpose — see the AUDIT note on db.getInstructorRole.
  const isInstructor = await db.getInstructorRole(req.user_id);
  const needsLegalReacceptance = await userNeedsLegalReacceptance(req.user_id);
  // Migration 099: without this a subscriber (0 credits by design) is routed to
  // the free Probe funnel on every sign-in. Best-effort — getSubscription is
  // no-throw and a failure degrades to the pre-subscription routing.
  const landingSub = await db.getSubscription(req.user_id);
  const landing = decideLanding({
    consentSeenAt: state ? state.consentSeenAt : null,
    onboardingCompleted: profile.onboardingCompleted,
    creditBalance: profile.creditBalance,
    isBypass: profile.isBypass,
    hasAnyCourse,
    isInstructor,
    needsLegalReacceptance,
    hasActiveSubscription: !!(landingSub && landingSub.isActive),
  });
  return res.json({ landing });
});

// GET /api/me/menu — which account-menu entries this user should be OFFERED.
// =====================================================================
// Backs the hamburger on every page. Until 2026-09-19 that menu was static markup
// copied into each HTML file, so a free account was shown Fluency mode, My projects
// and the FAQ, clicked one, and bounced off the server's 402. Nothing leaked — the
// entitlement gates at each handler head did their job — but the menu promised what
// the product would then refuse.
//
// AUDIT: NOT a security boundary. Every page here is reachable by URL and always
// was; the real gates are the 402s in lib/fluency-drill.js, lib/fluency-cards.js and
// friends, and they stay. This endpoint only makes the OFFER match the refusal.
//
// "Paying" is resolved through subscriptionAccess.resolveAccess, the same function
// the session gate uses, so the menu cannot drift from what the product will
// actually allow. `mode` rather than `allowed` on purpose: a subscriber who has hit
// their spend cap is still a paying customer and still gets the full menu — the cap
// refuses the next turn, not the account.
app.get('/api/me/menu', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  // Signed in but no DB: fail CLOSED to the free menu. The alternative hands the
  // paid menu to everyone during an outage, and that direction is silent.
  let isPaying = false;
  let isInstructor = false;
  if (db.isEnabled()) {
    try {
      const profile = await db.getProfile(req.user_id);
      const access = await subscriptionAccess.resolveAccess({ userId: req.user_id, profile, db });
      isPaying = access.mode !== 'none';
      isInstructor = await db.getInstructorRole(req.user_id);
    } catch (err) {
      console.error(`[me/menu] resolve failed user=${req.user_id}:`, err.message);
    }
  }
  const decision = decideMenu({ isPaying, isInstructor });
  return res.json({
    isPaying,
    menu: decision.menu.map((id) => MENU_ITEMS[id]).filter(Boolean),
    settings: decision.settings.map((id) => SETTINGS_ITEMS[id]).filter(Boolean),
  });
});

// GET /api/me/role — read the navigational instructor role. { instructor: bool }.
// Lets settings.html reconcile its localStorage hint against the server (the
// authoritative value) so a stale or missing hint self-heals on load.
app.get('/api/me/role', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  const instructor = await db.getInstructorRole(req.user_id);
  return res.json({ instructor });
});

// POST /api/me/role — set the navigational instructor role. Body: { instructor: bool }.
// Backs the settings.html Student/Instructor toggle, which until 2026-07-29 only
// wrote localStorage (so it never survived a new device and never reached
// decideLanding). Two-way on purpose — instructor:false must switch back, or a
// learner who taps the toggle once is stranded on the instructor home.
//
// AUDIT: the role is written for req.user_id only, never a body-supplied id.
// It is navigational; it grants no access (see lib/landing.js AUDIT note).
app.post('/api/me/role', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  const body = req.body || {};
  if (typeof body.instructor !== 'boolean') {
    return res.status(400).json({ error: 'instructor_must_be_boolean' });
  }
  try {
    await db.setInstructorRole(req.user_id, body.instructor);
    return res.json({ success: true, instructor: body.instructor });
  } catch (err) {
    console.error(`[POST /api/me/role] failed user=${req.user_id}:`, err.message);
    return res.status(500).json({ error: 'set_role_failed' });
  }
});

// POST /api/me/complete-onboarding — mark the first-run welcome flow done so the
// router stops sending the user to /onboarding/welcome.html. Called by
// welcome.html at each terminal action (try Summit / join course / create
// course / redeem code). Idempotent.
app.post('/api/me/complete-onboarding', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  try {
    await db.setOnboardingCompleted(req.user_id);
    // Optional: the welcome "I teach a course" choice stamps the durable role in
    // the same call, so a brand-new prof's very first login already routes to
    // /professor.html. Only an explicit `true` writes — an absent field must
    // leave the role alone, or a learner terminal action (join course / redeem
    // code) would silently demote an existing instructor back to student.
    if (req.body && req.body.isInstructor === true) {
      await db.setInstructorRole(req.user_id, true);
    }
    return res.json({ success: true });
  } catch (err) {
    console.error(`[POST /api/me/complete-onboarding] failed user=${req.user_id}:`, err.message);
    return res.status(500).json({ error: 'complete_onboarding_failed' });
  }
});

// POST /api/me/consent — persist consent. Body: { research?: bool, memory?: bool }.
// First successful POST stamps consent_seen_at = now() and never overwrites it
// on subsequent calls (so the "first time" gate stays accurate across revisits).
// Returns the resulting consent row.
// ✅ COLD-READ VERIFIED 2026-05-30 (null/undefined fields preserved; first-stamp-wins via setConsent)
app.post('/api/me/consent', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  const body = req.body || {};
  // Coerce only when actually present — undefined/null = "leave as is."
  const research = body.research === undefined || body.research === null ? null : !!body.research;
  const memory = body.memory === undefined || body.memory === null ? null : !!body.memory;
  try {
    const result = await db.setConsent(req.user_id, { research, memory });
    return res.json(result);
  } catch (err) {
    console.error(`[POST /api/me/consent] failed user=${req.user_id}:`, err.message);
    return res.status(500).json({ error: 'set_consent_failed' });
  }
});

// POST /api/me/accept-terms — record that the user ticked the acceptance box.
// Body: { termsVersion, privacyVersion, source? }. Append-only (migration 095);
// re-posting the same versions is a no-op, a new version adds a row.
//
// The versions come from the CLIENT on purpose — they are the effective dates
// printed on the pages the user's browser actually rendered, which is what they
// agreed to. accepted_at is stamped by the database, not by the caller.
app.post('/api/me/accept-terms', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  const body = req.body || {};
  const termsVersion = typeof body.termsVersion === 'string' ? body.termsVersion.trim() : '';
  const privacyVersion = typeof body.privacyVersion === 'string' ? body.privacyVersion.trim() : '';
  // AUDIT: length-capped so a hostile client cannot write an essay into a column
  // that exists to hold a date string like '2026-08-28'.
  if (!termsVersion || !privacyVersion || termsVersion.length > 64 || privacyVersion.length > 64) {
    return res.status(400).json({ error: 'invalid_versions' });
  }
  try {
    const result = await db.recordTermsAcceptance(req.user_id, {
      termsVersion,
      privacyVersion,
      source: typeof body.source === 'string' ? body.source.slice(0, 32) : 'signup',
    });
    return res.json(result);
  } catch (err) {
    console.error(`[POST /api/me/accept-terms] failed user=${req.user_id}:`, err.message);
    return res.status(500).json({ error: 'accept_terms_failed' });
  }
});

// ============================================================
// USER-SCOPED SESSION READS (cross-device history)
// ============================================================
//
// Why these exist (separate from /api/admin/sessions):
//   The chat UI's History panel used to read from localStorage only — sessions
//   were saved per-browser and didn't follow the user across devices. These
//   endpoints back the History panel with DB reads filtered by req.user_id,
//   so a user signing in on a different device sees the same session list.
//
// SECURITY BOUNDARY: both endpoints require req.user_id (set by the JWT auth
// middleware). The /:id variant also enforces user_id at the query level via
// db.getMySession — a user cannot read another user's session even if they
// guess the session_id.

// GET /api/my-sessions — list sessions for the authenticated user.
// Returns { sessions: [...] } ordered by last_activity desc, with a preview
// field built from each session's first user message.
app.get('/api/my-sessions', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  // ?standalone=1 → exclude project sessions (personal + course copies).
  const standaloneOnly = req.query.standalone === '1' || req.query.standalone === 'true';
  const sessions = await db.listMySessions(req.user_id, { standaloneOnly });
  if (sessions === null) {
    return res.status(500).json({ error: 'failed_to_list_sessions' });
  }
  return res.json({ sessions });
});

// GET /api/my-sessions/:id — full session w/ messages, ONLY if owned by user.
// Returns 404 (not 403) if session exists but belongs to a different user —
// avoids leaking existence of foreign sessions.
app.get('/api/my-sessions/:id', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  const session = await db.getMySession(req.user_id, req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'session_not_found' });
  }
  // Include latest score so loadSession() in index.html can render the
  // score card when opening a closed session from history/project pages.
  // Non-fatal: if score fetch fails or no score exists, just omit it.
  let latestScore = null;
  // scoreAt (2026-08-03): WHEN the score landed, so loadSession can place the score
  // card at its real position in the transcript instead of appending it last. Without
  // it, reopening a finished session rendered every post-score question ABOVE the
  // card and scrolled to the card — so the learner's follow-up conversation with
  // Agent 3 looked like it had been thrown away. Additive + nullable; every existing
  // consumer reads `score` and is unaffected.
  let scoreAt = null;
  try {
    const scoreRow = await db.getLatestScoreForSession(req.params.id);
    if (scoreRow && scoreRow.score) latestScore = scoreRow.score;
    if (scoreRow && scoreRow.created_at) scoreAt = scoreRow.created_at;
  } catch (err) {
    console.error(
      `[my-sessions/:id] score fetch failed session=${req.params.id}:`,
      err.message,
    );
  }
  return res.json({ ...session, score: latestScore, scoreAt });
});

// PATCH /api/my-sessions/:id — rename a session (owner-scoped).
// Ownership is enforced inside db.renameMySession (WHERE session_id AND
// user_id); a non-owned/missing session yields {updated:false} → 404, the same
// response as missing, so existence of foreign sessions isn't leaked.
// ✅ COLD-READ VERIFIED 2026-05-28 — security boundary (auth + owner→404)
app.patch('/api/my-sessions/:id', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (!title || title.length > 200) {
    return res.status(400).json({ error: 'invalid_title' });
  }
  try {
    const result = await db.renameMySession({
      userId: req.user_id,
      sessionId: req.params.id,
      title,
    });
    if (!result.updated) {
      return res.status(404).json({ error: 'session_not_found' });
    }
    return res.json({ ok: true, title });
  } catch (err) {
    console.error(
      `[PATCH /api/my-sessions/:id] failed user=${req.user_id} session=${req.params.id}:`,
      err.message,
    );
    return res.status(500).json({ error: 'rename_failed' });
  }
});

// DELETE /api/my-sessions/:id — delete a session (owner-scoped).
// Ownership enforced inside db.deleteMySession; {deleted:false} → 404 (no leak).
// Cascades messages/scores/learner_memories; nulls the credit_refunds_owed link.
// ✅ COLD-READ VERIFIED 2026-05-28 — security boundary (auth + owner→404)
app.delete('/api/my-sessions/:id', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  try {
    const result = await db.deleteMySession({
      userId: req.user_id,
      sessionId: req.params.id,
    });
    if (!result.deleted) {
      return res.status(404).json({ error: 'session_not_found' });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error(
      `[DELETE /api/my-sessions/:id] failed user=${req.user_id} session=${req.params.id}:`,
      err.message,
    );
    return res.status(500).json({ error: 'delete_failed' });
  }
});

// =====================================================================
// Projects API — cross-session learning containers (migrations 012/013)
// =====================================================================
//
// Endpoints below all require auth (req.user_id set by JWT middleware).
// :id-scoped endpoints run through requireProjectOwnership middleware
// FIRST so the handler can trust that req.project is the user's project.
//
// Returns 404 (not 403) on ownership mismatch — don't leak existence of
// foreign projects. Same defense pattern as /api/my-sessions/:id.
//
// Pattern B auth: middleware does ownership lookup ONCE per request,
// attaches the project row to req.project, hands off to the handler.
// db.js helpers that take user_id are defense-in-depth (also enforce).

// Middleware: verify the authenticated user owns the project named in
// :id. On success, attaches the loaded project to req.project and calls
// next(). On failure, returns 401/404/500 directly — handler is skipped.
async function requireProjectOwnership(req, res, next) {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  const projectId = req.params.id;
  if (!projectId) {
    return res.status(400).json({ error: 'missing_project_id' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  try {
    const project = await db.getProject(req.user_id, projectId);
    if (!project) {
      // Either project doesn't exist OR user doesn't own it — same
      // response either way to avoid leaking existence.
      return res.status(404).json({ error: 'project_not_found' });
    }
    req.project = project;
    next();
  } catch (err) {
    console.error(
      `[requireProjectOwnership] failed user=${req.user_id} project=${projectId}:`,
      err.message,
    );
    return res.status(500).json({ error: 'project_lookup_failed' });
  }
}

// POST /api/projects — create a new project.
// Body: { name: string (required), scope_description?: string }
// Returns: { projectId, createdAt }
app.post('/api/projects', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  const body = req.body || {};
  if (!body.name || typeof body.name !== 'string' || body.name.trim().length === 0) {
    return res.status(400).json({ error: 'name_required' });
  }
  if (body.name.length > 200) {
    return res.status(400).json({ error: 'name_too_long' });
  }
  if (body.scope_description !== undefined && body.scope_description !== null) {
    if (typeof body.scope_description !== 'string') {
      return res.status(400).json({ error: 'scope_description_must_be_string' });
    }
    if (body.scope_description.length > 4000) {
      return res.status(400).json({ error: 'scope_description_too_long' });
    }
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  try {
    const result = await db.createProject({
      userId: req.user_id,
      name: body.name.trim(),
      scopeDescription: body.scope_description || null,
    });
    res.json({ projectId: result.projectId, createdAt: result.createdAt });
  } catch (err) {
    console.error(`[POST /api/projects] failed user=${req.user_id}:`, err.message);
    res.status(500).json({ error: 'create_failed' });
  }
});


//WHY: must be right probe from right client, called after checkout signal,
//  no credit check in case webhook is slow
//WHAT would break it:
//PREDICTION: Taylor requests seeded session, Taylor get's session seeded from his probe
//Taylor requests seeded session and reloads, Taylor only gets one session
// 
// POST /api/projects/seed-from-probe — create a paid Project seeded from the
// learner's most-recent OWN Probe (Seeded Session / Req A; spec AC1/AC-F1/AC-F5).
// Client-driven: success.html calls this after checkout. SOFT-GATED — there is
// NO credit check here; session 1 runs on the payment signal (the hard credit
// gate is session 2). Registered before the /:id routes so the literal path wins.
app.post('/api/projects/seed-from-probe', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  try {
    // ENTITLEMENT GATE (Taylor ruled 2026-09-19: "yes gate it").
    //
    // This handler was soft-gated — no access check at all — and that was
    // correct while its ONLY caller was success.html straight after checkout,
    // where a just-paid learner holds zero credits and session 1 runs on the
    // payment signal. It had no callers in the product besides that, so nothing
    // could reach it. The probe report's button gave it a first real caller,
    // and the `isPaying` check that button makes is in the BROWSER: a hint, not
    // a gate. Anyone with the network tab open could mint projects, each
    // carrying a free session-1 stub.
    //
    // AUDIT: gated on `mode`, NOT on `allowed`, and the difference is
    // load-bearing. resolveAccess returns allowed:false / mode:'subscription'
    // for a subscriber who has hit their spend cap — the cap refuses their next
    // TURN, it does not stop them being a paying account. Gating on `allowed`
    // would tell a customer who has paid that they cannot make a project. Same
    // reasoning, same field, as /api/me/menu.
    //
    // AUDIT: the soft gate for the just-paid case SURVIVES this, because
    // resolveAccess reads the subscription rather than the credit balance. A
    // learner one second past checkout has an active subscription and zero
    // credits, and passes. Pinned by G2 in
    // tests/verify/free-account-mints-projects.test.js — a future "simplify"
    // to a credit check would 402 exactly the person who just paid.
    const gateProfile = await db.getProfile(req.user_id);
    const access = await subscriptionAccess.resolveAccess({
      userId: req.user_id, profile: gateProfile, db,
    });
    if (access.mode === 'none') {
      console.warn(`[seed-from-probe] no_access user=${req.user_id}`);
      return res.status(402).json({
        error: 'no_access',
        reason: access.reason,
        message: 'No sessions remaining. Visit /onboarding/paywall.html to subscribe.',
      });
    }

    // WHICH probe (2026-09-19). Two call sites want different answers:
    //
    //   success.html, straight after checkout — no probe on screen, so "the
    //   newest one with a gap-map" is the only sensible reading.
    //   probe.html's "create a project from these gaps" — sits UNDER a specific
    //   report, which is not always the newest. Seeding from most-recent there
    //   builds a real project about the WRONG TOPIC, silently: no error, no log,
    //   nothing visibly wrong until the learner starts reading it.
    //
    // So sessionId is OPTIONAL and explicit wins. Taylor ruled the id gets
    // passed rather than inferred (2026-09-19).
    //
    // AUDIT: an explicit id is NOT trusted from the body — it is resolved
    // through getOwnedProbeWithGaps, which filters on the authenticated
    // caller's user_id, and the SEED RUNS ON WHAT THAT READ RETURNS, never on
    // the raw request value. Handing req.body.sessionId to the RPC directly
    // would let any signed-in learner seed a project out of someone else's
    // probe — their topic, their gaps, their material.
    //
    // AUDIT: a not-found / not-owned id must NOT fall through to the
    // most-recent read. That fallback would turn "this probe isn't yours" into
    // "here is a project anyway", which is both a wrong answer and a quiet way
    // to hide the ownership failure. It refuses instead.
    const requestedSessionId = (req.body && typeof req.body.sessionId === 'string')
      ? req.body.sessionId.trim()
      : '';

    // Ownership boundary: looked up by the authenticated caller's id ONLY —
    // a learner can never seed from another user's probe (AC1).
    const probe = requestedSessionId
      ? await db.getOwnedProbeWithGaps(req.user_id, requestedSessionId)
      : await db.getMostRecentProbeWithGaps(req.user_id);
    if (!probe) {
      // E5: told + logged. Same 422 for "you have no probes" and "that one is
      // not yours" — see the AUDIT on getOwnedProbeWithGaps for why they are
      // deliberately indistinguishable from outside.
      console.error(`[seed-from-probe] no_probe_data user=${req.user_id} requested=${requestedSessionId || '(most-recent)'}`);
      return res.status(422).json({ error: 'no_probe_data' });
    }
    const result = await db.seedProjectFromProbe(req.user_id, probe.session_id);

    // L24 (2026-09-30): put the probe's findings ON the project, or the design
    // path has nothing to read and session 1 opens as if no probe ran.
    // AUDIT: a carry failure is logged, never returned — the project exists either
    // way, and the find-or-return seed means the next call (reload, re-click)
    // retries the carry. A 500 here would strand a paid learner with a project
    // they can't reach.
    let topic = result.topic;
    try {
      const carried = await seedCarry.carryProbeIntoSeededProject({
        db,
        userId: req.user_id,
        projectId: result.projectId,
        probeSessionId: probe.session_id,
        topic: result.topic,
      });
      topic = carried.topic;
    } catch (carryErr) {
      console.error(`[seed-from-probe] carry failed user=${req.user_id} project=${result.projectId}:`, carryErr.message);
    }
    return res.json({
      projectId: result.projectId,
      sessionId: result.sessionId,
      topic,
    });
  } catch (err) {
    console.error(`[seed-from-probe] failed user=${req.user_id}:`, err.message);
    return res.status(500).json({ error: 'seed_failed' });
  }
});

// GET /api/projects — list current user's projects with session stats.
app.get('/api/projects', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  const projects = await db.listProjects(req.user_id);
  if (projects === null) {
    return res.status(500).json({ error: 'list_failed' });
  }
  res.json({ projects });
});

// GET /api/projects/:id — one project with sources + sessions.
app.get('/api/projects/:id', requireProjectOwnership, async (req, res) => {
  // req.project is set by middleware (includes sourceFiles + sessions).
  const project = req.project;
  // Surface the whole-project probe gate (migration 040, plan §2.4) so the UI can
  // block entry while the probe is being prepared. Status read only when opted in.
  if (project.probeOptIn && project.probeMaterialId) {
    const st = await db.getProbeMaterialStatusById(project.probeMaterialId);
    project.probeStatus = st ? st.status : null;
    project.probeGated = !!st && probeOnProject.isProbeStatusGating(st.status);
  } else {
    project.probeStatus = null;
    project.probeGated = false;
  }
  // Master Builder Phase 0: tell the UI when the curriculum arc is fully taught
  // so it can disable "start next session" (mirrors the /api/chat 409 gate).
  // Fail-open on any read error → projectComplete:false (never block the UI).
  try {
    const master = await db.getProjectMasterGameplan(req.params.id);
    const arc = master ? master.curriculum : null;
    project.curriculumRungs = Array.isArray(arc) ? arc.length : null;
    if (Array.isArray(arc) && arc.length > 0) {
      const closedCount = await db.countClosedSessions({ projectId: req.params.id });
      project.projectComplete = isProjectPastLastRung(closedCount, arc);
    } else {
      project.projectComplete = false;
    }
  } catch (e) {
    console.error(`[GET /api/projects/:id] completion check failed project=${req.params.id}:`, e.message);
    project.projectComplete = false;
  }
  // #263 — the decompose state the UI codes against. Derived from the status columns
  // getProject already selected (migration 075), so this costs no extra query.
  //
  // The field is OMITTED ENTIRELY when the split flag is off. That is load-bearing for
  // deploy ordering: the public/ half ships against "absent field → render nothing", so
  // it can go out before the flag is flipped without ever showing a learner a state
  // that does not apply to them.
  if (DECOMPOSE_SPLIT_ENABLED) {
    const drow = {
      status: project.decomposeStatus,
      reason: project.decomposeReason,
      attempts: project.decomposeAttempts,
      updatedAt: project.decomposeUpdatedAt,
      diag: project.decomposeDiag,
    };
    project.decompose = decomposeRunner.deriveDecomposeState(
      drow,
      {
        hasSource: Array.isArray(project.sourceFiles) && project.sourceFiles.length > 0,
        hasMasterGameplan: !!project.masterGameplan,
      },
    );
    // #274 — persist the process-loss verdict this read just derived, so the row stops
    // reading 'running' forever to anyone querying the table. Fire-and-forget and NOT
    // awaited: the response must not wait on it, and it changes nothing the learner
    // sees (the flip is state-preserving — see reapStaleRunning).
    decomposeRunner.reapStaleRunning({
      projectId: project.id, row: drow, derived: project.decompose, deps: { db },
    });
  }
  res.json({ project });
});

// POST /api/projects/:id/decompose/retry — the learner's "try again" (#263).
//
// Reached only after the server has already spent its auto-retries (the transient
// bucket retries twice on its own, so a learner who sees this button has hit either a
// third transient failure or process loss).
//
// AUDIT: this is a LEARNER-TRIGGERED forced-Opus path — the one thing the #187 cost
// loop discipline exists to prevent. Three guards, all load-bearing:
//   1. canRetry — derived server-side, never trusted from the client. The actionable
//      and internal buckets return false, so a crafted POST cannot burn a 32k call on
//      a failure retrying provably cannot fix.
//   2. a 'running' state is refused. Otherwise a learner mashing the button starts N
//      concurrent full carves of the same source, each repaying the whole cost.
//   3. a 'ready' project is refused — there is nothing to retry.
//   4. the lifetime ceiling (#273 residue, Taylor ruled 2026-08-17). Once a project has
//      spent MAX_TOTAL_ATTEMPTS, deriveDecomposeState returns 'failed_exhausted' with
//      canRetry false, so guard 1 refuses the press. This closes what was an open fork
//      here until 2026-08-17 ("NO ceiling on total spend across repeated presses").
//      The counter resets when new source lands — see scheduleProjectDecompose.
app.post('/api/projects/:id/decompose/retry', requireProjectOwnership, async (req, res) => {
  if (!DECOMPOSE_SPLIT_ENABLED) {
    return res.status(409).json({ error: 'decompose_split_disabled' });
  }
  const project = req.project;
  const dstate = decomposeRunner.deriveDecomposeState(
    {
      status: project.decomposeStatus,
      reason: project.decomposeReason,
      attempts: project.decomposeAttempts,
      updatedAt: project.decomposeUpdatedAt,
      diag: project.decomposeDiag,
    },
    {
      hasSource: Array.isArray(project.sourceFiles) && project.sourceFiles.length > 0,
      hasMasterGameplan: !!project.masterGameplan,
    },
  );
  if (!dstate.canRetry) {
    return res.status(409).json({ error: 'decompose_not_retryable', decompose: dstate });
  }
  // INTENT-CHECK FIX (2026-08-11): mark 'running' SYNCHRONOUSLY, before firing. The
  // runner only writes 'running' after its own pre-checks, so without this the page's
  // immediate re-read still saw failed_retryable — the button came straight back, no
  // poll was scheduled (the page polls only while working), and the learner's natural
  // response was to press again. Writing it here also makes canRetry false for a
  // concurrent press, so a second tab 409s instead of starting a parallel full carve.
  await db.setProjectDecomposeStatus(req.params.id, { status: 'running', reason: null });

  // Fire and forget: the carve is minutes long and must not ride a request. The client
  // polls GET /api/projects/:id for the state transition, the same way it polls a
  // decomposing probe.
  //
  // runProjectDecomposeWithRetry, not scheduleProjectDecompose: the latter clears the
  // stored carve first (it exists for the source-changed case) and would throw away a
  // good carve whose status write had failed.
  const retryDeps = buildDesignerDeps(req);
  decomposeRunner.runProjectDecomposeWithRetry({
    projectId: req.params.id,
    userId: req.user_id,
    deps: retryDeps,
  }).catch((e) => console.error('[decompose-retry] run failed:', e && e.message));

  res.json({ ok: true, decompose: { ...dstate, state: 'running', canRetry: false } });
});

// GET /api/projects/:id/fluency-status — the course map's "which terms has the
// learner encoded" read. Separate from GET /api/projects/:id on purpose: it
// touches the Fluency tables, and only the course map needs it, so the hot,
// broadly-hit project read stays clean. Owner-checked by requireProjectOwnership.
// A project scope's scope_id = the project id (migration 036). Fail-soft on the
// read is inside db.listEncodedNodeKeys ([] on error); this handler only guards
// against an unexpected throw.
app.get('/api/projects/:id/fluency-status', requireProjectOwnership, async (req, res) => {
  try {
    const encodedNodeKeys = await db.listEncodedNodeKeys({ scopeId: req.params.id });
    res.json({ encodedNodeKeys });
  } catch (err) {
    console.error(`[GET /api/projects/:id/fluency-status] failed project=${req.params.id}:`, err.message);
    res.status(500).json({ error: 'fluency_status_failed' });
  }
});

// PATCH /api/projects/:id — update name and/or scope_description.
// master_gameplan is NOT mutable via this endpoint (owned by Agent 2).
app.patch('/api/projects/:id', requireProjectOwnership, async (req, res) => {
  const body = req.body || {};
  const fields = {};
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || body.name.trim().length === 0) {
      return res.status(400).json({ error: 'name_empty_or_invalid' });
    }
    if (body.name.length > 200) {
      return res.status(400).json({ error: 'name_too_long' });
    }
    fields.name = body.name.trim();
  }
  if ('scope_description' in body) {
    if (body.scope_description !== null && typeof body.scope_description !== 'string') {
      return res.status(400).json({ error: 'scope_description_must_be_string_or_null' });
    }
    if (body.scope_description && body.scope_description.length > 4000) {
      return res.status(400).json({ error: 'scope_description_too_long' });
    }
    fields.scopeDescription = body.scope_description;
  }
  if (Object.keys(fields).length === 0) {
    return res.status(400).json({ error: 'no_fields_to_update' });
  }
  try {
    const result = await db.updateProject({
      userId: req.user_id,
      projectId: req.params.id,
      fields,
    });
    res.json({ updated: result.updated });
  } catch (err) {
    console.error(
      `[PATCH /api/projects/:id] failed user=${req.user_id} project=${req.params.id}:`,
      err.message,
    );
    res.status(500).json({ error: 'update_failed' });
  }
});

// DELETE /api/projects/:id — delete project.
// Cascades: project_source_files + learner_memories CASCADE deleted.
// Sessions: sessions.project_id SET NULL (preserves scoring history).
app.delete('/api/projects/:id', requireProjectOwnership, async (req, res) => {
  try {
    const result = await db.deleteProject({
      userId: req.user_id,
      projectId: req.params.id,
    });
    res.json({ deleted: result.deleted });
  } catch (err) {
    console.error(
      `[DELETE /api/projects/:id] failed user=${req.user_id} project=${req.params.id}:`,
      err.message,
    );
    res.status(500).json({ error: 'delete_failed' });
  }
});

// =====================================================================
// The learner's edits to a proposed plan (#315, Scott 2026-08-24).
// =====================================================================
// hydrateDraftForDisplay — a draft gameplan as the LEARNER should see it.
//
// Two steps, and the first one is a bug fix. With decompose-split on, the Architect
// is FORBIDDEN to emit `decomposition` (lib/master-gameplan-schema.js:60), so the
// draft that reaches the plan screen has no unit labels and no leaves at all — which
// is why the live screen renders "covering u1_yet_now_spirit_on_seed, u2_first_and_last…"
// instead of movement titles. The stored decomposition is merged in here, the same
// read approve already does before promotion.
//
// Then the learner's own overrides are applied on top, so the screen always shows the
// post-edit plan. Fail-soft on the read: an unreadable decomposition renders the plan
// WITHOUT movements (gameplan-display omits a unit it has no label for) rather than
// 500ing a read-only screen.
async function hydrateDraftForDisplay(draft, projectId) {
  let plan = draft;
  if (!(Array.isArray(plan.decomposition) && plan.decomposition.length > 0)) {
    try {
      const stored = await db.getProjectDecomposition(projectId);
      if (stored != null) plan = { ...plan, decomposition: stored };
    } catch (e) {
      console.error(`[plan] decomposition read failed project=${projectId}:`, e.message);
    }
  }
  return planOverrides.applyOverrides(plan, plan.learner_plan_overrides);
}

// POST /api/projects/:id/curriculum/plan/edits — the learner cuts a card, cuts a
// movement, or restores a dropped card. Body: { sessionId, action, leafKey?, unitId? }.
//
// PER-SESSION BY CONSTRUCTION, which is Scott's hard constraint on #315: the delta is
// stored on the DESIGN SESSION's draft gameplan (`learner_plan_overrides`) and nothing
// here can reach projects.master_decomposition. One learner's cut cannot change the
// plan for anyone else because it is never written anywhere shared.
//
// STORES THE DELTA, NOT THE RESULT. The applied plan is recomputed on every read, so a
// later re-propose by the Architect re-applies the same edits to the new draft instead
// of the learner's cuts silently reverting.
//
// AUDIT: a movement cut takes its dependents WITH it (planOverrides.cascadeFor). The
// client is expected to have shown that list and got a confirm — but this endpoint
// applies the cascade regardless, because the alternative is a plan where u5 depends
// on a unit nobody teaches and NOTHING downstream would flag it (a cut unit is marked
// 'skipped', which the validator treats as dependency-satisfying).
app.post('/api/projects/:id/curriculum/plan/edits', requireProjectOwnership, async (req, res) => {
  const { sessionId, action, leafKey, unitId } = req.body || {};
  if (!sessionId || !isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }
  const ACTIONS = new Set(['suppress_card', 'restore_card', 'cut_movement']);
  if (!ACTIONS.has(action)) return res.status(400).json({ error: 'invalid_action' });
  if ((action === 'suppress_card' || action === 'restore_card') && typeof leafKey !== 'string') {
    return res.status(400).json({ error: 'missing_leaf_key' });
  }
  if (action === 'cut_movement' && typeof unitId !== 'string') {
    return res.status(400).json({ error: 'missing_unit_id' });
  }
  try {
    const session = await db.getSessionMeta(sessionId);
    // Same ownership tie as the plan read and approve.
    if (!session || session.userId !== req.user_id || session.projectId !== req.params.id) {
      return res.status(404).json({ error: 'session_not_found' });
    }
    if (!curriculumDesigner.DESIGN_PHASES.has(session.phase)) {
      return res.status(409).json({ error: 'not_a_design_session', phase: session.phase });
    }
    if (!session.gameplan) return res.status(409).json({ error: 'no_draft' });

    const prev = session.gameplan.learner_plan_overrides || planOverrides.EMPTY_OVERRIDES;
    const next = {
      suppressedLeafKeys: [...(prev.suppressedLeafKeys || [])],
      cutUnitIds: [...(prev.cutUnitIds || [])],
      restoredLeafKeys: [...(prev.restoredLeafKeys || [])],
    };
    let cascaded = [];
    if (action === 'suppress_card') {
      // Suppressing a card the learner previously restored is an ordinary un-restore,
      // so drop it from BOTH lists — otherwise restore-beats-suppress would make the
      // × on a restored card do nothing at all.
      next.restoredLeafKeys = next.restoredLeafKeys.filter((k) => k !== leafKey);
      if (!next.suppressedLeafKeys.includes(leafKey)) next.suppressedLeafKeys.push(leafKey);
    } else if (action === 'restore_card') {
      next.suppressedLeafKeys = next.suppressedLeafKeys.filter((k) => k !== leafKey);
      if (!next.restoredLeafKeys.includes(leafKey)) next.restoredLeafKeys.push(leafKey);
    } else {
      // The decomposition has to be in hand to walk depends_on, so hydrate first.
      const hydrated = await hydrateDraftForDisplay(session.gameplan, req.params.id);
      cascaded = planOverrides.cascadeFor(unitId, hydrated.decomposition);
      for (const id of cascaded) if (!next.cutUnitIds.includes(id)) next.cutUnitIds.push(id);
    }

    const stored = { ...session.gameplan, learner_plan_overrides: next };
    // Phase passed through explicitly. updateSession writes `phase` unconditionally,
    // and while an undefined key is dropped on the way out, an edit to the plan must
    // not be one refactor away from moving the session's phase.
    await db.updateSession({ sessionId, gameplan: stored, phase: session.phase });
    const plan = gameplanDisplay.renderPlan(await hydrateDraftForDisplay(stored, req.params.id));
    return res.json({ plan, cutUnitIds: cascaded });
  } catch (err) {
    console.error(`[POST /api/projects/:id/curriculum/plan/edits] failed project=${req.params.id}:`, err.message);
    return res.status(500).json({ error: 'edit_failed' });
  }
});

// GET /api/projects/:id/curriculum/plan?sessionId=... — the learner-facing plan
// (#288 item 3). Renders the compiled draft as "here's your plan: covering X, Y;
// skipping Z (you showed you know it)" so the learner CONFIRMS (the approve
// endpoint below) or CORRECTS (an ordinary turn in the design chat, which
// re-invokes the Architect). Loop until confirm.
//
// READ-ONLY by design. It commits nothing, so a learner can open the plan, close
// the tab, and come back to the same proposal — and so a render bug can never
// promote or mutate a curriculum.
//
// ⚠ NEVER returns the raw gameplan. The learner sees the RENDER (labels, sessions,
// drops with their reasons), not the JSON — that is Scott's constraint, and it also
// keeps teaching_text and canonical answers off a screen the learner reads before
// they have built anything.
app.get('/api/projects/:id/curriculum/plan', requireProjectOwnership, async (req, res) => {
  const sessionId = req.query && req.query.sessionId;
  if (!sessionId || !isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }
  try {
    const session = await db.getSessionMeta(sessionId);
    // Same tie as approve: this design session must belong to THIS project and user.
    // 404 rather than 403 — an unowned session id should not be confirmable as real.
    if (!session || session.userId !== req.user_id || session.projectId !== req.params.id) {
      return res.status(404).json({ error: 'session_not_found' });
    }
    if (!curriculumDesigner.DESIGN_PHASES.has(session.phase)) {
      return res.status(409).json({ error: 'not_a_design_session', phase: session.phase });
    }
    if (!session.gameplan) {
      // Compile has not finished. Distinct from an EMPTY plan, which renders its own
      // "still being put together" line — here there is genuinely nothing yet.
      return res.status(409).json({ error: 'no_draft' });
    }
    const hydrated = await hydrateDraftForDisplay(session.gameplan, req.params.id);
    return res.json({ plan: gameplanDisplay.renderPlan(hydrated) });
  } catch (err) {
    console.error(`[GET /api/projects/:id/curriculum/plan] failed project=${req.params.id}:`, err.message);
    return res.status(500).json({ error: 'handler_failed' });
  }
});

// POST /api/projects/:id/curriculum/approve — Curriculum Designer (Master Builder
// Phase 1, AC6/F1). Promote a design session's proposed curriculum to the
// project's master gameplan and start teaching. Body: { sessionId } (the
// phase='design' session holding the draft on sessions.gameplan).
app.post('/api/projects/:id/curriculum/approve', requireProjectOwnership, async (req, res) => {
  const sessionId = req.body && req.body.sessionId;
  if (!sessionId || !isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }
  try {
    const session = await db.getSessionMeta(sessionId);
    // Tie the design session to THIS owned project + this user (404, no leak).
    if (!session || session.userId !== req.user_id || session.projectId !== req.params.id) {
      return res.status(404).json({ error: 'session_not_found' });
    }
    // Set-membership, NOT exact-match: the draft lives on the ARCHITECT-phase row
    // ('design_architect') after the two-call split — a `!== 'design'` gate here
    // would 409 every real approval.
    if (!curriculumDesigner.DESIGN_PHASES.has(session.phase)) {
      return res.status(409).json({ error: 'not_a_design_session', phase: session.phase });
    }
    const draft = session.gameplan;
    if (!draft) {
      return res.status(409).json({ error: 'no_draft' });
    }
    // Reassemble the decomposed teaching prose (todo #158). Flag-on: the prose was
    // written in the architect's decompose turn to projects.master_decomposed_source
    // and the draft carries none → splice it in. Flag-off: the draft already carries
    // valid inline prose, so no stored read is needed.
    //
    // Read contract (#187 fix): getProjectDecomposedSource now THROWS on a genuine read
    // error and returns null ONLY when the prose is truly absent. Only READ the stored
    // prose when the DRAFT LACKS it — mirrors PUT /curriculum's blanked-prose gate. This
    // is what keeps flag-off untouched on the ERROR path too: a flag-off draft already
    // has inline prose, so a transient read blip is never consulted and can't 503. Only a
    // prose-less draft (flag-on) needs the read; there, a read ERROR returns a retryable
    // 503 instead of a misleading "curriculum_invalid" (which told the learner their
    // finished design was broken), while a genuine ABSENCE falls through to the promotion
    // gate's 409 (decompose never completed = F2).
    let merged = draft;
    const draftProse = draft.decomposed_source_material;
    // Only the FLAG-ON path stores prose separately, so only it needs the stored read.
    // Gating on the flag keeps flag-off byte-identical INCLUDING the read-error path: a
    // flag-off draft carries inline prose and never consults this read, so a transient
    // blip can't turn into a 503 there (#187 flag-off invariance).
    if (DECOMPOSE_SPLIT_ENABLED && (typeof draftProse !== 'string' || draftProse.trim().length === 0)) {
      let storedProse = null;
      try {
        storedProse = await db.getProjectDecomposedSource(req.params.id);
      } catch (e) {
        console.error(`[approve] decomposed-source read error project=${req.params.id}:`, e.message);
        return res.status(503).json({ error: 'decompose_read_unavailable' });
      }
      if (storedProse != null) merged = { ...draft, decomposed_source_material: storedProse };
      // else: genuinely absent → merged stays the (prose-less) draft → promotion gate 409s.
    }
    // Reassemble the Decomposer's structured decomposition (#195 item 5, Option A). Flag-on
    // the propose draft carries NO decomposition (the Decomposer owns it — emitted + stored
    // in the decompose turn). SAME gating discipline as the prose above: only read when the
    // draft LACKS decomposition (a flag-off draft emits it inline → never consulted, so a
    // blip can't 503 there). A read ERROR → retryable 503; a genuine ABSENCE → the merged
    // draft has no decomposition → validateMasterForPromotion's shape check 409s (decompose
    // never completed). Reads AND cross-checks (curriculum units ⊆ decomposition, no forward
    // deps) happen HERE on the merged whole — the propose validator was shape-only.
    const draftDecomp = merged.decomposition;
    if (DECOMPOSE_SPLIT_ENABLED && !(Array.isArray(draftDecomp) && draftDecomp.length > 0)) {
      let storedDecomp = null;
      try {
        storedDecomp = await db.getProjectDecomposition(req.params.id);
      } catch (e) {
        console.error(`[approve] decomposition read error project=${req.params.id}:`, e.message);
        return res.status(503).json({ error: 'decompose_read_unavailable' });
      }
      if (storedDecomp != null) merged = { ...merged, decomposition: storedDecomp };
      // else: genuinely absent → merged has no decomposition → promotion gate 409s (shape).
    }
    // #258: reassemble the Decomposer's BUILD-LAYER LINKS onto the master, same gating
    // discipline as the decomposition above (only read when the draft lacks them, so a
    // flag-off draft that carries links inline is never overwritten by a stale read).
    // Deliberately NOT symmetric with the decomposition on either absence OR error, and
    // this is the load-bearing choice on this block: `links` is OPTIONAL on the base
    // schema (legacy projects have none), so neither a genuine absence nor a read blip
    // may block promotion. Both fail SOFT — loud log, master promotes without the build
    // layer, and a re-approve reattaches it. Making this a 503 like the decomposition read
    // would mean an unapplied migration 070 turns EVERY approve into a retry loop, which
    // is a far worse failure than a master that is briefly missing an unconsumed layer.
    // AUDIT: revisit when a consumer actually reads master_gameplan.links. Once the
    //        learner-facing build layer depends on it, silent absence stops being cheap
    //        and this should escalate to the 503 posture.
    // The typeof guard is not defensive noise: a db layer without this reader (an older
    // module, or a test double) means "no links to read", NOT a database blip — turning
    // that into a 503 would block approve on an OPTIONAL layer's absence.
    if (DECOMPOSE_SPLIT_ENABLED && !Array.isArray(merged.links)
        && typeof db.getProjectDecompositionLinks === 'function') {
      let storedLinks = null;
      try {
        storedLinks = await db.getProjectDecompositionLinks(req.params.id);
      } catch (e) {
        console.error(`[approve] links read failed (promoting without the build layer) project=${req.params.id}:`, e.message);
      }
      if (Array.isArray(storedLinks)) merged = { ...merged, links: storedLinks };
    }
    // THE LEARNER'S OWN EDITS (#315). Applied here, on the reassembled whole, for the
    // same reason the cross-checks are: the overrides name unit_ids and leaf_keys that
    // only exist once the stored decomposition is merged in. Applying them BEFORE the
    // promotion gate is deliberate — a plan the learner edited into an invalid shape
    // (every movement cut) must be rejected by the same gate as any other invalid plan,
    // not promoted because the edits arrived after the check.
    //
    // The delta is then STRIPPED. It has been applied; leaving it on the promoted master
    // would let a future re-approve apply the same cuts a second time against a re-carved
    // decomposition, where the keys may now mean something else.
    if (merged.learner_plan_overrides) {
      merged = planOverrides.applyOverrides(merged, merged.learner_plan_overrides);
      delete merged.learner_plan_overrides;
    }
    // Promotion gate (F1/F2) — never promote a broken OR prose-less curriculum. A3
    // breaks on empty teaching text, so this re-requires the prose AFTER reassembly
    // (replaces the old validateMaster, which didn't check prose non-emptiness).
    const v = masterGameplanSchema.validateMasterForPromotion(merged);
    if (!v.valid) {
      return res.status(409).json({ error: 'curriculum_invalid', stage: v.stage, errors: v.errors });
    }
    await db.setProjectMasterGameplan({ projectId: req.params.id, gameplan: merged });
    // Fluency word bank (2026-07-17): pre-write the Architect's canonical nodes
    // (branches + leaves) so Fluency Mode has its drill target ready and A5 can
    // ATTACH the learner's production at session close. Written REGARDLESS of
    // FLUENCY_ENCODING_ENABLED (Taylor: the decomposition/prompt is the same, so
    // store it in case the flag flips). scope_id = project_id for a project.
    // AUDIT: best-effort — a word-bank write failure must NOT block the learner
    // from starting the project (the feature is dark; a re-approve/edit rewrites
    // it). TODO(fluency): once the flag is live, promote this to a surfaced
    // failure so a missing word bank doesn't go unnoticed.
    try {
      await db.writeCanonicalFluencyNodes({
        userId: req.user_id,
        scopeId: req.params.id,
        projectId: req.params.id,
        decomposition: merged.decomposition, // flag-off: draft's inline; flag-on (#195 item 5): the Decomposer's reassembled decomposition — same shape either way
        // #288 item 2 — the Architect's per-learner curation. Absent on every
        // master carved before the curator prompt ships (and on any learner with
        // no diagnostic behind them), which is why it defaults to [] downstream
        // rather than being required here.
        droppedLeafKeys: Array.isArray(merged.dropped_leaf_keys) ? merged.dropped_leaf_keys : [],
      });
    } catch (wbErr) {
      console.error(`[approve] canonical word-bank write failed project=${req.params.id}:`, wbErr.message);
    }
    // AC6/AC6a (todo #133): close the design session to a DISTINCT terminal phase,
    // NOT 'closed'. The design step taught no curriculum rung; countClosedSessions
    // filters phase='closed', so closing to 'closed' here would count this session
    // as a taught rung → the first teaching session opens at session_index 2
    // (session 1 skipped). 'design_closed' is terminal but excluded from the count.
    await db.updateSessionPhase({ sessionId, phase: 'design_closed' });
    return res.json({ started: true });
  } catch (err) {
    console.error(`[POST /api/projects/:id/curriculum/approve] failed project=${req.params.id}:`, err.message);
    return res.status(500).json({ error: 'approve_failed' });
  }
});

// POST /api/projects/:id/design/form-intake — Curriculum Designer form-intake
// mode (todo #162). The ALTERNATIVE to the conversational Master-Intake: the
// learner fills the five products in a form; we synthesize the identical
// six-field summary DETERMINISTICALLY (no model call), mint a design session
// already at the ARCHITECT phase with that summary as the intake's final
// assistant turn, and return { sessionId, summary }. The client seeds the
// summary bubble and fires the Architect opener via /api/chat exactly like the
// conversational intake_complete handoff — so the Architect stage runs UNCHANGED.
// Body: { goal (required), sourceEdges?, mastery?, timeline?, designWeight? }.
app.post('/api/projects/:id/design/form-intake', requireProjectOwnership, async (req, res) => {
  // Gate to the designer era — mirrors the /api/chat design routing. Flag off →
  // this mode doesn't exist (the conversational A1→A2 path owns intake).
  if (!CURRICULUM_DESIGNER_ENABLED) {
    return res.status(404).json({ error: 'not_found' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  const body = req.body || {};
  const goal = typeof body.goal === 'string' ? body.goal.trim() : '';
  if (!goal) {
    return res.status(400).json({ error: 'goal_required' }); // F1
  }
  // Bound each field so a form submission can't blow up the transcript / prompt.
  const FIELD_MAX = 4000;
  const fields = {
    goal: body.goal,
    sourceEdges: body.sourceEdges,
    mastery: body.mastery,
    timeline: body.timeline,
    designWeight: body.designWeight,
  };
  for (const [k, v] of Object.entries(fields)) {
    if (v != null && (typeof v !== 'string' || v.length > FIELD_MAX)) {
      return res.status(400).json({ error: `invalid_field_${k}` });
    }
  }

  const summary = curriculumDesigner.buildFormIntakeSummary(fields);
  const sessionId = require('crypto').randomUUID(); // bare UUID = same shape as a conversational design session id
  const testerName = (typeof body.testerName === 'string') ? body.testerName : null;

  // Consent per-account (mirror handleDesignChat's read).
  let consentResearch = false;
  try {
    const prof = await db.getProfile(req.user_id);
    consentResearch = !!(prof && prof.consentResearch);
  } catch (e) { /* default false */ }

  try {
    // 1) Mint the design-session row (mirrors handleDesignChat first-turn mint).
    await db.insertSessionStub({
      sessionId,
      userId: req.user_id,
      isBypassSession: false,
      projectId: req.params.id,
    });
    // 2) Persist the form's turn: the answers as the "user" side, the synthesized
    //    six-field summary as the "assistant" side, tagged master_intake — so
    //    resume replays it and the record shows what the learner entered.
    //    Fire-and-forget (mirrors persistDesignExchange); the awaited phase flip
    //    below is what the Architect routing depends on.
    db.recordChatExchange({
      sessionId,
      testerName,
      consent: consentResearch,
      userContent: '[Design intake submitted via form]',
      assistantContent: summary,
      systemPromptChars: summary.length,
      agent: 'master_intake',
    });
    // 3) Flip to the ARCHITECT phase — the same one-way door intake_complete sets.
    //    From here /api/chat routes every turn to the Architect branch (phase-based,
    //    curriculumDesigner.DESIGN_PHASES membership at the /api/chat dispatch).
    await db.updateSessionPhase({ sessionId, phase: curriculumDesigner.DESIGN_ARCHITECT_PHASE });
  } catch (err) { // F4 — never strand the learner; surfaced, retryable
    console.error(`[form-intake] failed project=${req.params.id}:`, err.message);
    return res.status(500).json({ error: 'form_intake_failed' });
  }

  return res.json({ sessionId, summary });
});

// PUT /api/projects/:id/curriculum — Curriculum Designer edit-after-start
// (AC11-13/F3). The sanctioned master-edit path (PATCH refuses master_gameplan).
// Validates the edited curriculum; rejects a break of dependency-completeness
// so an edit can't silently corrupt the arc; recomputes the project's
// complete-state against the (possibly new) session count.
app.put('/api/projects/:id/curriculum', requireProjectOwnership, async (req, res) => {
  const gameplan = req.body && req.body.gameplan;
  if (!gameplan || typeof gameplan !== 'object') {
    return res.status(400).json({ error: 'gameplan_required' });
  }
  // Reassemble teaching prose (todo #158, F3): the raw-JSON editor could blank
  // decomposed_source_material; if the edit left it empty, stitch the project's stored
  // prose back so an edit can't strip A3's teaching text. A non-empty edited prose is
  // respected (the editor may intentionally revise it). Then the promotion gate
  // re-requires the prose (replaces validateMaster, which didn't check non-emptiness).
  let merged = gameplan;
  const editedProse = gameplan.decomposed_source_material;
  // Flag-gated like approve: only the flag-on path stores prose separately, so only it
  // reads it back. Flag-off stays byte-identical incl. the read-error path (#187).
  if (DECOMPOSE_SPLIT_ENABLED && (typeof editedProse !== 'string' || editedProse.trim().length === 0)) {
    try {
      const stored = await db.getProjectDecomposedSource(req.params.id);
      if (stored != null) merged = { ...gameplan, decomposed_source_material: stored };
    } catch (e) {
      // Read ERROR (helper now throws on a real query error; null = genuinely absent).
      // A transient blip must NOT surface as "curriculum_invalid" — return a retryable
      // 503 so the edit re-tries. Flag-off unaffected: an edited draft normally carries
      // inline prose, so this stored read only runs when the editor blanked it.
      console.error(`[PUT /curriculum] decomposed-source read error project=${req.params.id}:`, e.message);
      return res.status(503).json({ error: 'decompose_read_unavailable' });
    }
  }
  const v = masterGameplanSchema.validateMasterForPromotion(merged);
  if (!v.valid) {
    return res.status(409).json({ error: 'curriculum_invalid', stage: v.stage, errors: v.errors });
  }
  try {
    await db.setProjectMasterGameplan({ projectId: req.params.id, gameplan: merged });
    const arc = Array.isArray(merged.curriculum) ? merged.curriculum : [];
    const closedCount = await db.countClosedSessions({ projectId: req.params.id });
    const projectComplete = isProjectPastLastRung(closedCount, arc);
    return res.json({ updated: true, projectComplete, curriculumRungs: arc.length });
  } catch (err) {
    console.error(`[PUT /api/projects/:id/curriculum] failed project=${req.params.id}:`, err.message);
    return res.status(500).json({ error: 'edit_failed' });
  }
});

// POST /api/projects/:id/source — upload + parse + store a source file.
// Body: multipart/form-data with file
// Server parses via extractText (pdf-parse / mammoth / officeparser),
// stores parsed_text only; raw bytes discarded after parsing.
// Returns: { sourceFileId, filename, parsedTextLength, createdAt }
app.post(
  '/api/projects/:id/source',
  requireProjectOwnership,
  handleUpload,
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'no_file' });
    }
    const filename = req.file.originalname;
    const ext = path.extname(filename).toLowerCase();

    // AUDIT: Projects need text content for A2's gameplan synthesis.
    // Images don't decompose into principle hierarchies — reject them
    // here rather than storing useless parsed_text.
    if (IMAGE_EXTENSIONS.includes(ext)) {
      return res.status(400).json({ error: 'image_files_not_supported_in_projects' });
    }

    try {
      const extracted = await extractText(req.file.buffer, filename);

      // Reject an unusable extraction BEFORE db.createProjectSourceFile.
      // AUDIT: a TRULY empty extraction was already blocked downstream —
      // db.createProjectSourceFile (db.js ~L1894) throws on falsy parsedText,
      // surfacing as 400 parse_or_store_failed with a raw internal message.
      // What is NEW here is (a) the sub-200-char scan-residue case, which used
      // to sail through and store page numbers as the project's source, and
      // (b) a reason the prof can act on instead of an internal error string.
      const unusable = unusableSourceReason(extracted, filename);
      if (unusable) {
        console.log(
          `[POST /api/projects/:id/source] rejected unusable extraction project=${req.params.id} file=${filename} (${(extracted || '').trim().length} chars)`,
        );
        return res.status(400).json({ error: 'no_readable_text', detail: unusable });
      }

      // Boundary-aware + LOUD (2026-07-29). This path used to truncate silently:
      // the response carried no truncation signal at all, so a prof uploading a
      // large deck lost content and was never told. Scott has been hand-chunking
      // large sources — `resumeAt` is what makes that workflow tractable.
      const cut = truncateSourceAtBoundary(extracted, MAX_TEXT_LENGTH);
      const parsedText = cut.text;
      const truncationMessage = truncationNotice(cut, filename);
      if (truncationMessage) {
        console.log(
          `[POST /api/projects/:id/source] ${truncationMessage} (boundary=${cut.boundary})`,
        );
      }

      const mimeType = req.file.mimetype || 'application/octet-stream';

      const result = await db.createProjectSourceFile({
        projectId: req.params.id,
        filename,
        mimeType,
        parsedText,
      });

      // MAP-REDUCE (migration 062): a source change invalidates any in-flight
      // chunked decompose. The plan is computed once from the source and reused
      // across chunk turns, so leaving stale progress would stitch units derived
      // from the OLD source onto boundaries computed for it — while the later
      // chunks read the new one. Clearing makes the next design turn re-plan.
      // Fire-and-forget + fail-soft: a failed clear must never fail the upload.
      db.clearDecomposeProgress(req.params.id).catch((e) => {
        console.error('[decompose-progress] clear after source upload failed:', e.message);
      });

      // #256 — WARM START. The project now has its source, so the Decomposer can carve
      // it immediately, from the source alone, before the learner ever opens Intake.
      // Debounced (a multi-file upload is one burst, not N carves) and fire-and-forget:
      // it must never delay or fail this upload response, and if it never completes the
      // Architect-stage gate still carves on demand exactly as it does today.
      decomposeRunner.scheduleProjectDecompose({
        projectId: req.params.id,
        userId: req.user_id,
        deps: buildDesignerDeps(null),   // published prompts, never a dev draft — no browser here
      });

      // Template-sync: if this project is a course-item template, drop
      // zero-session student copies so they re-instantiate with the new
      // source file on next access.
      if (req.project && req.project.isTemplate) {
        db.deleteZeroSessionCopiesByTemplate(req.params.id).catch((e) => {
          console.error('[template-sync] POST source background sync failed:', e.message);
        });
      }

      res.json({
        sourceFileId: result.sourceFileId,
        filename,
        parsedTextLength: result.parsedTextLength,
        createdAt: result.createdAt,
        truncated: cut.truncated,
        ...(cut.truncated
          ? {
              truncationMessage,
              totalChars: cut.totalChars,
              droppedChars: cut.droppedChars,
              lastSectionKept: cut.lastKept,
              resumeAt: cut.resumeAt,
            }
          : {}),
      });
    } catch (err) {
      // THE TRACE (PILOT blocker #1) — extension included so a refusal is
      // diagnosable. See the matching block in /api/probe/v2/configure.
      const failedExt = path.extname(filename || '').toLowerCase() || '(none)';
      console.error(
        `[POST /api/projects/:id/source] parse/store failed project=${req.params.id} file=${filename} ext=${failedExt} code=${err.code || 'parser_error'}:`,
        err.message,
      );
      // An unsupported file type is the uploader's to fix and gets the sentence
      // saying how. Anything else is internal — its message stays in the log
      // above rather than going back over the wire.
      if (err.code === 'unsupported_file_type') {
        return res.status(400).json({ error: 'could_not_read_file', detail: err.detail });
      }
      res.status(400).json({ error: 'parse_or_store_failed' });
    }
  },
);

// GET /api/projects/:id/source — list source files for a project.
app.get('/api/projects/:id/source', requireProjectOwnership, async (req, res) => {
  const files = await db.listProjectSourceFiles(req.params.id);
  if (files === null) {
    return res.status(500).json({ error: 'list_failed' });
  }
  res.json({ files });
});

// DELETE /api/projects/:id/source/:fileId — delete one source file.
app.delete('/api/projects/:id/source/:fileId', requireProjectOwnership, async (req, res) => {
  try {
    const result = await db.deleteProjectSourceFile({
      projectId: req.params.id,
      fileId: req.params.fileId,
    });
    if (!result.deleted) {
      return res.status(404).json({ error: 'file_not_found' });
    }
    // Template-sync: same as POST source — propagate the source-file change
    // to zero-session copies via lazy rebuild on next student access.
    if (req.project && req.project.isTemplate) {
      db.deleteZeroSessionCopiesByTemplate(req.params.id).catch((e) => {
        console.error('[template-sync] DELETE source background sync failed:', e.message);
      });
    }
    res.json({ deleted: true });
  } catch (err) {
    console.error(
      `[DELETE /api/projects/:id/source/:fileId] failed file=${req.params.fileId}:`,
      err.message,
    );
    res.status(500).json({ error: 'delete_failed' });
  }
});

// POST /api/projects/:id/probe — opt a project into its OWN probe (migration 040,
// plan §2.1). Decomposes the project's uploaded material into a probe and links it
// to the project. Async like /configure: 202 + fire-and-forget decompose; the
// client polls GET /api/probe/v2/material/:materialId/status until published/failed.
//   - learner project  → autoPublish (no professor to review)
//   - professor template → stops at 'ready'; the prof reviews + publishes (PUT/POST publish)
//   - student copy → 409: copies INHERIT the template's probe at instantiation (§2.6),
//     they never self-decompose (would break anti-gaming + auto-publish an answer key)
app.post('/api/projects/:id/probe', requireProjectOwnership, async (req, res) => {
  try {
    const proj = req.project;   // ownership already checked; has courseId, isTemplate, probeMaterialId
    const kind = probeOnProject.classifyProjectProbe({ courseId: proj.courseId, isTemplate: proj.isTemplate });
    if (kind === 'student_copy') {
      return res.status(409).json({ error: 'copy_inherits_probe' });
    }
    // Idempotency — no double-mint. EXCEPT when the existing material FAILED: a
    // failed probe does not gate the project, so a flat 409 here left the learner
    // with no route back to the diagnostic they opted into (intent-check 2026-07-31).
    // The professor path has a re-configure UI; the learner path had nothing. A
    // failed material is terminal (runDecomposeJob only reaches it after all 3
    // attempts, or on a persist failure), so re-minting can't race a live job.
    // Read failure → treat as "exists" and 409, the pre-existing conservative answer.
    let inheritedProbeConfig = null;   // set only on the re-mint-after-failure path
    if (proj.probeMaterialId) {
      let existingStatus = null;
      try {
        const st = await db.getProbeMaterialStatusById(proj.probeMaterialId);
        existingStatus = st ? st.status : null;
        // Carry the ORIGINAL mode into the retry. An absent mode below means "base
        // Prober", so a retry that dropped it would silently hand the learner a
        // generic probe instead of the Gap-Finder / Pre-Test they picked. The
        // request may still override it; this only fills a blank.
        if (existingStatus === 'failed' && st && st.config) inheritedProbeConfig = st.config;
      } catch (err) {
        console.error(`[projects/probe] status read failed project=${req.params.id}:`, err && err.message);
        return res.status(409).json({ error: 'probe_already_exists' });
      }
      if (existingStatus !== 'failed') {
        return res.status(409).json({ error: 'probe_already_exists' });
      }
      // AUDIT: the failed material is left in place rather than deleted — setProjectProbe
      // below repoints the project at the new one, so the old row is an inert orphan. NOT
      // deleted on purpose: delete is owner-scoped but a template's probe can be INHERITED
      // by student copies (db.js:3791 copies probe_material_id), and reaping a row another
      // project points at is a worse failure than leaving a dead row behind. Only reachable
      // via an actual decompose failure, so accumulation is bounded by how often that happens.
      console.log(`[projects/probe] re-minting after a failed probe project=${req.params.id} old=${proj.probeMaterialId}`);
    }
    const sourceText = await db.getProjectSourceText(req.params.id);
    if (!sourceText || !sourceText.trim()) {
      return res.status(400).json({ error: 'no_source_material' });      // spec failure 9
    }
    // Probe MODE (Taylor 2026-07-27): the creator picks Gap-Finder / Pre-Test at
    // project creation (ruling C: the UI forces a pick — no default). Stored in
    // probe_config.mode, which handleProbeV2Chat + the Scorer treat as
    // authoritative. Validate-if-present: absent mode is allowed (older/cached
    // clients → base Prober, today's behavior); a PRESENT-but-junk mode is a 400
    // so a typo can't silently downgrade the probe to base.
    const { mode, gapfinderTargetAreas } = req.body || {};
    // 'lecture' is accepted ONLY while LECTURE_MODE_ENABLED is on (spec A8). With the
    // flag off it falls through to the same 400 as any junk value, so a client that
    // knows the literal still cannot create a lecture material in production.
    const modeIsLecture = mode === 'lecture' && LECTURE_MODE_ENABLED;
    if (mode !== undefined && mode !== null && mode !== 'gapfinder' && mode !== 'pretest' && !modeIsLecture) {
      return res.status(400).json({ error: 'invalid_probe_mode' });
    }
    // Default to the failed material's config on a retry (null on a first mint), so
    // a retry that omits the mode keeps the probe the learner originally chose
    // instead of silently falling back to the base Prober. An explicit mode in the
    // request still wins — the block below overwrites this outright.
    let probeConfig = inheritedProbeConfig;
    if (mode) {
      probeConfig = { mode };
      // Gap-Finder scan size (#185 W22a key): optional stepper value. Integer
      // 1–10 or rejected — never coerced, never stored out of range.
      if (mode === 'gapfinder' && gapfinderTargetAreas !== undefined && gapfinderTargetAreas !== null) {
        if (!Number.isInteger(gapfinderTargetAreas) || gapfinderTargetAreas < 1 || gapfinderTargetAreas > 10) {
          return res.status(400).json({ error: 'invalid_gapfinder_target_areas' });
        }
        probeConfig.gapfinder_target_areas = gapfinderTargetAreas;
      }
    }
    // reportMode 'none' at mint: a learner project has no prof audience; a template's
    // a professor material is pinned to PROF_MATERIAL_REPORT_MODE at create instead.
    const materialId = await db.createProbeMaterial({
      ownerUserId: req.user_id,
      projectId: req.params.id,
      title: proj.name,
      reportMode: 'none',
      courseId: null,   // reached via project_id, NOT the legacy course_id fork — must stay null
      probeConfig,
    });
    // AUDIT: not transactional + the probe_already_exists guard above is check-then-act
    // (TOCTOU). Two concurrent POSTs (double-click) can both pass, mint two materials,
    // and last-write-wins the link → one orphan material + a wasted 2nd decompose.
    // Low severity: server-only, never reachable by a learner, cascades on project
    // delete, project ends pointing at one valid material. NOTED + deferred (Taylor
    // 2026-06-25) — UI debounces the button; harden with a conditional claim
    // (link WHERE probe_material_id IS NULL, loser deletes its material) if it recurs.
    await db.setProjectProbe(req.params.id, req.user_id, { probeOptIn: true, probeMaterialId: materialId });
    const autoPublish = (kind === 'learner');   // learner publishes immediately; template waits for prof review
    // Fire-and-forget — NOT awaited. The .catch is mandatory (unawaited rejection =
    // unhandledRejection); runDecomposeJob marks 'failed' on expected paths.
    // probeConfig rides along so the job can fill in the derived Gap-Finder scan
    // size once the decomposition exists (#210).
    runDecomposeJob(materialId, req.user_id, sourceText, {
      autoPublish, probeConfig, draftsOptedIn: browserOptedIntoDrafts(req),
    }).catch((err) => {
      console.error(`[projects/probe] job crashed project=${req.params.id} material=${materialId}:`, err && err.message);
    });
    return res.status(202).json({ ok: true, materialId, status: 'decomposing' });
  } catch (err) {
    console.error(`[projects/probe] failed project=${req.params.id}:`, err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// =====================================================================
// Courses API — prof-owned course containers (migration 016)
// =====================================================================
// Slice 1: create a course + list "courses you manage or are enrolled in".
// All endpoints require auth (req.user_id from JWT middleware). Ownership
// for :id-scoped course endpoints will use a requireCourseOwnership
// middleware in a later slice (mirrors requireProjectOwnership).

// Human-typeable join code: uppercase, no confusable chars (no I/O/0/1/L).
// 6 chars over a 32-char alphabet ≈ 1B combos — collisions are vanishingly
// rare, but the create endpoint retries on the UNIQUE-violation anyway.
function generateJoinCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

// POST /api/courses — create a course owned by the current user.
// Body: { title: string (required), description?: string }
// Returns: { courseId, joinCode, createdAt }
app.post('/api/courses', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  const body = req.body || {};
  if (!body.title || typeof body.title !== 'string' || body.title.trim().length === 0) {
    return res.status(400).json({ error: 'title_required' });
  }
  if (body.title.length > 200) {
    return res.status(400).json({ error: 'title_too_long' });
  }
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== 'string') {
      return res.status(400).json({ error: 'description_must_be_string' });
    }
    if (body.description.length > 4000) {
      return res.status(400).json({ error: 'description_too_long' });
    }
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }

  // Generate a unique join code, retrying on the rare collision (the
  // join_code UNIQUE constraint rejects dupes with PG code 23505).
  const MAX_TRIES = 5;
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    try {
      const result = await db.createCourse({
        userId: req.user_id,
        title: body.title.trim(),
        description: body.description ? body.description.trim() : null,
        joinCode: generateJoinCode(),
      });
      return res.json({
        courseId: result.courseId,
        joinCode: result.joinCode,
        createdAt: result.createdAt,
      });
    } catch (err) {
      if (err.code === '23505' && attempt < MAX_TRIES - 1) {
        continue;  // join_code collision — regenerate and retry
      }
      console.error(`[POST /api/courses] failed user=${req.user_id}:`, err.message);
      return res.status(500).json({ error: 'create_failed' });
    }
  }
});

// GET /api/courses — list courses the user manages or is enrolled in.
app.get('/api/courses', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  const courses = await db.listCoursesForUser(req.user_id);
  if (courses === null) {
    return res.status(500).json({ error: 'failed_to_list_courses' });
  }
  return res.json({ courses });
});

// POST /api/courses/join — enroll the current user in a course by join code.
// Body: { code: string }
// Returns: { courseId, title, alreadyEnrolled, alreadyManager }
// AUDIT: not rate-limited yet. Join codes are 6 chars over a 31-char
// alphabet (~887M combos), so enumeration is impractical, but a
// express-rate-limit guard on this route is a cheap follow-up hardening.
app.post('/api/courses/join', async (req, res) => {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  const body = req.body || {};
  if (!body.code || typeof body.code !== 'string' || body.code.trim().length === 0) {
    return res.status(400).json({ error: 'code_required' });
  }
  if (body.code.length > 32) {
    return res.status(400).json({ error: 'code_too_long' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  try {
    const result = await db.enrollByCode({ userId: req.user_id, code: body.code });
    if (!result.success) {
      if (result.reason === 'code_not_found') {
        return res.status(404).json({ error: 'code_not_found' });
      }
      return res.status(500).json({ error: 'join_failed' });
    }
    return res.json({
      courseId: result.courseId,
      title: result.title,
      alreadyEnrolled: !!result.alreadyEnrolled,
      alreadyManager: !!result.alreadyManager,
    });
  } catch (err) {
    console.error(`[POST /api/courses/join] failed user=${req.user_id}:`, err.message);
    return res.status(500).json({ error: 'join_failed' });
  }
});

// Middleware: verify the authenticated user OWNS the course in :id. Mirrors
// requireProjectOwnership (Pattern B). 404 (not 403) on mismatch — don't leak
// existence of foreign courses. On success, attaches req.course and continues.
// ✅ COLD-READ VERIFIED 2026-05-29 (ownership middleware — mirrors requireProjectOwnership)
async function requireCourseOwnership(req, res, next) {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  const courseId = req.params.id;
  if (!courseId) {
    return res.status(400).json({ error: 'missing_course_id' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  try {
    const course = await db.getCourseForOwner(req.user_id, courseId);
    if (!course) {
      return res.status(404).json({ error: 'course_not_found' });
    }
    req.course = course;
    next();
  } catch (err) {
    console.error(
      `[requireCourseOwnership] failed user=${req.user_id} course=${courseId}:`,
      err.message,
    );
    return res.status(500).json({ error: 'course_lookup_failed' });
  }
}

// GET /api/courses/:id — course detail + configured items (manager view).
app.get('/api/courses/:id', requireCourseOwnership, async (req, res) => {
  const items = await db.listCourseItems(req.course.id);
  if (items === null) {
    return res.status(500).json({ error: 'failed_to_list_items' });
  }
  return res.json({
    course: {
      id: req.course.id,
      title: req.course.title,
      description: req.course.description,
      joinCode: req.course.join_code,
      createdAt: req.course.created_at,
    },
    items,
  });
});

// PATCH /api/courses/:id — edit course title / description.
app.patch('/api/courses/:id', requireCourseOwnership, async (req, res) => {
  const body = req.body || {};
  const fields = {};
  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || body.title.trim().length === 0) {
      return res.status(400).json({ error: 'title_empty_or_invalid' });
    }
    if (body.title.length > 200) return res.status(400).json({ error: 'title_too_long' });
    fields.title = body.title.trim();
  }
  if (body.description !== undefined) {
    if (body.description !== null && typeof body.description !== 'string') {
      return res.status(400).json({ error: 'description_must_be_string' });
    }
    if (typeof body.description === 'string' && body.description.length > 4000) {
      return res.status(400).json({ error: 'description_too_long' });
    }
    fields.description = body.description ? body.description.trim() : null;
  }
  if (Object.keys(fields).length === 0) {
    return res.status(400).json({ error: 'no_fields_to_update' });
  }
  try {
    const result = await db.updateCourse({ ownerId: req.user_id, courseId: req.course.id, fields });
    return res.json({ updated: result.updated });
  } catch (err) {
    console.error(`[PATCH /api/courses/:id] failed course=${req.course.id}:`, err.message);
    return res.status(500).json({ error: 'update_failed' });
  }
});

// DELETE /api/courses/:id — delete a course (templates cleaned up, student
// copies detached + preserved per migration 016 deletion semantics).
app.delete('/api/courses/:id', requireCourseOwnership, async (req, res) => {
  try {
    const result = await db.deleteCourse({ ownerId: req.user_id, courseId: req.course.id });
    if (!result.deleted) {
      return res.status(404).json({ error: 'course_not_found' });
    }
    return res.json({ deleted: true });
  } catch (err) {
    console.error(`[DELETE /api/courses/:id] failed course=${req.course.id}:`, err.message);
    return res.status(500).json({ error: 'delete_failed' });
  }
});

// POST /api/courses/:id/items — add a course item (template project).
// Body: { name (required), item_type ('project'|'standalone'), scope_description?, unlock_at? }
app.post('/api/courses/:id/items', requireCourseOwnership, async (req, res) => {
  const body = req.body || {};
  if (!body.name || typeof body.name !== 'string' || body.name.trim().length === 0) {
    return res.status(400).json({ error: 'name_required' });
  }
  if (body.name.length > 200) {
    return res.status(400).json({ error: 'name_too_long' });
  }
  if (body.item_type !== undefined && body.item_type !== 'project' && body.item_type !== 'standalone') {
    return res.status(400).json({ error: 'invalid_item_type' });
  }
  if (body.scope_description !== undefined && body.scope_description !== null) {
    if (typeof body.scope_description !== 'string') {
      return res.status(400).json({ error: 'scope_description_must_be_string' });
    }
    if (body.scope_description.length > 4000) {
      return res.status(400).json({ error: 'scope_description_too_long' });
    }
  }
  // unlock_at: optional. Accept an ISO string or null/empty; validate parseable.
  let unlockAt = null;
  if (body.unlock_at !== undefined && body.unlock_at !== null && body.unlock_at !== '') {
    const t = Date.parse(body.unlock_at);
    if (Number.isNaN(t)) {
      return res.status(400).json({ error: 'invalid_unlock_at' });
    }
    unlockAt = new Date(t).toISOString();
  }
  try {
    const result = await db.createCourseItem({
      ownerId: req.user_id,
      courseId: req.course.id,
      name: body.name.trim(),
      itemType: body.item_type || 'project',
      scopeDescription: body.scope_description ? body.scope_description.trim() : null,
      unlockAt,
    });
    return res.json({ itemId: result.itemId, createdAt: result.createdAt });
  } catch (err) {
    console.error(`[POST /api/courses/:id/items] failed course=${req.course.id}:`, err.message);
    return res.status(500).json({ error: 'create_item_failed' });
  }
});

// PATCH /api/courses/:id/items/:itemId — edit a course item.
app.patch('/api/courses/:id/items/:itemId', requireCourseOwnership, async (req, res) => {
  const body = req.body || {};
  const fields = {};
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || body.name.trim().length === 0) {
      return res.status(400).json({ error: 'name_empty_or_invalid' });
    }
    fields.name = body.name.trim();
  }
  if (body.scope_description !== undefined) {
    if (body.scope_description !== null && typeof body.scope_description !== 'string') {
      return res.status(400).json({ error: 'scope_description_must_be_string' });
    }
    fields.scopeDescription = body.scope_description ? body.scope_description.trim() : null;
  }
  if (body.item_type !== undefined) {
    if (body.item_type !== 'project' && body.item_type !== 'standalone') {
      return res.status(400).json({ error: 'invalid_item_type' });
    }
    fields.itemType = body.item_type;
  }
  if (body.unlock_at !== undefined) {
    if (body.unlock_at === null || body.unlock_at === '') {
      fields.unlockAt = null;
    } else {
      const t = Date.parse(body.unlock_at);
      if (Number.isNaN(t)) {
        return res.status(400).json({ error: 'invalid_unlock_at' });
      }
      fields.unlockAt = new Date(t).toISOString();
    }
  }
  if (Object.keys(fields).length === 0) {
    return res.status(400).json({ error: 'no_fields_to_update' });
  }
  try {
    const result = await db.updateCourseItem({
      courseId: req.course.id,
      itemId: req.params.itemId,
      fields,
    });
    if (!result.updated) {
      return res.status(404).json({ error: 'item_not_found' });
    }
    // Template-sync: nuke any zero-session student copies of this template
    // so the next student access rebuilds them from the new template state.
    // Best-effort; failure is logged inside the helper and doesn't fail the
    // endpoint (the prof's edit already succeeded).
    db.deleteZeroSessionCopiesByTemplate(req.params.itemId).catch((e) => {
      console.error('[template-sync] PATCH item background sync failed:', e.message);
    });
    return res.json({ updated: true });
  } catch (err) {
    console.error(
      `[PATCH /api/courses/:id/items/:itemId] failed course=${req.course.id} item=${req.params.itemId}:`,
      err.message,
    );
    return res.status(500).json({ error: 'update_item_failed' });
  }
});

// DELETE /api/courses/:id/items/:itemId — delete a course item.
app.delete('/api/courses/:id/items/:itemId', requireCourseOwnership, async (req, res) => {
  try {
    const result = await db.deleteCourseItem({
      courseId: req.course.id,
      itemId: req.params.itemId,
    });
    if (!result.deleted) {
      return res.status(404).json({ error: 'item_not_found' });
    }
    return res.json({ deleted: true });
  } catch (err) {
    console.error(
      `[DELETE /api/courses/:id/items/:itemId] failed course=${req.course.id} item=${req.params.itemId}:`,
      err.message,
    );
    return res.status(500).json({ error: 'delete_item_failed' });
  }
});

// =====================================================================
// Courses — student-facing view + start (migration 016, slice 3)
// =====================================================================
// Two access-control layers coexist for course endpoints:
//   - requireCourseOwnership (slice 2): manager-only (config view, mutations)
//   - requireCourseAccess (slice 3): owner OR enrolled (student view, start)
// Both 404 on miss, never 403 — no existence leak.

// Middleware: verify the user has ACCESS to the course (owner OR enrolled).
// Attaches req.course and req.isCourseOwner. 404 (not 403) on no access.
// ✅ COLD-READ VERIFIED 2026-05-29 (owner-or-enrolled access middleware — 404 on no access)
async function requireCourseAccess(req, res, next) {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  const courseId = req.params.id;
  if (!courseId) {
    return res.status(400).json({ error: 'missing_course_id' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  try {
    const course = await db.getCourseLight(courseId);
    if (!course) {
      return res.status(404).json({ error: 'course_not_found' });
    }
    const isOwner = course.owner_id === req.user_id;
    if (!isOwner) {
      const enrolled = await db.isEnrolledIn(req.user_id, courseId);
      if (!enrolled) {
        // Same opaque 404 as a missing course — don't leak existence.
        return res.status(404).json({ error: 'course_not_found' });
      }
    }
    req.course = course;
    req.isCourseOwner = isOwner;
    next();
  } catch (err) {
    console.error(
      `[requireCourseAccess] failed user=${req.user_id} course=${courseId}:`,
      err.message,
    );
    return res.status(500).json({ error: 'course_access_check_failed' });
  }
}

// GET /api/courses/:id/student-view — course + items + per-user copy status.
// Accessible to enrolled students AND the owner (for "Preview as student").
app.get('/api/courses/:id/student-view', requireCourseAccess, async (req, res) => {
  const view = await db.getCourseStudentView(req.user_id, req.course.id);
  if (!view) {
    return res.status(500).json({ error: 'failed_to_load_view' });
  }
  return res.json(view);
});

// POST /api/courses/:id/items/:itemId/start — get-or-create the user's copy
// of this item and return its projectId so the frontend can redirect to
// /?projectId=<copyId>. Enforces the unlock gate (owner bypasses).
//
// 423 Locked = item exists but isn't unlocked yet (with the unlockAt time
// for the UI to message). 404 = item doesn't exist in this course (or you
// don't have access).
// ✅ COLD-READ VERIFIED 2026-05-29 (unlock gate w/ owner bypass; 423 Locked w/ unlockAt; get-or-create copy)
app.post('/api/courses/:id/items/:itemId/start', requireCourseAccess, async (req, res) => {
  const itemId = req.params.itemId;
  if (!itemId) {
    return res.status(400).json({ error: 'missing_item_id' });
  }
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'db_unavailable' });
  }
  try {
    // Scoped template load (course_id + is_template guards).
    const template = await db.getCourseTemplateItem(req.course.id, itemId);
    if (!template) {
      return res.status(404).json({ error: 'item_not_found' });
    }
    // Unlock gate — owner always bypasses (so the prof can preview anytime).
    if (!req.isCourseOwner && template.unlock_at) {
      const unlockTime = new Date(template.unlock_at).getTime();
      if (Number.isFinite(unlockTime) && unlockTime > Date.now()) {
        return res.status(423).json({ error: 'locked', unlockAt: template.unlock_at });
      }
    }
    // Get-or-create the user's copy (copies parsed source files).
    const result = await db.getOrCreateStudentCopy({
      userId: req.user_id,
      templateProjectId: itemId,
    });
    if (!result.copyId) {
      return res.status(404).json({ error: result.reason || 'instantiation_failed' });
    }
    return res.json({ copyId: result.copyId, created: !!result.created });
  } catch (err) {
    console.error(
      `[POST /api/courses/:id/items/:itemId/start] failed course=${req.course.id} item=${itemId}:`,
      err.message,
    );
    return res.status(500).json({ error: 'start_failed' });
  }
});

// ---------------------------------------------
// POST /api/redeem-code — bypass + credit code redemption
//
// Body: { code: string }
// Auth: required (must be signed in to associate code with account).
// Backed by db.atomicRedeemCode → atomic_redeem_code() in migration 006.
// Race-safe via row-locked UPDATE in the SQL function.
//
// Response shapes:
//   200 { success: true, grantType: 'bypass', code: '...' }
//   200 { success: true, grantType: 'credits', creditsAdded: 5, code: '...' }
//   400 { error: 'missing_code' }
//   401 { error: 'sign_in_required' }
//   404 { error: 'code_invalid_or_redeemed' }
//   500 { error: 'redemption_failed' }
//
// AUDIT: 404 on invalid/already-redeemed (not 403/400) so we don't leak
// existence of codes — same defense pattern as /api/my-sessions/:id.
// ---------------------------------------------
app.post('/api/redeem-code', async (req, res) => {
  try {
    if (!req.user_id) {
      return res.status(401).json({ error: 'sign_in_required' });
    }
    const { code } = req.body || {};
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ error: 'missing_code' });
    }
    const result = await db.atomicRedeemCode({ userId: req.user_id, code });
    if (!result.success) {
      // Distinct error paths so the frontend can show clear messages:
      //   - code_invalid_or_redeemed: code doesn't exist, max_redemptions reached,
      //     or other "no slot available" condition
      //   - already_redeemed_by_user: this user already redeemed this code once
      //     (multi-use codes still enforce per-user single-redemption via the
      //     UNIQUE(code, user_id) constraint on code_redemptions)
      if (result.reason === 'code_invalid_or_redeemed') {
        return res.status(404).json({ error: 'code_invalid_or_redeemed' });
      }
      if (result.reason === 'already_redeemed_by_user') {
        return res.status(409).json({ error: 'already_redeemed_by_user' });
      }
      console.error(`[redeem-code] failed user=${req.user_id} reason=${result.reason}`);
      return res.status(500).json({ error: 'redemption_failed' });
    }
    // AUDIT: allow-list logging — log grant_type + user_id + code, never any
    // PII. Code is intentionally logged so ops can audit "which codes are
    // actually being redeemed" without joining tables manually.
    const grantType = result.grant_type;
    const creditsAdded = result.credits_added;
    console.log(`[redeem-code] user_id=${req.user_id} code=${code.trim().toUpperCase()} grant_type=${grantType}${creditsAdded ? ` credits_added=${creditsAdded}` : ''}`);
    // Cohort tagging — best-effort post-success hook (migration 020). The
    // RPC already committed credits/bypass atomically; if cohort copy fails
    // here we log + continue rather than failing the request (the user got
    // what they redeemed; backfill manually via Supabase if a participant
    // reports they're not in the cohort). Non-cohort codes short-circuit
    // on the optional-chain check, costing one extra SELECT and no UPDATE.
    try {
      const codeMetadata = await db.getBypassCodeMetadata(code);
      if (codeMetadata?.cohort) {
        await db.setExperimentCohort(req.user_id, codeMetadata.cohort);
        console.log(`[redeem-code] cohort_tagged user_id=${req.user_id} cohort=${codeMetadata.cohort}`);
      }
    } catch (cohortErr) {
      // AUDIT: deliberate swallow — redemption already succeeded; don't
      // fail the user-facing response over a cohort-tagging hiccup.
      console.error(`[redeem-code] cohort_tag_failed user=${req.user_id}:`, cohortErr.message);
    }
    const payload = { success: true, grantType };
    if (creditsAdded) payload.creditsAdded = creditsAdded;
    return res.status(200).json(payload);
  } catch (err) {
    console.error('[redeem-code] unhandled error:', err.message);
    return res.status(500).json({ error: 'redemption_failed' });
  }
});

// =============================================================================
// Probe + taste-first endpoints (2026-06-03)
// =============================================================================
// See probe_taste_first_design.md for the state machine + intent.
// Auth-gated. Cohort tag (if any) read from profiles.experiment_cohort for
// funnel-event metadata; users without a cohort tag get cohort='organic' so
// non-experiment traffic is still measurable.
//
// Endpoints:
//   POST /api/probe/click-close-first-gap — CTA on the probe_report page
//   POST /api/probe/force-finish          — user-clicked finish during probe_triage (option β: backend one-shot)
//   POST /api/experiment/event            — generic funnel logger (view_offer, click_start, decline)
//   POST /api/me/set-cohort               — frontend tags new signups via signup URL query param
// =============================================================================

// ---------------------------------------------
// POST /api/probe/click-close-first-gap
// Frontend calls this when user clicks "Close first gap with Summit" on the
// probe_report screen. Transitions phase to taste_loop, logs funnel event.
// NO credit decrement — Probe + first taste are free (freemium model 2026-06-03).
// ---------------------------------------------
app.post('/api/probe/click-close-first-gap', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { sessionId } = req.body || {};
    if (!sessionId || !isValidSessionId(sessionId)) {
      return res.status(400).json({ error: 'invalid_session_id' });
    }
    const session = await db.getSessionMeta(sessionId);
    if (!session) return res.status(404).json({ error: 'session_not_found' });
    // AUDIT: 404 (not 403) on cross-user — same defense pattern as /api/my-sessions/:id.
    if (session.userId !== req.user_id) return res.status(404).json({ error: 'session_not_found' });
    if (session.phase !== 'probe_report') {
      return res.status(409).json({ error: 'wrong_phase', phase: session.phase });
    }
    // Cohort hardcoded to 'probe' for ALL probe-flow events. Experiment 1
    // participants are distinguished at query time via JOIN on
    // profiles.experiment_cohort, not at event-write time.
    const cohort = 'probe';
    await db.updateSessionPhase({ sessionId, phase: 'taste_loop' });
    await db.recordExperimentEvent({
      userId: req.user_id,
      cohort,
      eventType: 'click_close_first_gap',
      sessionId,
    });
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('[probe/click-close-first-gap] unhandled error:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// ---------------------------------------------
// POST /api/probe/force-finish
// User clicked the finish button mid-Probe. Option β implementation: backend
// runs a one-shot call to agent_probe_triage with a force-finish suffix that
// instructs the model to call produce_probe_report immediately. Same
// persistence + phase transition + event logging as the streamed end-of-
// probe path in probe-chat.js.
// ---------------------------------------------
app.post('/api/probe/force-finish', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { sessionId, messages } = req.body || {};
    if (!sessionId || !isValidSessionId(sessionId)) {
      return res.status(400).json({ error: 'invalid_session_id' });
    }
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'messages_required' });
    }
    const session = await db.getSessionMeta(sessionId);
    if (!session) return res.status(404).json({ error: 'session_not_found' });
    if (session.userId !== req.user_id) return res.status(404).json({ error: 'session_not_found' });
    if (session.phase !== 'probe_triage') {
      return res.status(409).json({ error: 'wrong_phase', phase: session.phase });
    }

    // Load probe-triage prompt + append force-finish suffix.
    const promptPath = path.join(__dirname, 'prompts', 'agent_probe_triage.md');
    const basePrompt = fs.readFileSync(promptPath, 'utf8');
    const systemPrompt = basePrompt + `\n\n=== FORCE-FINISH INSTRUCTION ===\nThe learner has clicked the finish button. You MUST call \`produce_probe_report\` NOW with the gaps text summarizing what surfaced from the conversation so far. Do not output any further text or further questions. Do not ask whether they're sure. Call the tool immediately.`;

    const tool = {
      name: 'produce_probe_report',
      description: 'Produce the Probe Mode report (forced finish path).',
      input_schema: PROBE_REPORT_TOOL_SCHEMA,
    };
    const response = await callModelWithTool(systemPrompt, messages, tool, {
      tool_choice: { type: 'tool', name: 'produce_probe_report' },
      endpoint: 'probe-report',
      sessionId,
    });

    // Extract + validate tool_use input.
    const toolUseBlock = response && response.content && response.content.find(b => b.type === 'tool_use');
    if (!toolUseBlock || !toolUseBlock.input) {
      console.error('[probe/force-finish] no tool_use in response');
      return res.status(502).json({ error: 'force_finish_failed' });
    }
    if (!validateProbeReportFn(toolUseBlock.input)) {
      console.error('[probe/force-finish] schema validation failed:', JSON.stringify(validateProbeReportFn.errors));
      return res.status(502).json({ error: 'invalid_report' });
    }

    await db.setProbeReport(sessionId, toolUseBlock.input);
    await db.updateSessionPhase({ sessionId, phase: 'probe_report' });
    // Cohort hardcoded to 'probe' for ALL probe-flow events. Experiment 1
    // participants are distinguished at query time via JOIN on
    // profiles.experiment_cohort, not at event-write time.
    const cohort = 'probe';
    await db.recordExperimentEvent({
      userId: req.user_id,
      cohort,
      eventType: 'viewed_report',
      sessionId,
      metadata: { turn_count: messages.length, forced: true },
    });
    return res.status(200).json({ ok: true, gaps: toolUseBlock.input.gaps });
  } catch (err) {
    console.error('[probe/force-finish] unhandled error:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// ---------------------------------------------
// POST /api/experiment/event
// Generic funnel-event logger. Frontend hits this for view_offer / click_start
// / decline / abandoned events. Cohort is read from the user's profile —
// untagged users get cohort='organic' so non-experiment Probe traffic is also
// measurable. 'paid' is NOT accepted here (Stripe webhook is source of truth).
// ---------------------------------------------
// ============================================================
// Probe v2 — close (end_probe / finish) + result endpoints (migration 028)
// ============================================================
//
// buildProbeScoringDeps assembles the db-backed deps for runScoringTrigger.
// getPayload resolves the session's material_id → cached Decomposer payload;
// runScorer binds the Scorer prompt (hot-reloaded) + the emit_reports validator
// onto callModelWithTool. The gates (auth/owner/phase) live in the handlers.
// `req` is required: the Scorer prompt is cookie-gated like every other learner-
// facing prompt, so a saved agent_scorer draft only grades the opted-in browser's
// own probes. Both call sites are inside a request (the chat-turn auto-close and
// POST /api/probe/v2/finish), so there is always a req to read the cookie from.
function buildProbeScoringDeps(req) {
  const draftsOptedIn = browserOptedIntoDrafts(req);
  return {
    countExchanges: db.countProbeExchanges,
    getPayload: async (sessionId) => {
      const meta = await db.getSessionMeta(sessionId);
      if (!meta || !meta.materialId) return null;
      const r = await db.getProbePayload(meta.materialId);
      return r && r.payload;
    },
    beginScoring: db.beginScoring,
    getTranscript: async (sessionId) => {
      const s = await db.getSession(sessionId);
      // ⚠️ AUDIT (LOUD — first-session-probe, 2026-06-16): for a probe that ran as
      // session 1 of a project (intake → convert → probe in the SAME session), this
      // transcript ALSO contains the pre-probe INTAKE turns — the Scorer grades the
      // whole thing, intake included. Acceptable for the validation run (intake is
      // short; Scott's scorer treats transcript as data), but it WILL muddy scoring
      // at scale. Fix options (deferred — see notes/test_debt.md): (a) add `agent`
      // to _messageRowToJson + insert a "PROBE BEGINS" marker here at the first
      // agent='prober' turn; or (b) a real probe-boundary so only post-conversion
      // turns are scored. Standalone probes (/start) are unaffected — pure transcript.
      return (s && s.messages) || [];
    },
    runScorer: (input) => probeV2.runScorer(input, {
      callModelWithTool,
      systemPrompt: loadActivePromptFor(draftsOptedIn, 'agent_scorer'),
      validateReports: validateEmitReportsFn,
    }),
    // Mode → Scorer (2026-07-27): the material's creator-chosen probe mode, so
    // the Scorer's Gap-Finder "placement, not verdict" framing is told, not
    // inferred. Standalone probe.html sessions have no config.mode → null →
    // exactly today's behavior. runScoringTrigger treats this dep as FAIL-SOFT.
    getProbeMode: async (sessionId) => {
      const meta = await db.getSessionMeta(sessionId);
      if (!meta || !meta.materialId) return null;
      const cfg = await db.getProbeConfig(meta.materialId);
      const m = cfg && cfg.mode;
      // 'lecture' joins the whitelist so the Scorer is TOLD the mode rather than
      // inferring it — a lecture probe's report is an outline, not a placement map.
      return m === 'gapfinder' || m === 'pretest' || m === 'lecture' ? m : null;
    },
    setIncomplete: db.setProbeIncomplete,
    markResultsDelayed: db.markProbeResultsDelayed,
    persistReports: db.persistProbeReports,
    // Keeps the scoring claim from looking abandoned while the card build and
    // closing read run under it (both now finish BEFORE the report goes 'ready').
    // Fail-soft by contract — see db.touchProbeScoringLease.
    touchScoringLease: db.touchProbeScoringLease,
    // Transfer close (081). Read-only here: the Scorer receives the posed problem
    // and the learner's unaided answer as separate tagged inputs. Absent column /
    // no close run → null → the Scorer sees exactly today's inputs.
    getTransfer: db.getProbeTransfer,
    setTransfer: db.setProbeTransfer,
    // Reads the learner's unaided closing answer against the closing problem's
    // rubric, so the report says what the answer did and did not do rather than
    // only a score. Fail-soft: a null read renders exactly today's section.
    buildClosingRead: (args) => transferRead.buildClosingRead({ ...args, callModelWithTool }),
    // Misconception cards (2026-08-17). DARK by default: without
    // MISCONCEPTION_CARDS_ENABLED=true these deps are undefined and
    // runScoringTrigger skips the whole block, so scoring is byte-identical to
    // today. The matcher only ever CHOOSES from the authored catalog — see
    // lib/misconception-catalog.js for why the problems are human-owned.
    ...(isFlagOn('MISCONCEPTION_CARDS_ENABLED') ? {
      buildCards: async (args) => {
        const { gaps, sessionId } = args;
        // materialId decides which catalog applies; a lookup failure degrades to
        // belief-only cards rather than costing the learner their cards entirely.
        let materialId = null;
        try {
          const meta = await db.getSessionMeta(sessionId);
          materialId = (meta && meta.materialId) || null;
        } catch (_) { materialId = null; }
        return misconceptionCards.buildMisconceptionCards({
          gaps,
          materialId,
          callModelWithTool,
          sessionId,
          transcript: args.transcript,
          principleHierarchy: args.principleHierarchy,
          // WHICH of the three declines a "no wrong belief" row was (Taylor,
          // 2026-08-26). DARK: its replay came back 5 of 6 wrong, so the word is
          // collected only when this is deliberately switched on. Off => the report
          // renders exactly what it rendered before the enum existed. See
          // experiments/misconception/replay_decline_reason.js.
          declineReason: isFlagOn('DECLINE_REASON_ENABLED'),
        });
      },
      persistCards: db.persistProbeCards,
    } : {}),
    // Mechanism B — first-session-probe bridge. Fires after a successful score.
    // No-op for standalone probes (projectId=null). Carries the student_report into
    // a project-scoped memory (so session 2's A2 starts the learner at level) and
    // flips the project out of first-session mode. Fully isolated — a failure here
    // never breaks the learner's score (guarded here AND in runScoringTrigger).
    onScored: async (sessionId, extra) => {
      try {
        const meta = await db.getSessionMeta(sessionId);
        if (!meta || !meta.projectId) return;              // standalone probe → nothing to do
        const proj = await db.getProject(meta.userId, meta.projectId);
        if (!proj || proj.stage !== 'first_session') return; // idempotent / not first-session
        const result = await db.getProbeResult(sessionId);   // firewall-safe student read
        // #195 item 7a: fold the probe's term/polish gap classes (passed in-memory
        // from the scorer) into the diagnostic memory as a tagged line, so the
        // Architect's lane rule can route word/wording gaps to the Fluency queue
        // instead of the syllabus. null/absent → today's prose-only memory.
        const memoryText = firstSessionProbe.buildProbeMemoryText(
          result && result.studentReport,
          extra && extra.gapClasses,
        );
        if (memoryText) {
          // Tag the memory with the learner's research consent (governs downstream
          // research reads), same pattern as the probe-exchange persist path.
          let consent = false;
          try {
            const prof = await db.getProfile(meta.userId);
            consent = !!(prof && prof.consentResearch);
          } catch (_) { /* default non-consenting */ }
          await db.recordMemory({
            userId: meta.userId,
            projectId: meta.projectId,
            sessionId,
            memoryText,
            consent,
          });
        }
        // F2: flip out of first-session mode even on a thin probe (memoryText null).
        await db.setProjectStage(meta.projectId, 'normal');
      } catch (err) {
        console.error(`[probe onScored] first-session bridge failed session=${sessionId}:`, err.message);
      }
    },
  };
}

// resolveProberPrompt — pick the Prober system prompt for a learner-chosen probe
// MODE. Two modes select a Prober VARIANT: 'gapfinder' (quick scope) and 'pretest'
// (full practice test). Until Scott authors the real pedagogy, each variant file is
// a placeholder carrying an 'ENGINEERING SCAFFOLD' sentinel; while that sentinel is
// present we fall back to the base Prober (Taylor 2026-07-22: "use the current probe
// prompt for now"). Unknown / absent mode → base Prober too.
// AUDIT: `mode` is UNTRUSTED client input (req.body.probeMode). The whitelist here
// means only the two literals can select a variant, so the worst case is loading one
// of two known repo files — no path traversal / prompt-injection surface. The `load`
// param is injectable so the branch logic is unit-testable without real files.
// AUDIT: the DEFAULT loader is deliberately the PUBLISHED-only one (opt-in false).
// It used to default to loadActivePrompt, which served any saved dev draft to every
// learner — see loadActivePromptFor. A caller that wants draft-swapping must pass a
// cookie-gated loader explicitly (buildProberDeps does); forgetting to now degrades
// to "learner gets the published prompt", which is the safe direction.
function resolveProberPrompt(mode, load = (agent) => loadActivePromptFor(false, agent)) {
  // LECTURE MODE (2026-08-17, spec A7/A8). Deliberately its OWN branch rather than a
  // third literal in the whitelist below, for two reasons:
  //   1. The gapfinder/pretest branch is left byte-identical, so their behavior cannot
  //      shift as a side effect of this feature (spec A7).
  //   2. Their scaffold-fallback ("no real variant yet → base Prober", Taylor
  //      2026-07-22) is WRONG here. Falling back would run a wide interview-style scan
  //      on a lecture material — different pedagogy, no error, nobody notices. That is
  //      the silent-and-expensive shape, so a missing lecture prompt throws instead.
  // The AUDIT note below still holds: `mode` is untrusted client input and only fixed
  // literals can select a file, so there is no traversal surface.
  if (mode === 'lecture') {
    const text = load('agent_lecture');
    if (!text) throw new Error('lecture_prompt_missing');
    return text;
  }
  if (mode === 'gapfinder' || mode === 'pretest') {
    try {
      const text = load('agent_' + mode);
      if (text && !text.includes('ENGINEERING SCAFFOLD')) return text; // real → use the variant
    } catch (_) { /* file missing/unreadable → fall back to base Prober */ }
  }
  return load('agent_prober');
}

// Transfer close (2026-08-17, migration 081). Returns the pose function, or null
// when the flag is off — callers spread it in, so a disabled flag means the dep
// does not exist and both close paths behave exactly as they did before.
//
// Used by BOTH the finish button and the natural end_probe path; a close that
// fired on only one of them would collect different evidence depending on how the
// learner happened to end their scan.
function makePoseTransfer() {
  if (!isFlagOn('TRANSFER_CLOSE_ENABLED')) return null;
  const pose = transferClose.buildPoseTransfer({
    getSessionMeta: (sessionId) => db.getSessionMeta(sessionId),
    getProbeTransfer: (sessionId) => db.getProbeTransfer(sessionId),
    getProbePayload: (materialId) => db.getProbePayload(materialId),
    setProbeTransfer: (sessionId, row) => db.setProbeTransfer(sessionId, row),
    // The transcript, so the close can tell what the learner has ALREADY been posed
    // (the 2026-09-19 repeat bug: it closed on a seed they had worked and got wrong,
    // announced as one they had not seen). getSession returns null on a read error,
    // which buildPoseTransfer treats as "history unknown" and degrades to the old
    // behaviour rather than costing the learner their close.
    getMessages: async (sessionId) => {
      const session = await db.getSession(sessionId);
      return session && session.messages ? session.messages : null;
    },
  });
  return async (sessionId) => {
    try {
      return await pose(sessionId);
    } catch (err) {
      console.error(`[poseTransfer] session=${sessionId} failed:`, err && err.message);
      return null;
    }
  };
}

// Assembles handleProbeV2Chat's deps (per-request — the persist closure needs
// req.user_id for the consent read). Streaming + persistence reuse probe-chat.js;
// scoring reuses runScoringTrigger via buildProbeScoringDeps.
function buildProberDeps(req) {
  // #185 item 4 (per-mode analytics): label the persisted exchange by the learner-
  // chosen mode so transcripts are distinguishable ('gapfinder' / 'pretest'), else
  // the base 'prober'. ⚠ These labels REQUIRE migration 056 (widened
  // messages_agent_check) applied to the live DB — writing an un-allowed agent value
  // VIOLATES the CHECK and the row is lost (the messages_agent_check drift class,
  // 033/047). Whitelist-mapped (never raw client input) so only the two known values
  // can reach the column.
  // Effective-mode note (2026-07-27): handleProbeV2Chat now resolves the mode
  // server-side (probe_config.mode wins over client input) and hands it back via
  // persist({probeMode}) / loadProberPrompt(mode). The req.body fallbacks below
  // only cover older callers that don't pass the resolved value.
  const labelForMode = (m) => (m === 'gapfinder' ? 'gapfinder' : m === 'pretest' ? 'pretest' : m === 'lecture' ? 'lecture' : 'prober');
  return {
    // recordGenerationFailure reads deps.db.insertGenerationFailure and returns
    // FALSE when it is absent — silently, because it still prints its
    // [GENERATION-FAILURE] console line either way. Without this key the whole
    // #282 instrument was inert on probe-v2, the fall pilot's own path: b4a581a
    // wired the call site in the catch, this builder never handed it a db, and the
    // console line made it look connected. Found by the 2026-08-28 intent-check,
    // pinned by tests/unit/probe-v2-failed-turn.test.js against THIS builder — a
    // source-grep test cannot see a missing dep.
    db,
    // Transfer close (081): the natural end_probe path poses the same closing
    // problem the finish button does. Absent dep when the flag is off.
    ...(makePoseTransfer() ? { poseTransfer: makePoseTransfer() } : {}),
    // READ-ONLY twin of the pose: is a closing problem going to exist for this
    // material? Used to append the closing-problem notice to the Gap-Finder's
    // system prompt so it stops announcing the map. Never writes, so asking the
    // question cannot pose the problem early.
    ...(isFlagOn('TRANSFER_CLOSE_ENABLED') ? {
      // AUDIT (2026-09-19): this asks only whether a closing problem EXISTS for the
      // material, not whether one survives the already-seen filter the poser now
      // applies, so it can answer TRUE while poseTransfer later returns null — the
      // Gap-Finder then appends CLOSING_PROBLEM_NOTICE and tells the learner a
      // closing problem is coming that never arrives.
      //
      // ⚠ THE BLAST RADIUS IS WIDER THAN IT LOOKS. The null case is "every seed
      // excluded AND the opening seed has no extension" — a four-seed material whose
      // seed 0 happens to carry no extensions hits it too, not just single-seed
      // materials. Left open deliberately for now: closing it costs a third DB read
      // (the full transcript) on EVERY turn of every scan. Taylor's call.
      isCloseArmed: async (sessionId) => {
        try {
          const meta = await db.getSessionMeta(sessionId);
          if (!meta || !meta.materialId) return false;
          const existing = await db.getProbeTransfer(sessionId);
          if (existing && existing.learner_answer) return false;   // already answered
          if (existing && existing.problem) return true;
          const row = await db.getProbePayload(meta.materialId);
          return Boolean(transferClose.pickClosingProblem(
            row && row.payload ? row.payload : row, 0, meta.materialId,
          ));
        } catch (_) { return false; }
      },
    } : {}),
    isValidSessionId,
    getSessionMeta: db.getSessionMeta,
    // The Prober's view of the material. A new-shape carve is converted here — without
    // it the Prober saw no principles and no seed problems at all, only depth_target,
    // and invented its own questions (verify test probe-invents-its-own-questions).
    // AUDIT: the Scorer's getPayload (buildProbeScoringDeps) stays RAW on purpose — it
    // reads the full answer key and already scores new carves correctly.
    getPayload: async (materialId) => {
      const r = await db.getProbePayload(materialId);
      return r && probeLegacyView.payloadForProber(r.payload, r.config);
    },
    // #185: the material's prof-set probe-mode config, injected into the mode's
    // context (dark). Fail-soft null on DB miss.
    getProbeConfig: (materialId) => db.getProbeConfig(materialId),
    // Per-principle probe counter (migration 076, feedback 47). Both fail-soft:
    // a broken counter must never cost a learner their scan.
    getProbeState: (sessionId) => db.getProbeState(sessionId),
    saveProbeState: (sessionId, state) => db.saveProbeState(sessionId, state),
    // AUDIT: the post-turn classifier needs this. Without it _classifyProbeTurn
    // returns null on its FIRST line and the counter never writes — silently,
    // with no log line, which is exactly how it shipped dead through two real
    // sessions (probe_state null in both). Fail-soft is right here; failing
    // soft with no signal was not.
    callModelWithTool,
    // Learner-chosen probe MODE (gapfinder / pretest) selects a Prober variant;
    // sent per /api/chat turn in req.body.probeMode. Falls back to the base Prober
    // (placeholder variants + unknown/absent mode). See resolveProberPrompt.
    // Draft opt-in is read from THIS request's cookie, so a saved Prober/Gap-Finder/
    // Pre-Test draft only runs for the browser that opted in — every learner keeps
    // the published prompt until someone publishes. (Before 2026-08-05 this used the
    // un-gated loadActivePrompt default and shipped drafts to everyone.)
    loadProberPrompt: (mode) => resolveProberPrompt(
      mode !== undefined ? mode : (req.body && req.body.probeMode),
      (agent) => loadActivePromptFor(browserOptedIntoDrafts(req), agent),
    ),
    streamModel,
    streamTokens: probeChat.streamWithToolDetection,
    persist: async ({ sessionId, messages, fullResponse, systemPromptChars, probeMode }) => {
      let consent = false;
      try {
        const prof = await db.getProfile(req.user_id);
        consent = !!(prof && prof.consentResearch);
      } catch (_) { /* default non-consenting */ }
      probeChat.persistProbeExchange({ db }, {
        sessionId, messages, fullResponse, systemPromptChars,
        // Label by the handler-resolved effective mode (config wins); fall back
        // to the raw client value for older callers. Whitelist-mapped either way.
        agent: labelForMode(probeMode !== undefined ? probeMode : (req.body && req.body.probeMode)),
        // THE NAME (2026-08-27). This was hardcoded `null`, which made the whole
        // probe-v2 path nameless: `tester_name` was NULL on 92 of 99 live sessions
        // and every roster row read 'Anonymous', under a disclosure telling the
        // learner their professor would see their name. lib/probe-chat.js reads
        // req.body.testerName but only reaches the LEGACY probe path; probe-v2 comes
        // through here, so this is the line that had to change.
        //
        // WRITE-ONCE BY CONTRACT: db.js's recordChatExchange fills tester_name only
        // when the column is empty, so the first exchange stores it and no later turn
        // can overwrite it. That is what makes it safe to send on every turn.
        //
        // SANITISED HERE, not trusted from the client: this string is rendered in a
        // professor's roster, so a non-string, a whitespace-only name (which would
        // draw a blank cell and send him hunting for a student who is not missing),
        // or an unbounded one must never reach the column. 60 chars mirrors the
        // input's maxlength. Empty -> null, which reads as "stayed anonymous".
        consent, testerName: normalizeTesterName(req.body && req.body.testerName),
      });
    },
    runScoringTrigger: probeV2.runScoringTrigger,
    scoringDeps: buildProbeScoringDeps(req),
    newEndId: () => require('crypto').randomUUID(),
  };
}

// The one place a learner-supplied display name is cleaned before it can reach
// `sessions.tester_name` and, from there, a professor's class roster.
// Pinned by tests/unit/probe-tester-name.test.js.
function normalizeTesterName(v) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, 60) : null;
}

// POST /api/probe/v2/finish — end_probe / finish button → trigger scoring.
app.post('/api/probe/v2/finish', async (req, res) => {
  return probeV2.handleProbeV2Close(req, res, {
    isValidSessionId,
    getSessionMeta: db.getSessionMeta,
    runScoringTrigger: probeV2.runScoringTrigger,
    scoringDeps: buildProbeScoringDeps(req),
    // Transfer close: absent dep when the flag is off (see makePoseTransfer).
    ...(makePoseTransfer() ? { poseTransfer: makePoseTransfer() } : {}),
  });
});

// POST /api/probe/v2/transfer — the learner's ONE unaided answer to the closing
// problem. Stores it, then scores. There is deliberately no reply: the seal is
// structural, not a prompt rule the model could break.
app.post('/api/probe/v2/transfer', async (req, res) => {
  return probeV2.handleProbeV2TransferAnswer(req, res, {
    isValidSessionId,
    getSessionMeta: db.getSessionMeta,
    setTransfer: db.setProbeTransfer,
    runScoringTrigger: probeV2.runScoringTrigger,
    scoringDeps: buildProbeScoringDeps(req),
  });
});

// GET /api/probe/v2/:sessionId/transcript — the learner's own probe transcript,
// for the report's session pane. Owner-checked; id + role + content only.
app.get('/api/probe/v2/:sessionId/transcript', async (req, res) => {
  return probeV2.handleProbeV2TranscriptRead(req, res, {
    isValidSessionId,
    getSessionMeta: db.getSessionMeta,
    getTranscript: db.getProbeTranscriptForOwner,
  });
});

// GET /api/probe/v2/:sessionId/result — student-facing firewall read.
app.get('/api/probe/v2/:sessionId/result', async (req, res) => {
  return probeV2.handleProbeV2Result(req, res, {
    isValidSessionId,
    getProbeResult: db.getProbeResult,
    // Only ever read for an in_progress session, and only `problem` is emitted —
    // the rubric in this same row is answer-key material (see the handler).
    getTransfer: db.getProbeTransfer,
    // STRANDED-SCORING RECOVERY (2026-08-28). Fired, not awaited, when a session
    // has sat in 'probe_v2_scoring' past STALE_SCORING_MS — a claimant that died
    // (redeploy / OOM) or a Scorer that exhausted its 3 attempts. Before this, such
    // a session was unscorable forever: /finish and /transfer both 409 on a
    // non-active phase, so the lease's own recovery branch had no caller.
    //
    // Same deps as the finish button — buildProbeScoringDeps(req) — so a recovered
    // score is byte-identical to a first-time one: same Scorer, same enrichment,
    // same firewall. A NEW endId is minted because this IS a new claim attempt.
    //
    // OWNERSHIP is already settled before this can run: handleProbeV2Result 404s
    // unless result.userId === req.user_id, and the userId threaded here is the one
    // read off the session row, which atomic_begin_scoring then checks AGAIN in its
    // WHERE clause. A learner can only ever revive their own scan.
    retriggerScoring: (sessionId, userId) => probeV2.runScoringTrigger(
      buildProbeScoringDeps(req),
      { sessionId, userId, endId: require('crypto').randomUUID() },
    ),
  });
});

// GET /api/probe/v2/:sessionId/spine — the session screen's stepper rail.
//
// Returns the ordered concept list, which one is current, which have closed, and
// a progress figure. Owner-checked with a 404 like the reads above.
//
// PRIVACY: the concept list is shaped off probe_payload, WHICH IS THE ANSWER KEY.
// shapeSessionSpine allowlists {id, label} per concept and drops everything else
// (seed answers, rubrics, bridge_value) — see lib/probe-spine.js and its tests.
// Never widen this response by passing more of the payload through.
//
// Replaces public/probe-progress.js, which parsed an "area 3 of 6" counter out of
// the Prober's prose and has rendered nothing in production since it shipped
// because the prompt edit it depends on (shared-todo #220) never landed.
app.get('/api/probe/v2/:sessionId/spine', async (req, res) => {
  return probeSpine.handleProbeV2Spine(req, res, {
    isValidSessionId,
    getSessionMeta: db.getSessionMeta,
    getProbePayload: db.getProbePayload,
    getProbeState: db.getProbeState,
    getProbeTransfer: db.getProbeTransfer,
  });
});

// POST /api/fluency/drill — Fluency consolidation drill runtime (Spec C — Drill
// Runtime, TD1+TD2). Standalone, entitlement-gated agent mirroring the Probe
// handler. LATENT until the encoding record populates (Scott's A5 + A2, behind
// FLUENCY_ENCODING_ENABLED) and the v1 drill prompt is live-tested.
// Plan: notes/plans/fluency_drill_runtime_plan.md
app.post('/api/fluency/drill', async (req, res) => {
  return fluencyDrill.handleFluencyDrill(req, res, {
    db,
    streamModel,
    isValidSessionId,
    // Admin dev-draft override (cookie-gated): only an opted-in browser gets the
    // draft; learners keep the published prompt. Lets Scott test drill edits live.
    draftPrompt: getDraftPromptForAgent(req, 'agent_fluency_drill'),
  });
});

// Fluency speed round (Spec C, deterministic — no model call). BUILD returns the
// round's items WITHOUT their answers; SUBMIT scores one production against the
// learner's stored sharp link + records it. Plan: notes/plans/fluency_speed_round_plan.md
app.post('/api/fluency/speed-round', async (req, res) => {
  return fluencySpeed.handleSpeedRoundBuild(req, res, { db });
});
app.post('/api/fluency/speed-round/submit', async (req, res) => {
  return fluencySpeed.handleSpeedRoundSubmit(req, res, { db });
});

// Fluency Card Mode (plan: notes/plans/fluency_card_mode_plan.md). Queue-driven
// flashcards — the deck is server-picked, one card = one node = one judge call.
// The conversational drill above is a SEPARATE mode and stays untouched.
app.post('/api/fluency/cards/deck', async (req, res) => {
  return fluencyCards.handleCardDeck(req, res, { db });
});
app.post('/api/fluency/cards/submit', async (req, res) => {
  return fluencyCards.handleCardSubmit(req, res, { db, callModelWithTool });
});

// POST /api/fluency/node/ignore — learner "Ignore" (Card Mode plan §1, migration
// 060): permanently excludes one node from ALL Fluency selection (deck, drill,
// speed round, GO plan — the db default filter does the excluding). Encoding
// capture is NOT affected (A5 attach reads includeIgnored:true). Same gate
// order as the drill: auth → scope shape → entitlement → ownership, all before
// any write. Fail-soft: a miss returns {updated:false} (client shows retry).
app.post('/api/fluency/node/ignore', async (req, res) => {
  const { scope, node_key: nodeKey } = req.body || {};
  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
  // Shared 3-way contract (fluency-scope.js): exactly one of projectId /
  // sessionId / uploadId. The old two-way XOR here would have waved through a
  // request naming BOTH a project and an upload.
  if (!fluencyValidScope(scope) || typeof nodeKey !== 'string' || !nodeKey.trim()) {
    return res.status(400).json({ error: 'invalid_request' });
  }
  if (!isFlagOn('FLUENCY_ENCODING_ENABLED')) {
    return res.status(402).json({ error: 'not_entitled' });
  }
  if (!(await fluencyOwnsScope({ db }, req.user_id, scope))) {
    return res.status(403).json({ error: 'forbidden' });
  }
  try {
    const out = await db.setFluencyNodeIgnored({
      scopeId: fluencyScopeIdOf(scope),
      nodeKey: nodeKey.trim(),
      ignored: true,
    });
    return res.json(out); // {updated:true|false} — false = bad key or transient miss
  } catch (err) {
    console.error(`[POST /api/fluency/node/ignore] failed node=${nodeKey}:`, err.message);
    return res.status(500).json({ error: 'handler_failed' });
  }
});

// =====================================================================
// FLASHCARD DECKS UPLOADED STRAIGHT INTO FLUENCY MODE (shared-todo #261)
// =====================================================================
// IN ONE LINE: a plain-text file of `front :: back` lines becomes its own
// isolated fluency scope ('fu_<uuid>') the learner can drill immediately.
//
// WHY IT EXISTS: everything drillable used to require a Summit session first —
// the built-gate refuses nodes with no encoding trace (the #124 fix). Scott ruled
// 2026-08-11 that an uploaded deck is the ONE exception: the learner authored the
// cards, so there is nothing to build first. The relaxation is confined to the
// 'fu_' namespace (lib/fluency-drill.js buildDrillContext), which no project or
// session can produce.
//
// GATE ORDER, same as every other Fluency route: auth → entitlement → shape →
// side effects. The entitlement is TWO flags (FLUENCY_ENCODING_ENABLED +
// FLUENCY_UPLOAD_ENABLED), so this ships dark independently of Fluency itself.

// GET /api/fluency/uploads — the picker's "Uploaded decks" section.
//
// `drillReady` is a CONTRACT WITH THE FRONTEND, not decoration: public/fluency.html
// hides the whole section unless the server says true. It exists because the endpoint
// and the drill's ability to OPEN an 'fu_' scope originally shipped in separate
// passes, and a live card linking to a dead drill is worse than no card. Both halves
// are now in this same commit, so it is a constant — keep it, and flip it to false if
// a future change ever splits them again.
app.get('/api/fluency/uploads', async (req, res) => {
  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
  if (!fluencyUpload.isFluencyUploadEnabled()) {
    return res.status(402).json({ error: 'not_entitled' });
  }
  try {
    const uploads = await db.listFluencyUploads(req.user_id);
    return res.json({ drillReady: true, uploads });
  } catch (err) {
    console.error('[GET /api/fluency/uploads] failed:', err.message);
    return res.status(500).json({ error: 'handler_failed' });
  }
});

// POST /api/fluency/uploads — parse a deck, persist it, mint its nodes.
//
// ORDERING IS DELIBERATE: the upload row is written BEFORE the nodes. If the node
// write then fails, the deck exists but is empty — the drill 409s empty_scope, which
// is a visible, recoverable state (delete it and re-upload). The reverse order would
// leave nodes under a scope_id with no owner row, which ownsScope denies forever: an
// invisible deck nobody can drill or delete.
//
// AUDIT: not transactional (supabase-js has no cross-table transaction here). The
// failure window is real but one-sided by construction, per the above.
app.post('/api/fluency/uploads', upload.single('file'), async (req, res) => {
  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
  if (!fluencyUpload.isFluencyUploadEnabled()) {
    return res.status(402).json({ error: 'not_entitled' });
  }
  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ error: 'No file received — pick a file and try again.' });
  }

  let deck;
  try {
    deck = await fluencyUpload.prepareUpload(
      { buffer: req.file.buffer, filename: req.file.originalname },
      { extractText },
      { maxChars: MAX_TEXT_LENGTH },
    );
  } catch (err) {
    // .userMessage marks a refusal the LEARNER caused (wrong file type, no
    // delimiter anywhere, empty file) — surfaced verbatim, because a generic
    // "upload failed" on a delimiter mistake sends people in circles. Anything
    // without it is a genuine server fault.
    if (err.userMessage) return res.status(400).json({ error: err.userMessage });
    console.error('[POST /api/fluency/uploads] parse failed:', err.message);
    return res.status(500).json({ error: 'handler_failed' });
  }

  try {
    await db.createFluencyUpload({
      userId: req.user_id,
      scopeId: deck.scopeId,
      title: deck.title,
      filename: deck.filename,
      mimeType: req.file.mimetype || null,
      parsedText: deck.parsedText,
      charCount: deck.charCount,
      truncated: deck.truncated,
    });
    await db.writeFlashcardFluencyNodes({
      userId: req.user_id,
      scopeId: deck.scopeId,
      nodes: fluencyUpload.cardsToNodes({ deckTitle: deck.title, cards: deck.cards }),
    });
  } catch (err) {
    console.error(`[POST /api/fluency/uploads] persist failed scope=${deck.scopeId}:`, err.message);
    return res.status(500).json({ error: 'handler_failed' });
  }

  console.log(
    `[fluency-upload] deck scope=${deck.scopeId} cards=${deck.cards.length} `
    + `skipped=${deck.skipped.length} truncated=${deck.truncated}`,
  );
  // skipped[] is returned so the UI can say WHICH lines were dropped and why —
  // a card that silently vanishes is a card the learner thinks they are studying.
  return res.json({
    scopeId: deck.scopeId,
    title: deck.title,
    cardCount: deck.cards.length,
    truncated: deck.truncated,
    skipped: deck.skipped,
  });
});

// DELETE /api/fluency/uploads/:scopeId — remove a deck AND its nodes.
// Migration 071 flagged this path as owed: nothing links fluency_nodes to
// fluency_uploads (scope_id is polymorphic free text and cannot carry an FK), so
// deleting the deck row alone would strand its nodes in an unownable scope.
app.delete('/api/fluency/uploads/:scopeId', async (req, res) => {
  const { scopeId } = req.params;
  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
  if (!fluencyUpload.isFluencyUploadEnabled()) {
    return res.status(402).json({ error: 'not_entitled' });
  }
  if (!fluencyUpload.isUploadScopeId(scopeId)) {
    return res.status(400).json({ error: 'invalid_request' });
  }
  // Ownership BEFORE the delete, through the same gate the drill uses.
  if (!(await fluencyOwnsScope({ db }, req.user_id, { uploadId: scopeId }))) {
    return res.status(403).json({ error: 'forbidden' });
  }
  try {
    await db.deleteFluencyUpload({ userId: req.user_id, scopeId });
    return res.json({ deleted: true });
  } catch (err) {
    console.error(`[DELETE /api/fluency/uploads] failed scope=${scopeId}:`, err.message);
    return res.status(500).json({ error: 'handler_failed' });
  }
});

// GET /api/fluency/plan — the cross-project PRIORITY QUEUE ("GO" button). Read-
// only: ranks the user's scopes (projects + standalone sessions) by which have
// nodes due today so the frontend can walk them domain by domain. Reuses the
// single-scope drill for the actual drilling. Auth + entitlement gated at the
// head. Plan: notes/plans/fluency_cross_project_queue_plan.md
app.get('/api/fluency/plan', async (req, res) => {
  return fluencyPlan.handleFluencyPlan(req, res, { db });
});

// GET /api/probe/v2/my-session?materialId= — READ-ONLY "which probe of mine does
// this link point at?" (2026-10-05). probe.html calls it on load when the URL has a
// materialId and no sessionId, so a student re-opening the professor's link goes
// straight back to THEIR probe (resume, or the report) instead of a fresh start
// screen that re-asks their name. Same selection as /start's resume branch
// (db.getOwnProbeSessionForMaterial) — the two must agree, or the page would show
// the start screen and Begin would then resume anyway.
//
// NEVER MINTS — a page load must not create a session. Returns { sessionId } or
// { sessionId: null }; the page falls back to the start screen on null, on 401, and
// on any error. A FAILED lookup is a 500 here, never { sessionId: null } — the page
// shows the start screen either way, and Begin then fails closed (ruling #88). Only the caller's own rows are ever considered (user_id filter in
// the db function); another learner's session reads as null, not as a 403, so the
// endpoint never reveals that someone else has a probe on this material.
//
// AUDIT: the start screen is the CONSENT surface (disclosure + name). Routing past
// it is safe only because a returned session either already has answers in it (the
// learner saw the disclosure when they began it) or resume() re-shows the start
// screen for an EMPTY transcript (commit 170ed44). If resume() ever loses that
// empty-transcript branch, this endpoint becomes a way around the disclosure.
app.get('/api/probe/v2/my-session', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const materialId = typeof req.query.materialId === 'string' ? req.query.materialId : '';
    if (!materialId) return res.status(400).json({ error: 'material_id_required' });
    const own = await db.getOwnProbeSessionForMaterial(req.user_id, materialId);
    return res.status(200).json({ sessionId: own ? own.sessionId : null });
  } catch (err) {
    console.error('[probe-v2/my-session] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// POST /api/probe/v2/start — STUB entry gate (option b). Mints a probe_v2_active
// session for a material so the Prober (via /api/chat) can run against it — or,
// since 2026-08-24, hands back the learner's existing unfinished scan for that
// material (resumed:true) so re-opening the professor's link never restarts them —
// and, since 2026-10-05, their FINISHED scan too when it has a real report.
// STUB: enrollment check is deferred to the real entry-gate slice; this verifies
// a PUBLISHED payload exists (prevents no_payload cause C) + sets material_id
// (prevents cause B).
app.post('/api/probe/v2/start', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { materialId } = req.body || {};
    if (!materialId) return res.status(400).json({ error: 'material_id_required' });
    // RESUME BEFORE MINT (2026-08-24). A learner who closed the tab and re-opened
    // the professor's link arrives with no ?sessionId, and before this we minted a
    // fresh probe and orphaned the half-finished one — restarting them at question 1
    // and double-counting them in the pilot's completion numbers. An unfinished scan
    // for this (user, material) is handed back instead.
    //
    // FINISHED WITH A REPORT ALSO COMES BACK (Taylor, rulings #75/#84/#85,
    // 2026-10-05) — resumed:true routes probe.html to /result, which renders the
    // learner's report. Only an INCOMPLETE ending ("too short to map you") still
    // mints, because that re-entry is a genuinely new attempt. The NEWEST row decides
    // (ruling #86). The selection lives in db.getOwnProbeSessionForMaterial.
    //
    // AUDIT: there is no "start over" escape yet, so after a real report this route
    // never mints again for that (user, material); deleting the scan from the report
    // is the only retake path. The material's OWNER is exempt (ruling #87): their
    // finished "Preview as student" reads as nothing, so each preview mints fresh
    // under the material's CURRENT report mode.
    //
    // THIS RUNS BEFORE THE PUBLISH GATE BELOW, deliberately. The gate's job is to
    // stop a NEW scan on a material that is not ready — it is not a reason to lock a
    // learner out of a scan already in flight. A professor re-decomposing a material
    // mid-term drops payload_status back to 'ready' (db.js savePayload), and with the
    // gate first that turned every in-flight learner's re-entry into 'probe_not_ready'
    // — their own half-finished session, unreachable, for as long as the prof was
    // editing. The Prober does not share that opinion: its getPayload dep reads
    // probe_payload without checking status (the deps block below), so a resumed
    // session keeps taking turns normally. Resuming is therefore a live session, not
    // a dead end.
    //
    // FAIL CLOSED (ruling #88): a lookup that ERRORED is not "no probe on file".
    // Minting here would hand a student with a report or a half-finished scan a second
    // attempt because of one database hiccup. Refuse instead; probe.html shows "Could
    // not start. Please try again." for any non-200 that is not probe_not_ready.
    let existing;
    try {
      existing = await db.getOwnProbeSessionForMaterial(req.user_id, materialId);
    } catch (lookupErr) {
      console.error('[probe-v2/start] resume lookup failed — refusing to mint:', lookupErr.message);
      return res.status(503).json({ error: 'resume_lookup_failed' });
    }
    if (existing) {
      // PRIVACY INVARIANT — echo the mode this session was LOCKED to at its own
      // mint, NOT payloadRow.reportMode. The professor may have raised the
      // material's report mode since; applying that here would retroactively widen
      // what the learner already consented to. Same rule mintProbeV2Session states
      // for the column itself (db.js), enforced on the resume path.
      const lockedMode = existing.disclosedMode || 'none';
      const out = { ok: true, sessionId: existing.sessionId, resumed: true };
      if (lockedMode !== 'none' && probeV2.DISCLOSURE_NOTICES[lockedMode]) {
        out.disclosure = { mode: lockedMode, notice: probeV2.DISCLOSURE_NOTICES[lockedMode] };
      }
      return res.status(200).json(out);
    }

    // AGREEMENTS BEFORE A NEW SCAN (Taylor, ruling #94, 2026-10-05). A probe reports
    // the student's name and gaps to their professor, so a FRESH one needs a terms
    // acceptance AND a consent record on file (db.getProbeStartAgreements). Missing
    // either -> 403 agreements_required with `missing`, and probe.html sends the
    // student to record it and back to this link. Placed AFTER the resume branch on
    // purpose: [ASSUMED] a student already mid-probe is never stopped in the middle.
    // No owner exemption — a professor previewing signed up like anyone else.
    // AUDIT: a failed check is a 503, never a mint and never a "you are missing
    // consent" — telling a student they never agreed because the DB blinked would
    // send them to re-agree for nothing.
    let agreements;
    try {
      agreements = await db.getProbeStartAgreements(req.user_id);
    } catch (agreeErr) {
      console.error('[probe-v2/start] agreements check failed — refusing to mint:', agreeErr.message);
      return res.status(503).json({ error: 'agreements_check_failed' });
    }
    const missing = ['terms', 'consent'].filter((k) => !agreements[k]);
    if (missing.length) return res.status(403).json({ error: 'agreements_required', missing });

    // The gate for a NEW scan: a material must be published, with a payload, before
    // anyone starts one against it.
    const payloadRow = await db.getProbePayload(materialId);
    if (!payloadRow || payloadRow.status !== 'published' || !payloadRow.payload) {
      return res.status(409).json({ error: 'probe_not_ready' });
    }
    // TODO(real-entry-gate): enrollment check (probe_enrollments) before minting.

    const reportMode = payloadRow.reportMode || 'none';
    const sessionId = 'probe-v2-' + require('crypto').randomUUID();
    // LOCK the disclosure level at probe start (privacy invariant — never updated).
    await db.mintProbeV2Session({ sessionId, userId: req.user_id, materialId, disclosedMode: reportMode });
    const out = { ok: true, sessionId, resumed: false };
    // Mode-dependent learner notice (spec A2). 'none' → no notice shown.
    if (reportMode !== 'none') out.disclosure = { mode: reportMode, notice: probeV2.DISCLOSURE_NOTICES[reportMode] };
    return res.status(200).json(out);
  } catch (err) {
    console.error('[probe-v2/start] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// ============================================================
// Why Summit — the probe-gated free taste (spec/plan: notes/.../why_summit_*)
// ============================================================

// POST /api/why-summit/start — the click-in entry to the ONE free taste.
// Free-only: paid users go through the standard session entry (A5). Flow per
// plan §1.1. Auth required; the variant is server-stamped (never from the body).
app.post('/api/why-summit/start', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });

    const ent = await db.getWhySummitEntitlement(req.user_id);
    if (ent === null) {
      // Cannot determine entitlement state (DB error) — fail closed, do NOT
      // hand out a free taste on an unknown state.
      return res.status(500).json({ error: 'why_summit_start_failed' });
    }

    // Already in flight → resume the same session (A15/A16/F4/F9). Self-heal the
    // session stub in case a prior start burned the claim but failed to insert it
    // (insertSessionStub upserts with ignoreDuplicates — an existing session row
    // is left untouched, a missing one is recreated).
    if (ent.status === 'in_progress') {
      await db.insertSessionStub({ sessionId: ent.sessionId, userId: req.user_id, isBypassSession: false, tasteVariant: 'why_summit' });
      return res.status(200).json({ sessionId: ent.sessionId, resumed: true });
    }

    // The probe is a HARD prerequisite (F1).
    if (!(await db.hasCompletedProbe(req.user_id))) {
      return res.status(409).json({ error: 'probe_required' });
    }

    // Free taste already used → route to standard paid entry, offer shown there (A2/F2).
    if (ent.status === 'consumed') {
      return res.status(409).json({ error: 'free_taste_consumed', standard: true });
    }

    // status === 'available' — mint + atomically claim. Claim BEFORE the event;
    // the stub follows the claim (the in_progress branch above self-heals a
    // claim-without-stub on any retry).
    const sessionId = 'ws-' + require('crypto').randomUUID();
    const claimed = await db.claimFreeSession(req.user_id, sessionId);
    if (!claimed) {
      // Lost a concurrent race (two tabs) — resolve to the winner's session.
      const ent2 = await db.getWhySummitEntitlement(req.user_id);
      if (ent2 && ent2.status === 'in_progress') {
        await db.insertSessionStub({ sessionId: ent2.sessionId, userId: req.user_id, isBypassSession: false, tasteVariant: 'why_summit' });
        return res.status(200).json({ sessionId: ent2.sessionId, resumed: true });
      }
      return res.status(409).json({ error: 'free_taste_consumed', standard: true });
    }

    await db.insertSessionStub({ sessionId, userId: req.user_id, isBypassSession: false, tasteVariant: 'why_summit' });
    await db.recordExperimentEvent({ userId: req.user_id, cohort: 'why_summit', eventType: 'why_summit_started', sessionId });
    return res.status(200).json({ sessionId, resumed: false });
  } catch (err) {
    console.error('[why-summit/start] failed:', err.message);
    return res.status(500).json({ error: 'why_summit_start_failed' });
  }
});

// ============================================================
// Demo Mode — public, unauthenticated one-session taste
// ============================================================
//
// POST /api/demo/start — mints a GUEST demo session (NO auth, NO credit) and
// returns { sessionId }. The frontend redirects to /?demo=1&sessionId=<id> and
// drives the normal /api/chat flow; the 'demo' taste_variant (stamped here,
// server-side, never from the body) routes A1/A2/A3 to the demo prompts.
//
// WHY pre-mint: /api/chat's first-turn paywall gate requires auth. Pre-minting
// the row means /api/chat sees a non-null existingSessionMeta → NOT a first turn
// → the gate is skipped, exactly like why-summit/start and probe/v2/start. The
// row's user_id is null → the ownership re-check is skipped (no owner) and every
// credit/consume/score hook skips (they gate on a non-null userId or
// === 'why_summit'). So a guest runs the full A1→A2→A3→A4 flow uncharged.
app.post('/api/demo/start', demoLimiter, async (req, res) => {
  try {
    // Demo needs the DB to pre-mint the gate-skipping row. With no Supabase
    // (local/deploy-gate), there's no row to skip the gate, so fail clearly
    // rather than minting an id that /api/chat would then treat as first turn.
    if (!db.isEnabled()) {
      return res.status(503).json({ error: 'demo_unavailable' });
    }
    const sessionId = 'demo-' + crypto.randomUUID(); // 41 chars → passes isValidSessionId
    await db.insertDemoSessionStub({ sessionId });
    return res.status(200).json({ sessionId });
  } catch (err) {
    console.error('[demo/start] failed:', err.message);
    return res.status(500).json({ error: 'demo_start_failed' });
  }
});

// GET /api/why-summit/status — lets the entry UI decide button state (start vs
// resume vs go-do-a-probe vs go-pay) without a failed start round-trip.
app.get('/api/why-summit/status', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const ent = await db.getWhySummitEntitlement(req.user_id);
    if (ent === null) return res.status(500).json({ error: 'status_unavailable' });
    const hasProbe = await db.hasCompletedProbe(req.user_id);
    const out = { status: ent.status, hasProbe };
    if (ent.status === 'in_progress') out.sessionId = ent.sessionId;
    return res.status(200).json(out);
  } catch (err) {
    console.error('[why-summit/status] failed:', err.message);
    return res.status(500).json({ error: 'status_unavailable' });
  }
});

// buildDecomposerDeps — binds the Decomposer prompt (hot-reloaded) + the
// decompose_material validator onto callModelWithTool for runDecomposer.
// Mirrors the Scorer wiring in buildProbeScoringDeps.
// draftsOptedIn: whether the browser that ASKED for this decompose was in DEV mode.
// Decompose runs once, on the professor's configure request, and its payload is then
// cached and reused by every learner who probes that material — so the opt-in that
// governs it is the CONFIGURING browser's, not the probing learner's (Taylor ruled
// 2026-08-05, option A). Consequence, by design: a material configured from a
// DEV-mode browser has draft-built ground truth for all of its learners; every other
// material is unaffected. Passed as a boolean rather than a req because the job runs
// unawaited, after its request is gone.
function buildDecomposerDeps(assessmentFormat, draftsOptedIn = false) {
  return {
    callModelWithTool,
    systemPrompt: loadActivePromptFor(draftsOptedIn, 'agent_decomposer'),
    validatePayload: validateDecomposePayloadFn,
    // #185 W21: optional exam format/register (Pre-Test) → runDecomposer folds it
    // into the source-material message so seeds mirror the assessment. null = today.
    assessmentFormat: assessmentFormat || null,
  };
}

const DECOMPOSER_MAX_ATTEMPTS = 3; // mirrors SCORER_MAX_ATTEMPTS (retry twice)
// Which probe-carve DECLINES are worth another draw (2026-09-19). A decline is
// `runProbeCarve` returning ok:false rather than throwing, and until now none of them
// were retried at all — see the loop in runDecomposeJob for the full reasoning.
//
// AUDIT: this is an ALLOW-LIST. A new decline reason added to lib/probe-carve.js is
// NOT retried until it is named here, which is the safe direction — an unknown reason
// retried three times costs ~$3 and ~12 minutes of a professor's afternoon.
const PROBE_CARVE_RETRYABLE_DECLINES = new Set([
  'no_tool_use',   // model answered in prose (now also forced away at the API level)
  'invalid',       // payload came back but failed probe validation
  'declined',      // a reason-less decline; a fresh draw is still the right move
  // ADDED 2026-09-22, reversing the belief that a re-draw is pointless here.
  // The old reasoning -- "the same cap truncates identically" -- holds only if output
  // length is deterministic. Adaptive thinking is on for this carve and thinking tokens
  // share the one max_tokens budget with the JSON, so the SAME input draws a different
  // length every time. Seven real runs against the 32k cap: 23.7k, 21.9k, 21.5k, 2.9k,
  // 32.0k (TRUNCATED), 30.1k, 30.1k -- a ~10k swing that lands on the ceiling about one
  // draw in three, which IS the "fails 1 in 3 on identical input" report.
  // Leaving truncation out meant the one failure that actually happens got ZERO retries
  // and went straight to the legacy carve.
  'truncated',    // the draw ran long; the next one usually fits
]);

// How old a still-'decomposing' material must be before the sweep calls it stranded.
// MUST stay comfortably above the real worst case, because a sweep of a job that is
// actually still running is a FALSE failure — the same silent-and-expensive shape as
// the poll bug this replaced (the learner loses a diagnostic that was about to work).
// Worst case = DECOMPOSER_MAX_ATTEMPTS × the single decompose call. That call is one
// Sonnet request with max_tokens 16000 (lib/probe-v2.js), observed at ~100-120s, so
// ~6 min typical-worst. Raised 10 → 20 min on 2026-07-31 (intent-check): 10 min left
// only ~1.6× headroom over an estimate that had ALREADY proved optimistic once, and
// the sweep now re-runs every 5 min instead of once at boot, so a too-tight cutoff
// gets many more chances to fire on a live job than it used to.
// AUDIT: the sweep is global, not process- or instance-scoped. Safe while Summit runs
// a SINGLE Render instance (confirmed Taylor 2026-07-31). If a second instance or an
// overlapping zero-downtime deploy is ever introduced, one process can flip a live job
// owned by another → revisit (claim rows by instance id, or move to a real job queue).
const STRANDED_DECOMPOSE_CUTOFF_MS = 20 * 60 * 1000;

// runDecomposeJob — the BACKGROUND decompose, fired (unawaited) from /configure.
// decompose (retry x3) → store payload ('ready'). STOPS at 'ready' — the prof
// reviews then publishes explicitly (spec A9; NO auto-publish). ANY failure marks
// the material 'failed' so the prof's status poll terminates instead of spinning
// forever on 'decomposing'.
// AUDIT: runs UNAWAITED in the web process — fine on Render (the persistent Node
// process keeps the event loop alive after the response is sent). NOT serverless-
// safe, and a process restart mid-job strands the row at 'decomposing' (the prof
// re-configures). Stub limitation; the prod build replaces this with a durable
// worker. The /configure caller MUST .catch() the returned promise.
// In-process decompose telemetry: materialId → { attempt, startedAt }. Read by the
// /status endpoint so the prof UI can show "pass N" + elapsed and RESTART its word
// cycle on a retry. In-memory by design — lost on restart, but so is the unawaited
// job itself, so there's nothing to report after a restart anyway.
const decomposeProgress = new Map();

// Who wrote a probe_carve_cache row (migration 103). Checked on the way OUT as well as
// stamped on the way in: only a Probe Decomposer payload may ever be served from that
// table, so a future second writer with a different carve shape cannot be handed to a
// professor by accident. A stored row whose carved_by is anything else is ignored.
const PROBE_CARVE_CACHE_WRITER = 'probe-carve';

async function runDecomposeJob(materialId, ownerUserId, sourceMaterial, opts = {}) {
  // autoPublish: skip the explicit prof-review gate and publish on a good
  // decompose. Used by LEARNER project probes (plan §2.1, D2) — there's no
  // professor to review, so 'ready' would strand the probe unpublished. Course
  // templates leave this false and stop at 'ready' for the prof to review+publish.
  const autoPublish = !!opts.autoPublish;
  // COLLABORATOR SEAM (2026-08-31). This job's whole job is to survive failure
  // gracefully, and until now none of that behavior was reachable from a test
  // without booting a server and breaking Anthropic — so the failure paths were the
  // least-covered code on the professor's side of the product. Defaults to the real
  // modules; production call sites pass nothing and are unchanged.
  const io = opts.io || { db, probeV2, conceptTagger, probeCarve };
  // draftsOptedIn is captured by the CALLER at fire time (browserOptedIntoDrafts(req)),
  // because this job outlives the request. Absent → false → published prompt.
  const deps = opts.decomposerDeps
    || {
      ...buildDecomposerDeps(opts.assessmentFormat, !!opts.draftsOptedIn),
      // Blocker #4: the professor's framing, ALREADY RENDERED by the route
      // (lib/probe-class-framing.js owns the allowlist and the header). Absent on
      // the first, blind carve and on every material nobody framed — which is what
      // keeps an unconfigured carve byte-identical to today's.
      classFraming: opts.classFraming || null,
    };
  // What recordGenerationFailure needs, and the reason it was never called here:
  // buildDecomposerDeps carries the model plumbing, not the database.
  const failureDeps = { db: io.db };
  const decomposerModel = process.env.DECOMPOSER_MODEL || null;
  let payload = null;
  let lastErr = null;
  const startedAt = Date.now();

  // ==== HAVE WE ALREADY CARVED THIS MATERIAL FOR THIS OWNER? (migration 103) ====
  //
  // A carve is ~$1 and ~255 seconds on Opus 5, and the professor watches all four
  // minutes of it on a screen he cannot interrupt. Uploading the same material twice
  // — after a hiccup, after a config change, after deleting the material and starting
  // over — pays the whole cost again for an answer we already computed. Nothing about
  // the upload is remembered across material rows, so nothing before this could see it.
  //
  // WHY THE KEY IS THE MATERIAL AND NOTHING ELSE. runProbeCarve's inputs are the prompt,
  // the source text, and a `classFraming` block that no route has ever passed (see the
  // call below). Probe config — mode, scan size, course — does not reach the carve; it
  // shapes the Prober afterwards. So the extracted source text is a COMPLETE key here,
  // which is exactly what it is NOT on the project carve (that one also varies with the
  // project's scope description and the learner's gap map, and is deliberately uncached).
  //
  // ⚠ THREE CONDITIONS TURN THE CACHE OFF, and each one is an input the key cannot see:
  //   1. A DEV-DRAFT prompt. ⚠ NOTHING PASSES `draftProbeDecomposer` TODAY — every route
  //      passes `draftsOptedIn`, which reaches the LEGACY carve's prompt only, so a probe
  //      carve currently always runs the published prompt. This clause is therefore inert
  //      and is here for the day drafts are wired into this carve: draft and published
  //      prompts are live AT THE SAME TIME, alternating per browser, so a draft carve
  //      stored here would be served to a production upload of the same material and vice
  //      versa. If that wiring lands under a different opt name, THIS CLAUSE WILL NOT FIRE
  //      and must be updated with it.
  //   2. A classFraming block. Inert today; the day the Intake's notes are wired in, the
  //      carve starts depending on something this hash does not cover, and the cache must
  //      turn itself OFF rather than serve a framing-blind carve.
  //   3. The legacy carve being the one that will run. Only Probe Decomposer payloads go
  //      in this table, and `carved_by` is re-checked on the way OUT, so a future second
  //      writer with a different payload shape cannot be served here by accident.
  //
  // ⚠ THE OWNER IS PART OF THE KEY, NOT A FILTER. Serving one professor a carve of
  // another professor's upload would be silent, undetectable downstream, and would put
  // his students on a diagnostic built from material he never uploaded.
  // db.getProbeCarveCacheEntry takes both halves together and cannot be called with only
  // the hash.
  //
  // Fail-soft in every direction: no helper on the db double, no table, a read error, a
  // malformed row — all of them fall through to a normal carve, which is today's behavior.
  const probeCarveIsTheCarve = opts.probeDesignSession !== false && !!io.probeCarve;
  const cacheable = probeCarveIsTheCarve
    && !opts.draftProbeDecomposer
    && !opts.classFraming
    && typeof sourceMaterial === 'string'
    && typeof io.db.getProbeCarveCacheEntry === 'function';
  // ONE definition of "the same bytes" — the same function #273's attempt-budget reset
  // hashes with (lib/decompose-runner.js). Two spellings of the digest is how the two
  // questions would silently disagree about what "identical material" means.
  const sourceHash = cacheable ? decomposeRunner.sourceHashOf(sourceMaterial) : null;
  // Set only by the PROBE carve, and never by a cache hit: re-storing a served row would
  // upsert its reuse counters back to zero and erase the only record that it was reused.
  let payloadFromProbeCarve = false;
  let servedFromCache = false;
  if (sourceHash) {
    let hit = null;
    try {
      hit = await io.db.getProbeCarveCacheEntry(ownerUserId, sourceHash);
    } catch (e) {
      // getProbeCarveCacheEntry does not throw by contract (db.js); this is the guard for
      // a future one that does. A cache read must never fail a carve.
      console.error(`[probe-v2/configure] carve cache read threw material=${materialId}:`, e && e.message);
      hit = null;
    }
    if (hit && hit.carvedBy === PROBE_CARVE_CACHE_WRITER) {
      payload = hit.payload;
      servedFromCache = true;
      console.log(
        `[probe-v2/configure] REUSED a stored carve material=${materialId} `
        + `hash=${sourceHash.slice(0, 12)} — no model call, no attempt spent (migration 103)`,
      );
      // MAKE IT VISIBLE — no model call means no token_usage row, and a carve that looks
      // free is a carve that quietly corrupts cost analysis. Awaited only so a test can
      // observe it without a timing race; a failure here is logged and ignored.
      if (typeof io.db.recordProbeCarveCacheHit === 'function') {
        try {
          await io.db.recordProbeCarveCacheHit(hit.id, hit.hitCount);
        } catch (e) {
          console.error(`[probe-v2/configure] carve cache hit-count write failed material=${materialId}:`, e && e.message);
        }
      }
    }
  }
  // ==== CARVE INSTRUMENTATION (2026-09-19) ====
  // Until now a declined carve left one console.warn and nothing durable, so the
  // question "how often does the probe carve actually fail, and on what" could not be
  // answered at all on the path the pilot runs on. Every attempt writes a row now:
  // successes too, because a failure RATE needs a denominator.
  //
  // Fail-soft in every direction — a missing helper (older db double, migration not yet
  // run) or a write error must never cost a professor their upload. This runs on a path
  // whose whole contract is that it does not throw into its caller.
  const probeDeclines = [];
  let declineReason = null;
  let usedLegacyCarve = false;
  const recordCarveOutcome = (row) => {
    if (!io.db || typeof io.db.recordProbeCarveOutcome !== 'function') return;
    Promise.resolve()
      .then(() => io.db.recordProbeCarveOutcome(materialId, {
        ownerUserId,
        sourceChars: typeof sourceMaterial === 'string' ? sourceMaterial.length : null,
        ...row,
      }))
      .catch((e) => console.error(`[probe-v2/configure] carve outcome write failed material=${materialId}:`, e && e.message));
  };

  try {
    // `!payload` is what makes a cache hit skip the carve ENTIRELY — no attempt, no
    // progress row, no model call. It is a loop condition rather than a wrapping `if`
    // so the retry body below is untouched by this.
    for (let attempt = 1; !payload && attempt <= DECOMPOSER_MAX_ATTEMPTS; attempt += 1) {
      decomposeProgress.set(materialId, { attempt, startedAt });
      try {
        // #344 item 2: Scott's Probe Decomposer, on the shared decompose_source
        // contract. It DECLINES rather than throws -- disabled by the kill switch,
        // prompt not published, model refused the tool, output truncated, or the
        // carve failed probe validation -- and every decline falls through to the
        // old carve below. A professor whose material will not decompose is a dead
        // pilot surface; "the new path was not ready" must never be the reason.
        // The guard is not defensive padding: `io` is an injection point, and a
        // caller that supplies a partial one must get the LEGACY carve rather than a
        // TypeError inside a background job whose whole contract is that it never
        // throws into its caller.
        const probeAttempt = (opts.probeDesignSession === false || !io.probeCarve)
          ? { ok: false, reason: 'not_a_probe' }
          : await io.probeCarve.runProbeCarve(sourceMaterial, {
            callModelWithTool,
            draft: opts.draftProbeDecomposer || null,
            classFraming: opts.classFraming || null,
            // console, not a `logger` binding: runDecomposeJob logs to console
            // throughout and there is no logger in this scope. Passing an undefined
            // one turned every carve into a ReferenceError caught by the retry loop,
            // which then recorded three identical failures and fell through to a
            // dead material -- caught by the fallback tests, not by code review.
            logger: console,
          });
        // payloadFromProbeCarve gates the cache WRITE below: only a Probe Decomposer
        // payload may ever be stored, so the legacy fallback's different shape cannot
        // end up being served back as one.
        if (probeAttempt.ok) { payload = probeAttempt.payload; payloadFromProbeCarve = true; break; }

        // ==== A DECLINE IS RETRYABLE (2026-09-19) ====
        //
        // THE BUG THIS FIXES. Until now this line fell straight through to the legacy
        // carve and `break`, so a DECLINED probe carve — ok:false, which is exactly the
        // no_tool_use / invalid failures — got ONE attempt and was then silently
        // replaced by a different agent's carve. The loop above retries three times,
        // but only ever on a THROWN error, so the retry budget was unreachable for the
        // failures that actually happen. Nothing was marked failed and nothing recorded
        // the downgrade, which is why "the decomposer is flaky" had no evidence behind
        // it on the pilot path.
        //
        // WHICH REASONS RETRY, AND WHY NOT THE OTHERS:
        //   disabled / not_a_probe — not failures. The kill switch and the project
        //     path. Retrying spends ~4 minutes proving a flag is off.
        //   truncated — lib/probe-carve.js says it in words: the fix is a bigger cap or
        //     a split source, never a re-run that will truncate identically.
        //   everything else (no_tool_use, invalid, a missing prompt) — a fresh draw is
        //     exactly what might fix it, which is what makes this worth an attempt.
        declineReason = probeAttempt.reason || 'declined';
        probeDeclines.push({ attempt, reason: declineReason });
        recordCarveOutcome({ reason: declineReason, attempts: attempt, usedLegacy: false });
        const retryable = PROBE_CARVE_RETRYABLE_DECLINES.has(declineReason);
        if (retryable && attempt < DECOMPOSER_MAX_ATTEMPTS) {
          console.warn(
            `[probe-v2/configure] probe carve declined (${declineReason}) material=${materialId} `
            + `attempt ${attempt}/${DECOMPOSER_MAX_ATTEMPTS} -- retrying`,
          );
          continue;
        }
        if (declineReason !== 'disabled' && declineReason !== 'not_a_probe') {
          console.warn(`[probe-v2/configure] probe carve declined (${declineReason}) material=${materialId} -- falling back to the legacy carve`);
        }
        // THE FLOOR STAYS. A professor whose material will not decompose is a dead
        // pilot surface; retrying delays reaching the fallback, it never removes it.
        usedLegacyCarve = true;
        payload = await io.probeV2.runDecomposer(sourceMaterial, deps); break;
      }
      catch (err) {
        lastErr = err;
        // Per-attempt log (the retries were previously silent — only the FINAL
        // failure logged, so a slow retry-loop looked identical to a hang).
        console.warn(`[probe-v2/configure] decompose attempt ${attempt}/${DECOMPOSER_MAX_ATTEMPTS} failed material=${materialId}: ${err && err.message}`);
        // ONE ROW PER ATTEMPT, not one per job. The console line above already had
        // the attempt number and it is exactly what is gone by the time anyone
        // asks — a material that took three passes and one that took one are
        // indistinguishable afterwards, and a recovered carve leaves no trace at
        // all. Fire-and-forget, like every other caller: this runs on a path that
        // is already failing and must never become the reason it failed.
        recordGenerationFailure(failureDeps, {
          userId: ownerUserId,
          endpoint: 'probe-v2-configure',
          agent: 'decomposer',
          model: decomposerModel,
          phase: PHASE.REQUEST,
          error: err,
          attempt,
          systemPromptChars: deps && deps.systemPrompt ? deps.systemPrompt.length : null,
          // sessionId is null on purpose — a carve belongs to a MATERIAL, and there
          // is no session yet. materialId is the handle a professor can be asked
          // about ("the upload that failed"), so it rides in meta.
          meta: { materialId, sourceChars: typeof sourceMaterial === 'string' ? sourceMaterial.length : null },
        });
      }
    }
    if (!payload) {
      console.error(`[probe-v2/configure] decompose failed material=${materialId} after ${DECOMPOSER_MAX_ATTEMPTS} attempts:`, lastErr && lastErr.message);
      recordCarveOutcome({
        reason: declineReason || (lastErr && lastErr.message) || 'unknown',
        attempts: DECOMPOSER_MAX_ATTEMPTS,
        usedLegacy: false,
        failed: true,
      });
      await io.db.markProbeMaterialFailed(materialId, ownerUserId);
      return;
    }
    // THE OUTCOME ROW. Written on success as well as failure — the denominator is the
    // point. `usedLegacy` is the silent-downgrade signal: a probe carved by the old
    // agent is a different pedagogy from the one Scott wrote, and until now nothing
    // anywhere recorded which one a professor actually got.
    recordCarveOutcome({
      reason: usedLegacyCarve ? (declineReason || 'fell_back') : null,
      attempts: probeDeclines.length + (usedLegacyCarve ? 0 : 1),
      usedLegacy: usedLegacyCarve,
      declines: probeDeclines,
      servedFromCache,
    });
    // ---- VERBATIM-COPY CHECK — does the carve quote the professor's source? ----
    // The SAME guard lib/decompose-runner.js runs, on the path the pilot actually uses.
    // L15 shipped 2026-09-19 covering the PROJECTS path only, so the one surface a
    // professor uploads to during the fall pilot was the one surface with no detection
    // on it. Placed here, after the payload is settled and before the store, for the
    // same reason it sits there: the finding describes the artifact about to be written,
    // so the two cannot disagree. Checked against the WHOLE payload, because a copied
    // exam item can land in a label, a seed or the prose.
    //
    // IT OBSERVES, IT DOES NOT BLOCK — same contract as the projects path, deliberately
    // unchanged. A flagged carve is still stored and still served; the line below is the
    // whole effect. Making it block is a separate ruling (what does the professor get
    // INSTEAD?), and a blocking guard with a wrong threshold turns a rare reputational
    // problem into uploads that never complete. Pinned by
    // tests/verify/probe-carve-verbatim-copy.test.js.
    //
    // FAIL-OPEN BY CONTRACT. findVerbatimSpans never throws and returns [] when it
    // cannot tell; the catch is belt-and-suspenders for a programming error. This runs
    // inside a background job whose contract is that it never throws into its caller.
    try {
      const spans = findVerbatimSpans(
        typeof sourceMaterial === 'string' ? sourceMaterial : '',
        JSON.stringify(payload),
      );
      if (spans.length) {
        console.warn(
          `[verbatim-guard] material=${materialId} carve reproduces ${spans.length} span(s) `
          + `of the source verbatim; longest ${spans[0].words} words: `
          + `"${String(spans[0].text).slice(0, 120)}"`,
        );
      }
    } catch (e) {
      console.error(`[verbatim-guard] threw material=${materialId}:`, e && e.message);
    }
    // Gap-Finder scan size (#210, Scott's ruling + Taylor's Rule A): the creator's
    // stepper offers "Auto" because the number is DERIVED from the decomposition —
    // which does not exist until right here, ~100s after the stepper was shown. An
    // explicit number always wins; we only fill the blank. Absent mode, a Pre-Test,
    // or a hierarchy too thin to measure → nothing is written and probe_config is
    // left exactly as the creator set it.
    let configPatch = null;
    const createConfig = opts.probeConfig;
    if (createConfig && createConfig.mode === 'gapfinder'
        && (createConfig.gapfinder_target_areas === undefined || createConfig.gapfinder_target_areas === null)) {
      const derived = io.probeV2.deriveGapfinderTargetAreas(payload);
      if (derived) {
        configPatch = { ...createConfig, gapfinder_target_areas: derived };
        console.log(`[probe-v2/configure] derived gapfinder scan size material=${materialId} areas=${derived}`);
      }
    }
    // Concept tagging (#, 2026-08-20): bind this carve to the concept bank so
    // misconception cards can find authored problems by WHAT a principle is about
    // rather than by which upload it came from. Runs once per upload, mutates the
    // payload in place, and is persisted in the same write below — so the tags
    // travel with the carve and a human can read them off it.
    //
    // AUDIT: deliberately AFTER the carve succeeded and BEFORE the persist, and it
    // cannot throw (tagAndApply swallows everything). A tagging failure must never
    // cost a learner their carve — an untagged carve behaves exactly as every carve
    // did before this shipped, degrading to the material-keyed lookup.
    //
    // STILL RUNS ON A CACHE HIT (migration 103), deliberately, and it costs nothing.
    // A first draft of the cache skipped it — the stored row is written after this, so it
    // already carries whatever tags it got — and that was removed as inert complexity: the
    // tagger reads `principle_hierarchy` (lib/concept-tagger.js readPrincipleHierarchy),
    // which is the LEGACY carve's shape, and a Probe Decomposer payload carries
    // `decomposition` instead. So tagPrinciples early-returns {} with NO model call on
    // every payload this cache can hold, and skipping it would have bought nothing while
    // making a served carve follow a different path from a fresh one.
    const taggedCount = await io.conceptTagger.tagAndApply(payload, callModelWithTool);
    if (taggedCount > 0) {
      console.log(`[probe-v2/configure] concept-tagged ${taggedCount} principles material=${materialId}`);
    }

    // Stop at 'ready' — the prof reviews the decomposition and publishes explicitly
    // (spec A9). A write that throws AFTER a good decompose lands as 'failed' so the
    // status poll terminates instead of stranding at 'decomposing'.
    let persisted = false;
    try {
      await io.db.setProbePayload(materialId, ownerUserId, payload, configPatch);   // → 'ready'
      if (autoPublish) {
        await io.db.publishProbeMaterial(materialId, ownerUserId);       // 'ready' → 'published' (learner: no review gate)
      }
      persisted = true;
    } catch (err) {
      console.error(`[probe-v2/configure] persist failed material=${materialId}:`, err && err.message);
      // PHASE.PERSIST, not REQUEST: a carve that succeeded and was then lost is a
      // different incident from one that never came back, and it costs a real
      // Decomposer run. Collapsing the two would hide the more expensive one.
      recordGenerationFailure(failureDeps, {
        userId: ownerUserId,
        endpoint: 'probe-v2-configure',
        agent: 'decomposer',
        model: decomposerModel,
        phase: PHASE.PERSIST,
        error: err,
        meta: { materialId, carveSucceeded: true },
      });
      await io.db.markProbeMaterialFailed(materialId, ownerUserId);
    }

    // ---- Remember it, so the next upload of this material is free (migration 103) ----
    // AFTER the persist and OUTSIDE its try, for two separate reasons:
    //   * the cache must only ever hold carves that actually landed — storing first would
    //     leave a cached answer for a carve the professor never received;
    //   * a throw from inside that try is answered by markProbeMaterialFailed, so a cache
    //     write in there could fail a material that had already persisted fine.
    // Stores the payload as persisted, tags included, which is why a hit can skip the
    // tagging call above.
    if (persisted && payloadFromProbeCarve && sourceHash
        && typeof io.db.putProbeCarveCacheEntry === 'function') {
      try {
        await io.db.putProbeCarveCacheEntry(ownerUserId, sourceHash, {
          payload,
          // AUDIT: the handle for a future bulk invalidation, and the shape guard on read.
          // The key is the source hash ALONE, so an edit to the PUBLISHED Probe Decomposer
          // prompt does not invalidate anything — material already carved keeps serving the
          // old prompt's carve until someone clears the row. Deliberate (a prompt-coupled
          // key drops the whole cache on every edit); this column makes the clear targetable.
          carvedBy: PROBE_CARVE_CACHE_WRITER,
        });
      } catch (e) {
        console.error(`[probe-v2/configure] carve cache write threw material=${materialId}:`, e && e.message);
      }
    }
  } finally {
    decomposeProgress.delete(materialId);
  }
}

// The spend meter for vision OCR, injected into ocr.extractSelectedPages at both
// of its call sites (configure and retry-ocr).
//
// WHY IT EXISTS (2026-08-28). Every other Anthropic call in Summit is metered
// inside the callModel/callModelWithTool wrapper, which is what stopped seven
// call sites from silently going unrecorded (see the AUDIT on callModelWithTool).
// lib/ocr.js cannot use that wrapper: requiring server.js from lib would be
// circular, and it would cost the module the no-API-key testability that its
// injected `client` exists to preserve. So OCR gets the same treatment `client`
// and `extractText` already get -- injected from here.
//
// Driving the real upload path on 2026-08-28 (notes/ocr_check_2026-08-28.md)
// found four Opus-5 vision pages billed with no `token_usage` row at all. Opus 5
// is the most expensive per-call model in the system, and this was the only
// unmetered call site left in it.
//
// AUDIT: routed through tokenUsage.recordTokenUsage, NOT db.recordTokenUsage
// directly, so an OCR row gets what every other endpoint's row gets -- is_test
// tagging for synthetic traffic, latency normalization, and the mock-mode
// short-circuit that keeps eval runs out of the cost dashboard. Going straight
// to db would land OCR rows with none of that and quietly skew per-endpoint cost.
//
// AUDIT: fire-and-forget. The professor is waiting on the read, so a metering
// write must never sit in front of him. lib/ocr.js wraps this in its own
// try/catch as well; the belt-and-braces is deliberate, because this is the one
// metering call with a human blocked behind it.
//
// `row.page` is deliberately dropped: token_usage has no page column, and one
// row per page is already the grain.
function recordOcrUsage(row) {
  tokenUsage.recordTokenUsage({
    sessionId: row.sessionId,
    endpoint: row.endpoint,
    model: row.model,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    cacheCreationInputTokens: row.cacheCreationInputTokens,
    cacheReadInputTokens: row.cacheReadInputTokens,
    latencyMs: row.latencyMs,
    ttftMs: row.ttftMs,
    effort: row.effort,
  });
}

// POST /api/probe/v2/configure — STUB prof-config (option b), ASYNC. Creates the
// material row, kicks off the ~100s decompose in the BACKGROUND, returns 202
// immediately (a synchronous await would hold the HTTP request ~100s → killed by
// the proxy). The client polls GET …/material/:id/status until published/failed.
//
// DELIBERATE STUB SHORTCUTS (will NOT ossify — the real configure-probe slice
// replaces this, see plan §entry-gate):
//   * No prof-role auth — any signed-in user can configure. Real gate: faculty role.
//   * Fire-and-forget background job — no crash recovery (see runDecomposeJob).
// Origin: 2026-06-12 — unblocks a real source-material smoke before the prof
// review/entry UX exists. (Decompose now stops at 'ready'; the prof publishes
// explicitly via POST …/publish after reviewing — spec A9.)
// handleUpload (multer + 10MB guard) lets the prof UPLOAD a file (PDF/docx/pptx);
// extractText pulls the text. A pasted `sourceMaterial` string still works too —
// multer passes JSON requests through untouched, so the JSON path is unchanged.
app.post('/api/probe/v2/configure', handleUpload, async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    // reportMode is deliberately NOT read off the body (Taylor ruled 2026-08-27).
    // THE PROFESSOR NO LONGER SETS A SHARING LEVEL ON HIS STUDENTS' BEHALF. That was
    // one of the four things that would push the pilot into the institution's formal
    // FERPA + security review (notes/legal/08_Reynolds_Pilot_Understanding_draft.md
    // §2), and it read as wrong to the professor himself: "I can also choose the
    // privacy, but that is weird because I thought my students had to choose that."
    //
    // Every professor-created material is minted at the TOP of the old ladder, which
    // since AUTO-REPORT (2026-09-01) simply means "this material shares". There is no
    // ceiling left for it to be the top OF: shapeProfReport's Math.min is deleted and
    // sessions.student_share_level decides nothing. What survives here is the reason
    // the professor sets no value — that is trigger (d) above, and it is now true by
    // construction rather than by a pinned input.
    //
    // NOT a widening of anything already minted: disclosed_mode is locked write-once
    // at probe start, so raising a material's ceiling cannot reach back into a
    // running or finished session (probe-start-resume-contract.test.js). Verified on
    // live data 2026-08-27: all 25 professor-created materials were ALREADY
    // named_gaps, so this changes no existing row and no existing session.
    //
    // SCOPE — this endpoint only. The learner's OWN project probe still mints at
    // 'none' (the /api/projects/:id/probe path below): a learner project has no
    // professor audience, and pinning it would invent one.
    const { title, courseId, probeConfig } = req.body || {};
    const reportMode = probeV2.PROF_MATERIAL_REPORT_MODE;
    // #185: probeConfig is an OPTIONAL prof-set config bag (target size, priority,
    // answer mode, assessment_format). Reject a non-object so a malformed value can't
    // land in the column; null/absent = no config (every mode behaves as today).
    let cfg = null;
    if (probeConfig !== undefined && probeConfig !== null && probeConfig !== '') {
      // This endpoint takes BOTH a JSON body (pasted text) and multipart/form-data
      // (file upload). Multipart flattens every field to a string, so the create-
      // probe form sends probeConfig as a JSON string on that path — parse it here
      // or a file-uploaded probe could never carry a mode. Unparseable → 400, never
      // silently dropped (a swallowed config = a probe on the wrong mode).
      let parsed = probeConfig;
      if (typeof parsed === 'string') {
        try { parsed = JSON.parse(parsed); }
        catch (e) { return res.status(400).json({ error: 'invalid_probe_config' }); }
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return res.status(400).json({ error: 'invalid_probe_config' });
      }
      // Validate the one field the UI sets. Absent mode stays allowed (existing
      // mode-less probes keep running base Prober — Taylor ruled: leave them).
      // Same flag gate as the project path above: 'lecture' is only a legal value
      // while LECTURE_MODE_ENABLED is on (spec A8).
      if (parsed.mode !== undefined && parsed.mode !== null
          && parsed.mode !== 'gapfinder' && parsed.mode !== 'pretest'
          && !(parsed.mode === 'lecture' && LECTURE_MODE_ENABLED)) {
        return res.status(400).json({ error: 'invalid_probe_mode' });
      }
      // Gap-Finder scan size: same 1-10 integer contract as the project path
      // (never coerced, never stored out of range). Absent = "Auto" — the creator
      // left the stepper alone and runDecomposeJob derives it (#210). Multipart
      // flattens everything to strings, so a numeric string is accepted and
      // normalized here; anything else is a 400 rather than a silent drop.
      if (parsed.gapfinder_target_areas !== undefined && parsed.gapfinder_target_areas !== null
          && parsed.gapfinder_target_areas !== '') {
        const areas = typeof parsed.gapfinder_target_areas === 'string'
          ? Number(parsed.gapfinder_target_areas)
          : parsed.gapfinder_target_areas;
        if (!Number.isInteger(areas) || areas < 1 || areas > 10) {
          return res.status(400).json({ error: 'invalid_gapfinder_target_areas' });
        }
        parsed.gapfinder_target_areas = areas;
      } else {
        delete parsed.gapfinder_target_areas;   // Auto — leave the blank for the derivation
      }
      cfg = parsed;
    }
    // Source = an uploaded file (extract its text) OR a pasted string.
    let sourceMaterial = req.body && req.body.sourceMaterial;
    // Set when the professor's pages had to be OCR'd — see the review-stop
    // branch after the material is created.
    let ocrRead = null;

    if (req.file) {
      const isPdf = /\.pdf$/i.test(req.file.originalname || '');

      if (isPdf) {
        // PAGE-SELECTED READ (migration 090). Reynolds assigns chapters that are
        // photographs of pages and usually wants only a few of them, so a PDF is
        // read page by page against his selection rather than whole. Any page
        // that comes back empty is a picture and goes through OCR.
        //
        // The page selection is REQUIRED on this path (spec F4): a professor who
        // leaves it blank is blocked until he picks a range or explicitly asks
        // for the whole document, so a 400-page scanned book can never start an
        // unbounded job by accident.
        try {
          ocrRead = await ocr.extractSelectedPages({
            buffer: req.file.buffer,
            pageRange: req.body && req.body.pageRange,
            client: anthropicClient,
            extractText,
            recordUsage: recordOcrUsage,
          });
        } catch (e) {
          // A page-range refusal is the professor's to fix and gets a plain
          // sentence back; anything else is a read failure.
          if (/^page_(range|count)_/.test(e.message)) {
            let pageCount = null;
            try { pageCount = await ocr.pdfPageCount(req.file.buffer); } catch { /* unreadable */ }
            return res.status(400).json({
              error: e.message,
              detail: ocr.pageRangeMessage(e.message, pageCount),
              pageCount,
            });
          }
          console.error('[probe-v2/configure] page read failed:', e.message);
          return res.status(400).json({ error: 'could_not_read_file' });
        }
        sourceMaterial = ocrRead.text;
      } else {
        try {
          sourceMaterial = await extractText(req.file.buffer, req.file.originalname);
        } catch (e) {
          // THE TRACE (PILOT blocker #1). Every refusal now logs the extension,
          // so the next one is diagnosable from Render's logs instead of leaving
          // nothing anywhere — which is what made a code-file rejection look like
          // a mystery. Deliberately a log line and NOT a database row: a row would
          // newly retain a professor's filename for a file we otherwise discard.
          const ext = path.extname(req.file.originalname || '').toLowerCase() || '(none)';
          console.error(
            `[probe-v2/configure] extractText failed ext=${ext} code=${e.code || 'parser_error'}:`,
            e.message,
          );
          // An unsupported type is the professor's to fix in one action, so it
          // gets the sentence saying which action. A parser failure is ours, and
          // its message stays in the log above.
          return res.status(400).json({
            error: 'could_not_read_file',
            ...(e.code === 'unsupported_file_type' ? { detail: e.detail } : {}),
          });
        }
      }

      // Scanned-PDF guard. Scoped to the FILE branch on purpose: the pasted-text
      // branch below keeps its existing `source_material_required` code so
      // existing callers of that error path are unaffected.
      //
      // Still load-bearing after 090: OCR can come back empty too (a blank page,
      // a photograph of something that isn't text). Its message is now the
      // honest one for that case rather than "convert it yourself".
      const unusable = unusableSourceReason(sourceMaterial, req.file.originalname);
      if (unusable) {
        console.log(`[probe-v2/configure] rejected unusable extraction: ${req.file.originalname}`);
        return res.status(400).json({ error: 'no_readable_text', detail: unusable });
      }
    }
    if (!sourceMaterial || typeof sourceMaterial !== 'string' || !sourceMaterial.trim()) {
      return res.status(400).json({ error: 'source_material_required' });
    }
    // (The old invalid_report_mode 400 is gone with the body field — there is no
    // client-supplied mode left to validate. A caller that still sends one is not an
    // error; the value is simply ignored.)
    // THE REVIEW STOP (migration 090). OCR is lossy in a way that is silent, so
    // a material whose pages had to be OCR'd is created PARKED — read, stored,
    // and waiting on the professor — and the carve does not start. He reads the
    // text, corrects or retries it, and accepts; POST .../accept-text starts the
    // carve on what he accepted.
    //
    // A document that already carried machine-readable text is NOT lossy and
    // does not stop: it flows straight to the carve exactly as it did before.
    if (ocrRead && ocrRead.ocrRan) {
      const parkedId = await db.createProbeMaterial({
        ownerUserId: req.user_id, title, courseId, reportMode, probeConfig: cfg,
        payloadStatus: 'awaiting_text',
        sourceText: sourceMaterial,
        // The read that produced this row IS an attempt (Taylor ruled 2026-08-28).
        // A retry re-reads the whole page selection, so every pass costs the same;
        // leaving this at the column default handed out a free first read and made
        // the real ceiling OCR_MAX_ATTEMPTS + 1 full-cost reads.
        ocrAttempts: 1,
      });
      console.log(`[probe-v2/configure] parked for text review material=${parkedId} ocr_pages=${ocrRead.ocrPages.join(',')}`);
      return res.status(202).json({
        ok: true,
        materialId: parkedId,
        status: 'awaiting_text',
        pages: ocrRead.pages,
        ocrPages: ocrRead.ocrPages,
        reviewUrl: `/probe-text-review.html?material=${parkedId}`,
      });
    }

    // sourceText PERSISTED (2026-08-31, blocker #4). It used to be stored only on
    // the OCR/text-review path, so a normally-uploaded material carved once and then
    // threw its own source away — and every later operation that needs the source
    // was impossible. Found by driving the reframe on a real upload: the route 409'd
    // because the material it was asked to re-carve had nothing left to carve.
    // AUDIT: this is the professor's uploaded course material sitting in a column
    // that was previously null for most rows. It is already what the carve was built
    // from and it is owner-scoped everywhere it is read; the change is that it now
    // OUTLIVES the carve. If retention ever needs to be bounded, this is the row.
    const materialId = await db.createProbeMaterial({
      ownerUserId: req.user_id, title, courseId, reportMode, probeConfig: cfg,
      sourceText: sourceMaterial,
    });
    // Fire-and-forget — NOT awaited. The .catch is mandatory (an unawaited
    // rejection is an unhandledRejection); runDecomposeJob already marks 'failed'
    // on expected paths, so this only traps a truly unexpected throw.
    // #185 W21: pass the exam format (if the prof set one) so Pre-Test seeds mirror it.
    runDecomposeJob(materialId, req.user_id, sourceMaterial, {
      assessmentFormat: cfg && cfg.assessment_format, probeConfig: cfg,
      draftsOptedIn: browserOptedIntoDrafts(req),
    }).catch((err) => {
      console.error(`[probe-v2/configure] job crashed material=${materialId}:`, err && err.message);
    });
    return res.status(202).json({ ok: true, materialId, status: 'decomposing' });
  } catch (err) {
    console.error('[probe-v2/configure] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// ============================================================
// THE SCANNED-SOURCE REVIEW STOP (migration 090)
// ============================================================
//
// Four endpoints serving one screen: the professor reads the text Summit OCR'd
// out of his selected pages, fixes anything wrong, and accepts it. Only then
// does the carve run.
//
// AUDIT: every one of these is owner-scoped in the DB layer, not here — a
// non-owner gets null back and a 404, which never confirms the id exists.

// GET .../review — the parked text, for the review screen.
app.get('/api/probe/v2/material/:materialId/review', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const material = await db.getProbeMaterialForReview(req.params.materialId, req.user_id);
    if (!material) return res.status(404).json({ error: 'not_found' });
    return res.json({
      materialId: material.materialId,
      title: material.title,
      status: material.status,
      sourceText: material.sourceText || '',
      ocrAttempts: material.ocrAttempts || 0,
      maxOcrAttempts: ocr.OCR_MAX_ATTEMPTS,
      retriesLeft: Math.max(0, ocr.OCR_MAX_ATTEMPTS - (material.ocrAttempts || 0)),
    });
  } catch (err) {
    console.error('[probe-v2/review] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// PUT .../text — save the professor's corrections.
//
// Called as he types (debounced) so closing the tab mid-edit does not lose the
// work — spec AC6. Status-guarded in the DB layer to 'awaiting_text', so a save
// that arrives after he already accepted cannot rewrite the source under a
// running carve.
app.put('/api/probe/v2/material/:materialId/text', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { sourceText } = req.body || {};
    if (typeof sourceText !== 'string') return res.status(400).json({ error: 'source_text_required' });
    const saved = await db.saveProbeMaterialSourceText(req.params.materialId, req.user_id, sourceText);
    if (!saved) return res.status(409).json({ error: 'not_awaiting_text' });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[probe-v2/review] save failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// POST .../retry-ocr — read the pages again.
//
// A fresh vision call genuinely can come back better, so this is the answer to
// "the OCR is too garbled to fix by hand".
//
// WHY THIS TAKES THE FILE AGAIN: the uploaded PDF is not stored — only the text
// read out of it is (migration 090). So a re-read needs the file back. That is
// the trade for not keeping a copy of every professor's course material on disk;
// the review screen asks him to pick the same file and page range.
//
// AUDIT: ocr_attempts is the spend ceiling. It is checked here and written in
// the same statement as the new text (recordProbeMaterialOcrRetry), so a crash
// between the read and the write cannot hand out a free retry.
app.post('/api/probe/v2/material/:materialId/retry-ocr', handleUpload, async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const material = await db.getProbeMaterialForReview(req.params.materialId, req.user_id);
    if (!material) return res.status(404).json({ error: 'not_found' });
    if (material.status !== 'awaiting_text') return res.status(409).json({ error: 'not_awaiting_text' });

    const attempts = material.ocrAttempts || 0;
    if (attempts >= ocr.OCR_MAX_ATTEMPTS) {
      return res.status(429).json({
        error: 'ocr_retry_limit',
        detail: 'Summit has re-read these pages as many times as it can. Correct the text by hand, or upload a clearer scan.',
      });
    }
    if (!req.file) return res.status(400).json({ error: 'file_required' });

    let read;
    try {
      read = await ocr.extractSelectedPages({
        buffer: req.file.buffer,
        pageRange: req.body && req.body.pageRange,
        client: anthropicClient,
        extractText,
        recordUsage: recordOcrUsage,
      });
    } catch (e) {
      if (/^page_(range|count)_/.test(e.message)) {
        let pageCount = null;
        try { pageCount = await ocr.pdfPageCount(req.file.buffer); } catch { /* unreadable */ }
        return res.status(400).json({ error: e.message, detail: ocr.pageRangeMessage(e.message, pageCount), pageCount });
      }
      console.error('[probe-v2/review] retry read failed:', e.message);
      return res.status(400).json({ error: 'could_not_read_file' });
    }

    const wrote = await db.recordProbeMaterialOcrRetry(
      req.params.materialId, req.user_id, read.text, attempts + 1,
    );
    if (!wrote) return res.status(409).json({ error: 'not_awaiting_text' });

    return res.json({
      ok: true,
      sourceText: read.text,
      ocrAttempts: attempts + 1,
      retriesLeft: Math.max(0, ocr.OCR_MAX_ATTEMPTS - (attempts + 1)),
    });
  } catch (err) {
    console.error('[probe-v2/review] retry failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// POST .../accept-text — the professor accepts; the carve starts.
//
// This is the handoff the whole review stop exists for. The carve runs on the
// text the DB returns from the accepting update, NOT on anything the browser
// sends here — a racing save cannot slip different text into the job.
//
// AUDIT: acceptProbeMaterialText is status-guarded, so a double-click can only
// win once; the second call gets null back and starts no job.
app.post('/api/probe/v2/material/:materialId/accept-text', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const materialId = req.params.materialId;

    const accepted = await db.acceptProbeMaterialText(materialId, req.user_id);
    if (accepted === null) return res.status(409).json({ error: 'not_awaiting_text' });
    if (!accepted || !accepted.trim()) {
      // Nothing to carve. Fail the material honestly rather than handing the
      // Decomposer an empty source and letting it invent a reason.
      await db.markProbeMaterialFailed(materialId, req.user_id).catch(() => {});
      return res.status(400).json({ error: 'source_material_required' });
    }

    const material = await db.getProbeMaterialForReview(materialId, req.user_id);
    // The config the professor set at create time, read back off the row. It is
    // NOT re-sent by the browser: runDecomposeJob uses probeConfig to derive the
    // Gap-Finder scan size and assessmentFormat to shape Pre-Test seeds, so
    // omitting it would quietly turn every scanned probe into a mode-less one.
    const cfg = (material && material.probeConfig) || null;

    // Fire-and-forget, exactly as /configure does. The .catch is mandatory: an
    // unawaited rejection is an unhandledRejection.
    runDecomposeJob(materialId, req.user_id, accepted, {
      assessmentFormat: cfg && cfg.assessment_format,
      probeConfig: cfg,
      draftsOptedIn: browserOptedIntoDrafts(req),
    }).catch((err) => {
      console.error(`[probe-v2/accept-text] job crashed material=${materialId}:`, err && err.message);
    });

    console.log(`[probe-v2/accept-text] carve started material=${materialId} chars=${accepted.length}`);
    return res.status(202).json({ ok: true, materialId, status: 'decomposing', title: material && material.title });
  } catch (err) {
    console.error('[probe-v2/accept-text] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// GET /api/probe/v2/materials — the professor's own materials (for the prof hub).
app.get('/api/probe/v2/materials', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const materials = await db.listProbeMaterials(req.user_id);
    // Which probe modes this caller may CREATE. The server owns the answer so the UI
    // never renders an option the configure endpoint would 400 (2026-08-17).
    // 'pretest' is absent unless PRE_TEST_DOOR_ENABLED is on: hidden from the UI, still
    // runs for the one material that already uses it. 'lecture' appears only while its
    // flag is on, so with the flag off the professor page looks exactly as it did before
    // (spec A8).
    // ADDITIVE: an older cached page ignores this field and behaves as it does today.
    const availableModes = ['gapfinder'];
    // 'pretest' is no longer unconditionally absent — it returns while
    // PRE_TEST_DOOR_ENABLED is on (2026-09-17). extraProbeModes() is [] with the flag
    // off, so this line is a no-op today and the comment above still holds.
    availableModes.push(...extraProbeModes());
    if (LECTURE_MODE_ENABLED) availableModes.push('lecture');
    return res.status(200).json({ materials, availableModes });
  } catch (err) {
    console.error('[probe-v2/materials] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// GET /api/probe/v2/materials/completion — the professor's completion strip.
//
// IN ONE LINE: how far his class got on each material, plus whether the Scorer
// silently failed on a batch. The fall pilot could answer neither.
//
// OWNER-SCOPED, and the gate is structural rather than a check: db returns only
// materials whose owner_user_id is this caller, and only sessions belonging to
// that id set, so there is no material id to guess at. Auth is the first
// statement in the handler, before any read or write. Mirrors the /reports
// endpoint's shape (owner-gate in db, privacy ladder in the pure shaper).
//
// AUDIT: ONE fetch for every card. professor.html carried a standing AUDIT note
// that a per-material count would be an N+1 smuggled into a UI pass — that is
// why this is a list endpoint and not /material/:id/completion. Do not add a
// single-material variant without a reason; the list is what the page needs.
//
// AUDIT: the counts are NOT the class report. shapeCompletionCounts deliberately
// exposes no score and no student name, at any report mode — the strip is a
// glance, and the roster stays behind the already-gated /reports endpoint.
app.get('/api/probe/v2/materials/completion', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const raw = await db.getProbeCompletionCounts(req.user_id);
    const materials = raw.map((m) => ({
      materialId: m.materialId,
      title: m.title,
      status: m.status,
      ...probeV2.shapeCompletionCounts({
        reportMode: m.reportMode, status: m.status, sessions: m.sessions,
      }),
    }));
    return res.status(200).json({ materials });
  } catch (err) {
    console.error('[probe-v2/materials-completion] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// DELETE /api/probe/v2/material/:materialId — owner-scoped delete (clear a stuck
// or unwanted material). Idempotent: deleting a non-existent/non-owned row is a no-op.
app.delete('/api/probe/v2/material/:materialId', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    await db.deleteProbeMaterial(req.params.materialId, req.user_id);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('[probe-v2/material-delete] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// GET /api/probe/v2/material/:materialId/status — the async configure POLL.
// Owner-scoped status ONLY (never the server-only payload). 404 on unknown/non-owner.
app.get('/api/probe/v2/material/:materialId/status', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { materialId } = req.params;
    if (!materialId) return res.status(400).json({ error: 'material_id_required' });
    const row = await db.getProbeMaterialStatus(materialId, req.user_id);
    if (!row) return res.status(404).json({ error: 'material_not_found' });
    const out = { status: row.status };
    // Live decompose telemetry (present only while this process is running the job)
    // — lets the prof UI show "pass N" + elapsed and restart its word cycle on retry.
    const prog = decomposeProgress.get(materialId);
    if (prog) {
      out.attempt = prog.attempt;
      out.elapsedMs = Date.now() - prog.startedAt;
      // maxAttempts rides along so the prof UI can say "attempt 2 of 3" without
      // hardcoding a retry count that lives here. The client renders the pair or
      // nothing; it never invents the denominator.
      out.maxAttempts = DECOMPOSER_MAX_ATTEMPTS;
    }
    return res.status(200).json(out);
  } catch (err) {
    console.error('[probe-v2/material-status] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// ── Probe v2 professor-facing surface (migration 030) ─────────────────
// All owner-scoped; non-owner / unknown → 404 (no leak). Spec: probe_prof_read_spec.md.

// THE report-mode PUT IS DELETED (Taylor ruled 2026-08-28). It was the last way a
// professor could set a sharing level on his students' behalf: owner-authenticated,
// reachable from a network tab, and able to LOWER a material below what students had
// already chosen. No UI ever called it after the create-form picker came out
// (170ed44). Every professor material is now pinned to probeV2.PROF_MATERIAL_REPORT_MODE
// at create and stays there for life; the STUDENT's own level is the only lever on
// what the professor sees. Do not reintroduce a write path to report_mode without
// re-ruling the consent boundary — see notes/legal/reviewed/11_FERPA_non_involvement_checklist.md.

// PUT …/course — owner-scoped (re)link the material to a course, or DETACH
// (courseId null/'' → course_id NULL). The course link drives the first-session-
// probe fork; changing it affects FUTURE sessions only. Owner-gate via the config
// read → owner-scoped update (the shape the deleted report-mode PUT used). courseId is NOT validated
// as an owned course — the picker only offers the prof's own courses, and a bad id
// just means no fork ever fires for it (matches the configure path).
app.put('/api/probe/v2/material/:materialId/course', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { materialId } = req.params;
    const courseId = (req.body && req.body.courseId) ? String(req.body.courseId) : null;
    const cfg = await db.getProbeMaterialConfig(materialId, req.user_id);
    if (!cfg) return res.status(404).json({ error: 'material_not_found' });
    await db.setProbeMaterialCourse(materialId, req.user_id, courseId);
    return res.status(200).json({ ok: true, courseId });
  } catch (err) {
    console.error('[probe-v2/course] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// PUT …/title — owner-scoped rename. Title is display-only metadata, so allowed
// in any status. Same shape as the course PUT (owner-gate via config read → update).
app.put('/api/probe/v2/material/:materialId/title', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { materialId } = req.params;
    const title = (req.body && typeof req.body.title === 'string') ? req.body.title.trim() : '';
    if (!title) return res.status(400).json({ error: 'title_required' });
    if (title.length > 200) return res.status(400).json({ error: 'title_too_long' });
    // Owner-gate via the config read (null → 404), then the owner-scoped update.
    const cfg = await db.getProbeMaterialConfig(materialId, req.user_id);
    if (!cfg) return res.status(404).json({ error: 'material_not_found' });
    await db.setProbeMaterialTitle(materialId, req.user_id, title);
    return res.status(200).json({ ok: true, title });
  } catch (err) {
    console.error('[probe-v2/title] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// GET …/payload — the prof reviews the decomposition (answer key). OWNER-ONLY —
// this is the only place the payload is returned, and never to a learner.
app.get('/api/probe/v2/material/:materialId/payload', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const cfg = await db.getProbeMaterialConfig(req.params.materialId, req.user_id);
    if (!cfg) return res.status(404).json({ error: 'material_not_found' });
    // LEAK GUARD (migration 040, plan §2.5, spec failure 11): the payload is the
    // SERVER-ONLY answer key. Owner-scope above does NOT protect a learner project
    // — its owner IS the test-taker. Only a course TEMPLATE (professor-reviewed) may
    // expose its payload. A learner project / student copy material (project_id set,
    // not a template) → 404, same as not-found (no existence leak). Legacy course /
    // standalone materials (project_id null) are unaffected.
    if (cfg.projectId) {
      const isTemplate = await db.getProjectIsTemplate(cfg.projectId);
      if (!isTemplate) return res.status(404).json({ error: 'material_not_found' });
    }
    // `designable` replaced `reframable` on 2026-09-01. The question the professor's
    // screen needs answered is now whether a DESIGN SESSION can run, not whether a
    // one-shot reframe can — and both rest on the same two facts (a new-shape carve,
    // and a source to re-carve from), so the check moved rather than being duplicated.
    const designable = cfg.status === 'ready' && probeDesignPlan.shouldRunDesignSession({
      autoPublish: false,
      hasSource: !!cfg.hasSourceText,
      carveIsNew: probeLegacyView.isNewCarveShape(cfg.payload),
    });
    // A NEW-SHAPE CARVE IS TRANSLATED FOR THE VIEWERS, not shipped raw.
    //
    // THE BUG THIS FIXES (Taylor 2026-09-04, live): decomposition-view.html reads
    // `principle_hierarchy` and `seeds`, which is every payload written before the
    // #344 cutover. A new-shape carve has neither — it has `decomposition` — so
    // "Review decomposition" rendered a page containing ONLY the depth target. Not an
    // error, not an empty state: a professor's whole carve silently absent from the
    // one screen built to show it to him.
    //
    // Translating here rather than teaching the client both shapes: every other reader
    // of this endpoint would need the same fork, and deriveLegacyProbeView already
    // exists and is separately tested. forProber stays FALSE — this is the owner's own
    // material and the answers are his; the firewall is the PROBER's payload, not this.
    const view = probeLegacyView.isNewCarveShape(cfg.payload)
      ? probeLegacyView.deriveLegacyProbeView(cfg.payload, { forProber: false })
      : cfg.payload;
    // title so the design screen can name the material without a second fetch.
    // doorFlags rides this response because the design page already awaits it before the
    // first turn, so no new round trip and no new failure mode. ADDITIVE: an older cached
    // page ignores the field, and a page that never receives it shows one door.
    return res.status(200).json({ payload: view, status: cfg.status, reportMode: cfg.reportMode, designable, title: cfg.title, doorFlags: DOOR_FLAGS });
  } catch (err) {
    console.error('[probe-v2/material-payload] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// POST …/publish — explicit publish after review (A9). Status-guarded: only 'ready'.
app.post('/api/probe/v2/material/:materialId/publish', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { materialId } = req.params;
    const cfg = await db.getProbeMaterialConfig(materialId, req.user_id);
    if (!cfg) return res.status(404).json({ error: 'material_not_found' });
    if (cfg.status !== 'ready') return res.status(409).json({ error: 'not_ready', status: cfg.status });
    await db.publishProbeMaterial(materialId, req.user_id);
    return res.status(200).json({ ok: true, status: 'published' });
  } catch (err) {
    console.error('[probe-v2/material-publish] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// ===========================================================================
// The professor's hand-edit of one question, between carve and publish.
// ===========================================================================
// The FRAMING and REFRAME routes that used to live here were removed 2026-09-01.
// Scott's pre-probe design session (#344) collects the same thing in conversation
// and re-carves through the Architect's capped scoped-recall rather than a whole
// re-carve on a free-text form, so keeping both would have been two ways to bend the
// same carve — drifting the first time either changed.
//
// The endpoints went with the form deliberately. An authenticated professor could
// still have POSTed /reframe by URL and silently replaced a material's questions
// with no surface anywhere saying why; a dead route that re-carves is a liability,
// not a spare part.
//
// What survives is the one thing the design session does NOT do: rewording a single
// question by hand. lib/probe-class-framing.js also survives — applySeedEdit is what
// this route calls, and runProbeCarve still accepts a classFraming block for when
// the Intake's notes are wired into the carve.
app.patch('/api/probe/v2/material/:materialId/seed/:index', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { materialId } = req.params;
    const index = Number(req.params.index);
    const cfg = await db.getProbeMaterialConfig(materialId, req.user_id);
    if (!cfg) return res.status(404).json({ error: 'material_not_found' });
    if (cfg.status !== 'ready') return res.status(409).json({ error: 'not_editable', status: cfg.status });
    let next;
    try {
      next = probeClassFraming.applySeedEdit(cfg.payload, index, {
        problem: req.body && req.body.problem,
        code: req.body && req.body.code,
      });
    } catch (e) {
      // The pure function's message names what was wrong (empty question, index out
      // of range) and is safe to surface — it describes his own input, nothing else.
      return res.status(400).json({ error: 'invalid_edit', detail: e.message });
    }
    const wrote = await db.replaceProbePayload(materialId, req.user_id, next);
    if (!wrote) return res.status(409).json({ error: 'not_editable' });
    // ANSWER-KEY DRIFT, surfaced rather than hidden. He edited the QUESTION; the
    // answer and rubric are untouched and were written against the OLD wording, and
    // the Scorer grades against them. A small rewording is fine; a different
    // question means the key is now wrong and only he can know which this was.
    return res.status(200).json({
      ok: true,
      answerKeyUnchanged: true,
      warning: 'The answer key and rubric for this question were not changed. If you changed what the question asks, re-carve instead of editing.',
    });
  } catch (err) {
    console.error('[probe-v2/material-seed-edit] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// GET …/reports — the prof-facing class report. The owner-gate + raw fetch live in
// db.getProbeReportsForMaterial; the privacy ladder + firewall + aggregate live in
// the pure shapeProfReport. Non-owner → 404.
app.get('/api/probe/v2/material/:materialId/reports', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const data = await db.getProbeReportsForMaterial(req.params.materialId, req.user_id);
    if (!data) return res.status(404).json({ error: 'material_not_found' });
    // AGGREGATE MISCONCEPTIONS (blocker 7) are ON. Taylor ruled the rung
    // (aggregate_gaps), the field set (the short label only) and the floor (2
    // students per concept) on 2026-08-26, then ruled again to ship live rather
    // than dark. What crosses is constrained in the pure shaper, not here.
    //
    // A KILL SWITCH, NOT AN OPT-IN -- note isFlagOff, and note the INVERTED name.
    // This is the PAYWALL_DISABLED shape, used here for the same reason: on a
    // consent surface the failure that matters is "we cannot turn it off in a
    // hurry", not "it did not turn on". Setting PROF_MISCONCEPTIONS_DISABLED to
    // any of 1/true/yes/on withdraws the whole block from every professor
    // immediately, with no deploy, and the response reverts to byte-identical to
    // its pre-2026-08-26 shape.
    //
    // AUDIT: the block is empty in practice unless MISCONCEPTION_CARDS_ENABLED was
    // on at SCORING time -- that flag is what writes sessions.probe_cards, and a
    // session scored without it has no cards and never will. Both flags are one
    // system; see DEBUGGING.md.
    return res.status(200).json(probeV2.shapeProfReport({
      ...data,
      includeMisconceptions: isFlagOff('PROF_MISCONCEPTIONS_DISABLED'),
    }));
  } catch (err) {
    console.error('[probe-v2/material-reports] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// POST /api/probe/v2/:sessionId/share-level IS DELETED (auto-report, 2026-09-01).
//
// It was the learner's "change how much my professor sees" surface. There is no
// such choice any more: a completed probe reports their name and gaps
// automatically, disclosed on the start screen before the first question
// (notes/specs/probe_scoring_report_spec.md § Consent, privacy policy §7).
//
// GONE RATHER THAN 410'd on purpose. A route that answers at all is a route a
// client can be written against, and the one thing this consent model must never
// grow back is a post-hoc control that implies results can be retracted -- privacy
// policy §7 says plainly that they cannot. An unknown path 404s, which is the
// honest answer.
//
// db.setStudentShareLevel is deleted with it. The COLUMN stays; see db.js.

app.post('/api/experiment/event', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { event_type: eventType, session_id: bodySessionId, metadata } = req.body || {};
    if (!eventType || typeof eventType !== 'string') {
      return res.status(400).json({ error: 'invalid_event_type' });
    }
    if (eventType === 'paid') {
      // 'paid' must come from the Stripe webhook (verified). Block here.
      return res.status(400).json({ error: 'paid_events_via_webhook_only' });
    }
    // Cohort hardcoded to 'probe' for ALL probe-flow events. Experiment 1
    // participants are distinguished at query time via JOIN on
    // profiles.experiment_cohort, not at event-write time.
    const cohort = 'probe';
    await db.recordExperimentEvent({
      userId: req.user_id,
      cohort,
      eventType,
      sessionId: bodySessionId || null,
      metadata: metadata || null,
    });
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('[experiment/event] unhandled error:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// ---------------------------------------------
// POST /api/me/set-cohort
// Frontend tags new signups via a `?cohort=` query param at recruitment URL.
// After magic-link auth completes, the frontend POSTs here to persist the
// cohort on the profile. Allowed cohort values are an explicit allowlist —
// defense against arbitrary tagging.
// ---------------------------------------------
const ALLOWED_COHORTS = new Set(['probe_1']);
app.post('/api/me/set-cohort', async (req, res) => {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { cohort } = req.body || {};
    if (!cohort || typeof cohort !== 'string') {
      return res.status(400).json({ error: 'invalid_cohort' });
    }
    if (!ALLOWED_COHORTS.has(cohort)) {
      return res.status(400).json({ error: 'unknown_cohort' });
    }
    await db.setExperimentCohort(req.user_id, cohort);
    return res.status(200).json({ ok: true, cohort });
  } catch (err) {
    console.error('[me/set-cohort] unhandled error:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
});

// ---------------------------------------------
// POST /api/interest — beta interest-capture (Option D: soft gate with grant)
//
// Two modes per Option D (2026-05-21):
//   1. Email submit (declined=false) — records signup + grants N credits to
//      signed-in user (typically 25). User continues to Summit.
//   2. Decline (declined=true)        — records decline + no grant. User cannot
//      continue to Summit (frontend shows "OK, see you later" state).
//
// Both modes write a single atomic transaction via db.addInterestSignup →
// atomic_record_interest() (migration 007). The grant only fires for
// signed-in + email-submit cases.
//
// Surfaces: probe.html (standalone probe report) and demo.html (prof demo
// video). The paywall form that used to feed this was REMOVED 2026-09-09
// when the $7.99 subscription became the paywall's headline path — the
// endpoint and its collected signups are untouched, it simply has no
// caller there any more. `declined=true` now has NO producer repo-wide.
// ---------------------------------------------
// Option E (2026-05-21): email submit captures interest signal WITHOUT
// granting credits. Access via code redemption only — manually distributed
// to forwarded profs via Reynolds. Defaults to 0; env var INTEREST_CREDITS_GRANT
// lets us experiment with a grant amount in the future without a redeploy.
const INTEREST_CREDITS_GRANT = parseInt(
  process.env.INTEREST_CREDITS_GRANT || '0',
  10,
);

// Fire-and-forget Discord alert on a new demo signup. Best-effort ONLY: it must
// never block or fail the signup response, so all errors are swallowed.
// - Webhook URL lives in an env var (it's a secret — anyone holding it can post
//   to the channel) and is never committed. Unset = alerts disabled (no-op).
// - PII: the email + note are sent to Discord (an external service). This is why
//   it's opt-in via env var and points at a private channel.
// - Security: email/notes are user-typed. allowed_mentions.parse=[] hard-disables
//   ALL mention parsing so an injected "@everyone" in the note can't ping anyone.
async function notifyDiscordSignup({ email, notes, source }) {
  const webhookUrl = process.env.DISCORD_INTEREST_WEBHOOK_URL;
  if (!webhookUrl) return; // alerts disabled when unset

  // AUDIT: 3s timeout via AbortController so a slow/hung Discord never piles up
  // pending requests. Tied to the fetch cancellation seam.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const lines = [
      '**New Summit demo signup** 🏔️',
      `**Email:** ${email}`,
      notes ? `**Note:** ${notes}` : null,
      `**Source:** ${source || 'unknown'}`,
    ].filter(Boolean);
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: lines.join('\n'),
        allowed_mentions: { parse: [] },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      // AUDIT: log status + Discord's own error body — never the email (PII).
      // Email is already in the DB. Discord's response carries no user data; on a
      // 429 it carries `retry_after` and `global`, which is the ONLY way to tell a
      // per-webhook burst limit (global:false) apart from Cloudflare throttling
      // Render's shared outbound IP (global:true). Sliced to 300 chars because a
      // Cloudflare-level block returns an HTML page, not JSON, and would otherwise
      // dump a full document into the logs.
      let detail = '';
      try {
        detail = (await res.text()).slice(0, 300).replace(/\s+/g, ' ').trim();
      } catch (_) {
        // Body already consumed or connection died — status alone still logs.
      }
      console.error(
        `[interest] Discord alert failed: HTTP ${res.status}${detail ? ` body=${detail}` : ''}`,
      );
    }
  } catch (err) {
    console.error(
      `[interest] Discord alert error: ${err.name === 'AbortError' ? 'timeout' : err.message}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

// Fire-and-forget EMAIL alert on a new demo signup, via Resend's REST API.
//
// WHY EMAIL AND NOT DISCORD (2026-08-25): Discord's edge rate-limits Render's
// SHARED outbound IP, so notifyDiscordSignup() below returns 429 on every
// attempt and two real prof signups alerted nobody. Proven at the network
// layer -- the same webhook URL succeeds from a laptop and fails from Render.
// Nothing is wrong with Render's network generally (Supabase, Anthropic and
// Stripe all work), so the fix is a different DESTINATION, not another path to
// Discord. Both notifiers are kept and each is independently gated by its own
// env var, so Discord resumes on its own if that block ever lifts.
//
// Best-effort ONLY, exactly like the Discord path: it must never block or fail
// the signup. interest_signups is the authoritative record; this is convenience.
//
// - RESEND_API_KEY + SIGNUP_ALERT_EMAIL both unset = alerts disabled (no-op).
// - PII: the email + note are sent to Resend (an external service), which is
//   why it is opt-in via env var. Same tradeoff the Discord path documented.
// - The note is user-typed, so the body is sent as PLAIN TEXT, never HTML --
//   there is no markup for an injected <script> or <img onerror> to live in.
async function notifyEmailSignup({ email, notes, source }) {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.SIGNUP_ALERT_EMAIL;
  if (!apiKey || !to) return; // alerts disabled when either is unset

  // Resend's shared sender needs no DNS setup but can ONLY deliver to the
  // address that owns the Resend account. Set SIGNUP_ALERT_FROM to a verified
  // domain sender if these ever need to reach anyone else.
  const from = process.env.SIGNUP_ALERT_FROM || 'Summit <onboarding@resend.dev>';

  // AUDIT: 5s timeout via AbortController so a slow/hung Resend never piles up
  // pending requests. Tied to the fetch cancellation seam.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const lines = [
      `Email:  ${email}`,
      notes ? `Note:   ${notes}` : null,
      `Source: ${source || 'unknown'}`,
      '',
      'Full list: interest_signups in Supabase.',
    ].filter(Boolean);

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: `New Summit demo signup: ${email}`,
        text: lines.join('\n'),
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      // AUDIT: log status + Resend's error body, never the signup email (PII).
      // Resend's errors name the cause outright (unverified sender, bad key),
      // which is the diagnostic the Discord path originally lacked.
      let detail = '';
      try {
        detail = (await res.text()).slice(0, 300).replace(/\s+/g, ' ').trim();
      } catch (_) {
        // Body already consumed or connection died -- status alone still logs.
      }
      console.error(
        `[interest] Email alert failed: HTTP ${res.status}${detail ? ` body=${detail}` : ''}`,
      );
    }
  } catch (err) {
    console.error(
      `[interest] Email alert error: ${err.name === 'AbortError' ? 'timeout' : err.message}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

// Fire-and-forget EMAIL for an ops alert, via the same Resend REST path as
// notifyEmailSignup above. Called only by lib/ops-alerts.js, which decides WHAT
// is worth sending and has already stripped the payload to ids, statuses, error
// class names, counts and minutes (no learner content — see that file's header).
//
// - RESEND_API_KEY + OPS_ALERT_EMAIL both set = alerts armed; either unset = no-op.
//   Deliberately a SEPARATE address from SIGNUP_ALERT_EMAIL: a signup is good news
//   read whenever, an ops alert is someone stuck right now, and they should be
//   filterable apart.
// - Sent as PLAIN TEXT, never HTML. Nothing here is user-typed, but the signup
//   path made the same choice and there is no reason for markup in an alert.
// - THROWS on a bad response, unlike notifyEmailSignup which only logs. The
//   caller needs to know: lib/ops-alerts.js leaves its watermark unadvanced on a
//   failed send so the next run retries, and it can only do that if it is told.
async function sendOpsAlertEmail({ subject, text }) {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.OPS_ALERT_EMAIL;
  if (!apiKey || !to) return false; // alerts disabled when either is unset
  const from = process.env.SIGNUP_ALERT_FROM || 'Summit <onboarding@resend.dev>';

  // AUDIT: 5s timeout, matching the signup path. A hung Resend must not pile up
  // pending requests on an interval that fires every minute.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.text()).slice(0, 300).replace(/\s+/g, ' ').trim();
      } catch (_) {
        // Body already consumed or connection died — status alone still logs.
      }
      throw new Error(`Resend HTTP ${res.status}${detail ? ` body=${detail}` : ''}`);
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}

// ── Report a bug or idea (2026-09-19) ────────────────────────────────────────
//
// The account menu's feedback box. A user types a few sentences, it lands in
// public.user_reports (migration 107) and an email goes to Taylor.
//
// ORDER MATTERS: the row is written FIRST and the email is fire-and-forget after
// it. A Resend outage, an unset key, or a mail rule then costs the notification and
// never the report itself — and the user's submit does not fail either way. The
// opposite order loses reports silently, which is the failure this endpoint exists
// to stop.
//
// AUDIT: PUBLIC and unauthenticated on purpose. req.user_id is attached when a
// valid token is present and is null otherwise; nothing here reads anything the
// caller could not already see, so there is no gate to bypass. The abuse surface is
// inbox spam, and feedbackLimiter is what covers it.
//
// AUDIT: PII. The message is user-typed and the email address is the reporter's.
// Both go to Resend, an external service — the same posture as the signup alert
// above. Do not widen this payload, and do not expose user_reports through any
// research view (see migration 107).
async function notifyFeedbackEmail({ kind, message, page, who }) {
  const apiKey = process.env.RESEND_API_KEY;
  // Feedback is its own address when set, and falls back to the signup alert
  // address so this works the day it ships without a new env var.
  const to = process.env.FEEDBACK_ALERT_EMAIL || process.env.SIGNUP_ALERT_EMAIL;
  if (!apiKey || !to) return false;
  const from = process.env.SIGNUP_ALERT_FROM || 'Summit <onboarding@resend.dev>';

  // AUDIT: 5s timeout, matching the other two Resend paths. Plain text, never
  // HTML — the body is user-typed, and plain text has no markup to inject into.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        from,
        to: [to],
        subject: `Summit ${kind === 'rating' ? 'rating' : kind === 'idea' ? 'idea' : 'bug report'} — ${who}`,
        text: `From: ${who}\nPage: ${page || 'unknown'}\nKind: ${kind}\n\n${message}`,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Resend HTTP ${res.status}`);
    return true;
  } finally {
    clearTimeout(timer);
  }
}

app.post('/api/feedback', async (req, res) => {
  const body = req.body || {};
  const kind = body.kind === 'idea' ? 'idea' : 'bug';
  const raw = typeof body.message === 'string' ? body.message.trim() : '';
  if (!raw) {
    return res.status(400).json({ success: false, error: 'message_required' });
  }
  // Cap matches the CHECK constraint in migration 107. Truncate rather than
  // reject: someone who wrote too much has still told us something.
  const message = raw.slice(0, 4000);
  // Path only, never the full URL — a query string can carry a session id, and
  // a bug report does not need one to be useful.
  const page = typeof body.page === 'string' ? body.page.slice(0, 200) : null;
  const userAgent = (req.headers['user-agent'] || '').slice(0, 300) || null;

  // From auth, never from the request body: this endpoint is public, and a
  // client-supplied address would let anyone file a report as anyone.
  let email = null;
  if (req.user_id && db.isEnabled()) {
    // A missing address costs us the reply-to, not the report.
    email = await db.getUserEmail(req.user_id);
  }

  let stored = false;
  try {
    stored = await db.addUserReport({
      kind, message, page, userId: req.user_id || null, email, userAgent,
    });
  } catch (err) {
    console.error('[feedback] store failed:', err.message);
  }

  // Fire-and-forget. Never awaited into the response, never able to fail it.
  notifyFeedbackEmail({
    kind,
    message,
    page,
    who: email || (req.user_id ? `user ${req.user_id}` : 'a signed-out visitor'),
  }).catch((err) => console.error('[feedback] email alert failed:', err.message));

  // AUDIT: 200 even when the DB write failed. The email may still have carried it,
  // and showing a user an error for feedback teaches them not to send any. The
  // failure is loud in the server log, which is where it belongs.
  if (!stored) console.error('[feedback] report NOT persisted — email path only');
  return res.json({ success: true });
});

// ── Rate your experience (2026-09-30, Taylor, CS111 pilot) ───────────────────
//
// The happy / mid / sad face on the probe result screen, plus an optional line of
// text. Rides the same inbox as /api/feedback (user_reports, migration 107) rather
// than a new table, so it shipped without a migration on two databases mid-pilot.
// Ratings are told apart by page = 'probe-rating':
//
//   select created_at, page, email, message from user_reports
//   where page like 'probe-rating%' order by created_at desc;
//
// [ASSUMED] stored as kind 'idea' — the table's CHECK allows only bug|idea. A real
// `rating` column is the follow-up if this outlives the pilot.
// AUDIT: PII, same posture as /api/feedback — the email comes from AUTH only, and
// the email alert fires ONLY when the learner typed something, so a class of 200
// face-only ratings does not become 200 emails.
const EXPERIENCE_RATINGS = { happy: '🙂 happy', mid: '😐 mid', sad: '🙁 sad' };

app.post('/api/rating', async (req, res) => {
  const body = req.body || {};
  const rating = typeof body.rating === 'string' && Object.prototype.hasOwnProperty.call(EXPERIENCE_RATINGS, body.rating)
    ? body.rating : null;
  if (!rating) return res.status(400).json({ success: false, error: 'rating_required' });

  const text = typeof body.text === 'string' ? body.text.trim() : '';
  // WHICH BOX (2026-09-30): 'report' = the box under the score report, asked after
  // the learner has seen their result; anything else = the box shown while scoring.
  // Kept apart so a rating given with the score in view can be compared to one given
  // before it. Unknown values fall to the scoring tag rather than 400ing a rating.
  const ratingPage = body.stage === 'report' ? 'probe-rating-report' : 'probe-rating';
  const head = `Rating${body.stage === 'report' ? ' (after report)' : ''}: ${EXPERIENCE_RATINGS[rating]}`;
  // 4000 is migration 107's CHECK cap on message, counted for the whole row.
  const message = (text ? `${head}

${text}` : head).slice(0, 4000);
  const userAgent = (req.headers['user-agent'] || '').slice(0, 300) || null;

  let email = null;
  if (req.user_id && db.isEnabled()) email = await db.getUserEmail(req.user_id);

  let stored = false;
  try {
    stored = await db.addUserReport({
      kind: 'idea', message, page: ratingPage, userId: req.user_id || null, email, userAgent,
    });
  } catch (err) {
    console.error('[rating] store failed:', err.message);
  }
  if (!stored) console.error('[rating] rating NOT persisted');

  if (text) {
    notifyFeedbackEmail({
      kind: 'rating', message, page: ratingPage,
      who: email || (req.user_id ? `user ${req.user_id}` : 'a signed-out visitor'),
    }).catch((err) => console.error('[rating] email alert failed:', err.message));
  }
  // 200 even when the write failed — same reasoning as /api/feedback.
  return res.json({ success: true });
});

app.post('/api/interest', async (req, res) => {
  try {
    const { email, source, notes, declined } = req.body || {};
    const isDecline = !!declined;

    // Email submission requires a valid email; declines do not
    if (!isDecline) {
      if (!email || typeof email !== 'string') {
        return res.status(400).json({ success: false, error: 'email_required' });
      }
      if (email.length > 254 || !email.includes('@')) {
        return res.status(400).json({ success: false, error: 'invalid_email' });
      }
    }

    const result = await db.addInterestSignup({
      email: isDecline ? null : email,
      userId: req.user_id || null,
      source: source || 'paywall_v1',
      notes: notes || null,
      declined: isDecline,
      // Credits only granted if !decline + signed-in (SQL function enforces both)
      creditsToGrant: isDecline ? 0 : INTEREST_CREDITS_GRANT,
    });

    if (!result.success) {
      console.error(
        `[interest] addInterestSignup failed declined=${isDecline} reason=${result.reason} source=${source || 'paywall_v1'}`,
      );
      return res.status(500).json({ success: false, error: 'submission_failed' });
    }

    // AUDIT: allow-list logging — log signup_id + declined flag + credits_added
    // but NEVER the email itself (PII). Email is in DB; query the table if needed.
    console.log(
      `[interest] signup_id=${result.signup_id} declined=${isDecline} credits_added=${result.credits_added || 0} source=${source || 'paywall_v1'} user_id=${req.user_id || 'anon'}`,
    );

    // Fire-and-forget Discord alert on real signups (skip declines — no email).
    // Not awaited: a slow webhook must not delay the user's response.
    if (!isDecline && email) {
      const alert = { email, notes, source: source || 'paywall_v1' };
      // Independent notifiers: each no-ops unless its own env var is set, and
      // neither can fail the request. Email is the working path as of
      // 2026-08-25; Discord stays wired for whenever its IP block lifts.
      notifyEmailSignup(alert).catch(() => {});
      notifyDiscordSignup(alert).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      declined: isDecline,
      creditsAdded: result.credits_added || 0,
    });
  } catch (err) {
    console.error('[interest] unhandled error:', err.message);
    return res.status(500).json({ success: false, error: 'submission_failed' });
  }
});

// ---------------------------------------------
// POST /api/stripe/create-checkout
// Authenticated. Creates a Stripe Checkout Session and returns its URL.
// ---------------------------------------------
app.post('/api/stripe/create-checkout', async (req, res) => {
  try {
    if (!req.user_id) {
      return res.status(401).json({ error: 'sign_in_required' });
    }
    const stripe = getStripeClient();

    // ---- SKU selection (migration 099) ----
    // The $7.99/mo subscription is the ONLY thing sold as of 2026-09-01; the
    // 5-credit pack was retired (Taylor's ruling). Existing credit balances are
    // still honoured at the gate — they simply cannot be topped up any more.
    //
    // AUDIT — SECURITY: the price id is resolved SERVER-SIDE from an allow-listed
    // key. It is never read from the request body. Accepting a client-supplied
    // price id would let a caller check out against any price in the Stripe
    // account, including a $0 one, and grant themselves a subscription free.
    const SKUS = {
      full_summit: {
        priceId: process.env.STRIPE_PRICE_SUBSCRIPTION,
        mode: 'subscription',
      },
    };
    const requestedSku = (req.body && typeof req.body.sku === 'string' && req.body.sku)
      || 'full_summit';
    const sku = SKUS[requestedSku];
    if (!sku) {
      return res.status(400).json({ error: 'unknown_sku' });
    }
    const priceId = sku.priceId;
    if (!stripe || !priceId) {
      console.error('[stripe/create-checkout] payment_not_configured: stripeClient=' + !!stripe + ' sku=' + requestedSku + ' priceId=' + !!priceId);
      return res.status(503).json({ error: 'payment_not_configured' });
    }

    // One subscription per user. Without this a learner who clicks Subscribe
    // twice ends up billed twice for the same access, and the local mirror
    // (keyed on user_id) would silently keep only the newer one — so the first
    // subscription would bill forever with nothing in Summit pointing at it.
    try {
      const existingSub = await db.getSubscription(req.user_id);
      // inGracePeriod is checked alongside isActive deliberately. A `past_due`
      // customer sees a payment problem and the obvious thing to try is buying
      // again — which, without this, opens a SECOND subscription while Stripe is
      // still retrying the first, and bills them twice. The portal is where they
      // fix a card, not checkout.
      if (existingSub && (existingSub.isActive || existingSub.inGracePeriod)) {
        return res.status(409).json({ error: 'already_subscribed' });
      }
    } catch (e) {
      // Non-fatal: a read failure should not block a purchase. Worst case is the
      // duplicate described above, which is recoverable in the Stripe dashboard.
      console.error('[stripe/create-checkout] subscription pre-check failed:', e.message);
    }

    // Resolve canonical public URL for redirect destinations. Prefer explicit
    // PUBLIC_URL env var (set in Render); fall back to inferring from request
    // headers (works locally + for unforeseen deploys).
    // AUDIT: trailing slash stripped. PUBLIC_URL is set with one in Render,
    // which rendered the portal's "Return to Summit" link as
    // https://.../onboarding/dashboard.html with a DOUBLED slash. It still
    // resolved, so nothing errored -- it just looked broken to a paying
    // customer. Normalising here means a stray slash in the env var cannot
    // reintroduce it.
    const publicUrl = String(process.env.PUBLIC_URL
      || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

    const session = await stripe.checkout.sessions.create({
      // migration 099: recurring. Was 'payment' (one-time credit pack).
      mode: sku.mode,
      line_items: [{ price: priceId, quantity: 1 }],
      client_reference_id: req.user_id,      // LOAD-BEARING: links payment to Summit user
      success_url: `${publicUrl}/onboarding/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:  `${publicUrl}/onboarding/paywall.html`,
      metadata: { summit_user_id: req.user_id },
      // automatic_tax: { enabled: true }, // enable once Stripe Tax is activated (Live mode)
    });

    return res.json({ url: session.url });
  } catch (err) {
    // AUDIT: sanitized logging — don't echo Stripe error details to client.
    console.error('[stripe/create-checkout] failed:', err.message);
    return res.status(502).json({ error: 'payment_provider_error' });
  }
});

// POST /api/stripe/billing-portal
// Authenticated. Returns a Stripe Billing Portal URL for the caller's own
// subscription — the ONLY way a learner can cancel or change their card.
// ---------------------------------------------
// WHY THIS EXISTS. paywall.html tells the learner "Cancel anytime", and until
// this endpoint there was nothing behind that sentence: no portal, no cancel
// route, no UI. Their only recourse was emailing Taylor, and the customer who
// cannot find a cancel button files a chargeback instead — which costs the
// disputed amount plus a fee and counts against the account's dispute rate.
//
// WHY THE PORTAL RATHER THAN OUR OWN CANCEL BUTTON. Stripe hosts cancellation,
// card updates, invoice history and the proration rules behind one URL. Building
// our own would mean reimplementing all of it, and every branch we got wrong
// would be wrong about money. The portal is also what keeps the promise honest
// when it changes — Stripe updates it, we do not.
app.post('/api/stripe/billing-portal', async (req, res) => {
  try {
    if (!req.user_id) {
      return res.status(401).json({ error: 'sign_in_required' });
    }
    const stripe = getStripeClient();
    if (!stripe) {
      console.error('[stripe/billing-portal] payment_not_configured');
      return res.status(503).json({ error: 'payment_not_configured' });
    }

    // AUDIT — SECURITY: the customer id is resolved SERVER-SIDE from the caller's
    // own subscription row, never from the request body. Accepting a client-supplied
    // customer id would hand any signed-in user a portal session for someone else's
    // billing account — their card, their invoices, their cancel button.
    const sub = await db.getSubscription(req.user_id);
    if (!sub || !sub.stripeCustomerId) {
      // Nothing to manage. Distinct from 503 so the UI can stay silent rather
      // than showing a broken-looking error to someone who never subscribed.
      return res.status(404).json({ error: 'no_subscription' });
    }

    // AUDIT: trailing slash stripped. PUBLIC_URL is set with one in Render,
    // which rendered the portal's "Return to Summit" link as
    // https://.../onboarding/dashboard.html with a DOUBLED slash. It still
    // resolved, so nothing errored -- it just looked broken to a paying
    // customer. Normalising here means a stray slash in the env var cannot
    // reintroduce it.
    const publicUrl = String(process.env.PUBLIC_URL
      || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

    const portal = await stripe.billingPortal.sessions.create({
      customer: sub.stripeCustomerId,
      return_url: `${publicUrl}/onboarding/dashboard.html`,
    });

    return res.json({ url: portal.url });
  } catch (err) {
    // AUDIT: a portal session fails when the Billing Portal has never been
    // configured in the Stripe Dashboard (Settings -> Billing -> Customer portal).
    // That is a LIVE-MODE SETUP STEP, separate from test mode: the configuration
    // does not carry across. The sanitized 502 is what the learner sees; the real
    // reason is in the log line.
    console.error('[stripe/billing-portal] failed:', err.message);
    return res.status(502).json({ error: 'payment_provider_error' });
  }
});

// Is this subscription scheduled to end? (2026-09-11)
//
// ⚠ THE ANSWER IS NOT `cancel_at_period_end`. Read the AUDIT below before
// "simplifying" this back to the boolean.
//
// WHAT WENT WRONG. Taylor cancelled three test subscriptions through the
// customer portal and Summit never noticed — the dashboard kept saying "renews
// October 11" while Stripe said "Cancels Oct 11", and the banner never changed.
// The webhook arrived (evt_1UEbtpCWpxKsT23EGHHkVe0y, 2026-09-11 21:22:22Z,
// source "Customer portal"), we returned 200, and we wrote false. The payload:
//
//     "cancel_at": 1791750187,          <- Oct 11, the real answer
//     "cancel_at_period_end": false,    <- what we were reading
//     "canceled_at": 1789161740,
//
// stripe@22.1.1 pins API version 2026-04-22.dahlia, which expresses a scheduled
// cancellation as the `cancel_at` TIMESTAMP and leaves the legacy boolean off.
// This is the SAME class of change as the period fields moving onto the
// subscription item — same API version, same file, and it cost the same kind of
// silent wrong answer. The SDK still TYPES cancel_at_period_end as a boolean,
// so nothing failed to compile and no test went red.
//
// WHY IT MATTERED. This is the only thing that tells a paying customer their
// cancellation worked. A customer who cancels, is still told "renews <date>",
// and keeps seeing a charge does not cancel again — they call their bank. The
// chargeback costs the disputed amount plus a fee and counts against the
// account's dispute rate.
//
// Both rungs are kept: the boolean first, so a future API version that moves it
// back keeps working, then the timestamp.
function extractCancelAtPeriodEnd(sub) {
  if (!sub) return false;
  if (sub.cancel_at_period_end === true) return true;
  // A positive cancel_at means a cancellation is SCHEDULED. It is not
  // necessarily the period end (Stripe allows an arbitrary future date), but
  // "this subscription is ending" is exactly what the column and the banner
  // mean, so either shape is the same answer to the learner.
  const at = Number(sub.cancel_at);
  return Number.isFinite(at) && at > 0;
}

// Extract a subscription's billing period (migration 099).
//
// ⚠ THE PERIOD LIVES ON THE SUBSCRIPTION ITEM, NOT THE SUBSCRIPTION.
// stripe@22.1.1 pins API version 2026-04-22.dahlia, which moved
// current_period_start/current_period_end off the Subscription object and onto
// each item (node_modules/stripe/cjs/resources/SubscriptionItems.d.ts:50,54 —
// on Subscriptions.d.ts the same names survive ONLY as list-query filters).
//
// Reading them off `sub` yields undefined, and `new Date(undefined * 1000)` is
// an Invalid Date whose .toISOString() THROWS. In the webhook that surfaces as a
// 500, Stripe retries, throws again, and gives up — so no subscriptions row is
// ever written while the customer keeps being billed $7.99/mo and gets 402
// no_access forever. That is the charged-without-granting failure this whole
// area exists to prevent, which is why this is a named function with its own
// test rather than an inline expression repeated at two call sites.
//
// Throws a DESCRIPTIVE error rather than returning nulls: a subscription with no
// resolvable period must fail loudly and be retried, never be persisted with a
// null period (which resolveAccess would then treat as unmetered access).
function extractSubscriptionPeriod(sub) {
  const item = sub && sub.items && Array.isArray(sub.items.data) ? sub.items.data[0] : null;
  // Fall back to the subscription itself so a future API version that moves the
  // fields back does not break us.
  const start = (item && item.current_period_start) ?? (sub && sub.current_period_start);
  const end = (item && item.current_period_end) ?? (sub && sub.current_period_end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    throw new Error(
      `subscription ${sub && sub.id} has no resolvable billing period `
      + `(item=${!!item} start=${start} end=${end})`,
    );
  }
  return {
    currentPeriodStart: new Date(start * 1000).toISOString(),
    currentPeriodEnd: new Date(end * 1000).toISOString(),
  };
}

// ---------------------------------------------
// POST /api/stripe/webhook
// Stripe POSTs events here. Signature-verified. Idempotent. Atomic credit grant.
// ---------------------------------------------
app.post('/api/stripe/webhook', async (req, res) => {
  const signature = req.headers['stripe-signature'];
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !secret) {
    return res.status(400).json({ error: 'invalid_request' });
  }
  const stripe = getStripeClient();
  if (!stripe) {
    return res.status(503).json({ error: 'payment_not_configured' });
  }

  // ---- SIGNATURE VERIFICATION (load-bearing) ----
  // Until this passes, every field of the body is attacker-controlled.
  // Don't read event.id, event.type, ANYTHING until constructEvent returns.
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.rawBody, signature, secret);
  } catch (err) {
    // AUDIT: sanitized — do NOT log body or signature. Verification failure
    // is the boundary; anything beyond it could be attacker-supplied.
    console.error('[stripe/webhook] signature_verification_failed');
    return res.status(400).json({ error: 'invalid_signature' });
  }

  // ---- AT THIS POINT: event is verified + parsed. Trustworthy from here. ----
  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const userId = session.client_reference_id;

        if (!userId) {
          // Missing client_reference_id means create-checkout didn't set it.
          // Retry won't help — return 200 to stop Stripe retries.
          console.warn(`[stripe/webhook] checkout_missing_client_ref event_id=${event.id}`);
          // Still record idempotency so we don't repeatedly hit this path.
          await db.recordStripeEventIfNew(event.id);
          return res.status(200).json({ received: true, no_action: 'missing_client_ref' });
        }

        // ---- SUBSCRIPTION checkout (migration 099) ----
        // This is the ONLY thing sold as of 2026-09-01. The credit-pack branch
        // below is retained for the historical one-time purchases already in
        // Stripe (and any refund/replay of them), not because it is still sold.
        //
        // WHY WE RE-FETCH THE SUBSCRIPTION rather than trusting the session: the
        // checkout session carries only the subscription ID, not its status or
        // billing period, and the period end is what the learner is SHOWN as
        // their reset date. Reading it from the source avoids persisting a
        // guessed date.
        if (session.mode === 'subscription') {
          if (!session.subscription) {
            console.error(`[stripe/webhook] subscription_checkout_missing_sub event_id=${event.id}`);
            return res.status(500).json({ error: 'processing_error' });
          }
          // NO idempotency GATE here, deliberately — unlike the credit grant
          // below, which is ADDITIVE and would double-grant on a Stripe retry.
          // Upserting a subscription is naturally idempotent: same user_id, same
          // Stripe ids, same period → the identical row.
          //
          // AUDIT: gating on recordStripeEventIfNew would be actively WRONG here.
          // It returns false for a DB read error as well as for a duplicate, so a
          // transient blip would be read as "already handled", the upsert would be
          // skipped, and the customer would be charged monthly with no access and
          // no row pointing at it. Applying twice costs nothing; skipping once
          // costs a paying customer.
          const sub = await stripe.subscriptions.retrieve(session.subscription);
          await db.upsertSubscription({
            userId,
            stripeCustomerId: session.customer,
            stripeSubscriptionId: sub.id,
            status: sub.status,
            ...extractSubscriptionPeriod(sub),
            cancelAtPeriodEnd: extractCancelAtPeriodEnd(sub),
          });
          // AUDIT: allow-list logging — ids and status only. Never the customer
          // email or the raw event body.
          // Audit trail only — the access decision above no longer depends on it,
          // so a failure here must not fail the request.
          await db.recordStripeEventIfNew(event.id);
          console.log(`[stripe/webhook] subscription_started user_id=${userId} sub=${sub.id} status=${sub.status} event_id=${event.id}`);
          return res.status(200).json({ received: true });
        }

        // Defensive currency check — log if unexpected (don't block).
        if (session.currency && session.currency !== 'usd') {
          console.warn(`[stripe/webhook] unexpected_currency=${session.currency} event_id=${event.id}`);
        }

        // Fetch line items to read metadata.credits.
        const lineItems = await stripe.checkout.sessions.listLineItems(session.id, {
          expand: ['data.price'],
        });
        const creditsRaw = lineItems.data?.[0]?.price?.metadata?.credits;
        const credits = parseInt(creditsRaw, 10);
        if (!credits || isNaN(credits) || credits < 1 || credits > 1000) {
          // Metadata missing or out of sanity range — likely Dashboard typo.
          // Return 500 so Stripe retries; if it's a real typo we'll see it
          // in logs and fix it (sticky failure visible to ops).
          console.error(`[stripe/webhook] invalid_credits_metadata event_id=${event.id} parsed=${creditsRaw}`);
          return res.status(500).json({ error: 'processing_error' });
        }

        const result = await db.atomicGrantCredits({
          userId,
          paymentIntentId: session.payment_intent,
          credits,
          eventId: event.id,
        });

        if (!result.success) {
          if (result.reason === 'duplicate') {
            // Already processed — return 200, Stripe stops retrying.
            console.log(`[stripe/webhook] duplicate event_id=${event.id}`);
            return res.status(200).json({ received: true, duplicate: true });
          }
          if (result.reason === 'profile_missing') {
            // AUDIT (migration 097): the balance update had no profile row to
            // land on. Before 097 this path did not exist — the grant silently
            // "succeeded" and the learner was charged with zero credits. The
            // function now rolls the whole txn back INCLUDING the idempotency
            // row, so this 500 buys a retry that can actually succeed once the
            // profile exists. Logged distinctly because it is an account-
            // provisioning failure (handle_new_auth_user), not a billing one.
            console.error(`[stripe/webhook] grant_profile_missing user_id=${userId} event_id=${event.id} pi=${session.payment_intent} — CHARGED, NOT GRANTED, will retry`);
            return res.status(500).json({ error: 'processing_error' });
          }
          // Real failure — return 500 so Stripe retries. Idempotency layer
          // protects against double-grant on retry.
          console.error(`[stripe/webhook] grant_failed event_id=${event.id} reason=${result.reason}`);
          return res.status(500).json({ error: 'processing_error' });
        }

        // AUDIT: allow-list logging — event.id, user_id, credits, payment_intent
        // are safe to log. Customer email, full event body, card details: never.
        console.log(`[stripe/webhook] credits_granted user_id=${userId} credits=${credits} event_id=${event.id} pi=${session.payment_intent}`);
        return res.status(200).json({ received: true });
      }

      // ---- SUBSCRIPTION LIFECYCLE (migration 099) ----
      // Renewals, cancellations, payment failures and plan changes all arrive
      // here. Without these the local mirror is only ever correct at signup:
      // a canceled subscriber would keep access forever, and a renewed one
      // would be measured against a stale (already-ended) billing period, so
      // their spend cap would never reset.
      //
      // Stripe's status vocabulary is written through VERBATIM — see the note
      // on subscriptions.status in migration 099 for why we don't map it to a
      // boolean here.
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const sub = event.data.object;

        // Resolve the owner. Subscription events carry Stripe ids only, never
        // our client_reference_id, so the local mirror is the only link back.
        const owner = await db.getSubscriptionByStripe({
          subscriptionId: sub.id,
          customerId: sub.customer,
        });

        if (!owner) {
          // Ordering race: Stripe can deliver customer.subscription.created
          // BEFORE checkout.session.completed, which is the event that carries
          // the user id. 500 so Stripe retries — by the next attempt the
          // checkout event has normally landed and the row exists.
          //
          // AUDIT: this is deliberately a retry, not a 200. Swallowing it would
          // permanently lose a cancellation or a status change for a real
          // subscriber, and nothing downstream would ever notice.
          console.warn(`[stripe/webhook] subscription_owner_unknown sub=${sub.id} customer=${sub.customer} event_id=${event.id} — retrying`);
          return res.status(500).json({ error: 'owner_not_found_yet' });
        }

        // 'deleted' means the subscription has actually ended (not merely
        // scheduled to). Stripe still sends the object with its final status;
        // force 'canceled' so access closes even if that status lags.
        const status = event.type === 'customer.subscription.deleted'
          ? 'canceled'
          : sub.status;

        await db.upsertSubscription({
          userId: owner.userId,
          stripeCustomerId: sub.customer,
          stripeSubscriptionId: sub.id,
          status,
          ...extractSubscriptionPeriod(sub),
          cancelAtPeriodEnd: extractCancelAtPeriodEnd(sub),
        });

        await db.recordStripeEventIfNew(event.id);
        console.log(`[stripe/webhook] subscription_${event.type.split('.').pop()} user_id=${owner.userId} sub=${sub.id} status=${status} cancel_at_period_end=${extractCancelAtPeriodEnd(sub)} event_id=${event.id}`);
        return res.status(200).json({ received: true });
      }

      case 'charge.refunded': {
        const charge = event.data.object;
        const paymentIntentId = charge.payment_intent;

        // AUDIT (migration 097): Stripe fires charge.refunded for PARTIAL refunds
        // too — `refunded` is true only once the charge is fully refunded. Before
        // 097 neither amount was read, so refunding $2 of $10 revoked all 5
        // credits. amount_refunded is CUMULATIVE across refunds on the charge;
        // the DB function derives this event's increment from it, which is why
        // both amounts are passed rather than a delta.
        const result = await db.atomicStripeRefund({
          paymentIntentId,
          eventId: event.id,
          amountTotal: charge.amount,
          amountRefunded: charge.amount_refunded,
        });

        if (!result.success) {
          if (result.reason === 'duplicate') {
            console.log(`[stripe/webhook] refund_duplicate event_id=${event.id}`);
            return res.status(200).json({ received: true, duplicate: true });
          }
          if (result.reason === 'no_matching_grant') {
            // Refund event for unknown payment_intent — return 200 (idempotent).
            console.warn(`[stripe/webhook] refund_no_matching_grant pi=${paymentIntentId} event_id=${event.id}`);
            return res.status(200).json({ received: true, no_match: true });
          }
          if (result.reason === 'invalid_amounts' || result.reason === 'missing_amounts') {
            // A charge we cannot proportion against. Retrying re-sends the same
            // unusable amounts forever, so stop at 200 and leave a loud line for
            // manual settlement rather than a stuck webhook. Deliberately does
            // NOT revoke anything: guessing is the failure mode that costs a
            // learner credits they paid for.
            console.error(`[stripe/webhook] refund_unproportionable pi=${paymentIntentId} event_id=${event.id} amount=${charge.amount} refunded=${charge.amount_refunded} — NO CREDITS REVOKED, settle by hand`);
            return res.status(200).json({ received: true, no_action: 'invalid_amounts' });
          }
          if (result.reason === 'profile_missing') {
            // Mirror of the grant path — txn rolled back, retry is real.
            console.error(`[stripe/webhook] refund_profile_missing pi=${paymentIntentId} event_id=${event.id} — will retry`);
            return res.status(500).json({ error: 'processing_error' });
          }
          console.error(`[stripe/webhook] refund_failed event_id=${event.id} reason=${result.reason}`);
          return res.status(500).json({ error: 'processing_error' });
        }

        console.log(`[stripe/webhook] refund_processed user_id=${result.user_id} credits_returned=${result.credits_returned} decremented=${result.credits_decremented} partial_spend=${result.partial_spend} fully_refunded=${result.fully_refunded} revoked_total=${result.credits_revoked_total} event_id=${event.id}`);
        return res.status(200).json({ received: true });
      }

      default: {
        // Unhandled event type — record idempotency, return 200 (don't retry).
        const isNew = await db.recordStripeEventIfNew(event.id);
        if (isNew) {
          console.log(`[stripe/webhook] unhandled_event_type type=${event.type} event_id=${event.id}`);
        }
        return res.status(200).json({ received: true, unhandled: true });
      }
    }
  } catch (err) {
    // AUDIT: catch-all for post-verification errors. Log event_id (safe) +
    // error message (safe — Stripe SDK doesn't include card data in error msgs).
    console.error(`[stripe/webhook] processing_error event_id=${event.id}:`, err.message);
    return res.status(500).json({ error: 'processing_error' });
  }
});

// Sentry Express error handler — MUST come after every route definition and
// before app.listen, so a throw inside any handler above is reported.
// AUDIT: this only forwards errors Express actually sees. Summit's handlers
// mostly try/catch and return a 500 themselves, so those never reach here —
// they stay console-only until a logger decision is made.
Sentry.setupExpressErrorHandler(app);


// ============================================================
// START SERVER
// ============================================================

// AUDIT: Refuse to boot if a production-like env has any test-only backdoor
// flag set. Each of these flags bypasses or short-circuits load-bearing
// safety (auth, real API calls, A2 validation). They are for unit tests and
// manual smoke ONLY — silently leaving one on in production = full compromise.
// PAYWALL_DISABLED is intentionally NOT in this list: Taylor uses it as a
// temporary operational bypass between paywall code shipping and Stripe live —
// it's loud (every chat is free) so it can't be silently misconfigured. The
// four flags below are silent (no UI signal), which is why they crash boot.
// Origin: 2026-05-22 security audit.
function assertNoBackdoorsInProduction() {
  const isProductionish =
    process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
  if (!isProductionish) return;
  const dangerousFlags = [
    'SUMMIT_TEST_AUTH',
    'TEST_MOCK_ANTHROPIC',
    'FORCE_A2_FAIL',
    'FORCE_A2_THROW',
  ].filter((k) => process.env[k] === '1');
  if (dangerousFlags.length > 0) {
    console.error('═══════════════════════════════════════════════════════════');
    console.error('FATAL: production-like env detected with test-only flags set:');
    dangerousFlags.forEach((f) => console.error(`  - ${f}=1`));
    console.error('Unset these in your hosting env vars (Render dashboard) and redeploy.');
    console.error('═══════════════════════════════════════════════════════════');
    process.exit(1);
  }
  if (process.env.PAYWALL_DISABLED === '1') {
    console.warn('═══════════════════════════════════════════════════════════');
    console.warn('WARN: PAYWALL_DISABLED=1 — every session treated as bypass (free).');
    console.warn('Intentional during the Stripe-bridge window. Flip OFF post-smoke.');
    console.warn('═══════════════════════════════════════════════════════════');
  }
}

// AUDIT: Guard the listen with require.main check so requiring server.js
// from unit tests doesn't start an HTTP server. The deploy gate's integration
// test (token-usage.test.js) spawns server.js as a child process — that path
// runs as require.main === module and keeps working.
if (require.main === module) {
  assertNoBackdoorsInProduction();
  app.listen(PORT, () => {
    console.log(`Summit v1 server running on http://localhost:${PORT}`);
    const browserSupabase = resolvePublicSupabaseConfig();
    if (browserSupabase.error) {
      console.error(`[boot] browser sign-in is BROKEN: ${browserSupabase.error}. Every page will fail to create its Supabase client.`);
    } else {
      console.log(`[boot] browser signs in to Supabase project ${browserSupabase.ref}`);
    }
    if (!hasApiKey()) {
      console.log('');
      console.log('⚠  No API key configured. The chat will show setup instructions.');
      console.log('   Copy .env.example to .env and add your Anthropic API key.');
      console.log('   If using Vertex AI or Bedrock, see AUDIT comments in server.js.');
      console.log('');
    } else {
      console.log(`Using model: ${process.env.MODEL || 'claude-opus-4-6'}`);
    }
    // Boot-time stranded-decompose sweep: a restart kills any in-flight (unawaited)
    // decompose job, leaving its material stuck at 'decomposing'. Flip those to
    // 'failed' (>10m old) so the prof sees a Try-again instead of an indefinite spin.
    if (db.isEnabled()) {
      db.sweepStrandedDecomposes(10 * 60 * 1000)
        .then(() => console.log('[boot] stranded-decompose sweep complete (>10m → failed)'))
        .catch((err) => console.error('[boot] stranded-decompose sweep failed:', err.message));
      // PERIODIC re-sweep (2026-07-31). The boot sweep alone leaves a strand
      // permanent: the decompose job runs unawaited in THIS process, so a restart
      // orphans its row at 'decomposing' — and the only cleanup ran at the boot
      // that just happened, before the row aged past the cutoff. Nothing rescues it
      // until some LATER unrelated restart, so the learner's project stays gated on
      // `probe_preparing` indefinitely (hit live 2026-07-31, material 269d4e9f).
      // Re-running the same age-filtered sweep on a timer bounds the strand to
      // ~cutoff + one interval: it fails VISIBLY, giving the Try-again affordance.
      // Same 10m cutoff, so a genuinely slow in-flight job (~100s typical) is never
      // swept — this only ever touches rows already past the boot sweep's own bar.
      // AUDIT: does NOT prevent the strand (the job is still an unawaited in-process
      // promise — see runDecomposeJob). It bounds the BLAST of one. The real fix is a
      // durable worker that survives a restart and resumes/fails the job itself.
      // .unref() so this timer never holds the process open (tests, graceful shutdown).
      // Overlap-guarded: a slow/hung sweep can't stack a second one on top of itself.
      let decomposeSweepRunning = false;
      const decomposeSweepTimer = setInterval(() => {
        if (decomposeSweepRunning) return;
        decomposeSweepRunning = true;
        db.sweepStrandedDecomposes(STRANDED_DECOMPOSE_CUTOFF_MS)
          // Silent on success BY DESIGN — this fires every 5 min forever, and a log
          // line per tick would bury the events worth reading. Failures still shout.
          .catch((err) => console.error('[sweep] stranded-decompose re-sweep failed:', err.message))
          .finally(() => { decomposeSweepRunning = false; });
      }, 5 * 60 * 1000);
      if (decomposeSweepTimer.unref) decomposeSweepTimer.unref();
      // Boot-time STRANDED-SCORING sweep (oracles T-4 / register S1, 2026-09-15).
      // The learner-independent trigger the stranded-scoring recovery never had:
      // the recovery in lib/probe-v2.js fires only when the learner polls /result,
      // so a learner who finished a scan and CLOSED THE TAB was never scored and
      // nothing anywhere reported it. This is the same unawaited-boot-sweep shape
      // as the stranded-decompose sweep directly above.
      //
      // BOOT **AND** A TIMER, the decompose sweep's full shape. Boot-only was the
      // first draft and it was wrong: a closed tab is created DURING uptime, so a
      // learner who walks away at 10am with no deploy until midnight would wait all
      // day — and the oracle this closes says "always scored", not "scored by the
      // next restart". The re-sweep is what makes that sentence true.
      //
      // PRODUCTION ONLY. `.env` in this repo points at PRODUCTION Supabase (see
      // tests/tools/loadtest/start-server.sh), so without this gate `node server.js`
      // on a laptop would re-score up to SWEEP_MAX_PER_RUN real learners with real
      // Anthropic calls and write them real reports. The decompose sweep beside this
      // one carries the same exposure but only flips a status column; this one
      // spends money and produces a learner-facing artifact, so it fails CLOSED off
      // Render. Same signal assertNoBackdoorsInProduction uses.
      //
      // UNAWAITED and sequential inside: it re-fires up to SWEEP_MAX_PER_RUN full
      // Scorer chains one at a time, which can take minutes, and nothing about boot
      // should wait on it.
      //
      // draftsOptedIn is FALSE here — buildProbeScoringDeps normally reads the
      // opt-in cookie off the request, and a sweep has no request. A swept session
      // is therefore scored with the PUBLISHED scorer prompt even if the learner's
      // browser was opted into drafts. That is the conservative direction (a real
      // learner's report is never built from an unreviewed draft), and it is the
      // only behavioural difference between a swept score and a polled one.
      const scoringSweepIsLive =
        process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
      // PERSISTED RECOVERY CEILING (migration 105) — DARK by default. The sweep's
      // spend ceiling is otherwise an in-process Map, which empties on every boot,
      // and this sweep runs at boot: a crash-looping service re-sweeps with a fresh
      // budget forever. On, the ceiling lives on the session row and survives the
      // restart. Off, the dep is ABSENT and the sweep is byte-for-byte its pre-105
      // self — the flag is not read inside the sweep, it decides whether a dep exists
      // at all.
      //
      // TO ARM IT: apply migration 105, then set STRANDED_SCORING_PERSISTED_CEILING=1
      // in the Render dashboard. Order matters — armed without the migration, every
      // call logs and fails open, which costs a log line per swept session and
      // changes nothing else.
      const persistedCeilingOn = isFlagOn('STRANDED_SCORING_PERSISTED_CEILING');
      if (persistedCeilingOn) {
        console.log('[boot] stranded-scoring persisted recovery ceiling ARMED (migration 105)');
      }
      const runScoringSweep = () => probeV2.sweepStrandedScorings({
        // The constants are passed DOWN rather than duplicated in SQL — a second copy
        // of the cap would drift the day either is tuned, and drift plausibly.
        claimPersistentRecoverySlot: persistedCeilingOn
          ? (sessionId) => db.claimProbeRecoverySlot(
            sessionId, probeV2.MAX_RECOVERY_ATTEMPTS, probeV2.STALE_SCORING_MS,
          )
          : undefined,
        // Taylor's ruling 2026-09-19: a rescue that actually scored returns its slot,
        // so the durable counter accumulates FAILED rescues rather than becoming a
        // lifetime cap. Same flag, so off is still byte-for-byte today.
        resetPersistentRecoverySlot: persistedCeilingOn
          ? (sessionId) => db.resetProbeRecoverySlot(sessionId)
          : undefined,
        listStranded: async () => {
          const snap = await db.getOpsSnapshot();
          return snap && snap.stranded;
        },
        getResult: db.getProbeResult,
        opsThresholdMinutes: db.OPS_STRANDED_MINUTES,
        retriggerScoring: (sessionId, userId) => probeV2.runScoringTrigger(
          buildProbeScoringDeps({ headers: {} }),
          { sessionId, userId, endId: require('crypto').randomUUID() },
        ),
      });
      if (!scoringSweepIsLive) {
        console.log('[boot] stranded-scoring sweep SKIPPED (not production — set RENDER=true or NODE_ENV=production to arm it)');
      } else {
        runScoringSweep()
          .then((r) => console.log(`[boot] stranded-scoring sweep complete (${r.fired} re-fired, ${r.skipped} skipped, ${r.candidates} over 15m)`))
          .catch((err) => console.error('[boot] stranded-scoring sweep failed:', err.message));
        // Every 5 min, matching the decompose re-sweep beside it. Overlap-guarded,
        // because one run awaits its Scorer chains sequentially and can easily
        // outlive the interval; stacking a second run would double the spend the
        // per-session ceiling is there to bound. .unref() so it never holds the
        // process open.
        let scoringSweepRunning = false;
        const scoringSweepTimer = setInterval(() => {
          if (scoringSweepRunning) return;
          scoringSweepRunning = true;
          runScoringSweep()
            // Silent on a no-op run BY DESIGN — this fires every 5 min forever. A
            // re-fire still shouts, from inside the sweep.
            .then((r) => { if (r.fired > 0) console.log(`[sweep] stranded-scoring re-sweep re-fired ${r.fired}`); })
            .catch((err) => console.error('[sweep] stranded-scoring re-sweep failed:', err.message))
            .finally(() => { scoringSweepRunning = false; });
        }, 5 * 60 * 1000);
        if (scoringSweepTimer.unref) scoringSweepTimer.unref();
      }
      // Ops alerting (lib/ops-alerts.js, migration 102). The ops page answers "is
      // anything wrong right now" only when someone looks at it; during a live class
      // nobody does. This re-reads the SAME db.getOpsSnapshot() the page and the
      // sweeps above read, and emails when something NEW appears.
      //
      // Armed by OPS_ALERT_EMAIL + RESEND_API_KEY rather than by NODE_ENV, unlike
      // the scoring sweep above: this one only ever SENDS, so an unset address is
      // already a complete no-op and there is nothing to guard against in dev.
      //
      // Fail-silent by contract — startOpsAlerts never throws or rejects into this
      // boot path, and the ops page remains the source of truth.
      if (process.env.OPS_ALERT_EMAIL && process.env.RESEND_API_KEY) {
        require('./lib/ops-alerts.js').startOpsAlerts({
          getOpsSnapshot: () => db.getOpsSnapshot(),
          readAlertWatermark: () => db.readOpsAlertWatermark(),
          writeAlertWatermark: (state) => db.writeOpsAlertWatermark(state),
          sendAlertEmail: ({ subject, text }) => sendOpsAlertEmail({ subject, text }),
        });
        console.log('[boot] ops alerting armed (stranded scorings, hung/failed carves, generation failures)');
      } else {
        console.log('[boot] ops alerting OFF (set OPS_ALERT_EMAIL + RESEND_API_KEY to arm it)');
      }
      // Rehydrate the dev-draft cache from prompt_drafts (migration 035) so drafts
      // survive this restart. Fail-safe: on error the cache stays empty → live.
      rehydrateDraftCache()
        .then((n) => console.log(`[boot] dev-draft cache rehydrated (${n || 0} draft(s) loaded)`))
        .catch((err) => console.error('[boot] dev-draft cache rehydrate failed:', err.message));
      // Boot-time schema↔code tripwire: shout LOUD if messages_agent_check is
      // missing any agent label the persist paths write (a deploy against a DB
      // without a widening migration → silent transcript loss, migrations
      // 033/047). Non-fatal — fail-softs so a Supabase hiccup never bricks boot.
      db.checkAgentLabelDrift()
        .catch((err) => console.warn('[boot] agent-label drift check errored (skipped):', err.message));
      // Same tripwire for migration 093 (#328): insertPrincipleGeneration is
      // fire-and-forget, so without the table every within-principle row is lost
      // and the only symptom is an empty table nobody is looking at.
      db.checkPrincipleGenerationTable()
        .catch((err) => console.warn('[boot] principle_generation check errored (skipped):', err.message));

      // Replay worker: polls the shared-todos queue for prompt-variant replays
      // Scott or Taylor queued from Claude Desktop, runs them against recorded
      // transcripts, writes scores + cost back. Off unless explicitly enabled.
      //
      // AUDIT: this rides inside the web service rather than as its own Render
      // service, so it costs nothing extra — but it also means a crash in the
      // worker must never take the server with it. Every failure path here is
      // caught and logged; the worker going dark delays a replay, while an
      // uncaught throw would drop live learner sessions.
      if (isFlagOn('REPLAY_WORKER_ENABLED')) {
        try {
          require('./lib/replay-worker.js').start();
        } catch (err) {
          console.error('[boot] replay worker did not start (replays queue but do not run):', err.message);
        }
      }
    }
  });
}

// AUDIT: Exports for unit tests. Production usage (`node server.js`) hits the
// require.main === module branch above and never reads these exports. Tests
// `require('./server.js')` and pull these out for direct unit testing.
module.exports = {
  app,
  userOrIpRateLimitKey, // exported for tests/verify/feedback-limit-shared-by-classroom.test.js
  feedbackLimiterOptions, // ditto — the real config, rebuilt there in a plain express app
  runDecomposeJob, // exported for unit tests (the professor-facing failure paths --
                   // a failed carve is terminal and he cannot retry it, so the row
                   // it leaves behind is the only diagnosis anyone will ever get)
  // Exported for unit tests (migration 099). The Stripe billing period moved
  // onto the subscription ITEM in API 2026-04-22.dahlia; reading it off the
  // subscription yields an Invalid Date that throws in the webhook and leaves a
  // paying customer with no access. Tested directly because no browser or
  // integration test reaches this code path.
  extractSubscriptionPeriod,
  extractCancelAtPeriodEnd,
  // Exported for unit tests. normalizeTesterName is what stands between a
  // learner-supplied string and a professor's roster; buildProberDeps is where the
  // name was silently dropped (testerName: null) while the UI collected it correctly
  // — a defect no browser test can see, because the request leaves the page fine.
  normalizeTesterName,
  buildProberDeps,
  AGENT_CONFIG,
  getGameplanTool,
  getEndIntakeTool,
  clampScoreInput, // exported for unit tests (an over-long OPTIONAL field must never discard a score)
  salvageScoreInput, // exported for unit tests (last-resort drop of malformed OPTIONAL fields)
  __setProjectA3Prompt, // test seam (#305) — see the definition for why
  SCORING_TOOL_SCHEMA, // exported for unit tests (the A4 record_score contract — that
                       // application_read stays OPTIONAL is the load-bearing assertion)
  resolveAgent4Effort, // exported for unit tests (a bad AGENT4_EFFORT must fall
                       // back, never reach Anthropic — a 400 here burns both
                       // scoring attempts and the learner gets no card at all)
  callModelWithTool,
  callModel,
  streamModel, // the model-stream border's entry point (lib/model-stream.js)
  startSseHeartbeat, // exported for unit tests (SSE keepalive during long synthesis)
  selectAgent1Prompt, // exported for unit tests (returning-session prompt selection)
  resolveProberPrompt, // exported for unit tests (two-mode probe → Prober prompt selection)
  isProjectPastLastRung, // exported for unit tests (Master Builder Phase 0 past-last-rung gate)
  posedProblemVisible, // exported for unit tests (#126 transfer_problem close guard boundary)
  isEmptyA3Turn, // exported for unit tests (#176 empty-A3-turn abrupt-close guard boundary)
  salvageCloseProblem, // exported for unit tests (2026-08-05 empty-turn close-salvage boundary)
  shouldRunCloseNet, // exported for unit tests (#198 close-detector net gate)
  browserOptedIntoDrafts, // exported for unit tests (per-browser dev-draft cookie gate)
  loadActivePromptFor, // exported for the draft-gating contract test (opt-in → draft-vs-published)
  VALID_AGENTS, // exported for the draft-gating contract test (the gate must cover EVERY agent)
  __seedDraftForTest, // test-only: seed the in-memory draft cache
  buildWhySummitSeedBlock, // exported for unit tests (Why Summit probe seed block)
  buildCrossProjectStyleBlock, // exported for unit tests (bug #91 cross-project style carry)
  excludeIndictmentExchange, // exported for unit tests (Why Summit A4 indictment exclusion)
  extractText, // exported for unit tests (PDF/docx/pptx/code/text extraction)
  unsupportedFileTypeMessage, // exported for unit tests (blocker #1 actionable refusal)
  READABLE_TEXT_EXTENSIONS, // exported for unit tests (blocker #1 code-file allowlist)
  unusableSourceReason, // exported for unit tests (scanned-PDF / empty-extraction guard)
  __setMockStripeClient, // test-only Stripe client override
  __setMockAnthropicClient, // test-only Anthropic client override
  CHAT_STREAM_MAX_RETRIES, // exported for unit tests (429/5xx retry budget on /api/chat)
  ANTHROPIC_CLIENT_OPTION_KEYS, // exported for unit tests (proves the budget is NOT global; the options object itself holds the API key and stays private)
};
