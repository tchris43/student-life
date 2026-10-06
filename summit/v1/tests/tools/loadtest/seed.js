#!/usr/bin/env node
// summit/v1/tests/tools/loadtest/seed.js
//
// IN ONE LINE: create the synthetic professor, the published material every
// virtual student probes against, and N student accounts -- all tagged with the
// 10ad7e57 prefix so one query removes them.
//
// STRICTLY LOCAL. assertLocalOnly() refuses to run against anything but a
// localhost stack. See lib.js for why that is a hard refusal rather than a
// convention.
//
// USAGE
//   node tests/tools/loadtest/seed.js --students=150
//
// Idempotent: re-running reuses the same deterministic ids rather than leaving
// a new generation of orphans behind.

require('dotenv').config({ path: require('path').join(__dirname, '.env.loadtest') });

const { assertLocalOnly, MATERIAL_ID, userIdFor, sql, sqlOne, arg } = require('./lib.js');

const STUDENTS = Number(arg('students', 150));
const TARGET = process.env.LOADTEST_TARGET || 'http://127.0.0.1:3100';

assertLocalOnly({ supabaseUrl: process.env.SUPABASE_URL, targetUrl: TARGET });

// The professor who owns the material. Student ids start at 1, so 0 is free.
const PROF_ID = userIdFor(0);

// ============================================================
// The probe payload
// ============================================================

// AUDIT: shaped after the canned decompose output in server.js (the
// TEST_MOCK_ANTHROPIC branch), because that is the app's own idea of a valid
// payload and it is already kept in step with the schema. A payload the Prober
// rejects would fail every session identically, which reads in the results as
// "the server broke under load" when it is really a bad fixture -- so this is
// deliberately copied rather than invented.
//
// Two principles, one trunk and one leaf with a dependency, is the smallest
// shape that still exercises the spine/progress code paths.
const PROBE_PAYLOAD = {
  schema_version: '2.2.0',
  mode: 'standalone',
  course_id: null,
  topic: 'JavaScript closures',
  motivation: 'Load-rehearsal fixture. Not a real learner.',
  background_landscape: {
    items: [{ name: 'carpentry', kind: 'interest', depth_notes: 'Has framed houses.' }],
    verified_item: 'carpentry',
    verification_status: 'verified',
  },
  observed_relationship_to_material:
    'Understands functions as values and basic scope; has not connected lexical scoping to closures.',
  what_didnt_surface: '',
  analogical_domain: { domain: 'carpentry', depth_notes: 'Has framed houses.' },
  posture: 'no history — start at Tier 4',
  principle_hierarchy: [
    { id: 'p1', label: 'Functions are values', depends_on: [], analogical_rating: 'workable', type: 'trunk' },
    { id: 'p2', label: 'Closures capture enclosing scope', depends_on: ['p1'], analogical_rating: 'strong', type: 'leaf' },
  ],
  source_material_refs: null,
};

// ============================================================
// Seed
// ============================================================

function esc(s) {
  return String(s).replace(/'/g, "''");
}

function main() {
  console.log(`Seeding load-rehearsal fixtures into ${process.env.SUPABASE_URL}`);

  // AUDIT: users go into auth.users directly rather than through the GoTrue
  // signup API. Signup is rate-limited and would itself become the bottleneck
  // being measured -- the harness is testing the probe path, not registration.
  // The on_auth_user_created trigger still fires, so each student gets a real
  // profiles row exactly as a genuine signup would.
  //
  // instance_id / aud / role are the columns GoTrue itself sets; omitting them
  // produces rows that exist but that the auth stack treats as malformed.
  const users = [];
  for (let i = 0; i <= STUDENTS; i++) {
    const id = userIdFor(i);
    const email = i === 0
      ? `loadtest-prof@example.invalid`
      : `loadtest-student-${i}@example.invalid`;
    users.push(`('00000000-0000-0000-0000-000000000000','${id}','authenticated','authenticated','${email}','',now(),now(),now())`);
  }

  sql(`
    insert into auth.users
      (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
    values ${users.join(',')}
    on conflict (id) do nothing;
  `);

  const userCount = sqlOne(`select count(*) from auth.users where id::text like '10ad7e57-%'`);
  const profileCount = sqlOne(`select count(*) from profiles where user_id::text like '10ad7e57-%'`);

  // The material every student probes. published + payload present is what
  // /api/probe/v2/start's gate requires; anything else 409s as 'probe_not_ready'.
  //
  // report_mode stays 'none' deliberately. A higher mode would make each session
  // lock a disclosure level and exercise the professor-report path -- real
  // behavior, but it widens what the harness touches into the consent surface,
  // which is on the mandatory-stop list. Load-testing does not need it.
  sql(`
    insert into probe_materials
      (material_id, owner_user_id, course_id, title, probe_payload, payload_status, published_at, report_mode)
    values
      ('${MATERIAL_ID}', '${PROF_ID}', 'loadtest-course', 'Load rehearsal fixture',
       '${esc(JSON.stringify(PROBE_PAYLOAD))}'::jsonb, 'published', now(), 'none')
    on conflict (material_id) do update
      set probe_payload = excluded.probe_payload,
          payload_status = 'published',
          published_at = now();
  `);

  const material = sqlOne(
    `select payload_status from probe_materials where material_id = '${MATERIAL_ID}'`
  );

  // Credits so the paywall gate cannot become the thing being measured. The
  // gate is real product behavior, but a 402 on every session would tell us
  // nothing about concurrency.
  sql(`update profiles set credit_balance = 100 where user_id::text like '10ad7e57-%';`);

  // AGREEMENTS ON FILE (ruling #94, 2026-10-05). /api/probe/v2/start now refuses a
  // fresh probe without a terms_acceptances row AND profiles.consent_seen_at, so
  // synthetic students get both -- exactly what a real signup writes -- or every
  // start would 403 and the rehearsal would measure the gate instead of the load.
  sql(`
    update profiles set consent_seen_at = coalesce(consent_seen_at, now()),
      consent_research = coalesce(consent_research, true), consent_memory = coalesce(consent_memory, true)
    where user_id::text like '10ad7e57-%';
    insert into terms_acceptances (user_id, terms_version, privacy_version, source)
    select user_id, '2026-09-18', '2026-08-28', 'loadtest'
    from profiles where user_id::text like '10ad7e57-%'
    on conflict (user_id, terms_version, privacy_version) do nothing;
  `);

  console.log('');
  console.log(`  auth users     ${userCount}  (1 professor + ${STUDENTS} students)`);
  console.log(`  profiles       ${profileCount}  (created by the on_auth_user_created trigger)`);
  console.log(`  material       ${MATERIAL_ID} -> ${material}`);
  console.log('');
  console.log('Seeded. Run the ramp with:');
  console.log('  node tests/tools/loadtest/loadtest.js --ramp=10,25,50,100,150');
  console.log('Remove everything with:');
  console.log('  node tests/tools/loadtest/cleanup.js');
}

main();
