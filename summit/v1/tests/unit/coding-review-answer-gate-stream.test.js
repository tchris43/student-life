// @covers L52
// The coding-review gate INSIDE the stream: a reply that states an answer word the student never
// wrote reaches the socket as ZERO tokens, even when the word arrives after the first 60 characters
// (Gap-Finder's opener check would have let it through). Same fake-stream method as probe_chat_supplied_gate.
const test = require('node:test');
const assert = require('node:assert');
const { streamWithToolDetection } = require('../../lib/probe-chat');
const { openTurn } = require('../../lib/model-stream');
const { detect } = require('../../lib/coding-review/answer-terms.js');

function fakeStream(events) {
  return openTurn({ toReadableStream() { const e = new TextEncoder(); let i = 0;
    return new ReadableStream({ pull(c) { if (i >= events.length) { c.close(); return; } c.enqueue(e.encode(JSON.stringify(events[i++]))); } }); } });
}
const deltas = (chunks) => chunks.map((t) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } }));
const tokensOf = (res) => res.written.filter((w) => w.startsWith('data: ')).map((w) => { try { return JSON.parse(w.slice(6)); } catch { return null; } })
  .filter((p) => p && p.type === 'token').map((p) => p.content).join('');
const res = () => { const written = []; return { written, write: (s) => { written.push(s); return true; } }; };
const gate = { window: 400, detect: (t) => detect(t, { protectedTerms: ['talker'], studentText: '' }) };

test('given a reply that says an answer word late in the turn, when it streams, then nothing reaches the student and the turn is reported', async () => {
  const r = res();
  const out = await streamWithToolDetection(fakeStream(deltas(['Walk me through how the pieces fit together,', ' and say which one is the only talker', ' to the user.'])), r, 'end_probe', null, gate);
  assert.equal(out.suppliedTurn && out.suppliedTurn.matched, 'talker');
  assert.equal(tokensOf(r), '');
});

test('given a clean reply, when it streams with the gate on, then it arrives whole', async () => {
  const r = res();
  const out = await streamWithToolDetection(fakeStream(deltas(['Walk me through how the pieces fit together,', ' in the order they run.'])), r, 'end_probe', null, gate);
  assert.equal(out.suppliedTurn, null);
  assert.equal(tokensOf(r), 'Walk me through how the pieces fit together, in the order they run.');
});
