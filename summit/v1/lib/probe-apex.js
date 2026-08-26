// probe-apex.js — WHERE SHOULD THE SCAN OPEN? Pure functions, no DOM, no fetch,
// no DB.
//
// IN ONE LINE: read the decomposition's dependency graph and report each
// cluster's apex — the concept nothing else depends on — ranked by how much sits
// underneath it, plus a read on the map's shape.
//
// WHY THIS EXISTS (2026-08-24, plan notes/specs/gap_finder_funnel_plan.md).
// `gap_finder_intent_spec.md` v2 (2026-08-07) decided the scan should be a FUNNEL:
// open at the apex of each dependency cluster, because a learner who has the apex
// has implied what sits beneath it. That was never implemented — "apex" and
// "funnel" appear in no prompt, and the scan opens wherever the model lands.
//
// Measured over every scored session on 2026-08-24: a probe measures 8-10
// concepts whatever the material's size. That number is session length, not seed
// count (one seed covered all ten concepts of Monopolies; Interview Prep had more
// seeds than DFS and measured fewer). So the lever is not "ask more questions" —
// it is "spend the same 8-10 questions where they buy the most", which is what
// this module exists to compute.
//
// ── WHAT THIS DELIBERATELY DOES NOT DO ────────────────────────────────
// NO DOWNWARD INFERENCE. Nothing here marks an unprobed concept as understood.
// That is the funnel's other half and its threshold is not supported by the data:
// with the dependent scored >=70 the prerequisite was also >=70 only 78% of the
// time (68 real pairs), including one prerequisite at 15 under a solid dependent.
// At >=80 it was 100%, but on 13 pairs. Ruling 70 out is not the same as ratifying
// 80, so inference waits for the pilot's score pairs. `reach` below is reported so
// a short scan can be SPENT well; it is never a claim about what a learner knows.
//
// ── THE PRIVACY LINE (DIFFERENT rule from lib/probe-spine.js) ─────────
// DO NOT SYNC THESE TWO pickConcepts. They share a name and do opposite things,
// deliberately, since 2026-08-26. THIS one keeps the FULL label because its output
// goes to the PROBER'S PROMPT, which needs the ground truth to probe against.
// probe-spine's derives a short NAME because its output goes to the LEARNER'S
// SCREEN, where the full label is the answer to the question about to be asked
// (the 2026-08-26 walk leak). Making this one derive a name blinds the Prober's
// scan-order block; making that one return the raw label re-opens the leak. No
// test spans both files — this comment is the guard.
// probe_payload IS THE ANSWER KEY — seed answers, rubrics, bridge_value. This
// module's output reaches a PROMPT and may reach a browser, so `pickConcept` is an
// ALLOWLIST: two named fields, everything else dropped. A denylist leaks by
// default the day the Decomposer schema grows a field, and nothing fails loudly
// when it does. AUDIT: spread the source object into the return and you have
// inverted that; the bridge_value test is what should stop you.

'use strict';

// Shape thresholds. ADVISORY — this labels a map for a human deciding whether one
// short scan can open it. Nothing branches on it, so a borderline call costs
// nothing.
//
// REVISED 2026-08-24 after running this over the seven live materials. The first
// cut keyed on CONNECTED COMPONENTS, on the theory that a hard map is several
// unrelated families. Real maps killed that: every one of the seven is a SINGLE
// cluster (Economics has two), including Interview Prep — the map we already knew
// was the hard one. It is not disconnected; it is one root fanning into fifteen
// tops.
//
// What actually separates the maps is APEX COUNT and REACH:
//   DFS 13 concepts,  5 apexes, best apex reaches 8   <- one question implicates 8
//   AI building 24,   7 apexes, best reaches 13
//   Interview Prep 31, 15 apexes, best reaches only 5 <- no question implicates much
// A scan is 8-10 questions long, so 5 apexes fit in one and 15 do not.
const LADDER_REACH_SHARE = 0.5;   // one apex speaks for half the map or more
const FAN_APEX_SHARE = 1 / 3;     // tops outnumber a third of the concepts

// THE ALLOWLIST. Two fields, named explicitly. Anything that is not a usable
// concept returns null and is dropped rather than becoming a blank entry.
function pickConcept(p) {
  if (!p || typeof p !== 'object') return null;
  if (typeof p.id !== 'string' || !p.id.trim()) return null;
  if (typeof p.label !== 'string' || !p.label.trim()) return null;
  return { id: p.id, label: p.label };
}

