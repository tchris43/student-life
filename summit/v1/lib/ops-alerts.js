// =============================================================================
// ops-alerts.js — tell someone the moment a learner is stuck.
//
// WHY THIS EXISTS (2026-09-15, pilot week)
//   /ops.html already answers "is anything wrong right now". It answers it only
//   when a human is looking at it, and during a live class nobody is. This module
//   re-reads the SAME snapshot on an interval and emails when something new shows
//   up. The page stays the source of truth; this is a tap on the shoulder.
//
// WHAT IT DOES NOT DO
//   - It writes no queries of its own. It consumes `db.getOpsSnapshot()` whole,
//     so the alerter and the page can never disagree about what is wrong.
//   - It invents no thresholds. "Stranded" is the snapshot's own 10 minutes
//     (ruled 2026-09-09) and "hung" is the snapshot's own flag. The sweep acts at
//     15 (ruling #43). A third number here would mean three different answers to
//     "is this session in trouble".
//   - It never throws into its caller. A broken alerter must not take down
//     whatever is on the other end of the interval.
//
// WHICH SIGNALS WAKE SOMEONE UP — a DECISION, not a default
//   The snapshot carries five signals and they are not equal. Alerting on all
//   five at equal weight is how a channel teaches its only reader to ignore it.
//     ALERT     stranded scorings, hung/failed carves, generation failures.
//               Each one means a real person is stuck right now and will get
//               nothing unless someone intervenes.
//     PAGE ONLY degraded scores, and spend against cap. Neither is urgent within
//               the hour. A degraded score still reached the learner, and spend
//               already has a hard cap enforcing itself. Both stay visible on
//               /ops.html, where the person looking has context.
//   Built against that split deliberately. Widening it is a ruling, not a tweak.
//
// PRIVACY — the email boundary is NOT the page boundary
//   The snapshot is already learner-content-free, but this module sends to Resend,
//   an external service, so it is stricter than the page: ids, statuses, error
//   class names, counts and minutes only. In particular the carve `title` is
//   dropped — it is a user-supplied filename, which is the one field in the
//   snapshot that can carry a person's own words. Same tradeoff the signup
//   notifier documented; here the answer is just "do not send it".
//
// See migrations/102_ops_alert_watermark.sql for why the watermark is a key SET
// rather than a timestamp — a timestamp cannot express these signals at all.
// =============================================================================

'use strict';

// Signals that are worth an email. See the header block; this list IS the
// decision, and `degraded` / `spend` are absent on purpose rather than by
// oversight. Anything added here starts waking someone up.
const ALERTING_SIGNALS = ['stranded', 'carves', 'failures'];

// Don't send two emails inside this window. Keys that lose the race are simply
// left un-alerted, so the next run picks them up and they arrive batched. A bad
// five minutes during a live class is one email, not twenty.
const DEFAULT_MIN_INTERVAL_MS = 5 * 60 * 1000;

// How often the interval wakes up. Comfortably below the 10-minute stranded
// threshold, so a stranded session is reported within a minute or so of becoming
// one rather than a threshold-and-a-bit later.
const DEFAULT_CHECK_INTERVAL_MS = 60 * 1000;

// Hard cap on ITEMS in one email. A storm is characterised by its count, not by
// its two-hundredth line, and an unbounded body is how a fire-and-forget email
// path starts timing out.
//
// Capped on items rather than on rendered lines ON PURPOSE. Truncating the BODY
// silently swallows alerts: the watermark would mark every current problem as
// reported while the email named only the first twenty, so the rest would never
// be mentioned again by anything. Capping items lets the overflow stay UN-seen,
// so the next run picks it up and the throttle paces it into a second email.
const MAX_ALERT_ITEMS = 25;

const EMPTY_STATE = { seen: [], lastSentAt: null };

// Which key prefix each signal owns. Used only to carry a section's keys forward
// when that section could not be read — see `carryOver` below.
const SIGNAL_KEY_PREFIX = {
  stranded: 'stranded:',
  carves: 'carve:',
  failures: 'genfail:',
};

