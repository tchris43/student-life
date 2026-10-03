// A stand-in for the outside sign-in service (Supabase Auth), used ONLY when the
// suite runs against the local mock server.
//
// WHY. The local mock server has its database blanked, but the pages it serves still
// point the browser's sign-in at a real Supabase project — on 2026-10-02 that was the
// PRODUCTION project. Driving signup or login there from a test would create real
// accounts in production. So every request the browser makes to *.supabase.co is
// answered here instead, and nothing leaves the machine.
//
// HOW THE SERVER KNOWS WHO YOU ARE. The local server runs with SUMMIT_TEST_AUTH=1,
// which accepts an X-Test-User-Id header in place of a real token. Each fake user's
// id is sent on every request from its browser context, so the page's own sign-in and
// the server's idea of the user agree.
//
// This mocks the auth PROVIDER the way the mock AI mocks the model. It does not reach
// into the app: the student still types an email and password into the real form.
//
// AUDIT: if the app stops using Supabase Auth, or moves to an auth endpoint shape not
// handled below, signed-in tests fail at login with "fake auth: unhandled" in the
// console — loud, which is the intended failure.

const crypto = require('crypto');

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

/** A JWT-shaped string. Unsigned: nothing in the local setup verifies it. */
function fakeJwt(user) {
  const now = Math.floor(Date.now() / 1000);
  return [
    b64url({ alg: 'HS256', typ: 'JWT' }),
    b64url({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 }),
    'fake-signature',
  ].join('.');
}

function newUser(label) {
  const id = crypto.randomUUID();
  return { id, email: `pilot-${label}-${id.slice(0, 8)}@example.test`, password: 'pilot-pass-123' };
}

function sessionFor(user) {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: fakeJwt(user),
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: 'fake-refresh-' + user.id,
    user: userBody(user),
  };
}

function userBody(user) {
  return {
    id: user.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: user.email,
    email_confirmed_at: new Date().toISOString(),
    app_metadata: { provider: 'email' },
    user_metadata: user.metadata || {},
    created_at: new Date().toISOString(),
  };
}

/**
 * Install the fake provider on a browser context.
 * `world` holds every account the fake knows about, shared across contexts in one
 * test so a student who signs up on "laptop" can log in on "phone".
 * Returns a log of the auth calls the page made (useful for "account not created").
 */
async function installFakeAuth(context, world) {
  const calls = [];
  let current = null; // the user this context is signed in as

  const setIdentity = async (user) => {
    current = user;
    await context.setExtraHTTPHeaders(user ? { 'x-test-user-id': user.id } : {});
  };

  await context.route(/https:\/\/[a-z0-9]+\.supabase\.co\/.*/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    let body = {};
    try { body = req.postDataJSON() || {}; } catch { /* not JSON */ }
    calls.push({ method: req.method(), path: p, grant: url.searchParams.get('grant_type'), body });
    const json = (status, obj) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(obj) });

    if (p.endsWith('/auth/v1/signup')) {
      const user = { id: crypto.randomUUID(), email: body.email, password: body.password, metadata: body.data || {} };
      world.accounts.set(user.email, user);
      await setIdentity(user);
      return json(200, sessionFor(user));
    }
    if (p.endsWith('/auth/v1/token')) {
      const grant = url.searchParams.get('grant_type');
      if (grant === 'password') {
        const user = world.accounts.get(body.email);
        if (!user || user.password !== body.password) {
          return json(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials' });
        }
        await setIdentity(user);
        return json(200, sessionFor(user));
      }
      if (grant === 'refresh_token' && current) return json(200, sessionFor(current));
      return json(400, { error: 'invalid_grant' });
    }
    if (p.endsWith('/auth/v1/user')) {
      if (!current) return json(401, { msg: 'not signed in' });
      return json(200, userBody(current));
    }
    if (p.endsWith('/auth/v1/logout')) {
      await setIdentity(null);
      return route.fulfill({ status: 204, body: '' });
    }
    if (p.endsWith('/auth/v1/otp') || p.endsWith('/auth/v1/recover')) return json(200, {});
    // Direct table reads from the browser: no data in the local world.
    if (p.includes('/rest/v1/')) return json(200, []);
    console.log(`fake auth: unhandled ${req.method()} ${p}`);
    return json(404, { msg: 'fake auth: unhandled' });
  });

  return { calls, setIdentity, get current() { return current; } };
}

module.exports = { installFakeAuth, newUser, sessionFor };
