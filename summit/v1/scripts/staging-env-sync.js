#!/usr/bin/env node
/*
 * staging-env-sync.js — copy production's Render environment onto summit-staging,
 * applying the copy / change / leave-out rules in notes/staging_env.md.
 *
 * Secrets never leave your machine and are never printed: the plan shows variable
 * NAMES only. Staging-only values (the staging Supabase key, Stripe test keys) are
 * typed at a prompt. Passwords for the staging admin/ops/draft panels are generated.
 *
 * Usage (PowerShell, from the repo root):
 *   $env:RENDER_API_KEY = Read-Host "Render API key"
 *   node summit/v1/scripts/staging-env-sync.js --list                  # service names
 *   node summit/v1/scripts/staging-env-sync.js --from <prod-name>      # dry run: plan only
 *   node summit/v1/scripts/staging-env-sync.js --from <prod-name> --apply
 *
 * Render API key: dashboard → Account Settings → API Keys → Create API Key.
 */

const crypto = require('crypto');
const readline = require('readline');

const API = 'https://api.render.com/v1';
const STAGING_NAME = 'summit-staging';
const STAGING_SUPABASE_URL = 'https://omtuezwefqknkeucvdta.supabase.co';
// Public by design (it ships to every browser). The pages sign in with it, so it must be
// staging's own — see lib/supabase-public-config.js and risk register L20.
const STAGING_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9tdHVlendlZnFrbmtldWN2ZHRhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA3MDQ1MTAsImV4cCI6MjEwNjI4MDUxMH0.QSFFF9yXUzLEdHX-boZH5XEO5PaEVefTizvOqi74Bio';

// LEAVE OUT — never set on staging. Why each one: notes/staging_env.md section 3.
// AUDIT: this is a deny-list, so a NEW production variable is copied by default. That is
// deliberate (staging should match prod), but a new variable that talks to a real outside
// party (a webhook, an inbox, a repo) must be added here or staging will talk to it too.
const LEAVE_OUT = [
  /^GITHUB_/, /^SUPABASE_TODOS_/, /^REPLAY_WORKER_ENABLED$/,
  /^RESEND_API_KEY$/, /_ALERT_EMAIL$/, /^SIGNUP_ALERT_FROM$/, /^DISCORD_/,
  /^SUMMIT_TEST_AUTH$/, /^PAYWALL_DISABLED$/, /^TEST_MOCK_ANTHROPIC$/, /^FORCE_/,
  /^LEGAL_REACCEPT_DISABLED$/, /^PORT$/, /^RENDER/,
  /^STRIPE_/, // replaced below with test-mode values, never copied
];
const GENERATED_PASSWORDS = ['ADMIN_PASSWORD', 'OPS_PASSWORD', 'DRAFT_PASSWORD'];

function args() {
  const a = process.argv.slice(2);
  const from = a.includes('--from') ? a[a.indexOf('--from') + 1] : null;
  return { list: a.includes('--list'), apply: a.includes('--apply'), from };
}

