// Contract test for pollProbeReady — the probe-build poll that lives INLINE in
// two creation pages (public/student.html + public/onboarding/dashboard.html).
//
// WHY THIS EXISTS (2026-07-31). The poll used to return a bare boolean, collapsing
// "the server said it failed" and "I got bored waiting" into the same `false`. The
// call sites then printed "Couldn't finish the probe — continuing without it" and
// walked the learner past their diagnostic — about a probe that was still building
// and went on to PUBLISH FINE (material 654cb0b9: created 22:08:59, published
// 22:12:29 = 3m30s, against a 3m00s poll ceiling). Silent + expensive: the learner
// loses the diagnostic they asked for, the probe sits published and never taken,
// and nothing errors. The blast-radius pass found exactly two consumers, both
// relying on the same invariant — so this pins the SURFACE once, per CLAUDE.md
// (one contract test on the surface, not one per consumer).
//
// THE INVARIANT: only the SERVER may declare failure. A client-side timeout means
// "don't know yet" and must be a distinct outcome that no consumer reports as
// a failure.
//
// Counter-examples (the edits that MUST turn this red — characterization discipline):
//   * `return 'timeout'` reverted to `return false`/`'failed'`  → test 3 fails.
//   * The 160-tick ceiling lowered back under the server's ~6 min retry window
//     (DECOMPOSER_MAX_ATTEMPTS × ~100-120s) → test 4 fails.
//   * Either page's call site printing the couldn't-finish copy on a non-'failed'
//     outcome → test 6 fails.
//   * One page fixed and the other left to rot (the real risk of a duplicated
//     inline function) → test 5 fails.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const PAGES = {
  'student.html': path.join(__dirname, '../../public/student.html'),
  'onboarding/dashboard.html': path.join(__dirname, '../../public/onboarding/dashboard.html'),
};

// Pull the inline function out of the page as source text. Anchored on the
// declaration and the function's own terminating brace at its indent level, so a
// change to surrounding markup can't silently widen or truncate the slice.
function extractPoll(file) {
  // Normalize CRLF → LF: these pages are edited on Windows and the two files do
  // not agree on line endings, which would otherwise break both the end-marker
  // match and the byte-identical comparison for a reason nobody cares about.
  const src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const start = src.indexOf('async function pollProbeReady(materialId) {');
  assert.notEqual(start, -1, `pollProbeReady not found in ${file} — was it renamed or moved?`);
  const endMarker = '\n    }\n';
  const end = src.indexOf(endMarker, start);
  assert.notEqual(end, -1, `could not find the end of pollProbeReady in ${file}`);
  return src.slice(start, end + endMarker.length);
}

// Compile the extracted source with its two free variables injected, so the real
// shipped text runs here without a browser. setTimeout is stubbed to fire
// immediately — otherwise the timeout case would take the full ~8 minutes.
function compilePoll(source, authedFetch) {
  const instantTimeout = (fn) => { fn(); return 0; };
  // eslint-disable-next-line no-new-func
  const factory = new Function('authedFetch', 'setTimeout', `${source}\nreturn pollProbeReady;`);
  return factory(authedFetch, instantTimeout);
}

// A fake status endpoint that replays a scripted sequence of statuses, then
// repeats its final entry forever (so "never resolves" is expressible).
function stubStatus(sequence) {
  let i = 0;
  const calls = { count: 0 };
  const fetchFn = async () => {
    calls.count += 1;
    const status = sequence[Math.min(i, sequence.length - 1)];
    i += 1;
    if (status === 'http_error') return { ok: false, json: async () => ({}) };
    if (status === 'throw') throw new Error('network blip');
    return { ok: true, json: async () => ({ status }) };
  };
  return { fetchFn, calls };
}

for (const [label, file] of Object.entries(PAGES)) {
  const source = extractPoll(file);

  test(`${label}: a server 'published' resolves to 'published'`, async () => {
    const { fetchFn } = stubStatus(['decomposing', 'decomposing', 'published']);
    const poll = compilePoll(source, fetchFn);
    assert.equal(await poll('m1'), 'published');
  });

  test(`${label}: a server 'failed' resolves to 'failed' — the ONLY authoritative failure`, async () => {
    const { fetchFn } = stubStatus(['decomposing', 'failed']);
    const poll = compilePoll(source, fetchFn);
    assert.equal(await poll('m1'), 'failed');
  });

  // THE load-bearing one. A probe that is still building when we stop waiting must
  // NOT come back as a failure — that is the exact 2026-07-31 defect.
  test(`${label}: still 'decomposing' at the ceiling → 'timeout', NEVER 'failed'`, async () => {
    const { fetchFn } = stubStatus(['decomposing']);
    const poll = compilePoll(source, fetchFn);
    const outcome = await poll('m1');
    assert.equal(outcome, 'timeout');
    assert.notEqual(outcome, 'failed', 'a client timeout must never be reported as a server failure');
    assert.notEqual(outcome, false, 'the boolean collapse is what caused the false "couldn\'t finish"');
  });

  // The ceiling has to sit ABOVE the server's own retry window, or the poll quits
  // mid-retry and a single slow first attempt trips the timeout path.
  test(`${label}: the poll waits longer than the server's ~6 min retry window`, async () => {
    const { fetchFn, calls } = stubStatus(['decomposing']);
    const poll = compilePoll(source, fetchFn);
    await poll('m1');
    const seconds = calls.count * 3; // the loop's own 3s interval
    assert.ok(seconds >= 420,
      `poll gives up after ~${seconds}s; the server may take ~360s (3 attempts) before it says 'failed'`);
  });

  test(`${label}: transient HTTP errors and network throws do not end the poll`, async () => {
    const { fetchFn } = stubStatus(['http_error', 'throw', 'decomposing', 'published']);
    const poll = compilePoll(source, fetchFn);
    assert.equal(await poll('m1'), 'published', 'a blip must not be mistaken for an outcome');
  });

  // Consumer-side half of the invariant: the couldn't-finish copy must be reachable
  // ONLY from the authoritative 'failed'. This is the assertion the blast-radius
  // pass wrote for us — each consumer assumed the old boolean meant "failed".
  test(`${label}: the "couldn't finish" copy is gated on === 'failed'`, () => {
    const page = fs.readFileSync(file, 'utf8');
    // Match the FULL sentence, not a prefix — the explanatory comment inside
    // pollProbeReady quotes the short form, and anchoring on that would measure
    // the guard around a comment instead of around the real call site.
    const idx = page.indexOf("Couldn't finish the probe — continuing without it.");
    assert.notEqual(idx, -1, 'the failure copy went missing — did the call site change?');
    const guard = page.slice(Math.max(0, idx - 600), idx);
    assert.ok(guard.includes("probeOutcome === 'failed'"),
      'the couldn\'t-finish message must be reachable only from a SERVER-declared failure');
    assert.ok(!/if \(!ready\)/.test(guard),
      'the old boolean guard is back — timeout would again be reported as failure');
  });
}

// The function is duplicated verbatim across both pages. That duplication is how
// one copy gets fixed and the other silently rots — pin them equal so a one-sided
// edit fails here instead of in production on whichever page nobody tested.
test('both inline copies of pollProbeReady are identical', () => {
  const [a, b] = Object.values(PAGES).map(extractPoll);
  assert.equal(a, b,
    'student.html and onboarding/dashboard.html have diverged — fix both or extract to a shared file');
});
