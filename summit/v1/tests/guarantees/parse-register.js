// Parses notes/risk_register.md into the list of concerns the guarantees page is
// organized by. Parsed rather than copied ON PURPOSE: the register is the doc
// Taylor ranked, and a second hand-maintained copy of the same 42 rows is exactly
// the drift this whole rig exists to remove.
//
// AUDIT: this is coupled to the register's table shape
// (| id | failure mode | experience | silent? | coverage | rank |). A column
// added or reordered there silently changes what lands in `rank`/`silent`. The
// build refuses to emit a page if it parses zero rows, which catches a total
// format change but not a single-column shift.

const fs = require('fs');
const path = require('path');

const REGISTER = path.join(__dirname, '..', '..', 'notes', 'risk_register.md');

/** `~~L2~~` (a struck-through, resolved row) → `L2` plus a resolved flag. */
function readId(cell) {
  const struck = /^~~(.+)~~$/.exec(cell.trim());
  const id = (struck ? struck[1] : cell).trim();
  return /^[A-Z]{1,2}\d{1,2}$/.test(id) ? { id, struck: !!struck } : null;
}

/** The coverage cell names test files in backticks. Those are CLAIMS, not proof. */
function readClaimedFiles(cell) {
  return [...cell.matchAll(/`([\w.-]+\.(?:test|spec)\.js)`/g)].map((m) => m[1]);
}

function parseRegister(markdown) {
  const concerns = [];
  let section = null;
  // AUDIT: split on /\r?\n/, not '\n'. The register is CRLF, and a trailing \r
  // makes every $-anchored regex below fail — the parser silently returns 0 rows
  // and it reads as a format change rather than a line-ending bug.
  for (const line of markdown.split(/\r?\n/)) {
    // Any `## ` heading closes the current section. Only a NUMBERED one opens a
    // new one, so the register's later prose sections ("Ranked 2026-09-04 — ...",
    // the M5 post-mortem, "RE-AUDIT") do not contribute rows.
    // AUDIT: without the reset those sections' summary tables parse as concerns
    // and the page shows 49 rows for 42 real ones, double-counting the gaps.
    if (line.startsWith('## ')) {
      const numbered = /^##\s+\d+\s+·\s+(.+)$/.exec(line);
      section = numbered ? numbered[1].trim() : null;
      continue;
    }
    if (!line.startsWith('|') || !section) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 6) continue;
    const parsed = readId(cells[0]);
    if (!parsed) continue;
    concerns.push({
      id: parsed.id,
      resolvedInRegister: parsed.struck,
      section,
      failureMode: cells[1].replace(/~~/g, '').trim(),
      experience: cells[2].trim(),
      silent: /\*\*Silent\*\*|^Silent/i.test(cells[3]),
      claimedFiles: readClaimedFiles(cells[4]),
      rank: (/\b([ABCW])\b/.exec(cells[5].replace(/\*/g, '')) || [])[1] || '?',
    });
  }
  return concerns;
}

function load() {
  const concerns = parseRegister(fs.readFileSync(REGISTER, 'utf8'));
  if (concerns.length === 0) {
    throw new Error(`Parsed 0 concerns from ${REGISTER} — its table format changed.`);
  }
  return concerns;
}

module.exports = { load, parseRegister, REGISTER };
