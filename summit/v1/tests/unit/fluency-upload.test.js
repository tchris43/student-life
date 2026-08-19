// Tests for lib/fluency-upload.js — flashcard decks uploaded straight into
// Fluency Mode (shared-todo #261, built 2026-08-19).
//
// The load-bearing properties are (1) a card never vanishes silently — every
// dropped line is reported with its line number and reason, and (2) the deck
// mints as 'recall' leaves under one canonical-less trunk, which is what makes
// the drill pose them as flashcards instead of asking the learner to DERIVE the
// back of a card. Every test names the counter-example it defends.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  parseFlashcards, cardsToNodes, nodeKeyForCard, isUploadScopeId, newUploadScopeId,
  titleFromFilename, prepareUpload, isFluencyUploadEnabled,
  CARD_DELIMITER, MAX_CARDS, DECK_TRUNK_KEY,
} = require('../../lib/fluency-upload.js');

// --- the happy path ---------------------------------------------------------

test('parses one card per line on the :: delimiter', () => {
  // Counter-example: splitting on ',' or '\t' instead — the commas below would
  // shred the first card into fragments.
  const { cards, skipped } = parseFlashcards(
    'What is the capital of France? :: Paris\nDefine osmosis :: Movement of water, across a membrane',
  );
  assert.strictEqual(skipped.length, 0);
  assert.strictEqual(cards.length, 2);
  assert.strictEqual(cards[0].front, 'What is the capital of France?');
  assert.strictEqual(cards[0].back, 'Paris');
  assert.strictEqual(cards[1].back, 'Movement of water, across a membrane');
});

test('blank lines and # comments are not cards', () => {
  // Counter-example: dropping the COMMENT_PREFIX check — '# Chapter 3' would
  // become a card whose front is '# Chapter 3' with no delimiter, i.e. a skip
  // report the learner has to read past every time they head a deck.
  const { cards, skipped } = parseFlashcards('# Chapter 3\n\na :: b\n\n# notes to self\n');
  assert.strictEqual(cards.length, 1);
  assert.strictEqual(skipped.length, 0);
});

test('splits on the FIRST delimiter only, so :: inside an answer survives', () => {
  // Counter-example: using .split('::') and taking [1] — the answer would be
  // truncated at 'see also' and the rest silently dropped.
  const { cards } = parseFlashcards('Ratio notation :: written a :: b');
  assert.strictEqual(cards.length, 1);
  assert.strictEqual(cards[0].front, 'Ratio notation');
  assert.strictEqual(cards[0].back, 'written a :: b');
});

test('trims whitespace on both sides', () => {
  // Counter-example: omitting .trim() — the canonical would carry leading spaces
  // and the grader compares content, so a padded canonical is a padded answer key.
  const { cards } = parseFlashcards('   front   ::    back   ');
  assert.strictEqual(cards[0].front, 'front');
  assert.strictEqual(cards[0].back, 'back');
});

// --- the reporting half: nothing disappears quietly -------------------------

test('a line with no delimiter is skipped WITH its line number', () => {
  // Counter-example: `continue`-ing without pushing to skipped. This is THE
  // likely real failure (wrong separator), and a silent drop makes it
  // undiagnosable from the learner's side.
  const { cards, skipped } = parseFlashcards('good :: card\nthis line has no separator');
  assert.strictEqual(cards.length, 1);
  assert.deepStrictEqual(
    skipped.map((s) => [s.line, s.reason]),
    [[2, 'no_delimiter']],
  );
});

test('a half-empty card is skipped, not stored with a blank side', () => {
  // Counter-example: allowing an empty back — the node would have no canonical,
  // the #267 canonical-gate would exclude it, and the learner would see a card
  // count that does not match what they can actually drill.
  const { cards, skipped } = parseFlashcards(':: orphan back\nfront only ::\nreal :: card');
  assert.strictEqual(cards.length, 1);
  assert.deepStrictEqual(skipped.map((s) => s.reason), ['empty_side', 'empty_side']);
});

test('a duplicate front is skipped and points back at the line that won', () => {
  // Counter-example: no dedupe. Both cards would slug to the same node_key, the
  // upsert would collapse them, and the SECOND answer would silently overwrite
  // the first — the learner would be drilled on an answer they cannot see.
  const { cards, skipped } = parseFlashcards('Q :: first answer\nq :: second answer');
  assert.strictEqual(cards.length, 1);
  assert.strictEqual(cards[0].back, 'first answer');
  assert.strictEqual(skipped[0].reason, 'duplicate_front');
  assert.strictEqual(skipped[0].firstSeenLine, 1);
});

