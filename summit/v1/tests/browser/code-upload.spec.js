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


// Taylor 2026-12-01 (walk-through): the page listed "edits" before the review existed, gave no sign
// it was working, then changed all at once. Now: the form says what to do first (write in VS Code with
// the recorder, then upload); after upload a working panel with steps; the moves list shows only with
// the finished review; gaps click through one at a time.
const REVIEW = {
  moves: moves.map((m, i) => ({ id: m.id, kind: i === 1 ? 'edge_case' : 'built_up', label: i === 1 ? 'Handled an edge' : 'Built on it',
    what: `what ${i}`, why: i === 1 ? 'x' : '', key: i === 1,
    whyParts: i === 1 ? [{ kind: 'why', text: 'Maybe compare it with <b>this</b> — ' }, { kind: 'snapshot', moment: '0:30', code: 'def add_player(): pass' }] : [] })),
  went_well: [{ text: 'Each function was filled one at a time.', parts: [{ kind: 'why', text: 'Each function was filled one at a time.' }], moves: ['m1'] }],
  do_better: [{ text: 'Write the range rule first.', parts: [{ kind: 'why', text: 'Write the range rule first.' }], moves: ['m6'] }],
  not_handled: ['Nothing was written for a blank name, which the problem mentions.'],
};

async function stubSupabase(page) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
}
// `rows` is a list of code-review replies served in order (the last repeats); null = 404 not uploaded.
async function stub(page, { rows = [null], uploadReply = null } = {}) {
  await stubSupabase(page);
  let i = 0;
  let uploaded = rows[0] !== null;
  await page.route('**/api/probe/v2/*/code-review', (r) => {
    const row = uploaded ? rows[Math.min(i++, rows.length - 1)] : null;
    return row ? r.fulfill({ json: row }) : r.fulfill({ status: 404, json: { error: 'not_uploaded' } });
  });
  await page.route('**/api/probe/v2/*/code-upload', async (r) => {
    if (uploadReply) return r.fulfill(uploadReply);
    uploaded = true; i = rows.length > 1 && rows[0] === null ? 1 : 0;
    return r.fulfill({ json: { ok: true, file: 'practice.py', moves: 6, durationMs: 789000 } });
  });
}
async function uploadBoth(page) {
  await page.setInputFiles('#code', { name: 'practice.py', mimeType: 'text/plain', buffer: Buffer.from('x = 1\n') });
  await page.setInputFiles('#recording', { name: 'practice.recording.jsonl.gz', mimeType: 'application/gzip', buffer: Buffer.from([0x1f, 0x8b]) });
  await page.click('#send');
}

test('the form says what to do first: record in VS Code, then upload', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await stub(page);
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#howto')).toContainText('VS Code');
  await expect(page.locator('#howto')).toContainText('BYU CS Code Recorder');
  await expect(page.locator('#howto')).toContainText('then come back and upload');
  await expectNoHorizontalOverflow(page);
});

test('after upload a working panel shows steps and NO list of edits; the review replaces it when ready', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await stub(page, { rows: [null, { ...ROW, review: null }, { ...ROW, review: REVIEW }] });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await uploadBoth(page);
  await expect(page.locator('#working')).toBeVisible();
  await expect(page.locator('#working')).toContainText('Checking your files');
  await expect(page.locator('#working')).toContainText('Writing your review');
  await expect(page.locator('#form')).toBeHidden();
  await expect(page.locator('.cu-move')).toHaveCount(0);
  await expect(page.locator('#summary')).not.toContainText('stretch');
  await expect(page.locator('#gaps')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#working')).toBeHidden();
  await expect(page.locator('.cu-move')).toHaveCount(6);
});

test('a stored upload whose review is still being written opens straight on the working panel', async ({ page }) => {
  await stub(page, { rows: [{ ...ROW, review: null }, { ...ROW, review: REVIEW }] });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('#working')).toBeVisible();
  await expect(page.locator('.cu-move')).toHaveCount(0);
  await expect(page.locator('#gaps')).toBeVisible({ timeout: 15000 });
});

test('phone: a finished review shows every move, reachable by wheel, no sideways scroll, code stays text', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const xss = { ...REVIEW };
  await stub(page, { rows: [{ ...ROW, moves: moves, review: xss }] });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('.cu-move')).toHaveCount(6);
  await expect(page.locator('#summary')).toContainText('practice.py');
  await expect(page.locator('#focus-list')).toContainText('12:31 — returned to the editor');
  await expectNoHorizontalOverflow(page);
  await expectBottomReachable(page, 'main', '#focus-list');
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  await expect(page.locator('.cu-move').last().locator('pre').first()).toContainText('<script>');
  await expect(page.locator('.cu-move').nth(1).locator('.cu-kind')).toHaveText('Handled an edge · key moment');
  await expect(page.locator('.cu-move').nth(1).locator('.cu-why')).toContainText('<b>this</b>');
  await expect(page.locator('.cu-move').nth(1).locator('.cu-why pre')).toHaveText('def add_player(): pass');
  await expect(page.locator('#went-well')).toContainText('one at a time');
});

test('short desktop: a stored finished review shows straight away and the bottom is reachable', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, { rows: [{ ...ROW, review: REVIEW }] });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('.cu-move')).toHaveCount(6);
  await expect(page.locator('#form')).toBeHidden();
  await expectNoHorizontalOverflow(page);
  await expectBottomReachable(page, 'main', '#focus-list');
});

// Counter-example: render all gaps at once, or let Next run past the last one.
test('gaps click through one at a time, each pointing at its move; previous/next stop at the ends', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await stub(page, { rows: [{ ...ROW, review: REVIEW }] });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('#gap-count')).toHaveText('Gap 1 of 2');
  await expect(page.locator('#gap-text')).toContainText('Nothing was written for a blank name');
  await expect(page.locator('#gap-prev')).toBeDisabled();
  await page.click('#gap-next');
  await expect(page.locator('#gap-count')).toHaveText('Gap 2 of 2');
  await expect(page.locator('#gap-text')).toContainText('Write the range rule first.');
  await expect(page.locator('#gap-next')).toBeDisabled();
  await page.click('#gap-moves a');
  await expect(page.locator('#move-m6')).toBeInViewport();
  await page.click('#gap-prev');
  await expect(page.locator('#gap-count')).toHaveText('Gap 1 of 2');
});

test('no gaps: the gaps block is not shown', async ({ page }) => {
  await stub(page, { rows: [{ ...ROW, review: { ...REVIEW, do_better: [], not_handled: [] } }] });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('.cu-move')).toHaveCount(6);
  await expect(page.locator('#gaps')).toBeHidden();
});

test('a failed review says so and shows the form to try again', async ({ page }) => {
  await stub(page, { rows: [{ ...ROW, review: { failed: true, reason: 'x' } }] });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await expect(page.locator('#review-status')).toContainText('could not be written');
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#working')).toBeHidden();
});

test('the wrong recording: the plain-words message, nothing else shown', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const message = 'The code you uploaded does not match what this recording shows for practice.py. This is probably the wrong recording.';
  await stub(page, { uploadReply: { status: 422, json: { error: 'code_differs', message } } });
  await page.goto('/code-upload.html?session=probe-v2-abc');
  await uploadBoth(page);
  await expect(page.locator('#error')).toHaveText(message);
  await expect(page.locator('#done')).toBeHidden();
  await expect(page.locator('#working')).toBeHidden();
  await expect(page.locator('#form')).toBeVisible();
});
