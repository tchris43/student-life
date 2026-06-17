// Unit tests for Why Summit batch 6 — excludeIndictmentExchange (A22/F11).
// The Indictment Close is conviction evidence, not content mastery, so it's cut
// from the transcript A4 scores. The indictment is the terminal phase (transfer
// problem → unaided answer → Indictment → end_loop), so we cut from the first
// assistant turn carrying the [Agent 3 — Why Summit — Indictment] tag to the end.
//
// Run: node --test tests/unit/why-summit-indictment.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { excludeIndictmentExchange } = require('../../server.js');

const TAG = '[Agent 3 — Why Summit — Indictment]';

test('cuts from the first indictment-tagged assistant turn to the end', () => {
  const messages = [
    { role: 'assistant', content: '[Agent 3 — Why Summit — Loop — Tier 3] here is the transfer problem' },
    { role: 'user', content: 'my unaided answer' },
    { role: 'assistant', content: `${TAG} what did you do before today when you got stuck?` },
    { role: 'user', content: 'I just asked ChatGPT' },
    { role: 'assistant', content: `${TAG} so why is that dangerous?` },
  ];
  const out = excludeIndictmentExchange(messages);
  // The unaided answer (what A4 scores) is preserved; the indictment tail is gone.
  assert.equal(out.length, 2);
  assert.equal(out[1].content, 'my unaided answer');
  // Counter-example: fails if it kept the indictment turns (conviction scored as understanding)
  // or dropped the unaided answer (the thing A4 must score).
  assert.ok(!out.some((m) => TAG && (m.content || '').includes('what did you do before today')));
});

test('no indictment tag → returns transcript unchanged (F11 fail-open)', () => {
  const messages = [
    { role: 'assistant', content: '[Agent 3 — Why Summit — Loop — Tier 2] keep going' },
    { role: 'user', content: 'ok' },
    { role: 'assistant', content: 'designed-progress finish, see you next session' },
  ];
  const out = excludeIndictmentExchange(messages);
  // Counter-example: fails if it erroneously trims a transcript with no indictment.
  assert.equal(out.length, 3);
  assert.deepEqual(out, messages);
});

test('tag-format drift matches: hyphen, en-dash, extra whitespace, lowercase', () => {
  for (const variant of [
    '[Agent 3 - Why Summit - Indictment]',        // ASCII hyphens
    '[Agent 3 – Why Summit – Indictment]',        // en-dashes
    '[ agent 3  —  why summit  —  indictment ]',  // lowercase + loose whitespace
  ]) {
    const messages = [
      { role: 'user', content: 'q' },
      { role: 'assistant', content: 'normal turn' },
      { role: 'assistant', content: `${variant} the indictment` },
    ];
    const out = excludeIndictmentExchange(messages);
    assert.equal(out.length, 2, `variant should be detected: ${variant}`);
  }
});

test('only an ASSISTANT-role tag triggers the cut (a user echoing the tag does not)', () => {
  const messages = [
    { role: 'assistant', content: 'normal' },
    { role: 'user', content: `why did you write ${TAG}?` }, // user echoes the tag
    { role: 'assistant', content: 'good question, moving on' },
  ];
  const out = excludeIndictmentExchange(messages);
  // Counter-example: fails if a user message containing the tag truncates the transcript.
  assert.equal(out.length, 3);
});

test('defensive: non-array input returned as-is', () => {
  assert.equal(excludeIndictmentExchange(null), null);
  assert.equal(excludeIndictmentExchange(undefined), undefined);
});
