// ── Concept tagger — the one per-upload step that binds a carve to the bank ──
//
// IN ONE LINE: after a carve, tag each decomposed principle with concept ids from
// the closed bank, so misconception cards can look up authored problems by CONCEPT
// instead of by which PDF the learner uploaded.
//
// WHERE IT SITS (Taylor, 2026-08-20):
//
//   Decomposer -> principle_hierarchy -> [THIS] -> probe_payload (persisted once)
//                                                        |
//                             lib/misconception-cards.js reads the tags at card time
//
// Runs ONCE PER UPLOAD, not per session and not per turn. Uploads are rare, so the
// cost of this call is close to noise, and the tags are persisted rather than
// recomputed — a carve you can open and read the tags off is also a carve a human
// can audit.
//
// WHY A SEPARATE CALL AND NOT A DECOMPOSER PROMPT CHANGE. Taylor ruled A over C on
// 2026-08-20, on the precedent already set for closing problems (see
// misconception-catalog.js): changing the Decomposer alters EVERY carve, including
// the economics and finance material nobody checked, and the Decomposer is both the
// IP and the least reliable component in the system. This is one deletable function
// instead.
//
// THE LIST IS CLOSED. The model picks ids from lib/concept-bank.js and may not
// invent one; anything it returns that is not in the bank is DISCARDED here rather
// than persisted. A fabricated tag is indistinguishable from a real one at lookup
// time and would silently route a learner to an unrelated problem — the exact
// failure the catalog's human-authored-problems rule exists to prevent.
//
// NO-MATCH IS A REAL OUTCOME. A principle that corresponds to nothing in the bank
// gets an empty list, and its cards degrade to belief-only — which is what every
// untagged carve does today, so the floor never drops. A rising no-match rate is
// the signal to author a new concept, not a bug.
//
// FAIL-SOFT, ALWAYS. Every failure — no hierarchy, model error, malformed tool
// input, an unparseable id — degrades to "no tags", never to a failed carve. The
// carve is the thing the learner is waiting on; this is an enrichment pass behind
// it. See server.js runDecomposeJob: this must not throw.

const { CONCEPT_IDS, isConceptId, conceptListForPrompt } = require('./concept-bank');

// Cap on how many concepts one principle may carry. Not cosmetic: a principle
// tagged with eight concepts pulls in every problem authored under all eight, and
// the matcher then picks from a pool wide enough that near-misses outnumber real
// ones — which is the label-fishing failure already logged against the Gap-Finder
// (agent_feedback, 2026-08-12/13). A narrow candidate set is what keeps the match
// checkable. Three is generous for a single principle.
const MAX_CONCEPTS_PER_PRINCIPLE = 3;

// Above this many principles the prompt stops being one readable list. Real carves
// run ~10-20 principles (Reynolds' DFS material: 13), so this is a runaway guard,
// not a working limit — a hierarchy this large means something upstream is wrong.
const MAX_PRINCIPLES = 60;

const TAG_TOOL = {
  name: 'tag_principles',
  description:
    'Assign each principle the concept ids from the supplied list that it is ABOUT. '
    + 'Assigning nothing is a correct and expected answer for a principle the list does not cover.',
  input_schema: {
    type: 'object',
    properties: {
      tags: {
        type: 'array',
        description: 'One entry per principle, in the order the principles were given.',
        items: {
          type: 'object',
          properties: {
            principle_id: {
              type: 'string',
              description: 'The principle id, copied exactly from the [id] marker on that principle.',
            },
            concept_ids: {
              type: 'array',
              description: [
                'The concept ids this principle is about, copied exactly from the list.',
                'EMPTY when no concept in the list matches — that is a real answer, not a failure,',
                'and it is strongly preferred over reaching for the nearest-sounding id. Tag a',
                'concept only when the principle is genuinely ABOUT it, not merely adjacent to it:',
                'a principle on memoisation is about the cache key only if the key is what it',
                `discusses. At most ${MAX_CONCEPTS_PER_PRINCIPLE}; one is the common case.`,
              ].join(' '),
              // The closed list, enforced at the schema layer so the model is
              // choosing a token rather than composing one. Belt-and-braces with
              // the isConceptId() filter below — `enum` is a strong steer, not a
              // hard guarantee, and only the post-filter is actually load-bearing.
              //
              // AUDIT: deliberately NOT using `strict: true`. Strict tool use would
              // make the enum a hard guarantee, but it is not supported across the
              // model tiers this codebase actually runs (Sonnet 4.6 / Opus 4.6 are
              // in the rotation), so turning it on would trade a soft failure here
              // for a hard 400 on a model swap. The post-filter covers it.
              items: { type: 'string', enum: CONCEPT_IDS },
            },
          },
          required: ['principle_id', 'concept_ids'],
        },
      },
    },
    required: ['tags'],
  },
};