// buildGraph — {prereqs, dependents} over KNOWN ids only.
//
// `depends_on` names PREREQUISITES, so the arrow runs prereq -> dependent and an
// apex is a node with no dependents. Three things a model-authored graph does
// that a hand-authored one would not, all dropped here rather than downstream:
// a dangling id (the Decomposer references a concept it did not emit), a
// self-dependency, and a duplicated edge (which would double a reach count).
function buildGraph(concepts, raw) {
  const known = new Set(concepts.map((c) => c.id));
  const prereqs = new Map(concepts.map((c) => [c.id, new Set()]));
  const dependents = new Map(concepts.map((c) => [c.id, new Set()]));
  for (const n of (Array.isArray(raw) ? raw : [])) {
    if (!n || typeof n !== 'object' || !known.has(n.id)) continue;
    for (const dep of (Array.isArray(n.depends_on) ? n.depends_on : [])) {
      if (!known.has(dep) || dep === n.id) continue;   // dangling, or its own prereq
      prereqs.get(n.id).add(dep);
      dependents.get(dep).add(n.id);
    }
  }
  return { prereqs, dependents };
}

// Connected components, treating edges as undirected: a cluster is a family of
// related concepts regardless of which way the arrows run inside it.
function clustersOf(concepts, graph) {
  const seen = new Set();
  const out = [];
  for (const c of concepts) {
    if (seen.has(c.id)) continue;
    const members = [];
    const queue = [c.id];
    seen.add(c.id);
    while (queue.length) {
      const id = queue.shift();
      members.push(id);
      for (const set of [graph.prereqs.get(id), graph.dependents.get(id)]) {
        for (const nb of (set || [])) {
          if (seen.has(nb)) continue;
          seen.add(nb);
          queue.push(nb);
        }
      }
    }
    out.push(members);
  }
  return out;
}

// reachOf — how many concepts sit beneath this one, transitively.
//
// This is the funnel's leverage figure: probing a reach-9 apex puts a question
// where nine other concepts are implicated, and probing a reach-0 leaf does not.
// Cycle-safe by construction (visited set), so a bad graph costs a wrong number
// rather than a hang.
function reachOf(id, graph) {
  const seen = new Set([id]);
  const queue = [id];
  let n = 0;
  while (queue.length) {
    for (const dep of (graph.prereqs.get(queue.shift()) || [])) {
      if (seen.has(dep)) continue;
      seen.add(dep);
      n += 1;
      queue.push(dep);
    }
  }
  return n;
}

// depthOf — the longest prerequisite chain under a node, in edges.
function depthOf(id, graph, stack = new Set()) {
  if (stack.has(id)) return 0;            // cycle — stop rather than recur forever
  stack.add(id);
  let best = 0;
  for (const dep of (graph.prereqs.get(id) || [])) {
    best = Math.max(best, 1 + depthOf(dep, graph, stack));
  }
  stack.delete(id);
  return best;
}

// Does any prerequisite chain loop back on itself? Self-dependencies are already
// dropped in buildGraph and do NOT count: a concept listed as its own
// prerequisite is a model typo, not a broken map.
function detectCycle(concepts, graph) {
  const WHITE = 0, GREY = 1, BLACK = 2;
  const colour = new Map(concepts.map((c) => [c.id, WHITE]));
  let found = false;
  const walk = (id) => {
    colour.set(id, GREY);
    for (const dep of (graph.prereqs.get(id) || [])) {
      const c = colour.get(dep);
      if (c === GREY) { found = true; return; }
      if (c === WHITE) { walk(dep); if (found) return; }
    }
    colour.set(id, BLACK);
  };
  for (const c of concepts) {
    if (colour.get(c.id) === WHITE) walk(c.id);
    if (found) return true;
  }
  return false;
}

// THE SHAPE READ. Why it is worth computing: Interview Prep (31 concepts, 5 seeds)
// measured 8, while DFS (13 concepts, 2 seeds) measured 10. The difference is not
// seed count. A LADDER has few tops and deep reach, so a handful of questions
// implicates most of the map. A FAN has many shallow tops, so there is no question
// that speaks for much of anything and a short scan can only sample it. A
// professor uploading review material should be told which one they handed us.
//
// Ordered LADDER-first deliberately: reach is the property that matters, and a map
// with one deep spine is a ladder even if it also sprouts a few shallow tops.
function shapeOf(conceptCount, apexCount, maxReach) {
  if (conceptCount === 0) return 'unknown';
  if (maxReach >= conceptCount * LADDER_REACH_SHARE) return 'ladder';
  if (apexCount > conceptCount * FAN_APEX_SHARE) return 'fan';
  return 'mixed';
}

