// tools/walk.js — the API test driver (B3, 2026-11-13). Test names drafted by Claude
// (Verifier), per the batch in docs/handoff/status.md. Everything here is offline: fake
// fetch, fake Supabase client, fake dry server. No network, no model call.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const walk = require('../../tools/walk.js');

const PILOT = { PILOT_DB_URL: 'https://staging-db.example.supabase.co', PILOT_DB_SERVICE_KEY: 'svc', PILOT_DB_ANON_KEY: 'anon' };
const PROD_URL = 'https://prod-db.example.supabase.co';
const STAGING = 'https://summit-staging-qgb7.onrender.com';

// A fake Supabase createClient that records every auth call made on it.
function fakeSupabase() {
  const calls = [];
  const createClient = (url, key) => ({
    auth: {
      admin: {
        listUsers: async () => { calls.push('listUsers'); return { data: { users: [{ email: 'someone+claudewalk@example.com' }, { email: 'other@example.com' }] }, error: null }; },
        generateLink: async ({ type, email }) => { calls.push(`generateLink:${type}:${email}:${key}`); return { data: { properties: { hashed_token: 'h123' } }, error: null }; },
      },
      verifyOtp: async ({ token_hash, type }) => { calls.push(`verifyOtp:${token_hash}:${type}:${key}`); return { data: { session: { access_token: 'jwt-abc', expires_at: 9999999999, user: { id: 'u-walk' } } }, error: null }; },
      signInWithPassword: async () => { calls.push('signInWithPassword'); throw new Error('a password was used'); },
    },
  });
  return { calls, createClient };
}