const SYSTEM_PROMPT = [
  'You label course material with concept ids from a fixed list. You are not teaching,',
  'summarising, or evaluating anything — you are routing.',
  '',
  'You will be given a list of CONCEPTS (a closed set) and a list of PRINCIPLES extracted',
  'from one piece of course material. For each principle, return the concept ids it is about.',
  '',
  'Rules:',
  '- Use ONLY ids from the concept list. Never invent one, never adapt one, never return a name.',
  '- Returning an empty list for a principle is correct whenever nothing in the list fits.',
  '  Material outside this list (economics, biology, writing) should tag nothing at all.',
  '- Tag what the principle IS ABOUT, not every concept it touches in passing.',
  `- At most ${MAX_CONCEPTS_PER_PRINCIPLE} ids per principle. Most principles have exactly one.`,
  '- Return one entry for every principle you were given, in the same order.',
].join('\n');

// AUDIT: `bridge_value` is the field the real Decomposer emits (verified against
// Reynolds' live carve, 2026-08-20) and it carries far more matchable signal than
// the label alone — "DP is motivated specifically by repeated identical subproblem
// calls" is what identifies the concept; "Overlapping subproblems" is just a title.
// `summary` is accepted alongside it because other payload shapes use that name.
function buildUserMessage(principles) {
  const principleLines = principles
    .map((p) => {
      const detail = p.summary || p.bridge_value || '';
      return `[${p.id}] ${p.label || '(unlabelled)'}${detail ? ` — ${detail}` : ''}`;
    })
    .join('\n');
  return [
    'CONCEPTS:',
    conceptListForPrompt(),
    '',
    'PRINCIPLES:',
    principleLines,
  ].join('\n');
}

// Pull the principle list out of a decomposer payload, tolerating the shapes a
// carve can legitimately come back in. Returns [] rather than throwing — a payload
// with no hierarchy is a carve we simply cannot tag.
function readPrincipleHierarchy(payload) {
  const hierarchy = payload && payload.principle_hierarchy;
  if (!Array.isArray(hierarchy)) return [];
  return hierarchy.filter((p) => p && typeof p.id === 'string' && p.id.length > 0);
}

// Normalise one model-returned entry into the tags we are willing to persist.
// Everything questionable is dropped, never repaired: a half-understood tag that
// still resolves to a real concept is worse than no tag, because no tag degrades
// visibly to belief-only while a wrong tag routes the learner somewhere confident.
function cleanConceptIds(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const id of raw) {
    if (typeof id !== 'string') continue;
    const trimmed = id.trim();
    // The closed-list gate. An id the model invented lands here and is discarded.
    if (!isConceptId(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_CONCEPTS_PER_PRINCIPLE) break;
  }
  return out;
}

