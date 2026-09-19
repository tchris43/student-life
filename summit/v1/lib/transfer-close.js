// ── Transfer close — picking the closing problem ────────────────────────────
//
// The scan ends with ONE unaided problem the learner commits an approach to.
// That commitment is the point: the first live run of the card layer (session
// probe-v2-f67dd65b, 2026-08-17) scored 9 principles and produced 1 card,
// because 8 of 9 Scorer blurbs described COVERAGE ("clear gap", "produced cold")
// rather than a belief the learner asserted. A scan collects self-report; a
// committed answer on unfamiliar ground produces a proposition that can be wrong.
//
// THE RULE (Taylor, 2026-08-17):
//   open with one seed → close with a DIFFERENT seed
//   only one seed exists → close with its first extension
//
// Nothing new is authored. The Decomposer already emits seeds (problem + answer +
// rubric) and per-seed extensions (condition + answer + rubric); the scan has
// never used the second seed or any extension. Reynolds' DFS material carries 2
// seeds and 6 extensions.
//
// FIXED, NOT AGENT-CHOSEN. Every learner on a material gets the same closing
// problem, so a professor sees one problem and N approaches — comparable — rather
// than N incomparable problems. This is the same closed-set posture as the
// misconception catalog: the model never invents the artifact, it only reads it.
//
const { lookupClosingProblem } = require('./misconception-catalog');

// AUDIT: `openingSeedIndex` is whichever seed the scan opened with. If the caller
// cannot determine it, 0 is assumed — which is right today (the Gap-Finder opens
// on the first seed) and would silently pick wrong if that ever changes. The
// selection is returned with its index so a caller can assert the two differ.

// Returns { problem, rubric, answer, source, seedIndex } or null when nothing
// usable exists. null is a legitimate outcome: the caller closes the scan the way
// it does today, with no transfer step.
//
// PRECEDENCE: an authored closing problem for this material wins over any seed.
// Seeds are the material's own comprehension questions ("derive the runtime, name
// the property"); an authored close can be a coding problem with constraints,
// which is what an interview actually asks for (Taylor, 2026-08-17, after the
// first close returned an essay question). Materials with nothing authored are
// untouched — that absence IS the switch, per material, rather than a global flag
// that would reshape the close for topics nobody checked.
// `opts.seenSeedIndexes` is every seed this learner has ALREADY been posed during
// the scan (see seenSeedIndexes below). It exists because excluding only the
// OPENING seed was never enough: a scan that worked through seed 1 mid-session
// closed on seed 1, announced as a problem they had not seen. Absent/empty reads
// as "nothing seen", so every caller written before this parameter behaves exactly
// as it did.
function pickClosingProblem(payload, openingSeedIndex = 0, materialId = null, opts = {}) {
  const authored = lookupClosingProblem(materialId);
  if (authored && authored.problem) {
    return {
      problem: authored.problem,
      rubric: authored.rubric || null,
      answer: null,              // authored closes carry a rubric, not an answer key
      source: authored.style === 'coding' ? 'authored_coding' : 'authored',
      seedIndex: null,
    };
  }

  const seeds = payload && Array.isArray(payload.seeds) ? payload.seeds : [];
  if (seeds.length === 0) return null;

  // Every index the learner must not be handed back: the one the scan opened with,
  // plus everything the transcript shows was already posed.
  const excluded = new Set([openingSeedIndex]);
  for (const i of Array.isArray(opts.seenSeedIndexes) ? opts.seenSeedIndexes : []) {
    if (Number.isInteger(i)) excluded.add(i);
  }

  // Preferred: an UNSEEN seed. Deterministic — the first seed not in the excluded
  // set, never random, so the choice is reproducible for every learner on this
  // material who saw the same things.
  const otherIndex = seeds.findIndex((s, i) => !excluded.has(i) && s && s.problem);
  if (otherIndex !== -1) {
    const s = seeds[otherIndex];
    return {
      problem: buildProblemText(s),
      rubric: s.rubric || null,
      answer: s.answer || null,
      source: 'seed',
      seedIndex: otherIndex,
    };
  }

  // Fallback: the first extension of the opening seed. An extension keeps the
  // familiar setting and changes the constraint — weaker transfer than a fresh
  // problem, but it still forces a commitment, and it is already rubric'd. It is
  // reached both when only one seed exists AND when every other seed has already
  // been posed, which is the case the repeat bug walked into.
  const opener = seeds[openingSeedIndex] || seeds[0];
  const ext = opener && Array.isArray(opener.extensions)
    ? opener.extensions.find((e) => e && e.condition)
    : null;
  if (ext) {
    return {
      problem: ext.condition,
      rubric: ext.rubric || null,
      answer: ext.answer || null,
      source: 'extension',
      seedIndex: openingSeedIndex,
    };
  }
  return null;
}