test('cards past the cap are reported, never silently truncated', () => {
  // Counter-example: `.slice(0, MAX_CARDS)` on the result — the learner would
  // upload 600 cards, see 500, and never be told which 100 are missing.
  const lines = [];
  for (let i = 0; i < MAX_CARDS + 3; i += 1) lines.push(`q${i} :: a${i}`);
  const { cards, skipped } = parseFlashcards(lines.join('\n'));
  assert.strictEqual(cards.length, MAX_CARDS);
  assert.strictEqual(skipped.length, 3);
  assert.ok(skipped.every((s) => s.reason === 'over_card_cap'));
});

test('an empty file parses to nothing rather than throwing', () => {
  // Counter-example: indexing into a null text. parseFlashcards is documented as
  // never throwing — the endpoint decides what an empty result means.
  assert.deepStrictEqual(parseFlashcards('').cards, []);
  assert.deepStrictEqual(parseFlashcards(null).cards, []);
});

test('CRLF line endings parse the same as LF', () => {
  // Counter-example: split('\n') without the \r? — every back would end with a
  // stray carriage return, which the answer key would then require.
  const { cards } = parseFlashcards('a :: b\r\nc :: d\r\n');
  assert.strictEqual(cards.length, 2);
  assert.strictEqual(cards[0].back, 'b');
});

// --- node_key ---------------------------------------------------------------

test('node_key carries the question, because renderNodeItem does not render labels', () => {
  // Counter-example: a sequence key like 'card_0001'. The drill agent's queue
  // renders `key` but NOT `label` (fluency-drill.js renderNodeItem), so opaque
  // keys would hand the agent a list of cards it cannot tell apart.
  const key = nodeKeyForCard('What is the capital of France?');
  assert.ok(key.startsWith('what_is_the_capital_of_france'), key);
});

test('node_key distinguishes fronts that slug identically', () => {
  // Counter-example: dropping the hash suffix — these two differ only in
  // punctuation, would collide on (scope_id, node_key), and one card would be
  // lost to the upsert.
  assert.notStrictEqual(nodeKeyForCard('a b'), nodeKeyForCard('a, b'));
});

test('node_key is stable for the same front', () => {
  // Counter-example: seeding the suffix with randomness or a timestamp — a
  // re-upload would mint a parallel set of nodes instead of updating in place.
  assert.strictEqual(nodeKeyForCard('same question'), nodeKeyForCard('same question'));
});

test('a front with no alphanumerics still yields a usable key', () => {
  // Counter-example: letting the slug be '' and the key start with '_'.
  assert.ok(nodeKeyForCard('???').startsWith('card_'));
});

// --- cardsToNodes: the shape the drill reads --------------------------------

test('every card becomes a recall leaf under one canonical-less trunk', () => {
  // Counter-example: kind 'conceptual' (or null). The drill's default for an
  // unmarked leaf is 'conceptual', which poses "derive this" — the wrong pose for
  // a flashcard, and the exact thing Scott's #261 ruling asks the code to carry.
  // Counter-example 2: giving the trunk canonical_text — it would enter the drill
  // queue as a drillable node and the learner would be asked to recite the deck title.
  const { cards } = parseFlashcards('q1 :: a1\nq2 :: a2');
  const nodes = cardsToNodes({ deckTitle: 'Bio 101', cards });

  const trunk = nodes[0];
  assert.strictEqual(trunk.nodeKey, DECK_TRUNK_KEY);
  assert.strictEqual(trunk.parentNodeKey, null);
  assert.strictEqual(trunk.type, 'trunk');
  assert.strictEqual(trunk.canonicalText, null);
  assert.strictEqual(trunk.label, 'Bio 101');

  const leaves = nodes.slice(1);
  assert.strictEqual(leaves.length, 2);
  assert.ok(leaves.every((l) => l.kind === 'recall'));
  assert.ok(leaves.every((l) => l.type === 'leaf'));
  assert.ok(leaves.every((l) => l.parentNodeKey === DECK_TRUNK_KEY));
  // front → label (the cue), back → canonical (the answer key). Reversing these
  // would drill the learner on producing the QUESTION from the answer.
  assert.strictEqual(leaves[0].label, 'q1');
  assert.strictEqual(leaves[0].canonicalText, 'a1');
});

// --- scope ids --------------------------------------------------------------

test('an upload scope id is recognizable and cannot be a uuid or session id', () => {
  // Counter-example: dropping the prefix. fluency_nodes.scope_id is polymorphic
  // free text, so the prefix is the ONLY thing keeping an upload scope from being
  // resolved as a project or a session.
  const id = newUploadScopeId();
  assert.ok(isUploadScopeId(id));
  assert.ok(!isUploadScopeId('550e8400-e29b-41d4-a716-446655440000'));
  assert.ok(!isUploadScopeId(null));
  assert.ok(!isUploadScopeId(undefined));
});

