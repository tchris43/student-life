// An in-memory stand-in for the two tables the probe-link entry path reads —
// `sessions` and `probe_materials` — behind a supabase-js-shaped client, so a
// verify test can run the REAL db.js query (filters, ordering, owner check) instead
// of stubbing it. Shared by the probe-link verify files; not a test file itself.
//
// Supports: from(t).select().eq/in/is/order/limit then await | maybeSingle | single,
// and from(t).upsert(row). `client.failSelectOn = 'sessions'` makes the next select
// on that table return a Supabase-style error (once), for fail-closed tests.

'use strict';

let clock = 0;
function nextTick() { return ++clock; }

function makeProbeSessionsClient() {
  const tables = { sessions: [], probe_materials: [], terms_acceptances: [], profiles: [] };
  const client = {
    tables,
    failSelectOn: null,
    from(table) {
      const rows = tables[table] || (tables[table] = []);
      return {
        upsert(row) {
          if (!rows.some((r) => r.session_id === row.session_id)) rows.push({ project_id: null, ...row, created_at: nextTick() });
          return Promise.resolve({ data: null, error: null });
        },
        select() {
          const filters = [];
          let order = null;
          let limit = Infinity;
          const fail = () => {
            if (client.failSelectOn === table) { client.failSelectOn = null; return true; }
            return false;
          };
          const run = () => {
            let out = rows.filter((r) => filters.every((f) => f(r)));
            if (order) out = out.slice().sort((a, b) => (order.asc ? 1 : -1) * (a[order.col] - b[order.col]));
            return out.slice(0, limit);
          };
          const answer = (one) => (fail()
            ? { data: null, error: { message: 'simulated outage' } }
            : { data: one ? (run()[0] || null) : run(), error: null });
          const b = {
            eq(col, val) { filters.push((r) => r[col] === val); return b; },
            in(col, arr) { filters.push((r) => arr.includes(r[col])); return b; },
            is(col, val) { filters.push((r) => (r[col] === undefined ? null : r[col]) === val); return b; },
            order(col, opts) { order = { col, asc: !(opts && opts.ascending === false) }; return b; },
            limit(n) { limit = n; return b; },
            maybeSingle() { return Promise.resolve(answer(true)); },
            single() { return Promise.resolve(answer(true)); },
            then(resolve, reject) { return Promise.resolve(answer(false)).then(resolve, reject); },
          };
          return b;
        },
      };
    },
  };
  return client;
}

/** Seed a session row directly (created_at strictly increases with each call). */
function seedSession(client, row) {
  client.tables.sessions.push({ project_id: null, disclosed_mode: 'none', ...row, created_at: nextTick() });
}

module.exports = { makeProbeSessionsClient, seedSession };
