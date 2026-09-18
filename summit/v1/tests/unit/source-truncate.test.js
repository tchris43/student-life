// @covers L4 (seeded from risk_register.md — claim not yet confirmed by a human)
// source-truncate.test.js — boundary-aware source truncation (todo #202 thread).
//
// Each test names the counter-example it pins: the code change that would make
// it fail. Per CLAUDE.md's edge-case checklist + counter-example discipline.

const test = require('node:test');
const assert = require('node:assert');
const {
  truncateSourceAtBoundary,
  truncationNotice,
} = require('../../lib/source-truncate.js');

// ---------------------------------------------------------------------------
// Under-cap / boundary-of-the-cap cases (first-use + off-by-one)
// ---------------------------------------------------------------------------

test('under the cap: returns the text untouched, truncated=false', () => {
  const r = truncateSourceAtBoundary('hello world', 100);
  assert.equal(r.text, 'hello world');
  assert.equal(r.truncated, false);
  assert.equal(r.keptChars, 11);
  assert.equal(r.totalChars, 11);
  assert.equal(r.droppedChars, 0);
  assert.equal(r.lastKept, null);
  assert.equal(r.resumeAt, null);
  // Counter-example: fails if someone slices unconditionally instead of gating
  // on length > cap.
});

test('EXACTLY at the cap is NOT truncated (fixes the old >= off-by-one)', () => {
  const text = 'x'.repeat(500);
  const r = truncateSourceAtBoundary(text, 500);
  assert.equal(r.truncated, false);
  assert.equal(r.keptChars, 500);
  assert.equal(r.droppedChars, 0);
  // Counter-example: the OLD call sites reported `truncated: len >= MAX`, which
  // called this case truncated. Reintroduce `>=` and this fails.
});

test('one char over the cap IS truncated', () => {
  const text = 'x'.repeat(501);
  const r = truncateSourceAtBoundary(text, 500);
  assert.equal(r.truncated, true);
  assert.ok(r.keptChars <= 500);
  // Counter-example: fails on an off-by-one in the `src.length <= cap` guard.
});

test('empty input is safe and reports zeros', () => {
  const r = truncateSourceAtBoundary('', 100);
  assert.equal(r.text, '');
  assert.equal(r.truncated, false);
  assert.equal(r.totalChars, 0);
  // Counter-example: fails if the function assumes non-empty input (len(0) bug).
});

test('non-string / bad cap inputs do not throw', () => {
  assert.doesNotThrow(() => truncateSourceAtBoundary(null, 100));
  assert.doesNotThrow(() => truncateSourceAtBoundary(undefined, 100));
  assert.doesNotThrow(() => truncateSourceAtBoundary('abc', 0));
  assert.doesNotThrow(() => truncateSourceAtBoundary('abc', -5));
  assert.doesNotThrow(() => truncateSourceAtBoundary('abc', NaN));
  const r = truncateSourceAtBoundary('abc', 0);
  assert.equal(r.truncated, false, 'a zero/invalid cap must mean "no cap", not "drop everything"');
  // Counter-example: fails if the cap is trusted blindly — a NaN cap would make
  // every comparison false and silently store a fragment.
});

// ---------------------------------------------------------------------------
// Heading boundary — the case that makes resuming possible
// ---------------------------------------------------------------------------

test('cuts BEFORE a markdown heading and names both the last kept and the resume point', () => {
  const text =
    '# Chapter 36\n' + 'a'.repeat(400) + '\n\n' +
    '# Chapter 37\n' + 'b'.repeat(400) + '\n\n' +
    '# Chapter 38\n' + 'c'.repeat(400) + '\n';
  // Cap lands inside Chapter 38's body.
  const cap = text.indexOf('# Chapter 38') + 200;
  const r = truncateSourceAtBoundary(text, cap);

  assert.equal(r.truncated, true);
  assert.equal(r.boundary, 'heading');
  assert.ok(!r.text.includes('# Chapter 38'), 'the partially-covered section must be dropped whole');
  assert.ok(r.text.includes('# Chapter 37'), 'the last complete section must be kept');
  assert.equal(r.lastKept, '# Chapter 37');
  assert.equal(r.resumeAt, '# Chapter 38');
  // Counter-example: fails if the cut lands AFTER the heading (keeping a
  // half-section), or if lastKept reports the dropped heading instead of the
  // last kept one — which would send the user to re-upload from the wrong place.
});

