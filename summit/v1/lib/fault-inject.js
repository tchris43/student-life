// ==== fault-inject — FAIL_AT: make one named model call fail, on local runs only ====
// PUBLIC API
//   faultFor(options, toolList) → null | { call, mode } — is this call the one FAIL_AT names, and is a failure left?
//   injectedStreamFault(fault) → Promise<turn> (garbage) or throws (error / timeout)
//   injectedMessageFault(fault, toolList) → Promise<Message> (garbage) or throws (error / timeout)
//   CALLS — the call names FAIL_AT accepts, and what each one matches
// USED BY: lib/ai-gateway.js (streamModel, callModelWithTool, createMessage) and the
//   mock /api/chat branch in server.js. Driven by scripts/fault-matrix.js.
// TO CHANGE: a new call to target → add a row to CALLS.
// =====================================================================
//
// IN ONE LINE: FAIL_AT=<call>:<error|timeout|garbage> makes the named model call fail
// the way a real vendor fails, so "what does the student see?" has a free repro.
//
//   FAIL_AT=prober:error        the call throws a 529 overloaded error (retries spent)
//   FAIL_AT=scoring:timeout     the call hangs FAIL_HANG_MS (default 30s), then throws
//                               the SDK's connection-timeout error
//   FAIL_AT=meta:garbage        the call "succeeds" with a reply in the wrong shape:
//                               junk prose and no tool call on a stream, a tool call
//                               whose input matches no schema on a forced-tool call
//   FAIL_AT=prober:slow         the call answers normally, but only after FAIL_SLOW_MS
//                               (default 20s): a vendor that is slow but alive
//   FAIL_TIMES=1 (default)      how many matching calls fail before the call recovers;
//                               "all" = every one. 1 is what answers "can the student
//                               get past a transient failure?".
//
// WHERE IT FIRES: at the gateway, BEFORE the TEST_MOCK_ANTHROPIC mocks, so it works on
// the free mock AI. That is the point: every cell of the matrix costs nothing.
//
// AUDIT: NEVER IN PRODUCTION. faultFor returns null when NODE_ENV=production or
// RENDER=true, and server.js's assertNoBackdoorsInProduction refuses to boot with
// FAIL_AT set there. Staging runs on Render, so this is local-only by construction.
// AUDIT: the timeout is SIMULATED — a hang, then the error the SDK throws when its own
// timer fires. Real vendor timeouts are 10 minutes; a 30s stand-in shows the same
// screen sooner, but any client-side timer between 30s and 10min will not be seen.
'use strict';

// Which call each FAIL_AT name hits. A call matches on options.faultPoint (set at the
// three sites with no endpoint label), options.endpoint, or a tool it carries.
const CALLS = {
  'chat':                { faultPoint: ['chat'] },                       // /api/chat A1/A3 tutor turn
  'close-detect':        { endpoint: ['close-detect'] },                 // A3 "did the tutor close?" classifier
  'prober':              { faultPoint: ['prober'] },                     // the scan's questioner (gap-finder) turn
  'meta':                { tool: ['probe_meta'] },                       // per-turn "which principle was probed" classifier
  'closing-grade':       { endpoint: ['transfer-read'] },                // reads the closing-problem answer
  'scoring':             { endpoint: ['probe-score'] },                  // the scan's scorer (emit_reports)
  'misconception-match': { endpoint: ['misconception-match'] },          // picks practice problems for the report
  'project-generation':  { endpoint: ['architect', 'architect-decompose', 'architect-recommit', 'synthesis'] },
};

const MODES = new Set(['error', 'timeout', 'garbage', 'slow']);
const _spent = new Map(); // call name → failures already injected

function _isProductionish() {
  return process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
}

function _parse() {
  const raw = (process.env.FAIL_AT || '').trim();
  if (!raw) return null;
  const [call, mode = 'error'] = raw.split(':');
  if (!CALLS[call] || !MODES.has(mode)) {
    // Loud: a typo'd switch that silently injects nothing makes every cell look green.
    throw new Error(`FAIL_AT=${raw} is not <call>:<mode>. Calls: ${Object.keys(CALLS).join(', ')}. Modes: error, timeout, garbage, slow.`);
  }
  return { call, mode };
}

// faultFor(options, toolList?) → { call, mode } when THIS call should fail now, else null.
// Counts the failure as spent when it returns one.
function faultFor(options = {}, toolList = []) {
  if (_isProductionish()) return null;
  const target = _parse();
  if (!target) return null;
  const rule = CALLS[target.call];
  const toolNames = (toolList || []).map((t) => t && t.name).filter(Boolean);
  const hit = (rule.faultPoint || []).includes(options.faultPoint)
    || (rule.endpoint || []).includes(options.endpoint)
    || (rule.tool || []).some((n) => toolNames.includes(n));
  if (!hit) return null;
  const limitRaw = process.env.FAIL_TIMES || '1';
  const limit = limitRaw === 'all' ? Infinity : Math.max(1, Number(limitRaw) || 1);
  const used = _spent.get(target.call) || 0;
  if (used >= limit) return null;
  _spent.set(target.call, used + 1);
  console.warn(`[fault-inject] FAIL_AT ${target.call}:${target.mode} fired (${used + 1}/${limitRaw})`);
  return target;
}

function _overloaded() {
  const err = new Error('529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}');
  err.name = 'APIError';
  err.status = 529;
  err.error = { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } };
  err.injected = true;
  return err;
}

async function _hangThenTimeout() {
  const ms = Number(process.env.FAIL_HANG_MS || 30_000);
  await new Promise((r) => setTimeout(r, ms));
  const err = new Error('Request timed out.');
  err.name = 'APIConnectionTimeoutError';
  err.injected = true;
  return err;
}

const GARBAGE_TEXT = '\u{FFFD}\u{FFFD} {"q":[[ null, ]] lorem\u0007 ipsum ###';

// A stream call: throw, or return a turn whose reply is junk prose with no tool call.
async function injectedStreamFault(fault) {
  if (fault.mode === 'error') throw _overloaded();
  if (fault.mode === 'timeout') throw await _hangThenTimeout();
  const modelStream = require('./model-stream.js');
  return modelStream.turnFromEvents([
    { type: 'text', text: GARBAGE_TEXT },
    { type: 'done', stopReason: 'end_turn', usage: null },
  ]);
}

// A forced-tool / raw-message call: throw, or return a Message whose tool input matches no schema.
async function injectedMessageFault(fault, toolList = []) {
  if (fault.mode === 'error') throw _overloaded();
  if (fault.mode === 'timeout') throw await _hangThenTimeout();
  const toolName = (toolList[0] && toolList[0].name) || 'unknown_tool';
  return {
    id: 'injected_garbage', type: 'message', role: 'assistant', model: 'fault-inject',
    stop_reason: 'tool_use', stop_sequence: null,
    content: [{ type: 'tool_use', id: 'toolu_injected', name: toolName, input: { '\u{FFFD}': GARBAGE_TEXT } }],
    usage: { input_tokens: 0, output_tokens: 0 },
  };
}

// slow mode: wait, then let the real (or mock) call run as normal.
async function slowDown() {
  await new Promise((resolve) => setTimeout(resolve, Number(process.env.FAIL_SLOW_MS || 20_000)));
}

// Tests only.
function __resetFaults() { _spent.clear(); }

module.exports = { CALLS, faultFor, slowDown, injectedStreamFault, injectedMessageFault, GARBAGE_TEXT, __resetFaults };
