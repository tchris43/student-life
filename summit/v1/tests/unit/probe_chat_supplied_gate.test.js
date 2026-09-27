// Tests for the supplied-content gate INSIDE the stream — lib/probe-chat.js.
//
// WHY THIS FILE EXISTS. The gate's whole promise is "the learner never sees the
// discarded turn", and that promise lives entirely in flushOpener: tokens are
// held in a 60-char buffer, checked, and only then written to the socket. Every
// other test of this feature mocks streamTokens away, so nothing exercised the
// mechanism that actually keeps bytes off the wire. That is the precise shape of
// the two failures earlier the same day — the probe counter shipped unit-green
// and ran dead, and the [SCAN STATE] directive shipped unit-green and caused the
// defect it was meant to prevent. streamWithToolDetection had no test at all.

const test = require('node:test');
const assert = require('node:assert');
const { streamWithToolDetection } = require('../../lib/probe-chat');
const { openTurn } = require('../../lib/model-stream');

// A minimal SDK-Stream double (one JSON event per chunk), opened through the REAL
// model-stream border — streamWithToolDetection reads turns, not SDK objects, since
// 2026-09-26. The real-SDK version of these streams lives in tests/contracts/.
function fakeStream(events) {
  return openTurn({
    toReadableStream() {
      const encoder = new TextEncoder();
      let i = 0;
      return new ReadableStream({
        pull(controller) {
          if (i >= events.length) { controller.close(); return; }
          controller.enqueue(encoder.encode(JSON.stringify(events[i++])));
        },
      });
    },
  });
}

const textDeltas = (chunks) => chunks.map((t) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } }));

function fakeRes() {
  const written = [];
  return { written, write: (s) => { written.push(s); return true; } };
}

const tokensOf = (res) => res.written
  .filter((w) => w.startsWith('data: '))
  .map((w) => { try { return JSON.parse(w.slice(6)); } catch { return null; } })
  .filter((p) => p && p.type === 'token')
  .map((p) => p.content)
  .join('');

test('a supplied-content opener never reaches the socket', async () => {
  const res = fakeRes();
  // Split mid-stem on purpose: the detector must work on the reassembled buffer,
  // not on whatever arbitrary boundaries the API happens to chunk at.
  const out = await streamWithToolDetection(
    fakeStream(textDeltas(['The tech', 'nique is to run it in shadow mode', ' — it runs alongside the real system and generates outputs.'])),
    res, 'end_probe', null, true,
  );
  assert.ok(out.suppliedTurn, 'must report the violation to the caller');
  assert.match(out.suppliedTurn.matched, /technique is/i);
  assert.strictEqual(tokensOf(res), '', 'THE LOAD-BEARING ASSERTION: zero tokens written');
  assert.strictEqual(out.fullResponse, '', 'a suppressed turn contributes nothing to the transcript');
  // Counter-example: emit the buffer before checking it and the learner reads the
  // answer, which no downstream retry can take back.
});

test('suppression covers the REST of the turn, not just the opener', async () => {
  const res = fakeRes();
  const tail = 'x'.repeat(500);
  const out = await streamWithToolDetection(
    fakeStream(textDeltas(['The material describes a specific deployment pattern here. ', tail])),
    res, 'end_probe', null, true,
  );
  assert.ok(out.suppliedTurn);
  assert.strictEqual(tokensOf(res), '', 'nothing after the opener may leak either');
  // The sentence after "the material describes X" is still built on the giveaway,
  // so half a condemned turn is not better than none.
});

test('a clean turn streams normally with the gate on', async () => {
  const res = fakeRes();
  const out = await streamWithToolDetection(
    fakeStream(textDeltas(['What did you mean by ', 'that — walk me through it?'])),
    res, 'end_probe', null, true,
  );
  assert.strictEqual(out.suppliedTurn, null);
  assert.strictEqual(tokensOf(res), 'What did you mean by that — walk me through it?');
  assert.strictEqual(out.fullResponse, 'What did you mean by that — walk me through it?');
  // The negative case. A gate that also suppresses good turns is worse than none:
  // it costs a model call and hands the learner a worse question.
});

test('with the gate OFF the same violating turn streams through untouched', async () => {
  const res = fakeRes();
  const out = await streamWithToolDetection(
    fakeStream(textDeltas(['The technique is to run it in shadow mode.'])),
    res, 'end_probe', null, false,
  );
  assert.strictEqual(out.suppliedTurn, null);
  assert.match(tokensOf(res), /shadow mode/);
  // This is what the RETRY relies on: the second pass runs ungated so it can
  // always emit something. If this ever suppresses, a retry that trips again
  // leaves the learner with a blank screen.
});

test('a short violating turn is caught even though it never fills the buffer', async () => {
  const res = fakeRes();
  const out = await streamWithToolDetection(
    fakeStream(textDeltas(['The fix is memoization.'])),
    res, 'end_probe', null, true,
  );
  assert.ok(out.suppliedTurn, 'the end-of-stream flush must run the gate too');
  assert.strictEqual(tokensOf(res), '');
  // Counter-example: checking only on the 60-char threshold would let every turn
  // shorter than the buffer through unexamined — and a bare giveaway is short.
});
