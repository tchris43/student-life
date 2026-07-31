// Contract test for the publish no-op guard (POST /api/prompt/publish).
//
// THE INVARIANT: publish deletes an agent's dev draft ONLY when it actually
// promoted new content. A publish whose content already matches the live file
// must commit nothing, delete nothing, and say so.
//
// Why this exists: GitHub accepts a PUT whose content matches the current file,
// creates an EMPTY commit, and returns 200. The old code treated that 200 as a
// successful promotion and ran the draft delete — so a no-op publish reported
// "published!" while silently destroying the author's saved draft. That is how
// Scott's 2026-07-31 architect edit was lost (commit d9bc9ed, zero file changes).
//
// Strategy (mirrors prompt-draft-auth.test.js):
//  - Spawn the real Express app in-process via app.listen(0)
//  - Stub global fetch so api.github.com calls are served locally and every PUT
//    is recorded; localhost calls pass through to the real fetch
//  - Spy db.deleteDraft — that call IS the destructive act under test
//  - Stub fs.writeFileSync so the promote path never touches a real prompt file
//
// Origin: Taylor 2026-07-31.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const ADMIN_PW = 'admin-secret-xyz';
process.env.ADMIN_PASSWORD = ADMIN_PW;
process.env.GITHUB_TOKEN = 'fake-token-for-test'; // else publish 503s before reaching the guard

const db = require('../../db.js');
const { app } = require('../../server.js');

const LIVE_CONTENT = '# LIVE AGENT 1\n\nThe published prompt body.\n';

const ORIGINAL = {
  isEnabled: db.isEnabled,
  deleteDraft: db.deleteDraft,
  fetch: globalThis.fetch,
  writeFileSync: fs.writeFileSync,
};

let putCalls = [];
let deletedDrafts = [];
let writtenFiles = [];
let server;
let baseUrl;

// Per-test control over what the GitHub GET returns: 'ok' | 'error' | 'too-big'.
let githubGetMode = 'ok';

// GitHub wraps the base64 in `content` at 60 chars.
function wrap60(b64) { return b64.match(/.{1,60}/g).join('\n') + '\n'; }

test.before(async () => {
  db.isEnabled = () => true;
  db.deleteDraft = async (agent) => { deletedDrafts.push(agent); };

  // Never let the promote path write over a real prompts/*.md during tests.
  fs.writeFileSync = (p, data, enc) => { writtenFiles.push({ path: String(p), data, enc }); };

  const realFetch = ORIGINAL.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const href = String(url);
    if (!href.includes('api.github.com')) return realFetch(url, opts);

    if ((opts.method || 'GET') === 'GET') {
      if (githubGetMode === 'error') return { ok: false, status: 500, json: async () => ({}) };
      if (githubGetMode === 'too-big') {
        // Files over 1MB: the contents API returns a git-blob pointer with NO
        // `content` and encoding 'none'. The guard can't compare, so it must fall
        // through and publish rather than silently claiming "no changes".
        return { ok: true, json: async () => ({ sha: 'live-sha-123', encoding: 'none' }) };
      }
      return {
        ok: true,
        json: async () => ({
          sha: 'live-sha-123',
          encoding: 'base64',
          // AUDIT: GitHub wraps base64 at 60 chars with embedded newlines. Emitting it
          // wrapped here is the point — the guard's decode must tolerate them, and an
          // unwrapped stub would never exercise that.
          content: wrap60(Buffer.from(LIVE_CONTENT, 'utf-8').toString('base64')),
        }),
      };
    }
    putCalls.push({ href, body: JSON.parse(opts.body) });
    return { ok: true, json: async () => ({ commit: { sha: 'new-sha-456' } }) };
  };

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(() => {
  db.isEnabled = ORIGINAL.isEnabled;
  db.deleteDraft = ORIGINAL.deleteDraft;
  globalThis.fetch = ORIGINAL.fetch;
  fs.writeFileSync = ORIGINAL.writeFileSync;
  return new Promise((resolve) => server.close(resolve));
});

test.beforeEach(() => { putCalls = []; deletedDrafts = []; writtenFiles = []; githubGetMode = 'ok'; });

function publish(prompt) {
  return ORIGINAL.fetch(`${baseUrl}/api/prompt/publish`, {
    method: 'POST',
    headers: { 'x-admin-password': ADMIN_PW, 'content-type': 'application/json' },
    body: JSON.stringify({ agent: 'agent1', prompt }),
  });
}

// --- The load-bearing assertion ---------------------------------------------

// Counter-example: delete the `liveContent === prompt` early-return in server.js
// → the PUT fires and deleteDraft runs → both assertions below go red.
test('no-op publish: identical content → no commit, draft KEPT, noop flag set', async () => {
  const res = await publish(LIVE_CONTENT);
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(body.noop, true, 'response must mark this as a no-op so the UI can say so');
  assert.deepEqual(putCalls, [], 'must not commit when content already matches live');
  assert.deepEqual(deletedDrafts, [], 'THE INVARIANT: a no-op promoted nothing, so it must delete nothing');
  assert.deepEqual(writtenFiles, [], 'must not rewrite the local prompt file either');
});

// --- The negative case (guard must not over-trigger) -------------------------

// Counter-example: widen the guard to skip on any publish (e.g. compare against
// the wrong variable) → a real edit stops committing → this goes red.
test('real publish: changed content → commits, draft deleted, no noop flag', async () => {
  const res = await publish(LIVE_CONTENT + '\nA genuinely new line.\n');
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.noop, undefined, 'a real promotion must not be flagged as a no-op');
  assert.equal(putCalls.length, 1, 'changed content must still commit to GitHub');
  assert.deepEqual(deletedDrafts, ['agent1'], 'a real promotion still clears the now-redundant draft');
  assert.equal(writtenFiles.length, 1, 'and still writes the local file so the in-flight server picks it up');
});

// Guards the comparison itself: a trailing-whitespace difference is a REAL
// difference (prompts are whitespace-sensitive), not something to normalize away.
// Counter-example: add .trim() to either side of the comparison → this goes red.
test('whitespace difference counts as a change, not a no-op', async () => {
  const res = await publish(LIVE_CONTENT + '\n');
  const body = await res.json();

  assert.equal(body.noop, undefined);
  assert.equal(putCalls.length, 1);
});

// --- Unverifiable comparison must never masquerade as "no changes" ------------
//
// Both cases below pin the same invariant: `noop: true` means "I compared and they
// matched," never "I couldn't compare." Claiming no-op on an unchecked publish would
// silently drop a real edit — the mirror image of the original bug.

// Counter-example: make the guard return noop when `content` is absent → red.
test('file too large to compare (encoding:none) → publishes, never claims no-op', async () => {
  githubGetMode = 'too-big';
  const res = await publish(LIVE_CONTENT); // identical content, but unverifiable

  const body = await res.json();
  assert.equal(body.noop, undefined, 'unverified must not be reported as no-op');
  assert.equal(putCalls.length, 1, 'falls through and publishes rather than silently skipping');
});

// Counter-example: move the guard outside `if (getRes.ok)` so a failed GET compares
// against undefined → red.
test('GitHub GET fails → publishes, never claims no-op', async () => {
  githubGetMode = 'error';
  const res = await publish(LIVE_CONTENT);

  const body = await res.json();
  assert.equal(body.noop, undefined, 'a failed lookup must not be reported as no-op');
  assert.equal(putCalls.length, 1);
  assert.equal(putCalls[0].body.sha, undefined, 'no SHA available — real GitHub 422s here, loudly');
});
