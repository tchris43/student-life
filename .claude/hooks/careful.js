#!/usr/bin/env node
// /careful hook — borrowed from Garry Tan's gstack
// Source: https://github.com/garrytan/gstack/blob/main/careful/SKILL.md
//
// PreToolUse hook on Bash. Asks for explicit user confirmation before running
// destructive commands. Backstop for CLAUDE.md soft rules ("NEVER run
// destructive git commands..." etc.) — those depend on Claude reading and
// obeying. This is a harness-level forcing function instead.
//
// Why we adopted: Supabase persistence + admin commits to main make a misfired
// DROP TABLE or git push --force costly enough that a hook (not just a prompt
// rule) is worth the few lines of JS.
//
// Output format reference: https://code.claude.com/docs/en/hooks.md
//   - exit 0 with no stdout  → command passes through
//   - emit hookSpecificOutput with permissionDecision="ask" → user confirms

const fs = require('fs');

let input;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  // Bad/empty stdin → fail open. Hook misconfiguration shouldn't block all Bash.
  process.exit(0);
}

const cmd = (input && input.tool_input && input.tool_input.command) || '';

// rm -rf inside these build-artifact dirs is fine — don't ask.
const RM_SAFE_TARGETS = /node_modules|\.next|dist|build|__pycache__|coverage|playwright-report|\.playwright|test-results/;

const PATTERNS = [
  {
    name: 'rm with recursive flag',
    test: (c) => /\brm\b[^|;&]*\s-[a-zA-Z]*r/.test(c) && !RM_SAFE_TARGETS.test(c),
    why: 'Recursive file deletion outside build-artifact directories. Confirm the target path is intended.',
  },
  {
    name: 'DROP TABLE / DATABASE / SCHEMA',
    test: (c) => /\bDROP\s+(TABLE|DATABASE|SCHEMA)\b/i.test(c),
    why: 'Irreversible Supabase data loss. Confirm this is NOT pointing at the prod Summit project.',
  },
  {
    name: 'TRUNCATE',
    test: (c) => /\bTRUNCATE\b/i.test(c),
    why: 'Wipes a table. Confirm target project (local vs prod Supabase).',
  },
  {
    name: 'git push --force',
    test: (c) => /\bgit\s+push\b/.test(c) && /(--force|--force-with-lease|\s-f\b)/.test(c),
    why: 'Rewrites remote history. Especially dangerous on main / shared branches.',
  },
  {
    name: 'git reset --hard / --keep',
    test: (c) => /\bgit\s+reset\s+(--hard|--keep)\b/.test(c),
    why: 'Discards uncommitted work AND moves HEAD. Confirm everything wanted is committed.',
  },
  {
    name: 'git clean (delete untracked)',
    test: (c) => /\bgit\s+clean\s+-/.test(c),
    why: 'Deletes untracked files (could include .env, scratch notes, in-progress work).',
  },
  {
    name: 'docker prune / volume rm',
    test: (c) => /\bdocker\s+(system\s+prune|volume\s+rm)\b/.test(c),
    why: 'Drops containers and/or volumes including any local Supabase data.',
  },
  {
    name: 'supabase db reset',
    test: (c) => /\bsupabase\s+db\s+reset\b/.test(c),
    why: 'Resets local Supabase DB. Check for --linked flag (resets remote).',
  },
];

for (const p of PATTERNS) {
  if (p.test(cmd)) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
        permissionDecisionReason: `[careful] ${p.name}\n${p.why}\n\nCommand: ${cmd}`,
      },
    }));
    process.exit(0);
  }
}

process.exit(0);
