'use strict';

// =====================================================================
// decompose-diff.js — run TWO Master-Decomposer prompts over the SAME chunk
// of the SAME source, and show what the edit did to the carve.
// =====================================================================
// WHY THIS EXISTS
// Scott pushed the Master Decomposer prompt five times in three days (2026-08-13)
// with no way to see the effect of an edit short of creating a project, uploading
// source, and waiting out a full multi-chunk carve — at Opus 5 prices, on material
// he then has to read end-to-end to form an opinion about. So the loop was: edit,
// hope, ship, find out later from a learner's course.
//
// WHAT IT IS NOT: a pass/fail gate. Decomposition quality is TASTE — whether a unit
// boundary falls in the right place is a pedagogy judgment that no assertion
// captures, and a rig that scored it would be manufacturing false confidence in
// exactly the artifact every downstream agent builds on. The deliverable is a
// CONTROLLED SIDE-BY-SIDE: identical source, identical chunk, identical tool schema,
// one variable changed. Scott reads it and rules. The structural checks below are a
// quiet backstop for the things that ARE objective (a carve the #258 gate would
// reject, a dependency pointing at nothing), not a verdict on the pedagogy.
//
// WHAT MAKES THE COMPARISON HONEST
//   - ONE chunk, not a whole carve. A real carve is N sequential chunk calls plus a
//     reconcile, and each chunk is handed the previous chunks' skeletons — so chunk
//     3 of run B differs from chunk 3 of run A partly because chunks 1-2 differed.
//     That is a compounding difference the reader would have to untangle. Chunk 0
//     with no carry-forward is the only slice where the ONLY difference is the
//     prompt. It costs one call per variant instead of N+1.
//   - production's own turn. `runOneTurn` from lib/decompose-runner.js, whose
//     `basePrompt` is already a parameter — so a replayed call is the learner's call
//     with one argument substituted, and no re-implementation to drift.
//   - production's own validator. `validateDecomposePayload` — the #258 gate.
//
// ⚠ THE NOISE FLOOR — THE THING MOST LIKELY TO MISLEAD A READER.
// The Decomposer is a sampling model. Two runs of the SAME prompt on the SAME chunk
// produce DIFFERENT carves: different unit counts, different boundaries, different
// labels. So a diff between prompt A and prompt B conflates the edit's effect with
// ordinary run-to-run variance, and there is no way to tell them apart from a single
// pair. That is not a caveat to note and move past — it is the failure mode that
// would make this rig actively worse than nothing, because it hands a confident-
// looking structural diff to someone who will read it as causal.
// The mitigation is to run the BASELINE TWICE and show A-vs-A' alongside A-vs-B: if
// the two runs of the unchanged prompt differ as much as the edit did, the edit's
// diff means nothing, and the reader can see that without being told. Costs one
// extra call. `runDecomposeDiff` does not decide this — the caller passes however
// many variants it wants and any of them may carry the same prompt text.

const crypto = require('crypto');
const { runOneTurn } = require('./decompose-runner.js');
const { planChunks } = require('./source-truncate.js');

// ---------------------------------------------------------------------------
// COST — why the rig does NOT carve a production-sized chunk by default.
// ---------------------------------------------------------------------------
// A production chunk is 75k chars, which at measured density is ~55k output tokens
// ≈ $1.40 on Opus 5. Three of those (baseline + noise rerun + candidate) is ~$4.50 a
// comparison, and the whole point of this rig is that Scott runs it on EVERY edit —
// five in three days, per the 2026-08-13 note. At $4.50 he will ration it, and a
// verification tool people ration is a verification tool people skip.
//
// The lever is the SLICE. Cost is linear in source chars, and the thing being judged
// — where this prompt puts unit boundaries, how many leaves it hangs off a unit,
// whether it merges what the last version split — is fully visible in a 20k-char
// slice. Carving 75k instead buys more of the same evidence, not different evidence.
// So the default slice is 20k (~$0.40/run) and `--full` opts back into 75k for the
// cases that genuinely need scale (a long-range depends_on across a whole chapter).
//
// The slice is applied by RE-PLANNING the source at the smaller chunk size, not by
// truncating a window. That distinction is load-bearing: a re-plan makes the turn a
// genuine "chunk 1 of N" of a genuinely smaller plan, cut on paragraph boundaries,
// which is a shape production actually produces. Truncating a 75k window to 20k would
// hand the model a chunk that ends mid-argument while telling it that was the whole
// chunk — a carve degraded by the rig, blamed on the prompt.
const DEFAULT_SLICE_CHARS = 20000;