// ── The tagger ──────────────────────────────────────────────────────────────
//
// Returns a plain object { principleId: [conceptId, ...] } covering ONLY the
// principles that got at least one tag. An empty object is a valid, common result
// (any non-CS material), and means "no coverage" — not "something broke".
//
// `callModelWithTool` is injected rather than imported so this is testable without
// a server, matching how lib/misconception-cards.js takes its model dependency.
async function tagPrinciples(payload, callModelWithTool, options = {}) {
  const principles = readPrincipleHierarchy(payload);
  if (principles.length === 0 || principles.length > MAX_PRINCIPLES) return {};
  if (typeof callModelWithTool !== 'function') return {};

  let response;
  try {
    response = await callModelWithTool(
      SYSTEM_PROMPT,
      [{ role: 'user', content: buildUserMessage(principles) }],
      TAG_TOOL,
      {
        endpoint: 'concept_tagger',
        // Fires once per upload and is never read back inside the 5-minute
        // ephemeral TTL, so a cache write is a pure ~25% input surcharge for
        // nothing. Same reasoning as the headless carve (see callModelWithTool).
        cache: false,
        // Only overrides the wrapper's own resolution when the env var is set, so
        // this call site inherits the codebase's model policy by default and still
        // has a rollback hatch.
        //
        // VALIDATED ON (2026-08-20), against real Decomposer output:
        //   claude-haiku-4-5   — the production default (AGENT_CONFIG.synthesis,
        //                        server.js:367). 12/14 on a Dijkstra carve, 0/8 on
        //                        an economics one. Slightly more conservative than
        //                        Sonnet; it under-tags rather than inventing tags,
        //                        which is the safe direction to fail.
        //   claude-sonnet-4-6  — 14/14 and 0/8 on the same two.
        //   claude-opus-5      — 13/13 on Reynolds' live DFS carve.
        // The negative case is the one that matters: a model that reaches for a
        // plausible-sounding concept on non-CS material routes a learner from an
        // economics lecture to a LeetCode problem, and nothing downstream catches
        // it. Re-run both directions before changing the model here.
        ...(process.env.CONCEPT_TAGGER_MODEL ? { model: process.env.CONCEPT_TAGGER_MODEL } : {}),
        ...options,
      },
    );
  } catch (err) {
    console.warn(`[concept-tagger] model call failed, carve ships untagged: ${err && err.message}`);
    return {};
  }

  const block = response && Array.isArray(response.content)
    ? response.content.find((b) => b && b.type === 'tool_use')
    : null;
  const tags = block && block.input && Array.isArray(block.input.tags) ? block.input.tags : null;
  if (!tags) {
    console.warn('[concept-tagger] no tool_use in response, carve ships untagged');
    return {};
  }

  // Only ids that were actually in the hierarchy are accepted — the model echoing
  // back a principle id we never sent is a sign it drifted, and persisting that tag
  // would create a key nothing can ever read.
  const known = new Set(principles.map((p) => p.id));
  const out = {};
  for (const entry of tags) {
    if (!entry || typeof entry.principle_id !== 'string') continue;
    const pid = entry.principle_id.trim();
    if (!known.has(pid) || out[pid]) continue;
    const conceptIds = cleanConceptIds(entry.concept_ids);
    if (conceptIds.length > 0) out[pid] = conceptIds;
  }
  return out;
}

// Write the tags back onto the payload, in place, under `concepts` on each
// principle. Called before the payload is persisted, so the tags travel with the
// carve and are visible to anyone who opens it.
//
// A principle with no tags gets NO `concepts` key at all rather than an empty
// array: absent and empty would then mean the same thing to a reader, and the
// distinction that matters later is "this carve was never tagged" (no keys
// anywhere) versus "this carve was tagged and this principle matched nothing".
function applyTags(payload, tagsByPrinciple) {
  const principles = readPrincipleHierarchy(payload);
  let tagged = 0;
  for (const p of principles) {
    const ids = tagsByPrinciple[p.id];
    if (Array.isArray(ids) && ids.length > 0) {
      p.concepts = ids;
      tagged += 1;
    }
  }
  return tagged;
}

// hasConceptTags — does this payload already carry tags?
//
// WHY IT EXISTS (migration 103). The probe carve cache stores the payload as persisted,
// tags included, and a cache hit therefore skips tagAndApply — it would only pay for a
// second opinion on tags the row already has. But tagAndApply SWALLOWS its failures and
// returns 0, so a first carve whose tagging call fell over is stored untagged; skipping
// unconditionally would make that one-time degradation permanent for that material, on
// every future upload of it. The caller asks this first and re-runs tagging when the
// answer is no.
function hasConceptTags(payload) {
  return readPrincipleHierarchy(payload)
    .some((p) => Array.isArray(p.concepts) && p.concepts.length > 0);
}

// The whole step, as the carve path calls it. NEVER THROWS — see the header.
// Returns the number of principles tagged, for the log line.
async function tagAndApply(payload, callModelWithTool, options = {}) {
  try {
    const tags = await tagPrinciples(payload, callModelWithTool, options);
    return applyTags(payload, tags);
  } catch (err) {
    console.warn(`[concept-tagger] tagging failed, carve ships untagged: ${err && err.message}`);
    return 0;
  }
}

module.exports = {
  tagPrinciples, applyTags, tagAndApply,
  hasConceptTags,   // migration 103 — the probe carve cache asks before skipping a tagging run
  TAG_TOOL, SYSTEM_PROMPT, MAX_CONCEPTS_PER_PRINCIPLE, MAX_PRINCIPLES,
};
