// @covers L11 (seeded from risk_register.md — claim not yet confirmed by a human)
// Tests for startSseHeartbeat — the SSE keepalive that runs during Agent 2
// synthesis (and other long non-streaming server work).
//
// Bug it guards (2026-07-17): synthesizeAndStore blocks 30-200s while writing
// NOTHING to the open SSE connection. Idle-watching proxies then cut the
// connection, the client never gets its terminal 'done', and the "Building your
// gameplan" loader spins forever even though the server finished (phase=loop).
// A returning-session build hung at 89s synthesis. The heartbeat writes a tiny
// {type:'ping'} every intervalMs so the connection never goes idle.
//
// These are the two load-bearing behaviors:
//   1. it actually emits pings on the interval, and stop() halts them;
//   2. it NEVER writes after the response ended or the client disconnected
//      (that would throw ERR_STREAM_WRITE_AFTER_END / write to a dead socket),
//      and it self-clears in those cases so the timer can't leak.
//
// Uses node:test mock timers so no wall-clock waiting. Origin: Taylor 2026-07-17.

'use strict';

const { test, mock } = require('node:test');
const assert = require('node:assert/strict');

const { startSseHeartbeat } = require('../../server.js');

// Minimal Express-response stand-in: records every write, lets a test flip
// writableEnded. Only the surface startSseHeartbeat touches.
function makeFakeRes() {
  const writes = [];
  return {
    writableEnded: false,
    write(chunk) { writes.push(chunk); return true; },
    _writes: writes,
    pings() { return writes.filter((w) => w.includes('"type":"ping"')).length; },
  };
}

test('startSseHeartbeat: emits a ping each interval, and stop() halts further pings', () => {
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    const res = makeFakeRes();
    const stop = startSseHeartbeat(res, () => false, 15000);

    assert.equal(res.pings(), 0, 'no ping before the first interval elapses');

    mock.timers.tick(15000);
    assert.equal(res.pings(), 1, 'one ping after the first interval');
    assert.equal(
      res._writes[0],
      `data: ${JSON.stringify({ type: 'ping' })}\n\n`,
      'ping is a well-formed SSE data frame',
    );

    mock.timers.tick(15000);
    assert.equal(res.pings(), 2, 'a second ping after the second interval');

    // Counter-example: if stop() failed to clearInterval, the next tick would
    // push a third ping. Asserting "still 2" is what pins the teardown.
    stop();
    mock.timers.tick(15000 * 5);
    assert.equal(res.pings(), 2, 'no pings after stop()');
  } finally {
    mock.timers.reset();
  }
});

test('startSseHeartbeat: never writes after res.writableEnded or client disconnect (and self-clears)', () => {
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    // (a) response already ended — a write here would throw in real Node.
    const endedRes = makeFakeRes();
    endedRes.writableEnded = true;
    startSseHeartbeat(endedRes, () => false, 15000);
    mock.timers.tick(15000 * 3);
    assert.equal(endedRes.pings(), 0, 'no ping is written once writableEnded is true');

    // (b) client disconnected mid-flight: pings while connected, then the
    // isDisconnected() gate flips true and writes stop.
    const res = makeFakeRes();
    let disconnected = false;
    startSseHeartbeat(res, () => disconnected, 15000);

    mock.timers.tick(15000);
    assert.equal(res.pings(), 1, 'pings while the client is still connected');

    disconnected = true;
    mock.timers.tick(15000 * 3);
    assert.equal(res.pings(), 1, 'no further pings once the client disconnected');
  } finally {
    mock.timers.reset();
  }
});