// Cache key for a variant's carve. Includes the prompt text, so a cached baseline is
// reused ONLY while the published prompt is untouched — the moment it changes the key
// changes and the baseline is re-carved. There is no staleness window to reason about.
// `nonce` distinguishes two INDEPENDENT SAMPLES of the same prompt. The noise-floor
// rerun uses nonce=2, which is what lets it be cached without becoming a lie: it gets
// its own slot holding a genuinely different second carve, rather than being handed
// the first one back and reporting zero variance. Measuring the variance once per
// (prompt, source, slice) and reusing the number is legitimate — that variance is a
// property of the model on that material, not of today's run — and it is the
// difference between every comparison costing two calls and costing one.
function carveCacheKey({ projectId, chunkIndex, sliceChars, prompt, nonce = 1 }) {
  const h = crypto.createHash('sha256').update(prompt, 'utf8').digest('hex').slice(0, 16);
  return `${projectId}:${chunkIndex}:${sliceChars || 'full'}:${h}:s${nonce}`;
}

// ---------------------------------------------------------------------------
// PURE SECTION — everything below this line to `runDecomposeDiff` is pure.
// No network, no database, no clock. This is the part that carries the judgment
// (how two carves are matched up) and therefore the part that gets unit tests.
// ---------------------------------------------------------------------------

