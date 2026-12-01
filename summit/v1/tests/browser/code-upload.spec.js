// @covers L50
//
// The coding review's upload page (public/code-upload.html, batch 2026-11-27 item 2).
// Given a codereview session, when the student uploads their code file + recording,
// then the page shows what the recording holds — and when the pair does not match,
// it says so in plain words and shows nothing else.
//
// Layout bar (CLAUDE.md "Layout claims need a browser"): the code panels scroll
// sideways on their own, so a long line must never widen the PAGE on a phone, and the
// last stretch must be reachable by a real wheel at a short viewport.
// Counter-example (run 2026-11-27): change .cu-code `overflow-x: auto; white-space: pre`
// to `white-space: pre` only → the phone test goes red on horizontal overflow.
const { test, expect } = require('@playwright/test');
const { SHORT, PHONE, expectBottomReachable, expectNoHorizontalOverflow } = require('./helpers/scroll');

const LONG = 'print(count_words("The cat saw the dog. The dog ran! The cat saw the dog. The dog ran! The cat saw the dog."))';
const moves = Array.from({ length: 6 }, (_, i) => ({
  id: 'm' + (i + 1), at: `${i * 2}:0${i}`, pause_before_s: i ? 25 : 0, added: 40, removed: 3,
  after: Array.from({ length: 12 }, (_, j) => (j === 3 ? LONG : `line_${i}_${j} = ${j}`)).join('\n') + (i === 5 ? '\n# </pre><script>window.__pwned = 1</script>' : ''),
}));
const ROW = { file_name: 'practice.py', duration_ms: 789000, moves, focus: [{ ms: 751000, focused: true }] };

async function stub(page, { uploaded = false, uploadReply = null } = {}) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  let stored = uploaded;
  await page.route('**/api/probe/v2/*/code-review', (r) => (stored
    ? r.fulfill({ json: ROW })
    : r.fulfill({ status: 404, json: { error: 'not_uploaded' } })));
  await page.route('**/api/probe/v2/*/code-upload', (r) => {
    if (uploadReply) return r.fulfill(uploadReply);
    stored = true;
    return r.fulfill({ json: { ok: true, file: 'practice.py', moves: 6, durationMs: 789000 } });
  });
}

async function uploadBoth(page) {
  await page.setInputFiles('#code', { name: 'practice.py', mimeType: 'text/plain', buffer: Buffer.from('x = 1\n') });
  await page.setInputFiles('#recording', { name: 'practice.recording.jsonl.gz', mimeType: 'application/gzip', buffer: Buffer.from([0x1f, 0x8b]) });
  await page.click('#send');
}

test('phone: upload → every stretch shown, reachable by wheel, no sideways page scroll', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await stub(page);
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('#form')).toBeVisible();
  await uploadBoth(page);
  await expect(page.locator('.cu-move')).toHaveCount(6);
  await expect(page.locator('#summary')).toContainText('practice.py');
  await expect(page.locator('#focus-list')).toContainText('12:31 — returned to the editor');
  await expectNoHorizontalOverflow(page);
  await expectBottomReachable(page, 'main', '#focus-list');
  // The student's code is text, never markup.
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  await expect(page.locator('.cu-move').last().locator('pre')).toContainText('<script>');
});

test('short desktop: a stored upload shows straight away and the bottom is reachable', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, { uploaded: true });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('.cu-move')).toHaveCount(6);
  await expect(page.locator('#form')).toBeHidden();
  await expectNoHorizontalOverflow(page);
  await expectBottomReachable(page, 'main', '#focus-list');
});

test('the wrong recording: the plain-words message, nothing else shown', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const message = 'The code you uploaded does not match what this recording shows for practice.py. This is probably the wrong recording.';
  await stub(page, { uploadReply: { status: 422, json: { error: 'code_differs', message } } });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await uploadBoth(page);
  await expect(page.locator('#error')).toHaveText(message);
  await expect(page.locator('#done')).toBeHidden();
});

// The written review (2026-12-01). The AI's words sit beside the facts and look different;
// a [moment m:ss] arrives already swapped for the real code. Counter-examples: render the
// AI's text with innerHTML, or show nothing when the review failed (the page would wait forever).
const REVIEW = {
  moves: moves.map((m, i) => ({ id: m.id, kind: i === 1 ? 'edge_case' : 'built_up', label: i === 1 ? 'Handled an edge' : 'Built on it',
    what: `what ${i}`, why: i === 1 ? 'x' : '', key: i === 1,
    whyParts: i === 1 ? [{ kind: 'why', text: 'Maybe compare it with <b>this</b> — ' }, { kind: 'snapshot', moment: '0:30', code: 'def add_player(): pass' }] : [] })),
  went_well: [{ text: 'Each function was filled one at a time.', parts: [{ kind: 'why', text: 'Each function was filled one at a time.' }], moves: ['m1'] }],
  do_better: [{ text: 'Write the range rule first.', parts: [{ kind: 'why', text: 'Write the range rule first.' }], moves: ['m6'] }],
  not_handled: ['Nothing was written for a blank name, which the problem mentions.'],
};
async function stubRow(page, row) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/*/code-review', (r) => r.fulfill({ json: row }));
}

test('phone: a written review shows each move\'s label and the AI\'s words apart from the code', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await stubRow(page, { ...ROW, review: REVIEW });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('.cu-move').nth(1).locator('.cu-kind')).toHaveText('Handled an edge · key moment');
  await expect(page.locator('.cu-move').nth(1).locator('.cu-why')).toContainText('<b>this</b>');
  await expect(page.locator('.cu-move').nth(1).locator('.cu-why pre')).toHaveText('def add_player(): pass');
  await expect(page.locator('#went-well')).toContainText('one at a time');
  await expect(page.locator('#do-better')).toContainText('range rule');
  await expect(page.locator('#not-handled')).toContainText('blank name');
  await expect(page.locator('#review-status')).toBeHidden();
  await expectNoHorizontalOverflow(page);
  await expectBottomReachable(page, 'main', '#not-handled');
});

test('a review still being written says so; a failed one says to upload again and shows the form', async ({ page }) => {
  await stubRow(page, { ...ROW, review: { failed: true, reason: 'x' } });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('#review-status')).toContainText('could not be written');
  await expect(page.locator('#form')).toBeVisible();
  await page.unroute('**/api/probe/v2/*/code-review');
  await page.route('**/api/probe/v2/*/code-review', (r) => r.fulfill({ json: { ...ROW, review: null } }));
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('#review-status')).toContainText('being written');
  await expect(page.locator('#form')).toBeHidden();
});