test('heading detection uses absolute offsets — duplicate heading text does not confuse it', () => {
  const body = 'x'.repeat(300);
  const text =
    '## Notes\n' + body + '\n\n' +
    '## Notes\n' + body + '\n\n' +
    '## Notes\n' + body + '\n';
  const cap = text.lastIndexOf('## Notes') + 150;
  const r = truncateSourceAtBoundary(text, cap);
  assert.equal(r.boundary, 'heading');
  // The third "## Notes" is dropped; two remain.
  assert.equal((r.text.match(/## Notes/g) || []).length, 2);
  // Counter-example: fails if findHeadings uses indexOf(line) instead of a
  // running offset — every duplicate would resolve to the FIRST occurrence and
  // the cut would jump to the top of the file.
});

test('all six ATX heading levels are recognized', () => {
  for (let level = 1; level <= 6; level += 1) {
    const hashes = '#'.repeat(level);
    const text =
      `${hashes} First\n` + 'a'.repeat(300) + '\n\n' +
      `${hashes} Second\n` + 'b'.repeat(300) + '\n';
    const cap = text.indexOf(`${hashes} Second`) + 150;
    const r = truncateSourceAtBoundary(text, cap);
    assert.equal(r.boundary, 'heading', `level ${level} heading not detected`);
    assert.equal(r.resumeAt, `${hashes} Second`);
  }
  // Counter-example: fails if HEADING_LINE is tightened to `#{1,3}` or requires
  // a specific level.
});

test('a heading outside the lookback window is NOT used (falls back to a lower tier)', () => {
  // Heading far above the cap, then a long unbroken run with paragraph breaks.
  const text =
    '# Way Up Top\n' +
    ('word '.repeat(20) + '\n\n').repeat(2000);
  const cap = 100000;
  const r = truncateSourceAtBoundary(text, cap);
  assert.notEqual(r.boundary, 'heading', 'must not reach back past the lookback window');
  assert.equal(r.boundary, 'paragraph');
  // Counter-example: fails if the heading scan ignores the window floor and
  // reaches arbitrarily far back — which would throw away most of the file to
  // find a "clean" cut.
});

// ---------------------------------------------------------------------------
// Lower boundary tiers
// ---------------------------------------------------------------------------

test('no headings → cuts at a paragraph break', () => {
  const para = 'sentence one. sentence two.\n\n';
  const text = para.repeat(500);
  const r = truncateSourceAtBoundary(text, 5000);
  assert.equal(r.truncated, true);
  assert.equal(r.boundary, 'paragraph');
  assert.ok(r.keptChars <= 5000);
  // Counter-example: fails if the paragraph tier is dropped and everything falls
  // through to a sentence or hard cut.
});

test('no headings and no blank lines → cuts at a sentence end', () => {
  const text = ('Alpha beta gamma delta. ').repeat(1000);
  const r = truncateSourceAtBoundary(text, 5000);
  assert.equal(r.boundary, 'sentence');
  assert.ok(r.keptChars <= 5000);
  assert.ok(/[.!?]$/.test(r.text), `kept text should end on a terminator, got: ${JSON.stringify(r.text.slice(-20))}`);
  // Counter-example: fails if the sentence scan takes the FIRST match in the
  // window instead of the last — that would discard the whole window needlessly.
});

test('one giant unbroken blob → hard cut at exactly the cap', () => {
  const text = 'x'.repeat(50000);
  const r = truncateSourceAtBoundary(text, 5000);
  assert.equal(r.boundary, 'hard');
  assert.equal(r.keptChars, 5000);
  assert.equal(r.droppedChars, 45000);
  // Counter-example: fails if the fallback forgets to cut at all (storing the
  // whole blob and blowing the DB/context budget) or cuts at the window floor
  // (throwing away 20k chars for no reason).
});

test('kept text never exceeds the cap, across boundary shapes', () => {
  const shapes = [
    '# H\n' + 'a'.repeat(9000) + '\n# H2\n' + 'b'.repeat(9000),
    ('para line\n\n').repeat(3000),
    ('Sentence here. ').repeat(3000),
    'z'.repeat(40000),
  ];
  for (const s of shapes) {
    const r = truncateSourceAtBoundary(s, 7000);
    assert.ok(r.keptChars <= 7000, `kept ${r.keptChars} > cap for boundary=${r.boundary}`);
    assert.equal(r.keptChars, r.text.length, 'keptChars must match the returned text');
    assert.equal(r.totalChars - r.keptChars, r.droppedChars, 'char accounting must balance');
  }
  // Counter-example: fails if any tier can cut ABOVE the cap (e.g. searching for
  // a heading past `cap`), which would silently reintroduce the overflow this
  // whole module exists to prevent.
});

// ---------------------------------------------------------------------------
// The notice
// ---------------------------------------------------------------------------

test('truncationNotice returns null when nothing was truncated', () => {
  const r = truncateSourceAtBoundary('short', 100);
  assert.equal(truncationNotice(r, 'f.md'), null);
  assert.equal(truncationNotice(null, 'f.md'), null);
  // Counter-example: fails if the notice is built unconditionally — the UI would
  // warn about truncation on every successful small upload.
});

test('truncationNotice names the file, the amounts, and where to resume', () => {
  const text =
    '# Chapter 36\n' + 'a'.repeat(4000) + '\n\n' +
    '# Chapter 37\n' + 'b'.repeat(4000) + '\n';
  const cap = text.indexOf('# Chapter 37') + 500;
  const r = truncateSourceAtBoundary(text, cap);
  const msg = truncationNotice(r, 'Isaiah_36_66.md');

  assert.match(msg, /Isaiah_36_66\.md/);
  assert.match(msg, /Chapter 36/, 'must name the last complete section kept');
  assert.match(msg, /Chapter 37/, 'must name where the next chunk starts');
  assert.match(msg, /\d/, 'must carry the char counts');
  // Counter-example: fails if the notice drops the resume pointer — which is the
  // one piece of information that makes hand-chunking a workable workflow.
});
