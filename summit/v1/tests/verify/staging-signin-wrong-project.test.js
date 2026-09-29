// @covers L20
//
// BUG (Taylor, 2026-09-29, first staging smoke test): signing in on staging "worked",
// then trying to decompose said "please sign in".
//
// THE CAUSE, in plain words: 26 pages had production's Supabase address and anon key
// typed into them. On staging, the browser therefore signed in to PRODUCTION's login
// system, and the staging server — which checks tokens against staging's database —
// did not recognize the token. The page and the server named different projects.
//
// The contract these tests pin:
//   1. The browser's project comes from the SERVER'S OWN SUPABASE_URL, so the two
//      cannot differ. Unset/prod → prod's pair (production and the gate unchanged).
//   2. A non-prod URL with no anon key is an ERROR — never a silent fallback to
//      production's key, which would recreate this bug.
//   3. No page carries the project address or key typed in any more, and every page
//      that builds a Supabase client loads /supabase-config.js before it does.
//
// RED-BEFORE-GREEN: before the fix, lib/supabase-public-config.js does not exist
// (tests 1–2 fail on the require) and all 26 pages still carry the literal (test 3
// fails listing them).
//
// NOT COVERED HERE: a real browser signing in against a non-prod project. The gate only
// ever runs the prod-fallback branch; staging's branch is proven by the smoke test.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PUBLIC = path.join(__dirname, '..', '..', 'public');
const PROD_REF = 'fqrbvnmkwabruuxeeyge';
const STAGING_URL = 'https://omtuezwefqknkeucvdta.supabase.co';

function lib() { return require('../../lib/supabase-public-config.js'); }

test('the browser gets the SAME project the server uses', () => {
  const { resolvePublicSupabaseConfig, PROD_URL } = lib();
  const key = jwt('anon');
  const staging = resolvePublicSupabaseConfig({ SUPABASE_URL: STAGING_URL, SUPABASE_ANON_KEY: key });
  assert.equal(staging.url, STAGING_URL);
  assert.equal(staging.anonKey, key);
  assert.equal(staging.ref, 'omtuezwefqknkeucvdta');

  // Trailing slash on the env value must not make it look like a different project.
  assert.equal(resolvePublicSupabaseConfig({ SUPABASE_URL: STAGING_URL + '/', SUPABASE_ANON_KEY: key }).url, STAGING_URL);

  // Unset (the gate, tests) and production itself both give production's pair —
  // exactly what every page did before the fix.
  for (const env of [{}, { SUPABASE_URL: '' }, { SUPABASE_URL: PROD_URL }]) {
    const cfg = resolvePublicSupabaseConfig(env);
    assert.equal(cfg.url, PROD_URL);
    assert.equal(cfg.ref, PROD_REF);
    assert.ok(cfg.anonKey.startsWith('eyJ'));
  }
});

test('a non-prod project with no anon key is an error, never prod\'s key', () => {
  const { resolvePublicSupabaseConfig, renderSupabaseConfigScript } = lib();
  const cfg = resolvePublicSupabaseConfig({ SUPABASE_URL: STAGING_URL });
  assert.ok(cfg.error, 'expected an error, got a config');
  assert.equal(cfg.url, undefined);

  const script = renderSupabaseConfigScript({ SUPABASE_URL: STAGING_URL });
  assert.match(script, /window\.SUMMIT_SUPABASE = null;/);
  assert.doesNotMatch(script, new RegExp(PROD_REF));
});

// A JWT with a given role, shaped like Supabase's (signature not checked by the guard).
function jwt(role) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ iss: 'supabase', ref: 'omtuezwefqknkeucvdta', role })}.sig`;
}

test('production always ships its known key, whatever SUPABASE_ANON_KEY says', () => {
  const { resolvePublicSupabaseConfig, PROD_URL, PROD_ANON_KEY } = lib();
  for (const SUPABASE_URL of ['', PROD_URL]) {
    const cfg = resolvePublicSupabaseConfig({ SUPABASE_URL, SUPABASE_ANON_KEY: jwt('anon') });
    assert.equal(cfg.anonKey, PROD_ANON_KEY);
  }
});

test('a secret key is never sent to browsers', () => {
  const { resolvePublicSupabaseConfig, renderSupabaseConfigScript } = lib();
  for (const bad of [jwt('service_role'), 'sb_secret_abc123', 'not-a-key']) {
    const env = { SUPABASE_URL: STAGING_URL, SUPABASE_ANON_KEY: bad };
    assert.ok(resolvePublicSupabaseConfig(env).error, `accepted ${bad.slice(0, 20)}`);
    assert.ok(!renderSupabaseConfigScript(env).includes(bad), 'the refused key leaked into the script');
  }
  for (const good of [jwt('anon'), 'sb_publishable_abc123']) {
    assert.equal(resolvePublicSupabaseConfig({ SUPABASE_URL: STAGING_URL, SUPABASE_ANON_KEY: good }).anonKey, good);
  }
});

function pages(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === 'lib' ? [] : pages(p);
    return p.endsWith('.html') ? [p] : [];
  });
}

test('no page has the project typed in, and each loads /supabase-config.js first', () => {
  const offenders = [];
  for (const file of pages(PUBLIC)) {
    const html = fs.readFileSync(file, 'utf8');
    const rel = path.relative(PUBLIC, file);
    if (html.includes(PROD_REF)) offenders.push(`${rel}: still names project ${PROD_REF}`);
    if (!/createClient\(|-auth-token/.test(html)) continue;
    const tag = html.indexOf('<script src="/supabase-config.js"></script>');
    const firstUse = Math.min(...['createClient(', "-auth-token'"].map((s) => html.indexOf(s)).filter((i) => i >= 0));
    if (tag < 0) offenders.push(`${rel}: never loads /supabase-config.js`);
    else if (tag > firstUse) offenders.push(`${rel}: loads /supabase-config.js AFTER it needs it`);
  }
  assert.deepEqual(offenders, []);
});