// -----------------------------------------------------------------------------
// Identity — what makes a problem "the same problem" as last time
// -----------------------------------------------------------------------------

function slug(value) {
  return String(value == null ? 'unknown' : value).replace(/\s+/g, '-');
}

// `projects.decompose_reason` is an unconstrained text column, and this is the one
// field in the alertable set that a future writer could fill with a provider error
// string rather than a slug. Every current writer uses an enumerated slug
// (`decomposition_invalid`, `source_read_error`, …), so this is a no-op today — it
// exists so that staying a no-op is not a matter of luck. Anything outside the slug
// shape is dropped rather than truncated: a half-sentence is not a better
// diagnostic than /ops.html, and it is a worse thing to hand an external service.
const REASON_SLUG = /^[a-z0-9_]{1,60}$/;
function safeReason(reason) {
  return typeof reason === 'string' && REASON_SLUG.test(reason) ? reason : null;
}

// A stranded session is identified by the session alone: it is the same trouble
// however long it has been stuck, so the minutes ticking up must NOT re-alert.
// If it resolves and the same session strands again later, the key has been
// pruned by then and it correctly reads as new.
function strandedKey(row) {
  return `stranded:${slug(row.sessionId)}`;
}

// Status and hung-ness are part of the identity, because a carve moving
// running -> failed, or running -> hung, is genuinely new news about the same id.
//
// `attempts` deliberately is NOT: a failed carve that retries and fails again is
// still the one broken carve already reported, and nagging about each retry is
// the noise this whole module is trying to avoid.
function carveKey(row) {
  return `carve:${slug(row.kind)}:${slug(row.id)}:${slug(row.status)}${row.hung ? ':hung' : ''}`;
}

// AUDIT: db.readGenerationFailures does not project the table's `id`, so identity
// is synthesized from (created_at, session, phase). created_at is immutable and
// sub-second, so a collision would need two failures on the same session in the
// same phase in the same millisecond — at which point reporting one of them is
// the right outcome anyway. If that projection ever gains `id`, prefer it here.
function failureKey(row) {
  return `genfail:${slug(row.at)}:${slug(row.sessionId)}:${slug(row.phase)}`;
}

// -----------------------------------------------------------------------------
// collectAlertable — snapshot in, alertable items out. Pure.
// -----------------------------------------------------------------------------

// Returns { items, unreadable } where each item is { key, signal, line }.
// `unreadable` names the sections whose read failed, which are reported in the
// log but never alerted on: a broken panel is the page's job to show, and
// alerting on it would fire on every Supabase blip.
function collectAlertable(snapshot) {
  const items = [];
  const unreadable = [];
  if (!snapshot || typeof snapshot !== 'object') return { items, unreadable };

  for (const signal of ALERTING_SIGNALS) {
    const section = snapshot[signal];
    if (!section || typeof section !== 'object') continue;
    if (section.error) {
      unreadable.push(signal);
      continue;
    }
    const rows = Array.isArray(section.rows) ? section.rows : [];

    if (signal === 'stranded') {
      const threshold = section.thresholdMinutes;
      for (const row of rows) {
        items.push({
          key: strandedKey(row),
          signal,
          line:
            `stranded scoring: session ${row.sessionId} — ${row.minutesStuck}m ` +
            `(threshold ${threshold}m)${row.noLeaseStamp ? ', NO lease stamp' : ''}`,
        });
      }
    } else if (signal === 'carves') {
      for (const row of rows) {
        // A `running`/`decomposing` carve that is NOT yet hung is simply in
        // flight. Those rows are on the page and must not alert.
        const alertable = row.status === 'failed' || row.hung === true;
        if (!alertable) continue;
        items.push({
          key: carveKey(row),
          signal,
          // No `title` — see the privacy note in the header.
          line:
            `carve ${row.hung ? 'hung' : 'failed'}: ${row.kind} ${row.id} ` +
            `(status ${row.status}, ${row.minutesOld}m old` +
            `${safeReason(row.reason) ? `, reason ${safeReason(row.reason)}` : ''})`,
        });
      }
    } else if (signal === 'failures') {
      for (const row of rows) {
        items.push({
          key: failureKey(row),
          signal,
          line:
            `generation failure: ${row.agent || 'unknown agent'} in ${row.phase || 'unknown phase'} ` +
            `— ${row.error || 'unnamed error'}${row.statusCode ? ` (HTTP ${row.statusCode})` : ''} ` +
            `on session ${row.sessionId}`,
        });
      }
    }
  }
  return { items, unreadable };
}

