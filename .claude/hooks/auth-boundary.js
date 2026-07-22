#!/usr/bin/env node
// auth-boundary hook — PreToolUse on Edit|Write.
//
// Fires a NON-BLOCKING reminder when an edit under summit/v1/ touches
// auth / session / storage code, so the failure-mode pass isn't skipped when
// the change is disguised as UI/plumbing.
//
// Why this exists (2026-07-22 Safari login-loop postmortem): the professor
// launchpad redesign added a hard `getSession() null -> redirect` guard buried
// in a "UI redesign." It got Review-tier (ship-then-cold-read) treatment, but
// the auth part was a correctness boundary. Result: a browser that couldn't
// persist the session was ejected in an inescapable login loop. CLAUDE.md's
// "walk the failure modes on load-bearing changes" rule would have caught it —
// it got skipped because the change LOOKED like plumbing. A memory rule has the
// same blind spot (Claude might also not notice); a hook matches the actual
// code, so it fires regardless of how the task was framed.
//
// Output format: https://code.claude.com/docs/en/hooks.md
//   - exit 0, no stdout                        -> edit passes through untouched
//   - emit hookSpecificOutput.additionalContext -> reminder injected into context
// Non-blocking by design: never sets permissionDecision, so it can't halt an edit.

const fs = require('fs');

let input;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  // Bad/empty stdin -> fail open. A misconfigured hook must not block edits.
  process.exit(0);
}

const ti = (input && input.tool_input) || {};
const file = ti.file_path || '';

// Scope: Summit source only (handles both / and \ path separators).
if (!/summit[\/\\]v1[\/\\]/.test(file)) process.exit(0);

// The content being WRITTEN: Edit -> new_string, Write -> content.
const content = String(ti.new_string || ti.content || '');

// High-signal auth/session/storage tokens. Deliberately NOT matching bare
// `location.href` or `.auth.` — too noisy; the real auth boundary always also
// carries one of these. Trim this regex here if it ever cries wolf.
const SIGNALS = new RegExp([
  'getSession',
  'signInWith',
  'signOut',
  'supabase\\.auth',
  'auth\\.(getUser|refreshSession|setSession|onAuthStateChange)',
  'refresh_token',
  'sb-[a-z0-9-]*-auth-token',
  'req\\.user_id',
  'checkAdminPassword',
  '\\bJWT\\b',
  'localStorage',
  'sessionStorage',
  'document\\.cookie',
].join('|'));

if (!SIGNALS.test(content)) process.exit(0);

const reminder = [
  '⚠ AUTH/SESSION BOUNDARY TOUCHED — treat this part as Watch-tier, whatever the task looked like. Run the failure-mode pass before writing:',
  '1. Enumerate the gate states: absent / valid / expired / CORRUPTED / cross-version-stale. What happens to a BROKEN session here — clean recovery, or a trap/loop for the user?',
  '2. Self-heal: on an invalid/absent session, purge local auth state (signOut({scope:"local"}) or clear the sb-*-auth-token key) BEFORE redirecting, so a bad token cannot get sticky.',
  '3. Redirect to the real login page with a reason flag — never a silent bounce.',
  '4. Pin any external auth dep you introduce (no floating @latest / @2).',
  '5. Add or extend a regression test for the invalid-session path.',
  '(Origin: 2026-07-22 Safari login-loop postmortem. Non-blocking reminder; trim SIGNALS in .claude/hooks/auth-boundary.js if noisy.)',
].join('\n');

process.stdout.write(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    additionalContext: reminder,
  },
}));
process.exit(0);
