// UI GALLERY — open every new/changed Summit surface in headed browser tabs, at once.
//
// WHY THIS EXISTS
// Most of these pages need API data to paint anything (probe.html's map rail, its
// finished report, the OCR review stop, the live class map). There is no fixture
// mode in the pages themselves, so "just open localhost:3000" shows empty shells.
// The browser specs already stub every one of those endpoints — this script lifts
// the same stubs, applies them at the CONTEXT level, and opens one tab per surface.
//
// It is a LOOKING tool, not a test. Nothing is asserted. Tabs stay open until you
// close the browser window.
//
// Run:  npm run ui:gallery
//       npm run ui:gallery -- --short     (1280x480 — the viewport scroll bugs hide from)
//       npm run ui:gallery -- --phone     (390x620)
//       npm run ui:gallery -- --shot      (headless; writes PNGs, then exits)
//
// --shot turns the looking tool into a capture tool: same fixtures, same surfaces,
// but headless, writing one full-page PNG per surface into qa-reports/<date>/ and
// exiting instead of holding the window open. It is still NOT a test -- a PNG
// proves a page painted, not that it is correct, and it cannot tell you whether
// the page SCROLLS. Wheel assertions live in tests/browser/.
//
// AUDIT: the fixtures here are COPIES of the ones in tests/browser/*.spec.js, not
// imports — the specs keep them inline. If a payload shape changes, a tab here goes
// blank while the specs stay green. That is the intended failure (blank tab = go read
// the spec), but it does mean this file drifts if nobody re-runs it.

'use strict';

const { chromium } = require('@playwright/test');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const BASE = process.env.GALLERY_BASE || 'http://localhost:3000';
const SHOT = process.argv.includes('--shot');
// AUDIT: dated dir, so a second run the same day OVERWRITES rather than accumulating.
// That is deliberate -- the useful comparison is against git, not against this morning.
const SHOT_DIR = path.join(__dirname, '..', 'qa-reports', new Date().toISOString().slice(0, 10));
if (SHOT) fs.mkdirSync(SHOT_DIR, { recursive: true });

const VIEWPORT = process.argv.includes('--phone') ? { width: 390, height: 620 }
  : process.argv.includes('--short') ? { width: 1280, height: 480 }
    : { width: 1440, height: 900 };

// ── fixtures (copied from tests/browser/) ─────────────────────────────

const NAMED_REPORT = {
  mode: 'named_gaps',
  roster: [
    { sessionId: 'a', name: 'Alex Chen', status: 'completed' },
    { sessionId: 'b', name: 'Bo Diaz', status: 'completed' },
    { sessionId: 'c', name: 'Cam Ruiz', status: 'in_progress' },
  ],
  aggregate: [
    { principleId: 'p1', label: 'Overlapping subproblems', meanScore: 78, n: 2 },
    { principleId: 'p2', label: 'Memoization vs tabulation', meanScore: 41, n: 2 },
    { principleId: 'p3', label: 'State definition', meanScore: 25, n: 2 },
  ],
  students: [
    { sessionId: 'a', name: 'Alex Chen', status: 'completed', gaps: 'Stalled defining the state.', principleGaps: [{ principleId: 'p3', label: 'State definition', score: 30 }] },
    { sessionId: 'b', name: 'Bo Diaz', status: 'completed', gaps: 'Memoizes without a recurrence.', principleGaps: [{ principleId: 'p2', label: 'Memoization vs tabulation', score: 40 }] },
  ],
};

const MATERIALS = {
  materials: [
    { materialId: 'm-pub', title: 'Published Unit', status: 'published', reportMode: 'named_gaps' },
    { materialId: 'm-ready', title: 'Ready Unit', status: 'ready', reportMode: 'named_gaps' },
    { materialId: 'm-1', title: 'Chapter 4 (scanned) — awaiting your read', status: 'awaiting_text', reportMode: 'named_gaps' },
  ],
};

const PAYLOAD = {
  status: 'ready',
  reportMode: 'named_gaps',
  payload: {
    principle_hierarchy: [
      { id: 'p1', label: 'Overlapping subproblems', kind: 'conceptual', depends_on: [] },
      { id: 'p2', label: 'Memoization vs tabulation', kind: 'procedural', depends_on: ['p1'] },
    ],
    seeds: [{ problem: 'Count the paths through a grid.', answer: 'C(m+n, n)', rubric: 'Names the repeated subproblem.', extensions: [] }],
    depth_target: 'apply it',
  },
};

// The OCR review stop (migration 090) — long enough to actually need scrolling.
const CHAPTER = Array.from({ length: 90 }, (_, i) =>
  `LINE ${i + 1}. A RECURSIVE SOLUTION IS SAID TO HAVE OVERLAPPING SUBPROBLEMS `
  + 'WHEN THE SAME SUBPROBLEM IS SOLVED MORE THAN ONCE.').join('\n');