// A seed may carry a `code` block the problem statement refers to ("the naive
// recursive Fibonacci function below"). Dropping it would leave the learner
// staring at a reference to something that is not there.
function buildProblemText(seed) {
  const problem = String(seed.problem || '').trim();
  const code = typeof seed.code === 'string' ? seed.code.trim() : '';
  return code ? `${problem}\n\n${code}` : problem;
}

// ── What has this learner already been posed? ────────────────────────────────
//
// THE BUG THIS EXISTS FOR (Taylor, 2026-09-19): the close re-posed a problem the
// learner had already worked and already got wrong, under the line "here's a
// problem you haven't seen." Nothing anywhere recorded which seeds had been posed,
// so "already seen" was not a thing the code could represent. The transcript is the
// only record there is, so this reads it.
//
// THE CODE BLOCK IS THE SIGNAL, NOT THE PROSE. The first version of this function
// matched prose only, on the assumption that the agent poses a seed by quoting it.
// That assumption was wrong, and checking a real session is what showed it
// (probe-v2-82a19a16, pulled 2026-09-19 — the very session Taylor reported). The
// Gap-Finder rewrites the question in its own words but reproduces the seed's code
// character for character:
//
//   seed 1:   "What is the value of x after the following three lines execute, and
//              what does this reveal about how Python's = operator works?"
//   as posed: "What's the value of `x` after all three lines, and what does the `=`
//              operator actually do here?"
//   code:     x = 10 / x = x + 5 / x = x * 2   — identical in both
//
// Prose-only matching returned [] for that entire transcript, so the fix shipped
// inert and every synthetic test still passed. The fixture is now real
// (tests/fixtures/real-gapfinder-close.json) precisely so that cannot recur.
//
// MATCHING STAYS STRICT. A false positive costs every learner on the material their
// good close — the scan silently downgrades to an extension of the problem it opened
// with — and no error is raised either way, so the expensive direction is
// over-matching. Hence an exact code match or a long exact prose run, never a
// similarity score.
//
// HONEST FLOOR: a seed with NO code block is reachable only by the prose path, so a
// heavily paraphrased text-only seed will still read as unseen. That is the safe
// direction (it degrades to the old behaviour) but it is a real gap, not a covered
// case — seed 7 of the real fixture is exactly this shape.
//
// AUDIT: only ASSISTANT turns count. A learner who quotes the problem back while
// thinking out loud has not been posed a second seed, and counting their echo
// would exclude a seed the scan never used.

const MIN_RUN_WORDS = 12;

function normalizeForMatch(text) {
  return String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// The first `n` words of a string, normalized. Used as the fallback probe so a seed
// that was posed with a trailing edit ("…and say why." → "…and say why, briefly.")
// still counts as seen.
function leadingWords(text, n) {
  return normalizeForMatch(text).split(' ').slice(0, n).join(' ');
}

// Indexes of every seed in `payload` that appears in `messages` (the session
// transcript, oldest first, as db.getSession returns it). Ascending, de-duped.
// An absent or unreadable transcript answers [] — "nothing known to be seen" —
// which degrades to exactly the behaviour that shipped before this existed.
// A code block is worth matching on only if it is big enough to be distinctive.
// `x = 5` appears in half the Python material ever written; three lines of it do not.
//
// CALIBRATED AGAINST REAL DATA, not guessed. The bar was first set at 24 characters,
// which silently excluded seed 0 of the real fixture — `2 + 3 / "2" + "3" / 2 + "3"`,
// three genuinely distinctive lines that normalize to 23. Twenty keeps that seed and
// still rejects the shapes that would cause a false positive: `x = 1 / y = 2`
// normalizes to 11. Moving this number without re-running
// tests/verify/repeat-problem.test.js against the real fixture is how the first
// version got it wrong.
const MIN_CODE_CHARS = 20;
const MIN_CODE_LINES = 2;

// Fenced ```…``` blocks in a string, plus a seed's separate `code` field, normalized
// for comparison: fence and language tag dropped, each line's internal whitespace
// collapsed, blank lines removed, joined with newlines. Indentation and blank-line
// style are the things an agent re-flows when it re-renders a snippet; the tokens are
// not, so the comparison is on the tokens.
function codeBlocksIn(text) {
  const out = [];
  const src = String(text || '');
  const re = /```[a-zA-Z0-9+#-]*\n([\s\S]*?)```/g;
  let m = re.exec(src);
  while (m) {
    out.push(m[1]);
    m = re.exec(src);
  }
  return out;
}

function normalizeCode(block) {
  return String(block || '')
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\s+/g, ' '))
    .filter((line) => line.length > 0)
    .join('\n');
}

function distinctiveCodeOf(seed) {
  const blocks = [...codeBlocksIn(seed && seed.problem)];
  if (seed && typeof seed.code === 'string') blocks.push(seed.code);
  return blocks
    .map(normalizeCode)
    .filter((c) => c.length >= MIN_CODE_CHARS && c.split('\n').length >= MIN_CODE_LINES);
}