// -----------------------------------------------------------------------------
// The watermark
// -----------------------------------------------------------------------------

// `null`/missing means NEVER INITIALISED, which is a different thing from
// initialised-and-empty and is what the first-run seed below turns on.
function normalizeState(state) {
  if (!state || typeof state !== 'object') return null;
  const seen = Array.isArray(state.seen) ? state.seen.filter((k) => typeof k === 'string') : [];
  const lastSentAt = typeof state.lastSentAt === 'string' ? state.lastSentAt : null;
  return { seen, lastSentAt };
}

function dedupe(keys) {
  return Array.from(new Set(keys));
}

// -----------------------------------------------------------------------------
// decide — the whole policy, pure and therefore testable without a database
// -----------------------------------------------------------------------------

// Returns one of:
//   { action: 'unavailable' }  no snapshot at all (Supabase off) — do nothing.
//   { action: 'seed', nextState }
//        FIRST RUN EVER. Record what is currently wrong and send NOTHING. Without
//        this branch the very first check emails the entire accumulated backlog,
//        which on this database means every carve that has ever failed. That
//        email would be the last one anybody read.
//   { action: 'quiet', nextState|null }
//        Nothing new. nextState non-null when resolved keys need pruning.
//   { action: 'throttled' }
//        New trouble, but an email went out too recently. Deliberately writes
//        nothing, so the keys stay new and arrive in the next batch.
//   { action: 'send', items, subject, body, nextState }
function decide({ snapshot, state, now = Date.now(), minIntervalMs = DEFAULT_MIN_INTERVAL_MS }) {
  if (!snapshot || typeof snapshot !== 'object') return { action: 'unavailable' };

  const { items, unreadable } = collectAlertable(snapshot);
  const currentKeys = items.map((i) => i.key);
  const stored = normalizeState(state);

  if (!stored) {
    return {
      action: 'seed',
      unreadable,
      seededCount: currentKeys.length,
      nextState: { seen: dedupe(currentKeys), lastSentAt: null },
    };
  }

  const already = new Set(stored.seen);
  const fresh = items.filter((i) => !already.has(i.key));

  // A section that could not be READ contributes no rows, which is indistinguishable
  // from its trouble having RESOLVED — so pruning it would drop every key it owns
  // and re-alert that whole panel's backlog the moment the read recovers. One
  // Supabase blip would produce exactly the storm the seed branch exists to stop.
  // So an unreadable section's keys are carried forward untouched.
  const carriedOver = carryOver(stored.seen, unreadable);

  // Pruning is what bounds the set: a key whose problem is no longer in a section
  // we could actually read is dropped, so the set can never outgrow the snapshot's
  // own row caps — and a problem that comes BACK correctly reads as new.
  const prunedSeen = dedupe([...currentKeys.filter((k) => already.has(k)), ...carriedOver]);

  if (fresh.length === 0) {
    const changed = prunedSeen.length !== dedupe(stored.seen).length;
    return {
      action: 'quiet',
      unreadable,
      nextState: changed ? { seen: prunedSeen, lastSentAt: stored.lastSentAt } : null,
    };
  }

  const lastSent = stored.lastSentAt ? Date.parse(stored.lastSentAt) : NaN;
  if (Number.isFinite(lastSent) && now - lastSent < minIntervalMs) {
    return { action: 'throttled', unreadable, pendingCount: fresh.length };
  }

  // Overflow past the item cap stays OUT of `seen`, so it is still new next run.
  const included = fresh.slice(0, MAX_ALERT_ITEMS);
  const heldBack = new Set(fresh.slice(MAX_ALERT_ITEMS).map((i) => i.key));

  return {
    action: 'send',
    unreadable,
    items: included,
    heldBackCount: heldBack.size,
    subject: buildSubject(included),
    body: buildBody(included, unreadable, heldBack.size),
    // Everything NAMED in this email has now been reported, so the new set is the
    // current keys minus the overflow — which folds the prune and the advance into
    // one write without marking anything reported that nobody was told about.
    nextState: {
      seen: dedupe([...currentKeys.filter((k) => !heldBack.has(k)), ...carriedOver]),
      lastSentAt: new Date(now).toISOString(),
    },
  };
}

