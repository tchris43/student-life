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