async function render(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: {
      Authorization: `Bearer ${process.env.RENDER_API_KEY}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Render API ${opts.method || 'GET'} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function allServices() {
  const out = [];
  let cursor = '';
  for (;;) {
    const page = await render(`/services?limit=100${cursor ? `&cursor=${cursor}` : ''}`);
    if (!page.length) break;
    out.push(...page.map((p) => p.service));
    cursor = page[page.length - 1].cursor;
    if (page.length < 100) break;
  }
  return out;
}

async function envVars(serviceId) {
  const out = [];
  let cursor = '';
  for (;;) {
    const page = await render(`/services/${serviceId}/env-vars?limit=100${cursor ? `&cursor=${cursor}` : ''}`);
    if (!page.length) break;
    out.push(...page.map((p) => p.envVar));
    cursor = page[page.length - 1].cursor;
    if (page.length < 100) break;
  }
  return out;
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (ans) => { rl.close(); resolve(ans.trim()); }));
}

async function main() {
  if (!process.env.RENDER_API_KEY) {
    console.error('Set RENDER_API_KEY first:  $env:RENDER_API_KEY = Read-Host "Render API key"');
    process.exit(1);
  }
  const { list, apply, from } = args();
  const services = await allServices();

  if (list || !from) {
    console.log('Render services:');
    for (const s of services) console.log(`  ${s.name}   (${s.serviceDetails?.url || 'no url'})`);
    if (!from) console.log('\nThen run with --from <production service name>.');
    return;
  }

  const prod = services.find((s) => s.name === from);
  const staging = services.find((s) => s.name === STAGING_NAME);
  if (!prod) throw new Error(`No service named "${from}". Run with --list.`);
  if (!staging) throw new Error(`No service named "${STAGING_NAME}".`);
  // AUDIT: the one guard that matters. Everything below WRITES to the target; if the
  // target were production, this would replace production's settings with staging's.
  if (staging.id === prod.id || prod.name === STAGING_NAME) throw new Error('Source and target are the same service. Refusing.');

  const stagingUrl = staging.serviceDetails?.url;
  const prodVars = await envVars(prod.id);
  const plan = new Map();
  const copied = [], left = [];

  for (const { key, value } of prodVars) {
    if (LEAVE_OUT.some((re) => re.test(key))) { left.push(key); continue; }
    plan.set(key, value);
    copied.push(key);
  }

  // CHANGE — staging's own values.
  plan.set('SUPABASE_URL', STAGING_SUPABASE_URL);
  plan.set('SUPABASE_ANON_KEY', STAGING_ANON_KEY);
  plan.set('SENTRY_ENVIRONMENT', 'staging');
  const prodKeys = new Set(prodVars.map((v) => v.key));
  for (const k of ['PUBLIC_URL', 'ALLOWED_ORIGIN']) if (prodKeys.has(k) && stagingUrl) plan.set(k, stagingUrl);
  const generated = {};
  for (const k of GENERATED_PASSWORDS) {
    if (prodKeys.has(k)) { generated[k] = crypto.randomBytes(18).toString('base64url'); plan.set(k, generated[k]); }
  }

  const changed = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_KEY', 'SENTRY_ENVIRONMENT', 'PUBLIC_URL', 'ALLOWED_ORIGIN', ...GENERATED_PASSWORDS, 'STRIPE_*'];
  console.log(`\nFrom "${prod.name}" → to "${staging.name}" (${stagingUrl})\n`);
  console.log(`COPY (${copied.filter((k) => !changed.includes(k)).length}): ${copied.filter((k) => !changed.includes(k)).sort().join(', ')}`);
  console.log(`\nCHANGE: SUPABASE_URL, SUPABASE_SERVICE_KEY (you type it), SENTRY_ENVIRONMENT=staging, ` +
    `${['PUBLIC_URL', 'ALLOWED_ORIGIN'].filter((k) => prodKeys.has(k)).join(', ') || '(no PUBLIC_URL/ALLOWED_ORIGIN in prod)'}, ` +
    `generated: ${Object.keys(generated).join(', ') || 'none'}, Stripe test keys (you type them, or skip)`);
  console.log(`\nLEAVE OUT (${left.length}): ${left.sort().join(', ')}`);
  console.log('\nRead the COPY list. Anything there that talks to a real person or a real account (an inbox,');
  console.log('a webhook, a repo) should be on the LEAVE OUT list instead — stop and say so.');

  if (!apply) { console.log('\nDry run. Nothing written. Add --apply to write it.'); return; }

  console.log('\nStaging-only values. They show as you type, but the script never prints or logs them.');
  const serviceKey = await ask('Staging Supabase service_role / secret key: ');
  // AUDIT: proves the key belongs to STAGING. A production key pasted by mistake would
  // point staging at real student data; this request fails for any other project's key.
  const check = await fetch(`${STAGING_SUPABASE_URL}/rest/v1/profiles?select=user_id&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  if (!check.ok) throw new Error(`That key does not open the staging database (HTTP ${check.status}). Nothing written.`);
  plan.set('SUPABASE_SERVICE_KEY', serviceKey);

  const sk = await ask('Stripe TEST secret key (sk_test_...), or Enter to skip Stripe for now: ');
  if (sk) {
    // AUDIT: a live key here would let staging take real payments. Hard refusal.
    if (!sk.startsWith('sk_test_')) throw new Error('Not a test-mode key (must start sk_test_). Nothing written.');
    plan.set('STRIPE_SECRET_KEY', sk);
    if (prodKeys.has('STRIPE_PUBLISHABLE_KEY')) {
      const pk = await ask('Stripe TEST publishable key (pk_test_...): ');
      if (pk && !pk.startsWith('pk_test_')) throw new Error('Not a test-mode publishable key (must start pk_test_). Nothing written.');
      if (pk) plan.set('STRIPE_PUBLISHABLE_KEY', pk);
    }
    // One test-mode price per price production sells. Test mode has its own products,
    // so each needs a matching product created in test mode first.
    for (const k of [...prodKeys].filter((key) => key.startsWith('STRIPE_PRICE_')).sort()) {
      const price = await ask(`Stripe TEST price ID for ${k} (price_...), or Enter to skip: `);
      if (price) plan.set(k, price);
    }
    const whsec = await ask('Stripe TEST webhook signing secret (whsec_...), or Enter if not made yet: ');
    if (whsec) plan.set('STRIPE_WEBHOOK_SECRET', whsec);
  }

  // AUDIT: PUT REPLACES the whole list on staging — anything set there by hand and not in
  // this plan is removed. Fine today (staging's list is meant to be exactly this).
  await render(`/services/${staging.id}/env-vars`, {
    method: 'PUT',
    body: JSON.stringify([...plan].map(([key, value]) => ({ key, value }))),
  });
  await render(`/services/${staging.id}/deploys`, { method: 'POST', body: '{}' });

  console.log(`\nWritten: ${plan.size} variables on ${staging.name}. Redeploy started.`);
  if (Object.keys(generated).length) {
    console.log('\nStaging panel passwords (save these in your password manager; they are shown once):');
    for (const [k, v] of Object.entries(generated)) console.log(`  ${k} = ${v}`);
  }
}

main().catch((err) => { console.error('\n' + err.message); process.exit(1); });