// A fake fetch that answers the routes the driver uses and records each request.
function fakeFetch() {
  const reqs = [];
  const fn = async (url, init) => {
    reqs.push({ url, init });
    const p = new URL(url).pathname;
    if (/\/api\/courses\/[^/]+\/items\/[^/]+\/start$/.test(p)) return new Response(JSON.stringify({ copyId: 'proj-1', created: true }), { status: 200 });
    if (p === '/api/chat') {
      const sse = [
        { type: 'token', content: 'Hello ' }, { type: 'ping' }, { type: 'token', content: 'there' },
        { type: 'done', fullResponse: 'Hello there' },
      ].map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
      return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    if (p.startsWith('/api/my-sessions/')) return new Response(JSON.stringify({ meta: { phase: 'teaching' } }), { status: 200 });
    return new Response('{}', { status: 404 });
  };
  return { reqs, fn };
}

test('refuses to run against any base URL that is not the staging host', async () => {
  for (const bad of ['https://summitproficiency.com', 'http://summit-staging-qgb7.onrender.com', 'https://summit-staging-qgb7.onrender.com.evil.com',
    'https://summit-staging-qgb7.onrender.com:8443', 'http://127.0.0.1:3000', 'not a url']) {
    assert.throws(() => walk.assertStagingBase(bad), /refusing/, bad);
  }
  assert.equal(walk.assertStagingBase(STAGING + '/'), STAGING);
  // The CLI refuses before minting or sending anything.
  const sb = fakeSupabase(); const ff = fakeFetch();
  await assert.rejects(walk.main(['mint', '--base', 'https://summitproficiency.com'], { pilotEnv: PILOT, prodSupabaseUrl: PROD_URL, createClient: sb.createClient, fetch: ff.fn, noCache: true, log: () => {} }), /refusing/);
  assert.equal(sb.calls.length + ff.reqs.length, 0);
});

test('mints a claudewalk session without reading any password', async () => {
  const sb = fakeSupabase();
  const out = await walk.mintSession({ env: PILOT, prodSupabaseUrl: PROD_URL, createClient: sb.createClient });
  assert.equal(out.accessToken, 'jwt-abc');
  assert.equal(out.userId, 'u-walk');
  assert.deepEqual(sb.calls, ['listUsers', 'generateLink:magiclink:someone+claudewalk@example.com:svc', 'verifyOtp:h123:magiclink:anon']);
  assert.ok(!sb.calls.includes('signInWithPassword'));
  // The env it was handed holds no password at all, and minting against prod is refused.
  assert.ok(!Object.keys(PILOT).some((k) => /PASS/i.test(k)));
  await assert.rejects(walk.mintSession({ env: { ...PILOT, PILOT_DB_URL: PROD_URL }, prodSupabaseUrl: PROD_URL, createClient: sb.createClient }), /production/);
});

test('starts a fresh course-item copy and returns its project id', async () => {
  const ff = fakeFetch();
  const out = await walk.startCourseItem({ fetchFn: ff.fn, base: STAGING, token: 'jwt-abc', courseId: 'c1', itemId: 'i1' });
  assert.deepEqual(out, { projectId: 'proj-1', created: true });
  assert.equal(ff.reqs[0].url, `${STAGING}/api/courses/c1/items/i1/start`);
  assert.equal(ff.reqs[0].init.method, 'POST');
  assert.equal(ff.reqs[0].init.headers.Authorization, 'Bearer jwt-abc');
});

test('sends one learner turn and returns the tutor reply and session state', async () => {
  const ff = fakeFetch();
  const history = [{ role: 'user', content: 'Begin.' }, { role: 'assistant', content: 'What are you studying?' }];
  const out = await walk.sendTurn({ fetchFn: ff.fn, base: STAGING, token: 'jwt-abc', projectId: 'proj-1', sessionId: 's-1', history, text: 'nursing major' });
  assert.equal(out.reply, 'Hello there');
  assert.deepEqual(out.state, { phase: 'teaching' });
  assert.deepEqual(out.events, ['done']);
  const body = JSON.parse(ff.reqs[0].init.body);
  assert.deepEqual(body.messages, [...history, { role: 'user', content: 'nursing major' }]);
  assert.equal(body.sessionId, 's-1');
  assert.equal(body.projectId, 'proj-1');
  assert.equal(out.history.at(-1).content, 'Hello there');
  assert.equal(ff.reqs[1].url, `${STAGING}/api/my-sessions/s-1`);
});

test('dry mode makes no model call (uses the mock-AI path) and says so in its output', async () => {
  // The local server's env: mock AI on, API key removed, interest hooks off.
  const env = walk.dryServerEnv({ ANTHROPIC_API_KEY: 'sk-real', RENDER_GIT_BRANCH: 'main', INTEREST_HOOKS_ENABLED: '1' }, PILOT);
  assert.equal(env.TEST_MOCK_ANTHROPIC, '1');
  assert.equal(env.ANTHROPIC_API_KEY, '');
  assert.equal(env.RENDER_GIT_BRANCH, undefined);
  assert.equal(env.INTEREST_HOOKS_ENABLED, undefined);
  assert.equal(env.SUPABASE_URL, PILOT.PILOT_DB_URL);

  // The CLI talks only to its own loopback server and says it is a dry run.
  const lines = []; const ff = fakeFetch(); const sb = fakeSupabase();
  let started = 0;
  const deps = {
    pilotEnv: PILOT, prodSupabaseUrl: PROD_URL, createClient: sb.createClient, fetch: ff.fn, noCache: true, log: (l) => lines.push(l),
    startDryServer: async () => { started++; return { base: 'http://127.0.0.1:45678', close: async () => {} }; },
  };
  await walk.main(['turn', 'proj-1', 'hi', '--dry'], deps);
  assert.equal(started, 1);
  assert.match(lines[0], /^DRY RUN .*no model call/);
  assert.ok(ff.reqs.every((r) => r.url.startsWith('http://127.0.0.1:45678/')));
  // score has no mock path, so dry mode refuses it before starting anything.
  await assert.rejects(walk.main(['score', 's-1', '--dry'], { ...deps, startDryServer: async () => { throw new Error('should not start'); } }), /refusing: score/);
});