// Labels are model-written prose, so matching them raw would miss "Overlapping
// Subproblems" vs "overlapping subproblems." — a difference of nothing.
function normalizeLabel(s) {
  if (typeof s !== 'string') return '';
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function leafKeysOf(unit) {
  if (!unit || !Array.isArray(unit.leaves)) return [];
  return unit.leaves.map((l) => l && l.leaf_key).filter((k) => typeof k === 'string');
}

function leafLabelsOf(unit) {
  if (!unit || !Array.isArray(unit.leaves)) return [];
  return unit.leaves.map((l) => normalizeLabel(l && l.label)).filter(Boolean);
}

// Longest chain through depends_on. The single most legible structural number for
// "did this edit make the carve deeper or flatter" — a prompt change that quietly
// flattens the dependency graph turns a build-order into a list, and the unit COUNT
// alone would not move.
// AUDIT: iterative with a visited set rather than naive recursion, because a cyclic
// depends_on (which the #258 validator rejects, but an INVALID payload reaches this
// code too) would otherwise blow the stack — and the invalid payloads are exactly
// the ones a reader most wants summarized.
function maxDepth(units) {
  const byId = new Map();
  for (const u of units) if (u && typeof u.unit_id === 'string') byId.set(u.unit_id, u);
  const memo = new Map();

  function depthOf(id, onPath) {
    if (memo.has(id)) return memo.get(id);
    if (onPath.has(id)) return 0;            // cycle — stop, don't recurse forever
    const u = byId.get(id);
    if (!u) return 0;                        // dangling dependency contributes nothing
    const deps = Array.isArray(u.depends_on) ? u.depends_on : [];
    onPath.add(id);
    let best = 0;
    for (const d of deps) {
      const dd = depthOf(d, onPath);
      if (dd > best) best = dd;
    }
    onPath.delete(id);
    const result = best + 1;
    memo.set(id, result);
    return result;
  }

  let deepest = 0;
  for (const id of byId.keys()) {
    const d = depthOf(id, new Set());
    if (d > deepest) deepest = d;
  }
  return deepest;
}

// The at-a-glance numbers. Deliberately few: a wall of metrics is how a reader stops
// reading. Each one here answers a question someone would actually ask about an edit.
function summarize(carve) {
  const units = (carve && Array.isArray(carve.units)) ? carve.units : [];
  const links = (carve && Array.isArray(carve.links)) ? carve.links : [];
  const prose = (carve && typeof carve.prose === 'string') ? carve.prose : '';
  let leaves = 0;
  let roots = 0;
  for (const u of units) {
    leaves += Array.isArray(u && u.leaves) ? u.leaves.length : 0;
    const deps = Array.isArray(u && u.depends_on) ? u.depends_on : [];
    if (deps.length === 0) roots += 1;
  }
  return {
    units: units.length,
    leaves,
    roots,                                    // entry points into the build order
    maxDepth: maxDepth(units),
    links: links.length,
    proseChars: prose.length,
    leavesPerUnit: units.length ? Number((leaves / units.length).toFixed(2)) : 0,
  };
}

// ---------------------------------------------------------------------------
// matchUnits — the heart of the diff, and the part that is a judgment call.
// ---------------------------------------------------------------------------
// Two independent carves of the same text do NOT share unit_ids in general — the
// model mints them — so id matching alone would report every unit as added AND
// removed, which is a diff that says nothing. Three passes, most-confident first:
//
//   1. unit_id      — exact. Cheap, and it does hit: prompts that specify an id
//                     convention produce stable ids across runs.
//   2. label        — normalized exact. The common case.
//   3. leaf overlap — units sharing leaf_keys (or normalized leaf labels) are the
//                     same material under a different name. This is the pass that
//                     produces the finding worth having: when three A-units all
//                     overlap ONE B-unit, the edit MERGED them; when one A-unit
//                     overlaps three B-units, it SPLIT it.
//
// AUDIT: pass 3 is a heuristic and CAN be wrong — two genuinely different units may
// share a leaf, and a merge whose leaves were also rewritten will read as
// removed+added instead. Every match therefore carries `matchedBy`, so the reader
// can discount a `leaf-overlap` grouping. It is never presented as certain, and
// nothing downstream branches on it.
function matchUnits(unitsA, unitsB) {
  const A = Array.isArray(unitsA) ? unitsA.filter(Boolean) : [];
  const B = Array.isArray(unitsB) ? unitsB.filter(Boolean) : [];
  const usedA = new Set();
  const usedB = new Set();
  const matched = [];

  // Pass 1 — unit_id.
  const bById = new Map();
  B.forEach((u, i) => { if (typeof u.unit_id === 'string') bById.set(u.unit_id, i); });
  A.forEach((u, i) => {
    if (typeof u.unit_id !== 'string') return;
    const j = bById.get(u.unit_id);
    if (j === undefined || usedB.has(j)) return;
    usedA.add(i); usedB.add(j);
    matched.push({ a: [i], b: [j], matchedBy: 'unit_id' });
  });

  // Pass 2 — normalized label.
  const bByLabel = new Map();
  B.forEach((u, i) => {
    if (usedB.has(i)) return;
    const k = normalizeLabel(u.label);
    if (!k) return;
    if (!bByLabel.has(k)) bByLabel.set(k, []);
    bByLabel.get(k).push(i);
  });
  A.forEach((u, i) => {
    if (usedA.has(i)) return;
    const k = normalizeLabel(u.label);
    if (!k) return;
    const bucket = bByLabel.get(k);
    if (!bucket || !bucket.length) return;
    const j = bucket.shift();
    if (usedB.has(j)) return;
    usedA.add(i); usedB.add(j);
    matched.push({ a: [i], b: [j], matchedBy: 'label' });
  });

  // Pass 3 — leaf overlap, grouped. This is where merges and splits surface, so it
  // builds GROUPS (many-to-many) rather than pairs.
  const leafSig = (u) => new Set([...leafKeysOf(u), ...leafLabelsOf(u)]);
  const remainingA = A.map((u, i) => i).filter((i) => !usedA.has(i));
  const remainingB = B.map((u, i) => i).filter((i) => !usedB.has(i));
  const sigA = new Map(remainingA.map((i) => [i, leafSig(A[i])]));
  const sigB = new Map(remainingB.map((i) => [i, leafSig(B[i])]));

  // Adjacency: which remaining B units share at least one leaf with which A units.
  const edges = [];
  for (const i of remainingA) {
    for (const j of remainingB) {
      let shared = 0;
      for (const k of sigA.get(i)) if (sigB.get(j).has(k)) shared += 1;
      if (shared > 0) edges.push({ i, j, shared });
    }
  }
  // Connected components over those edges — a component with 3 A-nodes and 1 B-node
  // IS the merge finding, stated structurally instead of guessed at.
  const compOfA = new Map();
  const compOfB = new Map();
  const comps = [];
  for (const e of edges) {
    const ca = compOfA.get(e.i);
    const cb = compOfB.get(e.j);
    if (ca === undefined && cb === undefined) {
      const c = { a: new Set([e.i]), b: new Set([e.j]) };
      comps.push(c);
      compOfA.set(e.i, comps.length - 1);
      compOfB.set(e.j, comps.length - 1);
    } else if (ca !== undefined && cb === undefined) {
      comps[ca].b.add(e.j); compOfB.set(e.j, ca);
    } else if (ca === undefined && cb !== undefined) {
      comps[cb].a.add(e.i); compOfA.set(e.i, cb);
    } else if (ca !== cb) {
      // Merge two components. O(n) per merge and n is unit-count small.
      for (const x of comps[cb].a) { comps[ca].a.add(x); compOfA.set(x, ca); }
      for (const x of comps[cb].b) { comps[ca].b.add(x); compOfB.set(x, ca); }
      comps[cb].a.clear(); comps[cb].b.clear();
    }
  }
  for (const c of comps) {
    if (!c.a.size && !c.b.size) continue;
    const a = [...c.a].sort((x, y) => x - y);
    const b = [...c.b].sort((x, y) => x - y);
    a.forEach((i) => usedA.add(i));
    b.forEach((j) => usedB.add(j));
    matched.push({ a, b, matchedBy: 'leaf-overlap' });
  }

  const onlyA = A.map((u, i) => i).filter((i) => !usedA.has(i));
  const onlyB = B.map((u, i) => i).filter((i) => !usedB.has(i));
  return { matched, onlyA, onlyB };
}

// diffCarves — the whole comparison, as data. Formatting lives separately so the
// phase-2 queue adapter can render it differently (or store it) without re-deriving.
function diffCarves(carveA, carveB, { nameA = 'A', nameB = 'B' } = {}) {
  const unitsA = (carveA && Array.isArray(carveA.units)) ? carveA.units.filter(Boolean) : [];
  const unitsB = (carveB && Array.isArray(carveB.units)) ? carveB.units.filter(Boolean) : [];
  const { matched, onlyA, onlyB } = matchUnits(unitsA, unitsB);

  const label = (u) => (u && typeof u.label === 'string' ? u.label : '(no label)');
  const idOf = (u) => (u && typeof u.unit_id === 'string' ? u.unit_id : '?');
  const describe = (u) => `${idOf(u)} ${label(u)}`;

  const merges = [];
  const splits = [];
  const renames = [];
  const stable = [];
  for (const m of matched) {
    const as = m.a.map((i) => unitsA[i]);
    const bs = m.b.map((j) => unitsB[j]);
    if (as.length > 1 && bs.length === 1) {
      merges.push({ from: as.map(describe), into: describe(bs[0]), matchedBy: m.matchedBy });
    } else if (as.length === 1 && bs.length > 1) {
      splits.push({ from: describe(as[0]), into: bs.map(describe), matchedBy: m.matchedBy });
    } else if (as.length === 1 && bs.length === 1) {
      if (normalizeLabel(as[0].label) !== normalizeLabel(bs[0].label)) {
        renames.push({ from: describe(as[0]), to: describe(bs[0]), matchedBy: m.matchedBy });
      } else {
        stable.push(describe(as[0]));
      }
    } else {
      // Many-to-many: a genuine reshuffle of the same material. Reported as its own
      // shape rather than forced into merge or split, which would misname it.
      merges.push({
        from: as.map(describe), into: `${bs.length} units: ${bs.map(describe).join(' | ')}`,
        matchedBy: m.matchedBy, reshuffle: true,
      });
    }
  }

  return {
    nameA,
    nameB,
    summaryA: summarize(carveA),
    summaryB: summarize(carveB),
    stable,
    renames,
    merges,
    splits,
    onlyA: onlyA.map((i) => describe(unitsA[i])),   // present in A, nothing in B covers it
    onlyB: onlyB.map((j) => describe(unitsB[j])),   // B invented this
  };
}

// ---------------------------------------------------------------------------
// IMPURE SECTION — the runs.
// ---------------------------------------------------------------------------

// runDecomposeDiff — carve ONE chunk of a project's source once per variant.
//
// `variants` is [{ name, prompt }]. Any two may carry the SAME prompt text: that is
// how the caller buys a noise floor (see the header), and this function deliberately
// has no opinion about it.
//
// AUDIT: runs are SEQUENTIAL, not parallel. Two concurrent Opus 5 carves at
// max_tokens 128000 is the shape that earns a 429, and a rate-limited second run
// would come back as `model_failed` and read like a prompt failure. Latency here is
// a human-waiting-at-a-terminal cost, not a learner-facing one.
//
// AUDIT: this NEVER writes. No status row, no stored carve, no db.setProjectDecomposeOutput.
// It reads a project's source and calls the model. A rig that could write would be one
// bad flag away from overwriting a live course's carve with an experiment.
// `sliceChars` shrinks the carve (see the cost note at the top); null = production size.
// `cache` is an optional { get(key), set(key, carve) } — used for variants marked
// `cacheable`. A variant may also carry `sample: 2` to mark it as a SECOND independent
// draw of the same prompt (the noise-floor rerun): that gets its own cache slot, so it
// is reused as a genuinely different carve rather than being handed the baseline back
// and reporting a variance of zero.
async function runDecomposeDiff({
  projectId, userId, deps, variants, chunkIndex = 0, logger = console,
  sliceChars = DEFAULT_SLICE_CHARS, cache = null,
}) {
  if (!projectId || !userId || !deps || !deps.db) {
    throw new Error('runDecomposeDiff needs projectId, userId and deps.db');
  }
  if (!Array.isArray(variants) || variants.length < 1) {
    throw new Error('runDecomposeDiff needs at least one variant { name, prompt }');
  }
  for (const v of variants) {
    if (!v || typeof v.prompt !== 'string' || !v.prompt.trim()) {
      throw new Error(`variant "${v && v.name}" has no prompt text`);
    }
  }

  const sourceText = await deps.db.getProjectSourceText(projectId);
  if (typeof sourceText !== 'string' || !sourceText.trim()) {
    throw new Error(
      `project ${projectId} has no source text to decompose — pick a project whose `
      + 'material actually uploaded (a source-less project is a legitimate shape, '
      + 'but there is nothing here to carve)',
    );
  }

  // Re-plan at the slice size rather than truncating a production-sized window — see
  // the cost note at the top of this file for why that distinction matters.
  // `max` and `min` must be threaded too: planChunks returns ONE chunk for any source
  // under CHUNK_MAX (85k), so passing `target` alone would leave a 60k source
  // unsliced and silently cost 3× the estimate.
  const chunkPlan = sliceChars
    ? planChunks(sourceText, {
      target: sliceChars,
      max: sliceChars,
      min: Math.max(1, Math.floor(sliceChars / 2)),
    })
    : planChunks(sourceText);
  const multi = Array.isArray(chunkPlan) && chunkPlan.length > 1;
  if (chunkIndex !== 0 && !multi) {
    throw new Error(`source is a single chunk — chunkIndex must be 0, got ${chunkIndex}`);
  }
  if (multi && (chunkIndex < 0 || chunkIndex >= chunkPlan.length)) {
    throw new Error(`chunkIndex ${chunkIndex} out of range — source plans to ${chunkPlan.length} chunks`);
  }
  const chunkWindow = multi
    ? { ...chunkPlan[chunkIndex], index: chunkIndex, total: chunkPlan.length }
    : null;

  // ⚠ carryForwardUnits is ALWAYS null here, even on chunk 3 of 5. Production would
  // hand this turn the skeletons of chunks 0-2; the rig cannot, because those
  // skeletons would themselves have been carved by one of the two prompts under
  // test, and whichever one it chose would contaminate the comparison. The cost is
  // real and must be stated to the reader: on a chunk after the first, BOTH runs see
  // less context than production gives them, so cross-chunk depends_on will be
  // missing from both. It is a fair comparison of an unfair turn.
  const carryForwardUnits = null;

  const runs = [];
  for (const variant of variants) {
    // Reuse a previously-carved baseline. This is the difference between Scott paying
    // for three carves per edit and paying for two — and across a five-edit day, for
    // one baseline instead of five. Only the baseline is ever cacheable, and only
    // while its prompt text is unchanged (the key hashes the prompt).
    const key = carveCacheKey({
      projectId, chunkIndex, sliceChars, prompt: variant.prompt, nonce: variant.sample || 1,
    });
    if (cache && variant.cacheable) {
      let hit = null;
      try {
        hit = await cache.get(key);
      } catch (e) {
        // A broken cache must degrade to "carve it again", never to a failed run.
        logger.log(`[decompose-diff] cache read failed (${e && e.message}) — carving fresh`);
      }
      if (hit) {
        runs.push({
          name: variant.name,
          ok: true,
          reason: null,
          carve: hit,
          validationErrors: null,
          elapsedMs: 0,
          promptChars: variant.prompt.length,
          fromCache: true,
        });
        logger.log(`[decompose-diff] ${variant.name}: reused a cached carve (no API call)`);
        continue;
      }
    }

    const startedAt = Date.now();
    let turn;
    try {
      turn = await runOneTurn({
        deps,
        userId,
        projectId,
        basePrompt: variant.prompt,
        chunkWindow,
        carryForwardUnits,
        reconcileMode: false,
        logger,
      });
    } catch (e) {
      // runOneTurn is written not to throw, but it is production code with its own
      // future; a rig that dies on variant 2 and discards variant 1's paid-for carve
      // is worse than one that reports the failure and prints what it has.
      turn = { ok: false, reason: `threw: ${e && e.message}` };
    }
    runs.push({
      name: variant.name,
      ok: !!turn.ok,
      reason: turn.ok ? null : turn.reason,
      // On the invalid-payload path runOneTurn now hands the carve back anyway
      // (2026-08-14) — that outcome is a finding, not an absence.
      carve: turn.payload || null,
      validationErrors: turn.validationErrors || null,
      elapsedMs: Date.now() - startedAt,
      promptChars: variant.prompt.length,
      fromCache: false,
    });
    // Only a VALID carve is cached. Caching a rejected one would pin a broken
    // baseline in place and every later comparison would be against it.
    if (cache && variant.cacheable && turn.ok && turn.payload) {
      try {
        await cache.set(key, turn.payload);
      } catch (e) {
        logger.log(`[decompose-diff] cache write failed (${e && e.message}) — harmless, just uncached`);
      }
    }
    logger.log(
      `[decompose-diff] ${variant.name}: ${turn.ok ? 'ok' : `FAILED (${turn.reason})`} `
      + `units=${(turn.payload && turn.payload.units && turn.payload.units.length) || 0} `
      + `in ${Date.now() - startedAt}ms`,
    );
  }

  // Every non-baseline variant is diffed against the FIRST one. With variants
  // [live, live-repeat, draft] that yields live-vs-live-repeat (the noise floor)
  // and live-vs-draft (the edit) side by side, which is the whole point.
  const baseline = runs[0];
  const diffs = runs.slice(1).map((r) => (
    (baseline.carve && r.carve)
      ? diffCarves(baseline.carve, r.carve, { nameA: baseline.name, nameB: r.name })
      : { nameA: baseline.name, nameB: r.name, unavailable: true }
  ));

  return {
    projectId,
    chunk: chunkWindow
      ? { index: chunkIndex, total: chunkPlan.length, chars: chunkWindow.end - chunkWindow.start }
      : { index: 0, total: 1, chars: sourceText.length },
    runs,
    diffs,
  };
}

// ---------------------------------------------------------------------------
// formatDiffReport — the human artifact. Plain text on purpose: it has to survive
// being pasted into a shared-todo, a Claude Desktop chat, or a terminal.
// ---------------------------------------------------------------------------
function formatDiffReport(result) {
  const L = [];
  const rule = '='.repeat(72);
  L.push(rule);
  L.push(`MASTER DECOMPOSER — prompt comparison on project ${result.projectId}`);
  L.push(`chunk ${result.chunk.index + 1}/${result.chunk.total} (${result.chunk.chars} chars)`);
  L.push(rule);
  L.push('');
  L.push('This is a SIDE-BY-SIDE, not a score. Same source, same chunk, same tool');
  L.push('schema; the prompt is the only thing that changed. Whether a unit boundary');
  L.push('belongs where it landed is a pedagogy call — that part is yours.');
  L.push('');

  L.push('RUNS');
  for (const r of result.runs) {
    const s = r.carve ? summarize(r.carve) : null;
    L.push(`  ${r.name}${r.ok ? '' : `  ⚠ ${r.reason}`}`);
    if (s) {
      L.push(`    units ${s.units} · leaves ${s.leaves} (${s.leavesPerUnit}/unit) · `
        + `roots ${s.roots} · depth ${s.maxDepth} · links ${s.links} · prose ${s.proseChars}c`);
    } else {
      L.push('    (no carve returned)');
    }
    if (r.validationErrors) {
      L.push(`    ⚠ the #258 payload gate REJECTED this carve — production would not have`);
      L.push(`      stored it. Errors: ${JSON.stringify(r.validationErrors).slice(0, 400)}`);
    }
    L.push(r.fromCache
      ? `    reused from cache — no API call, no cost`
      : `    ${Math.round(r.elapsedMs / 1000)}s · prompt ${r.promptChars} chars`);
  }
  L.push('');

  for (const d of result.diffs) {
    L.push(rule);
    L.push(`${d.nameA}  →  ${d.nameB}`);
    L.push(rule);
    if (d.unavailable) {
      L.push('  cannot diff — one of the two runs produced no carve (see RUNS above).');
      L.push('');
      continue;
    }
    const a = d.summaryA;
    const b = d.summaryB;
    const delta = (x, y) => `${x} → ${y}${y === x ? '' : ` (${y > x ? '+' : ''}${y - x})`}`;
    L.push(`  units  ${delta(a.units, b.units)}`);
    L.push(`  leaves ${delta(a.leaves, b.leaves)}`);
    L.push(`  depth  ${delta(a.maxDepth, b.maxDepth)}`);
    L.push(`  roots  ${delta(a.roots, b.roots)}`);
    L.push('');
    if (d.merges.length) {
      L.push(`  MERGED (${d.merges.length}) — ${d.nameB} put these under one unit:`);
      for (const m of d.merges) {
        L.push(`    ${m.from.join('  +  ')}`);
        L.push(`      → ${m.into}   [matched by ${m.matchedBy}]`);
      }
      L.push('');
    }
    if (d.splits.length) {
      L.push(`  SPLIT (${d.splits.length}) — ${d.nameB} broke these apart:`);
      for (const s of d.splits) {
        L.push(`    ${s.from}`);
        for (const into of s.into) L.push(`      → ${into}`);
        L.push(`      [matched by ${s.matchedBy}]`);
      }
      L.push('');
    }
    if (d.renames.length) {
      L.push(`  RELABELLED (${d.renames.length}) — same material, different name:`);
      for (const r of d.renames) L.push(`    ${r.from}  →  ${r.to}   [${r.matchedBy}]`);
      L.push('');
    }
    if (d.onlyA.length) {
      L.push(`  DROPPED (${d.onlyA.length}) — in ${d.nameA}, nothing in ${d.nameB} covers it:`);
      for (const u of d.onlyA) L.push(`    ${u}`);
      L.push('');
    }
    if (d.onlyB.length) {
      L.push(`  NEW (${d.onlyB.length}) — ${d.nameB} carved this and ${d.nameA} did not:`);
      for (const u of d.onlyB) L.push(`    ${u}`);
      L.push('');
    }
    L.push(`  unchanged: ${d.stable.length} units`);
    L.push('');
  }

  // The noise floor, stated where it cannot be skipped. If the caller ran the
  // baseline twice, the first diff IS the noise floor and the reader is told to
  // read the rest against it.
  if (result.diffs.length > 1) {
    L.push(rule);
    L.push('READ THE FIRST DIFF FIRST.');
    L.push(`If "${result.diffs[0].nameA} → ${result.diffs[0].nameB}" shows a lot of movement,`);
    L.push('that is the model\'s run-to-run variance, not anyone\'s edit. Any later diff');
    L.push('is only meaningful to the extent it exceeds it.');
    L.push(rule);
  } else {
    L.push(rule);
    L.push('⚠ NO NOISE FLOOR IN THIS RUN. The Decomposer samples: two runs of the SAME');
    L.push('prompt produce different carves. With only one comparison there is no way to');
    L.push('tell this diff apart from ordinary variance. Re-run with the baseline twice');
    L.push('(--noise) before concluding the edit caused any of it.');
    L.push(rule);
  }

  return L.join('\n');
}

module.exports = {
  runDecomposeDiff,
  carveCacheKey,
  DEFAULT_SLICE_CHARS,
  // pure, exported for tests and for the phase-2 queue adapter
  diffCarves,
  matchUnits,
  summarize,
  maxDepth,
  normalizeLabel,
  formatDiffReport,
};
