#!/usr/bin/env node
// intent-check hook — PreToolUse on Edit|Write.
//
// Fires a NON-BLOCKING reminder when an edit touches a SILENT-EXPENSIVE surface
// (a place where a bug would be silent AND expensive: schema/migrations, the
// master/scoring/promotion path, consent/paywall gates, prompt logic). The
// reminder is: this batch needs an intent-check agent pass (.claude/agents/
// intent-check.md) before it ships — regardless of how the task was framed or
// whether Claude remembered the CLAUDE.md standing rule.
//
// Why a hook and not just the memory rule (2026-07-23): "Claude runs intent-check
// on load-bearing diffs" is a soft forcing function — it slips when context is
// long or Claude is in another mode. A hook matches the actual FILE, so it fires
// no matter how the change was framed. Same reliability logic as auth-boundary.js.
// (Auth has its OWN hook; this one deliberately does NOT re-cover auth tokens.)
//
// Non-blocking by design: emits additionalContext only, never a permissionDecision.
// Tunable: trim SURFACES / SIGNALS below if it ever cries wolf.

const fs = require('fs');

let input;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  process.exit(0); // bad/empty stdin -> fail open; a misconfigured hook must not block edits
}

const ti = (input && input.tool_input) || {};
const file = (ti.file_path || '').replace(/\\/g, '/');
if (!/summit\/v1\//.test(file)) process.exit(0);
// Documentation (specs/plans/notes) can QUOTE the signal tokens without being a
// runtime surface — the agent runs on code diffs, not prose. Skip to avoid noise.
if (/summit\/v1\/notes\//.test(file)) process.exit(0);

const content = String(ti.new_string || ti.content || '');

// (a) Silent-expensive by PATH — the surface itself carries the risk.
const SURFACES = [
  /summit\/v1\/migrations\//,       // schema shape: FK/cascade/uniqueness/constraint intent (051/052/053 lived here)
  /summit\/v1\/schemas\//,          // the contract shapes readers depend on
  /agent\d*\.md$/,                  // prompt logic (Drive IP)
  /prompt.*\.json$/,                // prompt.json / audit-prompt.json
  /(score|scoring|audit|rubric)/i,  // scoring/audit engine (filename)
  /curriculum-designer\.js$/,       // architect state machine
  /three-agent\.js$/,               // A1/A2/A3 orchestration state
  /master-gameplan-schema\.js$/,    // promotion/validation gate
];

// (b) Silent-expensive by CONTENT token — the state/consent/promotion machinery,
// wherever it appears (so a change buried in a big file still trips).
const SIGNALS = new RegExp([
  'setProjectMasterGameplan',
  'validateMasterForPromotion',
  'writeCanonicalFluencyNodes',
  'consent_research',
  'consent_memory',
  'grant_bypass',
  '\\bbypass\\b',
  '\\bpaywall\\b',
  '\\bentitlement',
  'setProjectDecomposedSource',
].join('|'));

const hit = SURFACES.some((re) => re.test(file)) || SIGNALS.test(content);
if (!hit) process.exit(0);

const reminder = [
  '⚠ SILENT-EXPENSIVE SURFACE TOUCHED — a bug here would be silent AND expensive (schema / scoring / promotion / consent / prompt). Before this BATCH ships:',
  '1. Run the intent-check agent on the finished diff (.claude/agents/intent-check.md): contradiction + behavioral-enumeration + adversarial-assumption passes.',
  '2. Verify its load-bearing findings against the actual source before Taylor rules — do not relay unverified (an LLM verifier can be confidently wrong).',
  '3. Hand Taylor a decision list, NOT a diff. Rule the intent forks; feed any caught-false assumption back into the spec.',
  '(Reminder only; does not run the agent. Origin: 2026-07-23. Trim SURFACES/SIGNALS in .claude/hooks/intent-check.js if noisy.)',
].join('\n');

process.stdout.write(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    additionalContext: reminder,
  },
}));
process.exit(0);