const REVIEW = {
  materialId: 'm-1',
  title: 'Chapter 4 — Overlapping Subproblems',
  status: 'awaiting_text',
  sourceText: CHAPTER,
  ocrAttempts: 1,
  maxOcrAttempts: 4,
  retriesLeft: 3,
};

// The probe rail mid-walk: two closed concepts, one current (a revisit), a frontier.
const SPINE = {
  map: {
    nodes: [
      { id: 'p1', label: 'Overlapping subproblems', state: 'closed' },
      { id: 'p2', label: 'Memoization vs tabulation', state: 'closed' },
      { id: 'p3', label: 'State definition', state: 'current' },
      { id: 'p4', label: 'Not yet reached', state: 'frontier' },
    ],
    edges: [],
  },
  closedIn: { p1: 1, p2: 3, p3: 2 },
  covered: 2,
  currentId: 'p3',
  typical: { low: 4, high: 7 },
};

// The finished report (arrival screen + note stepper).
const NOTES = Array.from({ length: 6 }, (_, i) => ({
  kind: 'misconception',
  label: `Belief ${i + 1}`,
  principle: `Principle ${i + 1}`,
  belief: `The learner believes thing number ${i + 1}, at length, `.repeat(6),
  said: `And here is the sentence they actually said about ${i + 1}. `.repeat(4),
  fix: `Here is the correction for ${i + 1}, written out fully. `.repeat(10),
  principle_id: `p${i + 1}`,   // required, or renderReport falls back to prose (probe.html:3340)
  quote_turn: i + 1,
  problem: { id: `LC${100 + i}`, title: `Problem ${i + 1}`, why: 'Because it separates the belief.' },
}));

// THIS STUB IS THE ENDPOINT'S OUTPUT, SO ITS NUMBERS ARE ON THE LEARNER'S 70-100
// DISPLAY SCALE, not raw (Taylor 2026-09-22). The route is stubbed, so the real
// shift in lib/probe-v2.js never runs here — a raw fixture would render a screen
// the product cannot produce, and these screenshots get shown to people.
// `scoreStatus` is what the page colours from, and the server stamps it from the
// RAW value before shifting; the values below are the pairs a raw 0 / 38 / 72
// would actually produce.
const RESULT = {
  status: 'ready',
  studentReport: 'A prose fallback that should not be used.',
  cards: [
    ...NOTES,
    // Each row is the exact triple the endpoint emits for a given RAW score:
    // score = shifted, scoreStatus = decided from raw, scoreRank = the raw value
    // (sort + bar length only, never printed). Omitting scoreRank here is what made
    // the first screenshot draw a 70%-full bar on a principle scored raw 0.
    { kind: 'held', label: 'Held idea A', principle_id: 'p7', principle: 'Principle 7',
      score: 82, scoreStatus: 'holding', scoreRank: 72 },
    { kind: 'unprobed', label: 'Never asked about B', principle_id: 'p8', principle: 'Principle 8',
      score: null, scoreStatus: 'none', scoreRank: null },
    { kind: 'gap', label: 'Nothing produced C', principle_id: 'p9', principle: 'Principle 9',
      score: 70, scoreStatus: 'gap', scoreRank: 0 },
  ],
  transfer: { title: 'Overlapping subproblems and memoization' },
  principleGaps: [],
  gapClasses: [],
  lectureScore: 78,   // a raw 58 — Forming, the band most real sessions land in
};

const TRANSCRIPT = {
  turns: Array.from({ length: 40 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user',
    content: `Turn ${i + 1}. ${'Some substantive back and forth about the material. '.repeat(5)}`,
  })),
};

// ── the tabs ──────────────────────────────────────────────────────────

const TABS = [
  { name: 'class map — demo (named)', url: '/class-gap-map.html?preview=named' },
  { name: 'class map — demo (aggregate)', url: '/class-gap-map.html?preview=agg' },
  { name: 'class map — LIVE', url: '/class-gap-map.html?materialId=m1' },
  { name: 'professor hub', url: '/professor.html#probes' },
  { name: 'decomposition — LIVE (publish bar)', url: '/decomposition-view.html?materialId=m1' },
  { name: 'OCR review stop (migration 090)', url: '/probe-text-review.html?material=m-1' },
  { name: 'probe — chat + map rail', url: '/probe.html?materialId=m1', begin: true },
  { name: 'probe — finished report', url: '/probe.html?sessionId=s1' },
  { name: 'probe — start screen', url: '/probe.html?materialId=m1' },
  { name: 'student dashboard', url: '/onboarding/dashboard.html' },
];

// ── plumbing ──────────────────────────────────────────────────────────

