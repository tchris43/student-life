// The REAL server refuses the admin material API to anyone without the admin password.
// tests/unit/admin-materials.test.js proves each handler checks first; this proves the
// routes server.js actually mounts are those handlers (a route wired to the bare
// publish function would pass the unit test and fail this one).
//
// 401 when ADMIN_PASSWORD is set (the gate's .env), 503 when it is not, 429 once the
// shared admin limiter (10 failures / 15 min, counted across ALL admin routes in this
// server) is spent — every one a refusal. Never a 2xx/400, and never a 404 (which would
// mean the route is not mounted). One wrong-password request per route, to stay well
// inside the limiter's budget alongside other specs.
//
// Counter-examples: mount publishManualMaterial directly without checkAdminPassword →
// the POST answers 400/201; drop the app.post line → 404.
const { test, expect } = require('@playwright/test');

const ROUTES = [
  ['post', '/api/admin/materials/manual', { title: 't', mode: 'pretest', material: {} }],
  ['post', '/api/admin/materials/decompose', { title: 't', text: 'x', mode: 'pretest' }],
  ['get', '/api/admin/materials/decompose/00000000-0000-4000-8000-000000000000'],
  ['get', '/api/admin/materials/00000000-0000-4000-8000-000000000000/export'],
];

for (const [method, url, data] of ROUTES) {
  test(`${method.toUpperCase()} ${url} is refused without the admin password`, async ({ request }) => {
    const res = await request[method](url, { headers: { 'x-admin-password': 'not-the-password' }, ...(data ? { data } : {}) });
    expect([401, 503, 429]).toContain(res.status());
  });
}
