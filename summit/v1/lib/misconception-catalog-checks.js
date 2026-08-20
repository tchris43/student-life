// ── Catalog discriminator checks — the substitute for domain expertise ──────
//
// IN ONE LINE: every authored problem claims "a learner holding belief X gets a
// specific WRONG answer here"; this file makes that claim RUNNABLE, so the claim
// is tested rather than trusted.
//
// WHY THIS EXISTS (Taylor, 2026-08-20). The load-bearing field in the catalog is
// `discriminates` — it is what the matcher reads to choose a problem, so a wrong
// one routes a learner to a problem that does not test their belief. That failure
// is SILENT: the card looks right, the learner spends twenty minutes, and nobody
// finds out. Neither Taylor nor Claude is a DP expert, so "review it carefully"
// is not a gate we can actually run.
//
// But the good `discriminates` entries already state a FALSIFIABLE claim —
// "coins=[1,2,5], amount=5 is 4 the right way and 9 the wrong way". That is
// checkable by writing both loops and running them, which needs no expertise at
// all. So: every catalog entry must carry a check here, and the check runs in the
// deploy gate. An entry whose claim cannot be made runnable is NOT authored — it
// is a hypothesis, and it gets ruled on by a human before it ships.
//
// SHAPE. Each check is keyed by problem id and returns two numbers:
//   correct      — what the right implementation produces
//   under_belief — what the implementation a learner holding the belief writes
// The verifier asserts BOTH match their declared expectations, and (unless
// must_differ is false) that they actually differ. Two numbers that agree mean the
// problem does not punish the belief, which is exactly the entry we must not ship.
//
// must_differ:false is for the entries whose discriminating fact IS an equality —
// LC46's whole point is that memoisation buys NOTHING, so equal call counts is the
// evidence, not a failure.
//
// AUDIT: these are miniature reimplementations, not the learner's real submission.
// They prove the DISCRIMINATOR is real (this belief does change the answer here);
// they do not prove the problem is well-chosen pedagogically. That judgment is
// still Scott's.