// AUDIT: this used to return true for ANY listener on the port, which on 2026-09-01
// silently screenshotted an unrelated app that happened to hold :3000 -- eight
// byte-identical PNGs of somebody else's sign-in page, reported as Summit. A port
// being open is not evidence that SUMMIT is on it. Confirm the page is ours before
// reusing it, and treat a stranger on the port as "no server" so we do not adopt it.
async function serverUp() {
  try {
    const r = await fetch(BASE, { method: 'GET' });
    const body = await r.text();
    if (!/Summit/i.test(body)) {
      console.log(`· something else is on ${BASE} -- not reusing it`);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await serverUp()) {
    console.log(`· reusing the server already on ${BASE}`);
    return null;
  }
  console.log('· starting server (TEST_MOCK_ANTHROPIC=1) …');
  const child = spawn(process.execPath, ['server.js'], {
    cwd: `${__dirname}/..`,
    env: { ...process.env, TEST_MOCK_ANTHROPIC: '1' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await serverUp()) return child;
  }
  child.kill();
  throw new Error(`server never came up on ${BASE}`);
}

/** Every stub the pages need, applied once for the whole window. */
async function stub(context) {
  // The Supabase CDN — stubbed so pages boot with no external egress and no real auth.
  await context.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await context.route('**/api/courses', (r) => r.fulfill({ json: { courses: [] } }));
  await context.route('**/api/probe/v2/materials', (r) => r.fulfill({ json: MATERIALS }));
  await context.route('**/api/probe/v2/material/*/reports', (r) => r.fulfill({ json: NAMED_REPORT }));
  await context.route('**/api/probe/v2/material/*/payload', (r) => r.fulfill({ json: PAYLOAD }));
  await context.route('**/api/probe/v2/material/*/review', (r) => r.fulfill({ json: REVIEW }));
  await context.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1' } }));
  await context.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: SPINE }));
  await context.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: RESULT }));
  await context.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: TRANSCRIPT }));
  await context.route('**/api/chat', (r) => r.fulfill({
    status: 200,
    contentType: 'text/event-stream',
    body: 'data: {"type":"token","content":"Walk me through what makes a subproblem *overlapping*, in your own words."}\n\n'
        + 'data: {"type":"done"}\n\n',
  }));

  // professor.html boots behind an auth guard; seed a session so it doesn't bounce
  // to /intro.html. Same fake token the probe-ui spec uses — verified nowhere.
  const PROJECT_REF = 'fqrbvnmkwabruuxeeyge';
  await context.addInitScript(([key, session]) => {
    localStorage.setItem(key, JSON.stringify(session));
  }, [`sb-${PROJECT_REF}-auth-token`, {
    access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'
      + '.eyJzdWIiOiJtb2NrLXVzZXItZ2FsbGVyeSIsImlzcyI6InN1bW1pdC10ZXN0IiwiZXhwIjo5OTk5OTk5OTk5fQ'
      + '.ui-gallery-fake-signature-not-verified-anywhere',
    refresh_token: 'mock-refresh-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'mock-instructor-id', email: 'prof@example.edu' },
  }]);
}

(async () => {
  const child = await ensureServer();
  const browser = await chromium.launch({ headless: SHOT });
  const context = await browser.newContext({ viewport: VIEWPORT });
  await stub(context);

  for (const tab of TABS) {
    const page = await context.newPage();
    try {
      await page.goto(BASE + tab.url, { waitUntil: 'domcontentloaded' });
      if (tab.begin) {
        // The chat screen (and its map rail) only exists after Begin. Begin is
        // GATED behind the name choice (probe.html:3895 -- beginBtn.disabled =
        // !nameChosen), so clicking it straight away just times out, which is
        // how this tab silently stopped capturing. Pick "stay anonymous": it
        // satisfies the gate without needing a name typed into #testerNameInput.
        // AUDIT: if the radio ids change, this goes back to timing out rather
        // than failing loudly -- the symptom is one missing PNG, not an error.
        await page.locator('#ncAnon').check({ timeout: 5000 });
        await page.locator('#beginBtn').click({ timeout: 5000 });
        await page.locator('#messages').waitFor({ timeout: 10000 });
        await page.waitForTimeout(1200);   // let the first question paint
      }
      if (SHOT) {
        const slug = tab.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const file = path.join(SHOT_DIR, `${slug}__${VIEWPORT.width}x${VIEWPORT.height}.png`);
        await page.waitForTimeout(600);          // let fonts + any paint settle
        await page.screenshot({ path: file, fullPage: true });
        console.log(`  ok  ${tab.name.padEnd(36)} -> ${path.relative(process.cwd(), file)}`);
      } else {
        console.log(`  ok  ${tab.name.padEnd(36)} ${tab.url}`);
      }
    } catch (e) {
      console.log(`  !!  ${tab.name.padEnd(36)} ${tab.url}  — ${String(e.message).split('\n')[0]}`);
    }
  }

  console.log(`\n${TABS.length} tabs open at ${VIEWPORT.width}x${VIEWPORT.height}. Close the browser window to exit.\n`);
  browser.on('disconnected', () => { if (child) child.kill(); process.exit(0); });
  await new Promise(() => {});   // hold until the window closes
})().catch((e) => { console.error(e); process.exit(1); });