// The stored keys belonging to sections we could not read this time.
function carryOver(seen, unreadable) {
  if (!unreadable || unreadable.length === 0) return [];
  const prefixes = unreadable.map((sig) => SIGNAL_KEY_PREFIX[sig]).filter(Boolean);
  return seen.filter((k) => prefixes.some((prefix) => k.startsWith(prefix)));
}

function countBySignal(items) {
  const counts = {};
  for (const i of items) counts[i.signal] = (counts[i.signal] || 0) + 1;
  return counts;
}

const SIGNAL_LABEL = {
  stranded: 'stranded',
  carves: 'carve',
  failures: 'generation failure',
};

function buildSubject(items) {
  const counts = countBySignal(items);
  const parts = ALERTING_SIGNALS.filter((s) => counts[s]).map(
    (s) => `${counts[s]} ${SIGNAL_LABEL[s]}${counts[s] === 1 ? '' : 's'}`,
  );
  return `Summit ops: ${parts.join(', ')}`;
}

function buildBody(items, unreadable = [], heldBackCount = 0) {
  const lines = [];
  for (const signal of ALERTING_SIGNALS) {
    const forSignal = items.filter((i) => i.signal === signal);
    if (forSignal.length === 0) continue;
    lines.push(`${SIGNAL_LABEL[signal].toUpperCase()} (${forSignal.length} new)`);
    for (const i of forSignal) lines.push(`  ${i.line}`);
    lines.push('');
  }
  if (heldBackCount > 0) {
    // Held back, NOT dropped: these are still un-seen and arrive in the next email.
    lines.push(`… and ${heldBackCount} more new item(s), in the next alert.`);
  }
  if (unreadable.length > 0) {
    lines.push(`Could not read: ${unreadable.join(', ')} (panel is broken on /ops.html too).`);
  }
  lines.push('');
  lines.push('Only NEW trouble is listed. Full current state: /ops.html');
  return lines.join('\n');
}

// -----------------------------------------------------------------------------
// runOpsAlertCheck — the one impure function. Never throws.
// -----------------------------------------------------------------------------