function seenSeedIndexes(payload, messages) {
  const seeds = payload && Array.isArray(payload.seeds) ? payload.seeds : [];
  if (seeds.length === 0 || !Array.isArray(messages) || messages.length === 0) return [];

  const assistantTurns = messages
    .filter((m) => m && m.role === 'assistant')
    .map((m) => String(m.content || ''));
  if (assistantTurns.length === 0) return [];

  const posedProse = normalizeForMatch(assistantTurns.join(' '));
  // Every code block the agent has put on screen, normalized the same way the seeds'
  // are. Built once rather than per seed.
  const posedCode = assistantTurns.flatMap(codeBlocksIn).map(normalizeCode);

  const seen = [];
  seeds.forEach((seed, i) => {
    // 1. Code — the reliable signal. An agent that re-poses a seed re-renders its
    //    snippet, and the snippet survives the rewrite that the prose does not.
    const seedCode = distinctiveCodeOf(seed);
    if (seedCode.length && seedCode.some((c) => posedCode.some((p) => p.includes(c)))) {
      seen.push(i);
      return;
    }
    // 2. Prose — the fallback, for seeds carrying no code at all. Strict on purpose:
    //    an exact run, never a similarity score.
    const problem = normalizeForMatch(seed && seed.problem);
    if (!problem) return;
    const words = problem.split(' ');
    // Short seeds must match whole — there is no room in them for a distinctive run.
    const probe = words.length <= MIN_RUN_WORDS ? problem : leadingWords(problem, MIN_RUN_WORDS);
    if (posedProse.includes(problem) || posedProse.includes(probe)) seen.push(i);
  });
  return seen;
}

// ── The close poser ──────────────────────────────────────────────────────────
//
// Lifted out of server.js makePoseTransfer (2026-09-19) with every dependency
// injected, because the repeat bug lived in the CALLER, not in pickClosingProblem:
// the handler passed a hardcoded opening index and no history at all, so a correct
// pure function would still have posed the seen problem. A seam was the only way to
// assert the wiring without standing up a server and a DB.
//
// deps: { getSessionMeta, getProbeTransfer, getProbePayload, setProbeTransfer,
//         getMessages }.
function buildPoseTransfer(deps) {
  return async (sessionId) => {
    const meta = await deps.getSessionMeta(sessionId);
    if (!meta || !meta.materialId) return null;

    // Idempotent: a double-finish (button + end_probe, or a reload) must re-show the
    // SAME problem, never pose a second one. Once answered, it returns null so the
    // caller proceeds to scoring instead of asking again.
    //
    // AUDIT: THIS ROW CHECK IS THE ONLY THING HOLDING IDEMPOTENCY. Do not relax it.
    // An earlier version of this comment claimed the transcript would also catch a
    // re-pose; that is FALSE — the closing problem is streamed over SSE and never
    // written to `messages` (DEBUGGING.md, "refresh during the CLOSING problem"), so
    // seenSeedIndexes cannot see it. Without this check a reload would re-pick and
    // could hand the learner a second, different closing problem.
    const existing = await deps.getProbeTransfer(sessionId);
    if (existing && existing.problem) {
      return existing.learner_answer ? null : { problem: existing.problem };
    }

    const row = await deps.getProbePayload(meta.materialId);
    const payload = row && row.payload ? row.payload : row;

    // FAIL-SOFT. A transcript we cannot read means we cannot tell what was posed,
    // and the honest degradation is the pre-2026-09-19 behaviour — not losing the
    // learner their close over a Supabase blip.
    let seen = [];
    try {
      const messages = deps.getMessages ? await deps.getMessages(sessionId) : null;
      seen = seenSeedIndexes(payload, messages);
    } catch (err) {
      console.error(`[poseTransfer] session=${sessionId} transcript read failed:`, err && err.message);
      seen = [];
    }

    const pick = pickClosingProblem(payload, 0, meta.materialId, { seenSeedIndexes: seen });
    // null is legitimate: every problem this material has is one the learner already
    // worked. The scan closes with no transfer step and computed-score.js
    // renormalizes over the remaining principles, rather than grading them a second
    // time on a problem they already failed (Taylor ruled, 2026-09-19).
    if (!pick) return null;

    const stored = await deps.setProbeTransfer(sessionId, {
      problem: pick.problem,
      rubric: pick.rubric,
      answer_key: pick.answer,        // server-side only — never returned to a client
      source: pick.source,
      seed_index: pick.seedIndex,
      posed_at: new Date().toISOString(),
    });
    if (!stored) return null;         // column missing → fall through to scoring
    return { problem: pick.problem };
  };
}

module.exports = {
  pickClosingProblem,
  buildProblemText,
  seenSeedIndexes,
  buildPoseTransfer,
};