test('titleFromFilename strips the extension and tidies separators', () => {
  assert.strictEqual(titleFromFilename('bio_101-midterm.txt'), 'bio 101 midterm');
  assert.strictEqual(titleFromFilename(''), 'Uploaded material');
});

// --- the entitlement gate ---------------------------------------------------

test('the feature needs BOTH flags', () => {
  // Counter-example: riding FLUENCY_ENCODING_ENABLED alone. Uploaded nodes are
  // the one place the built-gate is relaxed, so the relaxation needs its own
  // kill switch independent of Fluency Mode as a whole.
  const before = { e: process.env.FLUENCY_ENCODING_ENABLED, u: process.env.FLUENCY_UPLOAD_ENABLED };
  try {
    process.env.FLUENCY_ENCODING_ENABLED = '1';
    delete process.env.FLUENCY_UPLOAD_ENABLED;
    assert.strictEqual(isFluencyUploadEnabled(), false);

    process.env.FLUENCY_UPLOAD_ENABLED = '1';
    delete process.env.FLUENCY_ENCODING_ENABLED;
    assert.strictEqual(isFluencyUploadEnabled(), false);

    process.env.FLUENCY_ENCODING_ENABLED = '1';
    process.env.FLUENCY_UPLOAD_ENABLED = '1';
    assert.strictEqual(isFluencyUploadEnabled(), true);
  } finally {
    if (before.e === undefined) delete process.env.FLUENCY_ENCODING_ENABLED;
    else process.env.FLUENCY_ENCODING_ENABLED = before.e;
    if (before.u === undefined) delete process.env.FLUENCY_UPLOAD_ENABLED;
    else process.env.FLUENCY_UPLOAD_ENABLED = before.u;
  }
});

// --- prepareUpload: the refusals a learner can cause -------------------------

const deps = { extractText: async (buffer) => buffer.toString('utf-8') };
const buf = (s) => Buffer.from(s, 'utf-8');

test('a deck with no delimiter anywhere is refused, and the message names the delimiter', () => {
  // Counter-example: a generic 'upload failed'. The single most likely mistake is
  // the wrong separator, and a message that does not name '::' sends the learner
  // in circles — this is the whole reason the refusal carries .userMessage.
  return assert.rejects(
    () => prepareUpload({ buffer: buf('just some prose\nmore prose'), filename: 'deck.txt' }, deps),
    (err) => {
      assert.ok(err.userMessage.includes(CARD_DELIMITER));
      return true;
    },
  );
});

test('a non-text extension is refused before any parse', () => {
  // Counter-example: accepting .pdf. Text extraction from a PDF does not preserve
  // line breaks reliably, so the deck would parse as one giant malformed card.
  return assert.rejects(
    () => prepareUpload({ buffer: buf('a :: b'), filename: 'deck.pdf' }, deps),
    (err) => !!err.userMessage,
  );
});

test('an empty file is refused', () => {
  return assert.rejects(
    () => prepareUpload({ buffer: Buffer.alloc(0), filename: 'deck.txt' }, deps),
    (err) => !!err.userMessage,
  );
});

test('an unreadable file is a learner refusal, not a 500', () => {
  // Counter-example: letting extractText's throw escape. A .exe renamed .txt is
  // the learner's problem to fix, and a 500 tells them the product is broken.
  const throwing = { extractText: async () => { throw new Error('corrupt'); } };
  return assert.rejects(
    () => prepareUpload({ buffer: buf('x'), filename: 'deck.txt' }, throwing),
    (err) => !!err.userMessage,
  );
});

test('a good deck returns its scope, cards and skip report together', async () => {
  const out = await prepareUpload(
    { buffer: buf('q1 :: a1\nbroken line\nq2 :: a2'), filename: 'my deck.txt' },
    deps,
  );
  assert.ok(isUploadScopeId(out.scopeId));
  assert.strictEqual(out.title, 'my deck');
  assert.strictEqual(out.cards.length, 2);
  assert.strictEqual(out.skipped.length, 1);
  assert.strictEqual(out.truncated, false);
  assert.strictEqual(out.charCount, out.parsedText.length);
});

test('truncation happens BEFORE the parse, so stored text and cards agree', async () => {
  // Counter-example: parsing the full text and truncating the stored copy after.
  // The deck would then contain cards that do not appear in parsed_text — the row
  // and the nodes would disagree about where the deck ended.
  const lines = [];
  for (let i = 0; i < 200; i += 1) lines.push(`question number ${i} :: answer number ${i}`);
  const out = await prepareUpload(
    { buffer: buf(lines.join('\n')), filename: 'big.txt' },
    deps,
    { maxChars: 500 },
  );
  assert.strictEqual(out.truncated, true);
  assert.ok(out.parsedText.length <= 500);
  // Every minted card must be findable in the stored text.
  for (const card of out.cards) assert.ok(out.parsedText.includes(card.front));
});
