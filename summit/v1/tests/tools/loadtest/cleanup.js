#!/usr/bin/env node
// summit/v1/tests/tools/loadtest/cleanup.js
//
// IN ONE LINE: delete every row the load harness created, found by the
// 10ad7e57 id prefix, and prove afterwards that none is left.
//
// The cleanup query itself lives in lib.js as CLEANUP_SQL, written BEFORE the
// first synthetic row was ever generated -- that ordering is the point. A
// cleanup written afterwards is a cleanup shaped by what you remember creating.
//
// USAGE
//   node tests/tools/loadtest/cleanup.js            # delete, then verify
//   node tests/tools/loadtest/cleanup.js --dry-run  # count only

require('dotenv').config({ path: require('path').join(__dirname, '.env.loadtest') });

const { assertLocalOnly, CLEANUP_SQL, sql, sqlOne } = require('./lib.js');

const DRY = process.argv.includes('--dry-run');
const TARGET = process.env.LOADTEST_TARGET || 'http://127.0.0.1:3100';

assertLocalOnly({ supabaseUrl: process.env.SUPABASE_URL, targetUrl: TARGET });

const P = `'10ad7e57-%'`;
const SCOPED = `session_id in (select session_id from sessions where user_id::text like ${P})`;

const COUNTS = {
  'auth.users': `select count(*) from auth.users where id::text like ${P}`,
  profiles: `select count(*) from profiles where user_id::text like ${P}`,
  sessions: `select count(*) from sessions where user_id::text like ${P}`,
  messages: `select count(*) from messages where ${SCOPED}`,
  token_usage: `select count(*) from token_usage where ${SCOPED}`,
  scores: `select count(*) from scores where ${SCOPED}`,
  probe_materials: `select count(*) from probe_materials where material_id::text like ${P}`,
};

function tally() {
  const out = {};
  for (const [label, q] of Object.entries(COUNTS)) out[label] = Number(sqlOne(q));
  return out;
}

function main() {
  const before = tally();
  const total = Object.values(before).reduce((a, b) => a + b, 0);

  console.log(`Synthetic rows in ${process.env.SUPABASE_URL}:`);
  for (const [k, v] of Object.entries(before)) console.log(`  ${k.padEnd(16)} ${v}`);

  if (DRY) {
    console.log(`\nDry run -- nothing deleted. ${total} rows would go.`);
    return;
  }
  if (total === 0) {
    console.log('\nNothing to clean.');
    return;
  }

  // AUDIT: `scores` is not in CLEANUP_SQL's explicit list because it cascades
  // from sessions (scores_session_id_fkey ON DELETE CASCADE), as do several
  // others. The verification below is what makes that safe to rely on -- if a
  // cascade rule is ever changed, the leftover count is non-zero and this exits
  // non-zero rather than reporting a clean removal that did not happen.
  sql(CLEANUP_SQL);

  const after = tally();
  const left = Object.entries(after).filter(([, v]) => v > 0);

  console.log('\nAfter cleanup:');
  for (const [k, v] of Object.entries(after)) console.log(`  ${k.padEnd(16)} ${v}`);

  if (left.length) {
    console.error(`\nINCOMPLETE -- rows remain: ${JSON.stringify(Object.fromEntries(left))}`);
    process.exit(1);
  }
  console.log(`\nClean. ${total} synthetic rows removed, 0 remaining.`);
}

main();