const CHECKS = {
  // ── P2 — base cases ──────────────────────────────────────────────────────
  LC70: {
    belief: 'the empty case counts 0 ways instead of 1',
    input: 'n = 2',
    expect: { correct: 2, under_belief: 1 },
    run() {
      const ways = (n, base0) => {
        const d = [base0, 1];
        for (let i = 2; i <= n; i++) d[i] = d[i - 1] + d[i - 2];
        return d[n];
      };
      return { correct: ways(2, 1), under_belief: ways(2, 0) };
    },
  },

  LC62: {
    belief: 'the base case is one cell, so the first row and column are never seeded',
    input: '3 x 3 grid, no obstacles',
    expect: { correct: 6, under_belief: 0 },
    run() {
      const paths = (m, n, seedEdges) => {
        const d = Array.from({ length: m }, () => Array(n).fill(0));
        d[0][0] = 1;
        for (let r = 0; r < m; r++) {
          for (let c = 0; c < n; c++) {
            if (r === 0 && c === 0) continue;
            // The belief: only the origin is a base case, so the edges stay 0.
            if (!seedEdges && (r === 0 || c === 0)) { d[r][c] = 0; continue; }
            d[r][c] = (r > 0 ? d[r - 1][c] : 0) + (c > 0 ? d[r][c - 1] : 0);
          }
        }
        return d[m - 1][n - 1];
      };
      return { correct: paths(3, 3, true), under_belief: paths(3, 3, false) };
    },
  },

  // ── P8 — overlapping subproblems is the DP trigger, not exponential growth ──
  // These two only work as a PAIR, and both measure recursive CALL COUNT rather
  // than an answer: the belief under test is about whether a cache helps, and
  // both implementations return the same (correct) value either way.
  LC91: {
    belief: 'measured as calls-with-memo vs calls-without; here the cache collapses the tree',
    input: 's = twenty 1s',
    expect: { correct: 40, under_belief: 28656 },
    run() {
      const decode = (s, memo) => {
        let calls = 0;
        const m = new Map();
        const go = (i) => {
          calls++;
          if (i === s.length) return 1;
          if (s[i] === '0') return 0;
          if (memo && m.has(i)) return m.get(i);
          let r = go(i + 1);
          if (i + 1 < s.length && Number(s.slice(i, i + 2)) <= 26) r += go(i + 2);
          if (memo) m.set(i, r);
          return r;
        };
        go(0);
        return calls;
      };
      const s = '1'.repeat(20);
      return { correct: decode(s, true), under_belief: decode(s, false) };
    },
  },

  LC46: {
    belief: 'exponential AND memo-proof — every branch is a different partial permutation, '
      + 'so the cache never hits and the call counts are IDENTICAL',
    input: 'n = 7',
    expect: { correct: 13700, under_belief: 13700 },
    // The equality IS the evidence. See the header.
    must_differ: false,
    run() {
      const perms = (n, memo) => {
        let calls = 0;
        const m = new Map();
        const go = (used, path) => {
          calls++;
          if (path.length === n) return 1;
          const k = used.join(',') + '|' + path.join(',');
          if (memo && m.has(k)) return m.get(k);
          let r = 0;
          for (let i = 0; i < n; i++) {
            if (!used[i]) { used[i] = 1; path.push(i); r += go(used, path); path.pop(); used[i] = 0; }
          }
          if (memo) m.set(k, r);
          return r;
        };
        go(Array(n).fill(0), []);
        return calls;
      };
      return { correct: perms(7, true), under_belief: perms(7, false) };
    },
  },

  // ── P9 — the memo key must carry the whole state ──────────────────────────
  LC494: {
    belief: 'keying the memo on the index alone when the state is (index, running sum)',
    input: 'nums = [1,1,1,1,1], target = 3',
    expect: { correct: 5, under_belief: 16 },
    run() {
      const target = (nums, t, keyBoth) => {
        const m = new Map();
        const go = (i, sum) => {
          if (i === nums.length) return sum === t ? 1 : 0;
          const k = keyBoth ? i + '|' + sum : String(i);
          if (m.has(k)) return m.get(k);
          const r = go(i + 1, sum + nums[i]) + go(i + 1, sum - nums[i]);
          m.set(k, r);
          return r;
        };
        return go(0, 0);
      };
      return {
        correct: target([1, 1, 1, 1, 1], 3, true),
        under_belief: target([1, 1, 1, 1, 1], 3, false),
      };
    },
  },

  LC1143: {
    belief: 'a single-index cache cannot represent a two-index state',
    // NOTE the input. The obvious textbook pair (abcde / ace) does NOT
    // discriminate — the one-index cache happens to return 3 there too. Found by
    // running it (2026-08-20); it is the reason this file exists.
    input: 'text1 = abcbdab, text2 = bdcaba',
    expect: { correct: 4, under_belief: 7 },
    run() {
      const lcs = (a, b, keyBoth) => {
        const m = new Map();
        const go = (i, j) => {
          if (i === a.length || j === b.length) return 0;
          const k = keyBoth ? i + '|' + j : String(i);
          if (m.has(k)) return m.get(k);
          const r = a[i] === b[j] ? 1 + go(i + 1, j + 1) : Math.max(go(i + 1, j), go(i, j + 1));
          m.set(k, r);
          return r;
        };
        return go(0, 0);
      };
      return { correct: lcs('abcbdab', 'bdcaba', true), under_belief: lcs('abcbdab', 'bdcaba', false) };
    },
  },

  // ── P10 — iteration order ────────────────────────────────────────────────
  LC518: {
    belief: 'loop order does not matter; reversing it counts orderings, not combinations',
    input: 'coins = [1,2,5], amount = 5',
    expect: { correct: 4, under_belief: 9 },
    run() {
      const cc2 = (coins, amt, coinsOuter) => {
        const d = Array(amt + 1).fill(0);
        d[0] = 1;
        if (coinsOuter) { for (const c of coins) for (let a = c; a <= amt; a++) d[a] += d[a - c]; }
        else { for (let a = 1; a <= amt; a++) for (const c of coins) if (c <= a) d[a] += d[a - c]; }
        return d[amt];
      };
      return { correct: cc2([1, 2, 5], 5, true), under_belief: cc2([1, 2, 5], 5, false) };
    },
  },

  LC377: {
    belief: 'the exact mirror of LC518 — here orderings ARE wanted, so the loop order that is '
      + 'a bug there is the requirement here',
    input: 'nums = [1,2,3], target = 4',
    expect: { correct: 7, under_belief: 4 },
    run() {
      const cs4 = (nums, t, targetOuter) => {
        const d = Array(t + 1).fill(0);
        d[0] = 1;
        if (targetOuter) { for (let a = 1; a <= t; a++) for (const n of nums) if (n <= a) d[a] += d[a - n]; }
        else { for (const n of nums) for (let a = n; a <= t; a++) d[a] += d[a - n]; }
        return d[t];
      };
      return { correct: cs4([1, 2, 3], 4, true), under_belief: cs4([1, 2, 3], 4, false) };
    },
  },

  LC416: {
    belief: 'running the capacity loop upward silently allows reusing an item, so it reports a '
      + 'partition that does not exist (1 = partition found, 0 = none)',
    input: 'nums = [2,2,3,5]  (no equal partition exists; the upward loop finds 2+2+2)',
    expect: { correct: 0, under_belief: 1 },
    run() {
      const part = (nums, down) => {
        const s = nums.reduce((a, b) => a + b, 0);
        if (s % 2) return 0;
        const t = s / 2;
        const d = Array(t + 1).fill(false);
        d[0] = true;
        for (const n of nums) {
          if (down) { for (let c = t; c >= n; c--) if (d[c - n]) d[c] = true; }
          else { for (let c = n; c <= t; c++) if (d[c - n]) d[c] = true; }
        }
        return d[t] ? 1 : 0;
      };
      return { correct: part([2, 2, 3, 5], true), under_belief: part([2, 2, 3, 5], false) };
    },
  },

  // ── Concept-authored entries (2026-08-20) ────────────────────────────────
  // Authored against the concept bank rather than a material. Two of these — LC509
  // and LC1 — measure OPERATION COUNTS rather than an answer: the belief under test
  // is about cost, so `correct` is what actually happens and `under_belief` is what
  // the learner predicts happens. The claim is still falsifiable and the two numbers
  // must still differ; only the units change.

  LC322: {
    belief: 'taking the largest coin first (greedy) is optimal',
    input: 'coins = [1,3,4], amount = 6',
    expect: { correct: 2, under_belief: 3 },
    run() {
      const dp = (coins, amt) => {
        const d = Array(amt + 1).fill(Infinity);
        d[0] = 0;
        for (let a = 1; a <= amt; a++) for (const x of coins) if (x <= a) d[a] = Math.min(d[a], d[a - x] + 1);
        return d[amt] === Infinity ? -1 : d[amt];
      };
      const greedy = (coins, amt) => {
        let n = 0;
        let rest = amt;
        for (const x of [...coins].sort((p, q) => q - p)) while (rest >= x) { rest -= x; n += 1; }
        return rest === 0 ? n : -1;
      };
      return { correct: dp([1, 3, 4], 6), under_belief: greedy([1, 3, 4], 6) };
    },
  },

  LC746: {
    belief: 'the recurrence sums both predecessors instead of taking their minimum',
    input: 'cost = [10,15,20]',
    expect: { correct: 15, under_belief: 60 },
    run() {
      const climb = (cost, useMin) => {
        const n = cost.length;
        const d = Array(n + 1).fill(0);
        for (let i = 2; i <= n; i++) {
          const a = d[i - 1] + cost[i - 1];
          const b = d[i - 2] + cost[i - 2];
          d[i] = useMin ? Math.min(a, b) : a + b;
        }
        return d[n];
      };
      return { correct: climb([10, 15, 20], true), under_belief: climb([10, 15, 20], false) };
    },
  },

  LC509: {
    belief: 'measured as CALLS MADE vs calls predicted; the belief reads n levels as n calls',
    input: 'n = 25, naive recursion',
    expect: { correct: 242785, under_belief: 25 },
    run() {
      const fibCalls = (n) => {
        let calls = 0;
        const go = (k) => { calls += 1; return k < 2 ? k : go(k - 1) + go(k - 2); };
        go(n);
        return calls;
      };
      return { correct: fibCalls(25), under_belief: 25 };
    },
  },

  LC1: {
    belief: 'measured as OPERATIONS; the belief is that constants rescue a quadratic scan at small n',
    input: 'n = 2000, no pair present',
    expect: { correct: 2000, under_belief: 1999000 },
    run() {
      const ops = (n, hash) => {
        let count = 0;
        const a = Array.from({ length: n }, (_, i) => i);
        const target = -1;
        if (hash) {
          const seen = new Map();
          for (let i = 0; i < n; i++) { count += 1; if (seen.has(target - a[i])) break; seen.set(a[i], i); }
        } else {
          for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) count += 1;
        }
        return count;
      };
      return { correct: ops(2000, true), under_belief: ops(2000, false) };
    },
  },

  LC912: {
    belief: 'advancing BOTH merge pointers on a tie, which silently drops elements '
      + '(measured as elements kept out of 7)',
    input: '[5,2,5,1,2,5,3] — duplicates are what expose it',
    expect: { correct: 7, under_belief: 4 },
    run() {
      const ms = (a, safe) => {
        if (a.length < 2) return a;
        const mid = a.length >> 1;
        const L = ms(a.slice(0, mid), safe);
        const R = ms(a.slice(mid), safe);
        const out = [];
        let i = 0;
        let j = 0;
        while (i < L.length && j < R.length) {
          if (L[i] < R[j]) out.push(L[i++]);
          else if (L[i] > R[j]) out.push(R[j++]);
          else if (safe) out.push(L[i++]);
          else { out.push(R[j++]); i += 1; } // the bug: one taken, two consumed
        }
        while (i < L.length) out.push(L[i++]);
        while (j < R.length) out.push(R[j++]);
        return out;
      };
      const input = [5, 2, 5, 1, 2, 5, 3];
      return { correct: ms(input, true).length, under_belief: ms(input, false).length };
    },
  },

  LC704: {
    belief: 'looping on `lo < hi` never examines the final single candidate',
    // NOTE the target. The bug is SILENT on 3, 9 and a missing value — only the
    // last-one-standing case exposes it, which is why the entry names that case.
    input: 'a = [-1,0,3,5,9,12], target = 12  (-1 = not found)',
    expect: { correct: 5, under_belief: -1 },
    run() {
      const bs = (a, t, inclusive) => {
        let lo = 0;
        let hi = a.length - 1;
        while (inclusive ? lo <= hi : lo < hi) {
          const m = (lo + (hi - lo) / 2) | 0;
          if (a[m] === t) return m;
          if (a[m] < t) lo = m + 1; else hi = m - 1;
        }
        return -1;
      };
      const a = [-1, 0, 3, 5, 9, 12];
      return { correct: bs(a, 12, true), under_belief: bs(a, 12, false) };
    },
  },

  LC198: {
    belief: 'one rolling variable instead of two, which loses the skip constraint',
    input: 'nums = [2,7,9,3,1]',
    expect: { correct: 12, under_belief: 22 },
    run() {
      const rob = (nums, twoVars) => {
        let prev = 0;
        let cur = 0;
        for (const x of nums) {
          const next = twoVars ? Math.max(cur, prev + x) : Math.max(cur, cur + x);
          prev = cur;
          cur = next;
        }
        return cur;
      };
      return { correct: rob([2, 7, 9, 3, 1], true), under_belief: rob([2, 7, 9, 3, 1], false) };
    },
  },

  LC303: {
    belief: 'measured as OPERATIONS; the belief is that precomputing is not worth the memory',
    input: '1000 elements, 1000 range queries',
    expect: { correct: 2000, under_belief: 1000000 },
    run() {
      const ops = (n, q, prefix) => {
        let count = 0;
        if (prefix) {
          for (let i = 0; i < n; i++) count += 1; // build once
          for (let k = 0; k < q; k++) count += 1; // O(1) per query
        } else {
          for (let k = 0; k < q; k++) for (let i = 0; i < n; i++) count += 1;
        }
        return count;
      };
      return { correct: ops(1000, 1000, true), under_belief: ops(1000, 1000, false) };
    },
  },
};

// Entries deliberately shipped WITHOUT a runnable check, each with the reason.
// This is the escape hatch, and it is meant to stay nearly empty — every name
// here is a claim nobody has tested. The verifier prints this list on every run
// so it cannot quietly grow.
// Currently EMPTY, and that is the target state. LC104 lived here briefly on
// 2026-08-20 and was dropped from the catalog rather than shipped unverified —
// see the removal note in lib/misconception-catalog.js under P2.
const UNVERIFIED = {};

module.exports = { CHECKS, UNVERIFIED };
