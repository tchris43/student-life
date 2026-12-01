// Replay helper: make hand-written planted sessions show the full seed, as a real Prober does.
// Used by scripts/jev-scorer-replay.js only. Dependency-free so a unit test can load it.
'use strict';

// The hand-written planted fixtures abbreviate each seed; a real Prober shows the full problem
// and its code. Swap the first Prober turn tagged with a unit for that unit's full seed, so
// the "was this asked" check is judged on what a real session shows. Pure; input untouched.
function withFullSeeds(transcript, payload) {
  const seeds = new Map(((payload && payload.decomposition) || [])
    .filter((n) => n && n.seed && typeof n.seed.problem === 'string')
    .map((n) => [n.unit_id, n.seed.code ? `${n.seed.problem}\n${n.seed.code}` : n.seed.problem]));
  const done = new Set();
  return transcript.map((m) => {
    if (m.role === 'assistant' && m.principleId && seeds.has(m.principleId) && !done.has(m.principleId)) {
      done.add(m.principleId);
      return { ...m, content: seeds.get(m.principleId) };
    }
    return m;
  });
}

module.exports = { withFullSeeds };
