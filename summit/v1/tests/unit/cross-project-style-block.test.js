// Tests for buildCrossProjectStyleBlock (server.js) — formats the user's recent
// cross-project style memories into a labeled LEARNER STYLE block appended to
// A1 intake + A2 synthesis prompts (bug #91). Exercised via the exported helper.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { buildCrossProjectStyleBlock } = require('../../server.js');

// Stub db.isEnabled + db.listCrossProjectStyleMemories per test.
function stubDb({ enabled = true, mems = [], throws = false }) {
  const origEnabled = db.isEnabled;
  const origList = db.listCrossProjectStyleMemories;
  db.isEnabled = () => enabled;
  db.listCrossProjectStyleMemories = async () => {
    if (throws) throw new Error('boom');
    return mems;
  };
  return () => { db.isEnabled = origEnabled; db.listCrossProjectStyleMemories = origList; };
}

test('formats a LEARNER STYLE block from recent cross-project memories (AC1)', async () => {
  const restore = stubDb({ mems: [
    { memoryText: 'text-first learner, goes verse by verse' },
    { memoryText: 'reaches for architecture before content' },
  ] });
  try {
    const block = await buildCrossProjectStyleBlock({ userId: 'u1', projectId: 'projB' });
    assert.match(block, /--- LEARNER STYLE/);
    assert.match(block, /text-first learner, goes verse by verse/);
    assert.match(block, /reaches for architecture before content/);
    assert.match(block, /END OF LEARNER STYLE/);
  } finally { restore(); }
});

test('passes excludeProjectId = current project (AC2)', async () => {
  const origEnabled = db.isEnabled;
  const origList = db.listCrossProjectStyleMemories;
  let capturedArgs = null;
  db.isEnabled = () => true;
  db.listCrossProjectStyleMemories = async (args) => { capturedArgs = args; return []; };
  try {
    await buildCrossProjectStyleBlock({ userId: 'u1', projectId: 'projCurrent' });
    assert.equal(capturedArgs.excludeProjectId, 'projCurrent');
    assert.equal(capturedArgs.userId, 'u1');
  } finally { db.isEnabled = origEnabled; db.listCrossProjectStyleMemories = origList; }
});

test('no prior cross-project memories → empty string (AC3, zero behavior change)', async () => {
  const restore = stubDb({ mems: [] });
  try {
    assert.equal(await buildCrossProjectStyleBlock({ userId: 'u1', projectId: 'projB' }), '');
  } finally { restore(); }
});

test('null userId → empty string (AC3/AC5)', async () => {
  assert.equal(await buildCrossProjectStyleBlock({ userId: null }), '');
  assert.equal(await buildCrossProjectStyleBlock(null), '');
});

test('DB disabled → empty string (AC5)', async () => {
  const restore = stubDb({ enabled: false, mems: [{ memoryText: 'x' }] });
  try {
    assert.equal(await buildCrossProjectStyleBlock({ userId: 'u1' }), '');
  } finally { restore(); }
});

test('db read throws → empty string, does not propagate (AC5 fail-soft)', async () => {
  const restore = stubDb({ throws: true });
  const oe = console.error; console.error = () => {};
  try {
    assert.equal(await buildCrossProjectStyleBlock({ userId: 'u1', projectId: 'projB' }), '');
  } finally { console.error = oe; restore(); }
});

// --- durable style-node cap (intent-check #163 fix, 2026-07-25) ---
// Counter-example: this fails if buildCrossProjectStyleBlock drops the cap, or
// caps with slice(15) (oldest 15) instead of slice(-15) (newest 15) — either
// leaves the most-recent trait out of the block or lets it grow unbounded.
test('durable style block caps to the most-recent 15 nodes (newest kept, oldest dropped)', async () => {
  const origEnabled = db.isEnabled;
  const origNodes = db.listActiveStyleNodes;
  db.isEnabled = () => true;
  // 20 active nodes in created_at ASC (oldest-first) order, as the DB returns them.
  db.listActiveStyleNodes = async () => Array.from({ length: 20 }, (_, i) => ({
    nodeKey: `k${String(i + 1).padStart(2, '0')}`,
    styleText: `style-${String(i + 1).padStart(2, '0')}`,
  }));
  try {
    const block = await buildCrossProjectStyleBlock({ userId: 'u1', projectId: 'projB' });
    const lines = block.split('\n').filter((l) => l.startsWith('- '));
    assert.equal(lines.length, 15, 'exactly 15 traits in the block');
    assert.match(block, /style-20/);           // newest kept
    assert.match(block, /style-06/);           // 15th-from-newest kept (boundary)
    assert.doesNotMatch(block, /style-05\b/);  // oldest beyond the cap dropped
    assert.doesNotMatch(block, /style-01\b/);
  } finally { db.isEnabled = origEnabled; db.listActiveStyleNodes = origNodes; }
});