// deps:
//   getOpsSnapshot()                  -> snapshot | null           (db.getOpsSnapshot)
//   readAlertWatermark()              -> state | null              (db)
//   writeAlertWatermark(state)        -> any                       (db)
//   sendAlertEmail({subject, text})   -> any; may throw            (server.js)
//   log                               -> console-like, optional
//
// Returns a plain result object describing what it did. Callers are free to
// ignore it; the tests are not.
async function runOpsAlertCheck(deps = {}, opts = {}) {
  const log = deps.log || console;
  const {
    getOpsSnapshot,
    readAlertWatermark,
    writeAlertWatermark,
    sendAlertEmail,
  } = deps;

  try {
    // readAlertWatermark is in this guard deliberately. Without it a missing
    // reader throws a TypeError that the inner catch below turns into
    // 'watermark-unreadable' — i.e. the alerter would report "skipping this
    // check" forever, indistinguishable from a transient Supabase failure, and
    // send nothing for the rest of the pilot.
    if (
      typeof getOpsSnapshot !== 'function' ||
      typeof sendAlertEmail !== 'function' ||
      typeof readAlertWatermark !== 'function'
    ) {
      return { action: 'misconfigured', sent: false };
    }

    const snapshot = await getOpsSnapshot();
    if (!snapshot) return { action: 'unavailable', sent: false };

    // A watermark we cannot read is the one case where doing nothing is right.
    // Treating a read failure as "nothing reported yet" would re-send the whole
    // backlog every time Supabase hiccups — the exact storm the seed branch
    // exists to prevent, arriving by a different door.
    let state;
    try {
      state = await readAlertWatermark();
    } catch (err) {
      log.error(`[ops-alerts] watermark read failed, skipping this check: ${err.message}`);
      return { action: 'watermark-unreadable', sent: false };
    }

    const decision = decide({
      snapshot,
      state,
      now: opts.now || Date.now(),
      minIntervalMs: opts.minIntervalMs == null ? DEFAULT_MIN_INTERVAL_MS : opts.minIntervalMs,
    });

    if (decision.unreadable && decision.unreadable.length > 0) {
      log.error(`[ops-alerts] snapshot sections unreadable: ${decision.unreadable.join(', ')}`);
    }

    if (decision.action === 'seed') {
      await persist(writeAlertWatermark, decision.nextState, log);
      log.log(
        `[ops-alerts] first run — seeded ${decision.seededCount} existing item(s), sent nothing`,
      );
      return { action: 'seed', sent: false, seededCount: decision.seededCount };
    }

    if (decision.action === 'quiet') {
      if (decision.nextState) await persist(writeAlertWatermark, decision.nextState, log);
      return { action: 'quiet', sent: false };
    }

    if (decision.action === 'throttled') {
      log.log(`[ops-alerts] ${decision.pendingCount} new item(s) held back by the send interval`);
      return { action: 'throttled', sent: false, pendingCount: decision.pendingCount };
    }

    if (decision.action === 'send') {
      // Order matters: send FIRST, advance the watermark only on success. A
      // failed send that still advanced would silently swallow the one alert
      // that mattered. Re-sending after a transient failure is the cheap error.
      await sendAlertEmail({ subject: decision.subject, text: decision.body });
      await persist(writeAlertWatermark, decision.nextState, log);
      log.log(`[ops-alerts] alerted on ${decision.items.length} new item(s)`);
      return { action: 'send', sent: true, itemCount: decision.items.length };
    }

    return { action: decision.action || 'unknown', sent: false };
  } catch (err) {
    // Fail silent by contract. The ops page is still the source of truth, and a
    // broken alerter must not take down its caller.
    log.error(`[ops-alerts] check failed: ${err && err.message}`);
    return { action: 'error', sent: false, error: err && err.message };
  }
}

// A watermark write failure is survivable on its own — the alert already went
// out. It means the next run may repeat that alert, which is why it logs.
async function persist(writeAlertWatermark, state, log) {
  if (typeof writeAlertWatermark !== 'function') return;
  try {
    await writeAlertWatermark(state);
  } catch (err) {
    log.error(`[ops-alerts] watermark write failed (may re-alert next run): ${err.message}`);
  }
}

// -----------------------------------------------------------------------------
// startOpsAlerts — the single call site server.js adds
// -----------------------------------------------------------------------------

// unref()'d so this timer can never hold the process open — the gate spawns the
// server and expects it to exit.
function startOpsAlerts(deps = {}, opts = {}) {
  const intervalMs = opts.intervalMs || DEFAULT_CHECK_INTERVAL_MS;
  const timer = setInterval(() => {
    // runOpsAlertCheck catches its own body, but `deps.log` is resolved OUTSIDE
    // that try and the outer catch itself calls log.error — so a broken injected
    // logger can still reject. An unhandled rejection terminates Node, which is
    // the one thing this module promises never to do to its caller.
    Promise.resolve(runOpsAlertCheck(deps, opts)).catch(() => {});
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}

module.exports = {
  runOpsAlertCheck,
  startOpsAlerts,
  decide,
  collectAlertable,
  buildSubject,
  buildBody,
  normalizeState,
  ALERTING_SIGNALS,
  DEFAULT_MIN_INTERVAL_MS,
  DEFAULT_CHECK_INTERVAL_MS,
  MAX_ALERT_ITEMS,
  safeReason,
  EMPTY_STATE,
};
