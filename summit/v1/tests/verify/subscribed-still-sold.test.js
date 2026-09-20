// @covers M8
//
// BUG (Taylor, 2026-09-19, minutes after the Stripe live cutover): verbatim
// "If I am subscribed and click on close gaps with summit in the old probe I
// still get directed to stripe. Even bigger issue is that there is no way to
// create a project from the gaps found in my probe."
//
// A paying subscriber finishes a standalone probe and is shown the $7.99
// Subscribe card. Clicking it sends them to a checkout they have already
// completed. Nothing is charged twice — /api/stripe/create-checkout refuses a
// second subscription — but the product is asking a customer to buy the thing
// they are already paying for, on the screen that is supposed to be the payoff.
//
// THE CAUSE, in plain words: the report's forward action asks the wrong
// question. It branches on whether the probe belongs to a PROJECT, and never on
// whether the viewer has ACCESS. A standalone probe therefore renders the
// Subscribe card unconditionally — to subscribers, to comped professors, to
// everyone. Both halves of Taylor's report come out of that single missing
// branch: there is no third outcome, so there is also nowhere for "turn these
// gaps into a project" to live.
//
// THE CONTRACT (Taylor ruled 2026-09-19 — "you should see a create project from
// the seeded probe button and not see the subscribe option if you are already
// subscribed"):
//   C1  standalone probe + viewer has access  -> 'seed'       (the new outcome)
//   C2  standalone probe + viewer has none    -> 'subscribe'  (unchanged)
//   C3  project probe                         -> 'project'    (unchanged)
//   C4  project probe + access                -> 'project', never 'seed' — a
//       probe already inside a project has somewhere to go; re-seeding would
//       fork a second project off the same gaps.
//
// RED BEFORE GREEN: chooseReportCta currently returns 'subscribe' for every
// standalone probe, so C1 fails on its assertion ('subscribe' received, 'seed'
// expected). C2-C4 pass today and are here as the guard — they are what a fix
// that simply inverted the branch would break.
//
// HOW THIS READS THE REAL CODE: chooseReportCta lives inline in
// public/probe.html and cannot be require()d, so its SOURCE is lifted out of the
// shipped file and evaluated here. The test runs the exact text the browser
// runs; renaming or re-indenting the function throws the lift rather than
// quietly testing a stale copy. Same technique as score-report-titles.test.js.
//
// NOT COVERED HERE: that the right DOM block is actually revealed, that
// /api/me/menu is what supplies isPaying, and that nothing flashes before the
// access read returns. Those live in showReportCta, which touches the DOM and
// the network. This file reaches the DECISION only — the part where the bug was.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// ── Lift chooseReportCta out of the shipped page ─────────────────────────────
// A top-level function in probe.html's inline <script>, indented four spaces, so
// it ends at the first line that is exactly four spaces and a closing brace.
function lift(source, signature) {
  const start = source.indexOf(`\n    function ${signature} {`);
  if (start === -1) throw new Error(`could not find "function ${signature}" in probe.html — was it renamed?`);
  const end = source.indexOf('\n    }\n', start);
  if (end === -1) throw new Error(`could not find the end of "function ${signature}" in probe.html`);
  return source.slice(start, end + '\n    }'.length);
}

// Line endings normalized: the working tree carries CRLF on Windows and the lift
// anchors on "\n    }".
const PROBE_HTML = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'probe.html'), 'utf8').replace(/\r\n/g, '\n');

const chooseReportCta = new Function(
  `${lift(PROBE_HTML, 'chooseReportCta(projectId, isPaying)')}\nreturn chooseReportCta;`,
)();

// C1 — the bug. A subscriber reading their own standalone probe.
// CE: deleting the isPaying branch → back to 'subscribe' and this goes red.
test("C1: standalone probe, viewer has access → 'seed', not the Subscribe card", () => {
  assert.equal(
    chooseReportCta(null, true), 'seed',
    'a paying subscriber must be offered a project, not sold the subscription again',
  );
});

// C2 — the guard on the other side. The paid path still has to work for the
// visitor it was written for.
// CE: returning 'seed' unconditionally → every stranger loses the Subscribe CTA
// and the probe report stops converting at all.
test("C2: standalone probe, no access → 'subscribe' (unchanged)", () => {
  assert.equal(chooseReportCta(null, false), 'subscribe');
});

// C3 — a project probe is unaffected either way.
test("C3: project probe → 'project'", () => {
  assert.equal(chooseReportCta('proj-1', false), 'project');
});

// C4 — and access does not change that. A probe already inside a project has
// somewhere to go; seeding again would fork a second project off the same gaps.
// CE: checking isPaying before projectId → a subscriber's project probe offers
// to re-seed instead of continuing.
test("C4: project probe + access → still 'project', never 'seed'", () => {
  assert.equal(chooseReportCta('proj-1', true), 'project');
});

// Undefined and empty-string project ids are the shapes the caller actually
// produces — renderReport receives whatever /result returned, and a standalone
// probe's projectId comes back as null or absent rather than as a sentinel.
test("C5: an absent projectId is standalone, however it is spelled", () => {
  assert.equal(chooseReportCta(undefined, true), 'seed');
  assert.equal(chooseReportCta('', true), 'seed');
  assert.equal(chooseReportCta(undefined, false), 'subscribe');
  assert.equal(chooseReportCta('', false), 'subscribe');
});
