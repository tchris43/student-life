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

  // ── Graphs (2026-08-20) ──────────────────────────────────────────────────
  LC743: {
    belief: 'a settled node never needs revisiting, which a negative edge violates',
    input: '0->1 (1), 0->2 (2), 2->1 (-5), 1->3 (1); distance to 3',
    expect: { correct: -2, under_belief: 2 },
    run() {
      const E = [[0, 1, 1], [0, 2, 2], [2, 1, -5], [1, 3, 1]];
      const dij = (n, s) => {
        const d = Array(n).fill(Infinity); d[s] = 0;
        const done = Array(n).fill(false);
        for (let k = 0; k < n; k++) {
          let u = -1;
          for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || d[i] < d[u])) u = i;
          if (u < 0 || d[u] === Infinity) break;
          done[u] = true;
          for (const [a, b, w] of E) if (a === u && !done[b] && d[u] + w < d[b]) d[b] = d[u] + w;
        }
        return d;
      };
      const bf = (n, s) => {
        const d = Array(n).fill(Infinity); d[s] = 0;
        for (let k = 0; k < n - 1; k++) for (const [a, b, w] of E) if (d[a] + w < d[b]) d[b] = d[a] + w;
        return d;
      };
      return { correct: bf(4, 0)[3], under_belief: dij(4, 0)[3] };
    },
  },

  LC787: {
    belief: 'one relaxation round is enough; the worst edge order needs n-1',
    input: '5-node chain, edges supplied in reverse order; distance to node 4',
    expect: { correct: 4, under_belief: Infinity },
    run() {
      const E = [[3, 4, 1], [2, 3, 1], [1, 2, 1], [0, 1, 1]];
      const bf = (n, s, rounds) => {
        const d = Array(n).fill(Infinity); d[s] = 0;
        for (let k = 0; k < rounds; k++) for (const [a, b, w] of E) if (d[a] + w < d[b]) d[b] = d[a] + w;
        return d;
      };
      return { correct: bf(5, 0, 4)[4], under_belief: bf(5, 0, 1)[4] };
    },
  },

  LC1091: {
    belief: 'measured as the COST of the chosen path; BFS minimises hops, not weight',
    input: '0->3 direct (10) vs 0->1->2->3 (1+1+1)',
    expect: { correct: 3, under_belief: 10 },
    run() {
      const adj = [[[1, 1], [3, 10]], [[2, 1]], [[3, 1]], []];
      const bfsPathCost = (n, s, t) => {
        const prev = Array(n).fill(-2); prev[s] = -1;
        const q = [s];
        while (q.length) { const u = q.shift(); for (const [v] of adj[u]) if (prev[v] === -2) { prev[v] = u; q.push(v); } }
        let cost = 0; let cur = t;
        while (prev[cur] >= 0) { const p = prev[cur]; cost += adj[p].find(([v]) => v === cur)[1]; cur = p; }
        return cost;
      };
      const cheapest = (n, s, t) => {
        const d = Array(n).fill(Infinity); d[s] = 0;
        const done = Array(n).fill(false);
        for (let k = 0; k < n; k++) {
          let u = -1;
          for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || d[i] < d[u])) u = i;
          if (u < 0 || d[u] === Infinity) break;
          done[u] = true;
          for (const [v, w] of adj[u]) if (d[u] + w < d[v]) d[v] = d[u] + w;
        }
        return d[t];
      };
      return { correct: cheapest(4, 0, 3), under_belief: bfsPathCost(4, 0, 3) };
    },
  },

  LC802: {
    belief: 'any already-seen node means a cycle; only a node on the CURRENT PATH does '
      + '(1 = cycle reported, 0 = none)',
    input: 'diamond DAG 0->1, 0->2, 1->3, 2->3 — acyclic',
    expect: { correct: 0, under_belief: 1 },
    run() {
      const adj = [[1, 2], [3], [3], []];
      const hasCycle = (n, pathAware) => {
        const state = Array(n).fill(0);
        let found = false;
        const go = (u) => {
          state[u] = 1;
          for (const v of adj[u]) {
            if (state[v] === 0) go(v);
            else if (pathAware ? state[v] === 1 : true) found = true;
          }
          state[u] = 2;
        };
        for (let i = 0; i < n; i++) if (state[i] === 0) go(i);
        return found ? 1 : 0;
      };
      return { correct: hasCycle(4, true), under_belief: hasCycle(4, false) };
    },
  },

  LC684: {
    belief: 'the undirected test needs the parent skip; without it every edge looks like a cycle',
    input: 'path graph 0-1-2 — acyclic',
    expect: { correct: 0, under_belief: 1 },
    run() {
      const adj = [[1], [0, 2], [1]];
      const und = (n, skipParent) => {
        const seen = Array(n).fill(false);
        let found = false;
        const go = (u, p) => {
          seen[u] = true;
          for (const v of adj[u]) { if (skipParent && v === p) continue; if (!seen[v]) go(v, u); else found = true; }
        };
        for (let i = 0; i < n; i++) if (!seen[i]) go(i, -1);
        return found ? 1 : 0;
      };
      return { correct: und(3, true), under_belief: und(3, false) };
    },
  },

  LC210: {
    belief: 'emitting on DISCOVERY rather than on finish (measured as edges pointing backwards)',
    input: '0->1, 0->2, 1->3, 2->3',
    expect: { correct: 0, under_belief: 1 },
    run() {
      const adj = [[1, 2], [3], [3], []];
      const topo = (n, onFinish) => {
        const seen = Array(n).fill(false); const out = [];
        const go = (u) => {
          seen[u] = true;
          if (!onFinish) out.push(u);
          for (const v of adj[u]) if (!seen[v]) go(v);
          if (onFinish) out.push(u);
        };
        for (let i = 0; i < n; i++) if (!seen[i]) go(i);
        const ord = onFinish ? out.reverse() : out;
        const pos = {}; ord.forEach((v, i) => { pos[v] = i; });
        let bad = 0;
        for (let u = 0; u < n; u++) for (const v of adj[u]) if (pos[u] > pos[v]) bad++;
        return bad;
      };
      return { correct: topo(4, true), under_belief: topo(4, false) };
    },
  },

  LC547: {
    belief: 'unioning the NODES instead of their ROOTS (measured as component count)',
    input: 'edges (0,1) (2,3) (0,2) (4,5) — two components',
    expect: { correct: 2, under_belief: 3 },
    run() {
      const E = [[0, 1], [2, 3], [0, 2], [4, 5]];
      const uf = (n, useRoots) => {
        const p = Array.from({ length: n }, (_, i) => i);
        const find = (x) => { let c = x; while (p[c] !== c) c = p[c]; return c; };
        for (const [a, b] of E) { if (useRoots) p[find(a)] = find(b); else p[a] = b; }
        const s = new Set();
        for (let i = 0; i < n; i++) s.add(find(i));
        return s.size;
      };
      return { correct: uf(6, true), under_belief: uf(6, false) };
    },
  },

  LC1584: {
    belief: 'taking the cheapest edges without the cycle check (measured as total weight)',
    input: 'edges (1,0-1) (1,1-2) (1,0-2) (5,2-3) on 4 nodes',
    expect: { correct: 7, under_belief: 3 },
    run() {
      const E = [[1, 0, 1], [1, 1, 2], [1, 0, 2], [5, 2, 3]];
      const kr = (n, checkCycle) => {
        const p = Array.from({ length: n }, (_, i) => i);
        const find = (x) => { let c = x; while (p[c] !== c) c = p[c]; return c; };
        let total = 0; let used = 0;
        for (const [w, a, b] of [...E].sort((x, y) => x[0] - y[0])) {
          const ra = find(a); const rb = find(b);
          if (checkCycle && ra === rb) continue;
          p[ra] = rb; total += w; used++;
          if (used === n - 1) break;
        }
        return total;
      };
      return { correct: kr(4, true), under_belief: kr(4, false) };
    },
  },

  LC997: {
    belief: 'measured as SCAN OPERATIONS; a matrix costs n^2 to walk however few edges exist',
    input: '500-node path graph (499 edges)',
    expect: { correct: 499, under_belief: 250000 },
    run() {
      const n = 500;
      const edges = Array.from({ length: n - 1 }, (_, i) => [i, i + 1]);
      const ops = (list) => {
        let c = 0;
        if (list) {
          const adj = Array.from({ length: n }, () => []);
          for (const [a, b] of edges) adj[a].push(b);
          for (let u = 0; u < n; u++) for (let k = 0; k < adj[u].length; k++) c++;
        } else {
          const M = Array.from({ length: n }, () => Array(n).fill(0));
          for (const [a, b] of edges) M[a][b] = 1;
          for (let u = 0; u < n; u++) for (let v = 0; v < n; v++) c++;
        }
        return c;
      };
      return { correct: ops(true), under_belief: ops(false) };
    },
  },

  LC64: {
    belief: 'walking toward the target greedily instead of searching (-1 = stuck, never arrived)',
    input: '3x3 grid with obstacles at (0,2) and (1,1),(1,2)',
    expect: { correct: 4, under_belief: -1 },
    run() {
      const g = [[0, 0, 1], [0, 1, 1], [0, 0, 0]];
      const bfs = () => {
        const R = g.length; const C = g[0].length;
        const d = g.map((r) => r.map(() => -1)); d[0][0] = 0;
        const q = [[0, 0]];
        while (q.length) {
          const [r, c] = q.shift();
          for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nr = r + dr; const nc = c + dc;
            if (nr < 0 || nc < 0 || nr >= R || nc >= C || g[nr][nc] === 1 || d[nr][nc] >= 0) continue;
            d[nr][nc] = d[r][c] + 1; q.push([nr, nc]);
          }
        }
        return d[R - 1][C - 1];
      };
      const manhattan = () => {
        const R = g.length; const C = g[0].length;
        let r = 0; let c = 0; let steps = 0;
        while ((r < R - 1 || c < C - 1) && steps < 100) {
          if (c < C - 1 && g[r][c + 1] !== 1) c++;
          else if (r < R - 1 && g[r + 1][c] !== 1) r++;
          else return -1;
          steps++;
        }
        return steps;
      };
      return { correct: bfs(), under_belief: manhattan() };
    },
  },

  // ── DP, greedy, divide-and-conquer, structures (2026-08-20) ──────────────
  LC1046: {
    belief: 'measured as TOTAL COPIES for 1000 pushes; the belief is that an O(n) resize '
      + 'inside n pushes makes the whole thing O(n^2)',
    input: '1000 pushes into a doubling array',
    expect: { correct: 1023, under_belief: 1000000 },
    run() {
      const copies = (n) => {
        let cap = 1; let len = 0; let c = 0;
        for (let i = 0; i < n; i++) { if (len === cap) { c += len; cap *= 2; } len++; }
        return c;
      };
      return { correct: copies(1000), under_belief: 1000 * 1000 };
    },
  },

  LC309: {
    belief: 'one dimension (the day) when the state is (day, holding, cooling)',
    input: 'prices = [1,2,3,0,2]',
    expect: { correct: 3, under_belief: 4 },
    run() {
      const good = (p) => {
        let hold = -p[0]; let sold = 0; let rest = 0;
        for (let i = 1; i < p.length; i++) {
          const h = Math.max(hold, rest - p[i]); const s = hold + p[i]; const r = Math.max(rest, sold);
          hold = h; sold = s; rest = r;
        }
        return Math.max(sold, rest);
      };
      const oneDim = (p) => { let best = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[i - 1]) best += p[i] - p[i - 1]; return best; };
      return { correct: good([1, 2, 3, 0, 2]), under_belief: oneDim([1, 2, 3, 0, 2]) };
    },
  },

  LC300: {
    belief: 'the dp TABLE holds the answer; walking it forward taking the first 1,2,3... is '
      + 'not a subsequence (measured as ordering violations)',
    input: 'nums = [10,9,2,5,3,7,101,18]',
    expect: { correct: 0, under_belief: 1 },
    run() {
      const nums = [10, 9, 2, 5, 3, 7, 101, 18];
      const dp = nums.map(() => 1);
      for (let i = 0; i < nums.length; i++) for (let j = 0; j < i; j++) if (nums[j] < nums[i]) dp[i] = Math.max(dp[i], dp[j] + 1);
      const best = Math.max(...dp);
      const good = () => {
        const seq = []; let want = best;
        for (let i = nums.length - 1; i >= 0; i--) if (dp[i] === want && (seq.length === 0 || nums[i] < seq[0])) { seq.unshift(nums[i]); want--; }
        return seq;
      };
      const naive = () => {
        const seq = []; let want = 1;
        for (let i = 0; i < nums.length; i++) if (dp[i] === want) { seq.push(nums[i]); want++; }
        return seq;
      };
      const viol = (s) => { let v = 0; for (let i = 1; i < s.length; i++) if (s[i - 1] >= s[i]) v++; return v; };
      return { correct: viol(good()), under_belief: viol(naive()) };
    },
  },

  LC39: {
    belief: 'each item may be used once, when this problem allows reuse',
    input: 'candidates = [2,3,6,7], target = 7',
    expect: { correct: 2, under_belief: 1 },
    run() {
      const count = (nums, t, reuse) => {
        const d = Array(t + 1).fill(0); d[0] = 1;
        if (reuse) { for (const x of nums) for (let a = x; a <= t; a++) d[a] += d[a - x]; }
        else { for (const x of nums) for (let a = t; a >= x; a--) d[a] += d[a - x]; }
        return d[t];
      };
      return { correct: count([2, 3, 6, 7], 7, true), under_belief: count([2, 3, 6, 7], 7, false) };
    },
  },

  LC77: {
    belief: 'order of the chosen items makes a distinct answer',
    input: 'choose 2 from 4',
    expect: { correct: 6, under_belief: 12 },
    run() {
      const C = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return Math.round(r); };
      const P = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r *= (n - i); return r; };
      return { correct: C(4, 2), under_belief: P(4, 2) };
    },
  },

  LC1029: {
    belief: 'the given order is fine; shortest-job-first is what minimises total waiting '
      + '(measured as summed completion times)',
    input: 'durations [5,1,3]',
    expect: { correct: 14, under_belief: 20 },
    run() {
      const wait = (d) => { let t = 0; let tot = 0; for (const x of d) { t += x; tot += t; } return tot; };
      const jobs = [5, 1, 3];
      return { correct: wait([...jobs].sort((a, b) => a - b)), under_belief: wait(jobs) };
    },
  },

  LC435: {
    belief: 'sorting by START time; one early-starting hog eats the whole schedule',
    input: '[[0,10],[1,2],[3,4],[5,6]] — how many fit',
    expect: { correct: 3, under_belief: 1 },
    run() {
      const IV = [[0, 10], [1, 2], [3, 4], [5, 6]];
      const keep = (byEnd) => {
        const s = [...IV].sort((a, b) => (byEnd ? a[1] - b[1] : a[0] - b[0]));
        let end = -Infinity; let n = 0;
        for (const [a, b] of s) if (a >= end) { n++; end = b; }
        return n;
      };
      return { correct: keep(true), under_belief: keep(false) };
    },
  },

  LC416B: {
    belief: 'best value-per-weight first is optimal for 0/1 selection',
    input: 'items (60,10) (100,20) (120,30), capacity 50',
    expect: { correct: 220, under_belief: 160 },
    run() {
      const items = [[60, 10], [100, 20], [120, 30]]; const cap = 50;
      const dp = () => {
        const d = Array(cap + 1).fill(0);
        for (const [v, w] of items) for (let c = cap; c >= w; c--) d[c] = Math.max(d[c], d[c - w] + v);
        return d[cap];
      };
      const greedy = () => {
        let c = cap; let v = 0;
        for (const [val, w] of [...items].sort((a, b) => b[0] / b[1] - a[0] / a[1])) if (w <= c) { c -= w; v += val; }
        return v;
      };
      return { correct: dp(), under_belief: greedy() };
    },
  },

  LC23: {
    belief: 'measured as UNITS OF WORK; the belief is that two recursive calls means 2^n',
    input: 'T(n) = 2T(n/2) + n at n = 1024',
    expect: { correct: 10240, under_belief: 1048576 },
    run() {
      const work = (n) => { let w = 0; const go = (k) => { if (k < 2) return; w += k; go(k >> 1); go(k >> 1); }; go(n); return w; };
      return { correct: work(1024), under_belief: 1024 * 1024 };
    },
  },

  LC410: {
    belief: 'the answer is the average load; it is the smallest feasible maximum',
    input: 'nums = [7,2,5,10,8], m = 2',
    expect: { correct: 18, under_belief: 16 },
    run() {
      const nums = [7, 2, 5, 10, 8]; const m = 2;
      const feasible = (cap) => {
        let parts = 1; let cur = 0;
        for (const x of nums) { if (x > cap) return false; if (cur + x > cap) { parts++; cur = x; } else cur += x; }
        return parts <= m;
      };
      let lo = Math.max(...nums); let hi = nums.reduce((a, b) => a + b, 0);
      while (lo < hi) { const mid = (lo + hi) >> 1; if (feasible(mid)) hi = mid; else lo = mid + 1; }
      return { correct: lo, under_belief: Math.ceil(nums.reduce((a, b) => a + b, 0) / m) };
    },
  },

  LC148: {
    belief: 'a comparator may return a boolean (measured as out-of-order adjacent pairs)',
    input: '12 elements — the bug does not surface on short arrays',
    expect: { correct: 0, under_belief: 6 },
    run() {
      const A = [5, 3, 9, 1, 7, 2, 8, 6, 4, 10, 12, 11];
      const inv = (s) => { let v = 0; for (let i = 1; i < s.length; i++) if (s[i - 1] > s[i]) v++; return v; };
      return { correct: inv([...A].sort((a, b) => a - b)), under_belief: inv([...A].sort((a, b) => a > b)) };
    },
  },

  LC128: {
    belief: 'a plain object preserves insertion order for integer-like keys '
      + '(1 = order preserved, 0 = reordered)',
    input: "keys inserted '10', '2', '1'",
    expect: { correct: 1, under_belief: 0 },
    run() {
      const keys = ['10', '2', '1'];
      const viaMap = () => { const m = new Map(); for (const k of keys) m.set(k, 1); return [...m.keys()].join(','); };
      const viaObj = () => { const o = {}; for (const k of keys) o[k] = 1; return Object.keys(o).join(','); };
      const same = (s) => (s === keys.join(',') ? 1 : 0);
      return { correct: same(viaMap()), under_belief: same(viaObj()) };
    },
  },

  LC215: {
    belief: 'the heap array is sorted, so index 1 is the second smallest',
    input: 'push 5,3,8,1,9,2 into a min-heap',
    expect: { correct: 2, under_belief: 3 },
    run() {
      const h = [];
      const push = (x) => {
        h.push(x); let i = h.length - 1;
        while (i > 0) { const p = (i - 1) >> 1; if (h[p] <= h[i]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; }
      };
      for (const x of [5, 3, 8, 1, 9, 2]) push(x);
      const sorted = [...h].sort((x, y) => x - y);
      return { correct: sorted[1], under_belief: h[1] };
    },
  },

  LC98: {
    belief: 'checking each node against its own children is enough (1 = valid, 0 = invalid)',
    input: '[5,1,6,null,null,3,7] — 3 sits in 5\'s right subtree',
    expect: { correct: 0, under_belief: 1 },
    run() {
      const T = { v: 5, l: { v: 1 }, r: { v: 6, l: { v: 3 }, r: { v: 7 } } };
      const range = (n, lo, hi) => (!n ? 1 : (n.v > lo && n.v < hi && range(n.l, lo, n.v) && range(n.r, n.v, hi)) ? 1 : 0);
      const local = (n) => (!n ? 1 : ((!n.l || n.l.v < n.v) && (!n.r || n.r.v > n.v) && local(n.l) && local(n.r)) ? 1 : 0);
      return { correct: range(T, -Infinity, Infinity), under_belief: local(T) };
    },
  },

  LC209: {
    belief: 'shrinking the window with `if` instead of `while`, so it never fully contracts',
    input: 'nums = [2,3,1,2,4,3], target = 7',
    expect: { correct: 2, under_belief: 4 },
    run() {
      const minLen = (nums, t, loop) => {
        let l = 0; let s = 0; let best = Infinity;
        for (let r = 0; r < nums.length; r++) {
          s += nums[r];
          if (loop) { while (s >= t) { best = Math.min(best, r - l + 1); s -= nums[l++]; } }
          else if (s >= t) { best = Math.min(best, r - l + 1); s -= nums[l++]; }
        }
        return best === Infinity ? 0 : best;
      };
      return { correct: minLen([2, 3, 1, 2, 4, 3], 7, true), under_belief: minLen([2, 3, 1, 2, 4, 3], 7, false) };
    },
  },

  LC303B: {
    belief: 'sum(i..j) is P[j] - P[i]; the right end is exclusive so it is P[j+1] - P[i]',
    input: 'a = [1,2,3,4,5], sum of indices 1..3',
    expect: { correct: 9, under_belief: 5 },
    run() {
      const a = [1, 2, 3, 4, 5]; const P = [0];
      for (const x of a) P.push(P[P.length - 1] + x);
      return { correct: P[4] - P[1], under_belief: P[3] - P[1] };
    },
  },

  LC739: {
    belief: 'popping on >= instead of > merges equal neighbours (1 = correct answer produced)',
    input: 'temperatures = [73,74,74,76]',
    expect: { correct: 1, under_belief: 0 },
    run() {
      const nge = (T, strict) => {
        const res = Array(T.length).fill(0); const st = [];
        for (let i = 0; i < T.length; i++) {
          while (st.length && (strict ? T[st[st.length - 1]] < T[i] : T[st[st.length - 1]] <= T[i])) { const j = st.pop(); res[j] = i - j; }
          st.push(i);
        }
        return res.join(',');
      };
      const T = [73, 74, 74, 76];
      const EXPECTED = '1,2,1,0';
      return { correct: nge(T, true) === EXPECTED ? 1 : 0, under_belief: nge(T, false) === EXPECTED ? 1 : 0 };
    },
  },

  LC51: {
    belief: 'measured as NODES EXPLORED; the belief is that pruning is a constant-factor tidy-up',
    input: '6-queens',
    expect: { correct: 153, under_belief: 55987 },
    run() {
      const nq = (n, prune) => {
        let nodes = 0; const cols = [];
        const ok = (r, c) => cols.every((cc, rr) => cc !== c && Math.abs(cc - c) !== Math.abs(rr - r));
        const go = (r) => {
          nodes++;
          if (r === n) return;
          for (let c = 0; c < n; c++) { if (prune && !ok(r, c)) continue; cols.push(c); go(r + 1); cols.pop(); }
        };
        go(0);
        return nodes;
      };
      return { correct: nq(6, true), under_belief: nq(6, false) };
    },
  },

  LC191: {
    belief: 'a `>>` loop terminates on a negative number (-1 = never terminated, capped at 64)',
    input: 'x = -3',
    expect: { correct: 31, under_belief: -1 },
    run() {
      const kern = (x) => { let n = x >>> 0; let c = 0; while (n) { n &= n - 1; c++; } return c; };
      const naive = (x) => {
        let n = x; let c = 0; let it = 0;
        while (n !== 0) { if (it++ > 64) return -1; c += n & 1; n >>= 1; }
        return c;
      };
      return { correct: kern(-3), under_belief: naive(-3) };
    },
  },

  LC28: {
    belief: 'measured as CHARACTER COMPARISONS; the belief is that the naive scan is fine '
      + 'because mismatches usually happen early',
    input: "text = 'a'x1000 + 'b', pattern = 'a'x10 + 'b'",
    expect: { correct: 2000, under_belief: 10901 },
    run() {
      const text = 'a'.repeat(1000) + 'b'; const pat = 'a'.repeat(10) + 'b';
      const naive = () => {
        let c = 0;
        for (let i = 0; i + pat.length <= text.length; i++) for (let j = 0; j < pat.length; j++) { c++; if (text[i + j] !== pat[j]) break; }
        return c;
      };
      const kmp = () => {
        let c = 0; const f = Array(pat.length).fill(0);
        for (let i = 1, k = 0; i < pat.length; i++) { while (k && pat[k] !== pat[i]) { c++; k = f[k - 1]; } if (pat[k] === pat[i]) k++; f[i] = k; }
        for (let i = 0, k = 0; i < text.length; i++) {
          while (k && pat[k] !== text[i]) { c++; k = f[k - 1]; }
          c++;
          if (pat[k] === text[i]) k++;
          if (k === pat.length) k = f[k - 1];
        }
        return c;
      };
      return { correct: kmp(), under_belief: naive() };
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