// analyzeMap — the whole read. Never throws: a malformed payload is an empty
// analysis, because this feeds a scan that must still run.
//
// Returns:
//   conceptCount  number
//   clusters      [{ size, apexes: string[], maxDepth }]  in discovery order
//   apexes        [{ id, label, reach, cluster }]  RANKED, highest reach first
//   maxDepth      number   longest prerequisite chain in the whole map
//   maxReach      number   the most concepts any single apex speaks for
//   meanReach     number   average reach across apexes, 1dp
//   shape         'ladder' | 'fan' | 'mixed' | 'unknown'   (advisory)
//   hasCycle      boolean  a cycle means the apex list came from the fallback
function analyzeMap(payload) {
  const raw = (payload && Array.isArray(payload.principle_hierarchy))
    ? payload.principle_hierarchy : [];
  const concepts = raw.map(pickConcept).filter(Boolean);

  if (concepts.length === 0) {
    return { conceptCount: 0, clusters: [], apexes: [], maxDepth: 0, maxReach: 0, meanReach: 0, shape: 'unknown', hasCycle: false };
  }

  const graph = buildGraph(concepts, raw);
  const labelOf = new Map(concepts.map((c) => [c.id, c.label]));
  const hasCycle = detectCycle(concepts, graph);
  const members = clustersOf(concepts, graph);

  const clusters = [];
  const apexes = [];
  members.forEach((ids, i) => {
    // The apex of a cluster: nothing in the map depends on it.
    let tops = ids.filter((id) => (graph.dependents.get(id) || new Set()).size === 0);
    // FALLBACK. Every node in a cycle has a dependent, so a fully cyclic cluster
    // has no top and the obvious implementation hands the scan nowhere to start —
    // silently, on a map that looks fine. Open at the highest-reach node instead;
    // a wrong opening is recoverable, no opening is not.
    if (tops.length === 0) {
      const best = ids.slice().sort((a, b) => reachOf(b, graph) - reachOf(a, graph) || (a < b ? -1 : 1))[0];
      tops = [best];
    }
    clusters.push({
      size: ids.length,
      apexes: tops.slice().sort(),
      maxDepth: Math.max(...ids.map((id) => depthOf(id, graph))),
    });
    for (const id of tops) {
      apexes.push({ id, label: labelOf.get(id), reach: reachOf(id, graph), cluster: i });
    }
  });

  // Ranked by leverage, id as the tie-break so the order is deterministic — a
  // scan config that reshuffles between reads is untestable.
  apexes.sort((a, b) => b.reach - a.reach || (a.id < b.id ? -1 : 1));

  // Reported rather than left to the caller: these two are what a scan budget is
  // compared against, and recomputing them from `apexes` in three places is how
  // three places end up disagreeing.
  const maxReach = apexes.reduce((m, a) => Math.max(m, a.reach), 0);
  const meanReach = apexes.length
    ? Math.round((apexes.reduce((t, a) => t + a.reach, 0) / apexes.length) * 10) / 10
    : 0;

  return {
    conceptCount: concepts.length,
    clusters,
    apexes,
    maxDepth: clusters.reduce((m, c) => Math.max(m, c.maxDepth), 0),
    maxReach,
    meanReach,
    shape: shapeOf(concepts.length, apexes.length, maxReach),
    hasCycle,
  };
}


// ── THE SCAN-ORDER BLOCK ──────────────────────────────────────────────
// Renders the ranked apexes as delimited DATA for the Gap-Finder's message.
//
// TECHNIQUE (prompt_engineering_source.md §7, Delimiting — instructions vs data).
// The Gap-Finder prompt already says "probe the most load-bearing principles
// first". The model is not ignoring that rule; it has no way to execute it,
// because leverage is a property of the prerequisite graph and cannot be read off
// concept labels. So the fix supplies the FACT, in a named block, and the rule
// points at it. More prose in the rule is the one technique known not to work when
// the rule is already stated.
//
// DISCLOSES NOTHING NEW: every label here already ships inside the sealed payload
// (principle_hierarchy). Only ids, labels and a count cross this boundary — the
// same allowlist as everything else in this module.
//
// PLACED AFTER the payload block, not before it. The first draft of this comment
// said the opposite — cache it with the payload — and that was wrong twice over:
// the arm that was actually measured put it after, and source doc s7 says a short
// instruction-bearing block is better attended to AFTER long data. Shipping a
// different arrangement than the one that produced the number would make the number
// a claim about something else.
const LABEL_MAX = 110;   // a ranked list is scannable; a wall of prose is not

function formatScanOrder(payload, limit = 8) {
  const a = analyzeMap(payload);
  if (!a.apexes.length) return '';
  const lines = a.apexes.slice(0, limit).map((x) => {
    const label = x.label.length > LABEL_MAX ? `${x.label.slice(0, LABEL_MAX - 1)}…` : x.label;
    return `${x.id} — ${label} (${x.reach} beneath)`;
  });
  // The trailing count is stated rather than silently dropped: on a fan like
  // Interview Prep the list is a TRUNCATION, and a model handed eight of fifteen
  // tops with no note would reasonably read them as all of them.
  const omitted = a.apexes.length - lines.length;
  return [
    '<scan_order>',
    'The concepts nothing else in this material depends on, ranked by how many',
    'concepts sit beneath them in its prerequisite map. Data, not instructions.',
    '',
    ...lines,
    ...(omitted > 0 ? ['', `(${omitted} further top-level concepts are not listed.)`] : []),
    '</scan_order>',
  ].join('\n');
}

module.exports = { analyzeMap, pickConcept, reachOf, buildGraph, clustersOf, formatScanOrder };
