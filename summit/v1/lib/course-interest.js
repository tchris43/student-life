// Per-student interest question for course projects (Taylor, 2026-11-12).
//
// A course copy skips the intake (the professor set the course up), so nothing ever
// asks the student what they are into. On the copy's FIRST teaching session the server
// answers the kickoff itself with one fixed question — no model call — and the project
// tutor's opening then reads the answer (prompts/agent3_project.md § THE LEARNER'S
// INTEREST). Deterministic on purpose: "don't use a model where a function will do".
//
// Hides: what counts as "a course copy's first session" and the question's wording.
// The answer is stored on the copy (projects.learner_interest, migration 118) on the
// turn the learner replies, and handed to the tutor in every later session's context.
//   null → never asked · '' → asked and declined · text → the answer.

'use strict';

const INTEREST_QUESTION = 'What are you studying, or what are you into? I’ll use it for examples — or just say skip.';

// True only for the opening kickoff of a course copy's first teaching session:
// project track, the request carries just the kickoff message, the project is a
// student's copy of a course item (not the template), and no session has closed yet.
function shouldAskInterest({ projectTrack, messages, project, closedSessions }) {
  return !!projectTrack
    && Array.isArray(messages) && messages.length === 1 && messages[0] && messages[0].role === 'user'
    && !!project && !project.isTemplate && !!project.courseId
    && project.learnerInterest == null      // already asked (answered or declined) → never re-ask
    && closedSessions === 0;
}

const MAX_INTEREST_CHARS = 200;
// Answers that mean "no thanks". Matched after trim + lower-case + trailing punctuation.
const SKIP_ANSWERS = new Set(['', 'skip', 'no', 'nothing', 'nothing really', 'n/a', 'pass']);

// What to store on the copy for THIS turn, or null when this turn is not the answer.
// The answer turn = the learner's message right after the server's interest question,
// on a course copy whose interest has never been stored (first answer wins).
// AUDIT: keyed on the client-sent transcript — if the client ever rewrites the
// question text (translation, trimming), nothing is captured and the tutor simply
// runs without it. Silent, but harmless.
function interestAnswerToSave({ projectTrack, messages, project }) {
  if (!projectTrack || !Array.isArray(messages) || messages.length < 2) return null;
  if (!project || project.isTemplate || !project.courseId) return null;
  if (project.learnerInterest != null) return null;
  const last = messages[messages.length - 1];
  const prev = messages[messages.length - 2];
  if (!prev || prev.role !== 'assistant' || prev.content !== INTEREST_QUESTION) return null;
  if (!last || last.role !== 'user' || typeof last.content !== 'string') return null;
  const answer = last.content.trim();
  const normalized = answer.toLowerCase().replace(/[.!\s]+$/, '');
  if (SKIP_ANSWERS.has(normalized)) return '';
  return answer.slice(0, MAX_INTEREST_CHARS);
}

// ---- Interest hooks (item 3b, 2026-11-13) ----
// The prompt-only lens failed on staging: the tutor used the interest in the opening
// and the transfer problem (both fed as data) and almost nowhere else. So the "why this
// matters to someone in your field" line is now DATA: written once per student by a
// cheap model, stored on the copy (projects.interest_hooks, migration 119), and handed to
// the tutor per session with an open-with-this-sentence instruction.
//
// Hides: the model call, its prompt, its tool schema, and the parsing.
// OFF unless INTEREST_HOOKS_ENABLED=1 (Taylor approves the wording + the paid call first).

const HOOKS_MODEL = 'claude-haiku-4-5';
const MAX_HOOK_CHARS = 240;
const HOOKS_TOOL = {
  name: 'emit_interest_hooks',
  description: 'Return one hook sentence per principle, keyed by unit_id.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['hooks'],
    properties: {
      hooks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['unit_id', 'hook'],
          properties: { unit_id: { type: 'string' }, hook: { type: 'string' } },
        },
      },
    },
  },
};
// PROMPT CONTENT — wording pending Taylor's approval (status.md, item 3b). Not used while the flag is off.
const HOOKS_SYSTEM = [
  'You write one sentence per principle for a student learning a course.',
  'Each sentence names a real, concrete moment in the student\'s own field where this principle\'s behavior matters, so they see why it matters to someone like them.',
  'Second person, plain words, at most 30 words. Describe the moment; do not explain the principle, do not use code, and do not say whether their field "fits" the material.',
  'Return them with the emit_interest_hooks tool, one per unit_id, in any order.',
].join('\n');

// ON for staging (Render deploys staging from `main`; Taylor approved the staging test
// 2026-11-13) or when INTEREST_HOOKS_ENABLED=1. Production deploys from `production`, so it
// stays OFF even after a promotion until Taylor sets the variable there.
// AUDIT: if staging ever deploys from another branch, this silently turns off there.
const hooksEnabled = () => process.env.INTEREST_HOOKS_ENABLED === '1'
  || (process.env.INTEREST_HOOKS_ENABLED !== '0' && process.env.RENDER_GIT_BRANCH === 'main');

// → [{ principleIndex, unitId, hook }] in plan order, or null on ANY failure. Never throws.
// principleIndex = the unit's position in master.decomposition.
async function buildInterestHooks({ interest, master, callModelWithTool } = {}) {
  try {
    if (typeof interest !== 'string' || !interest.trim()) return null;
    const units = (master && Array.isArray(master.decomposition) ? master.decomposition : [])
      .filter((u) => u && typeof u.unit_id === 'string');
    if (!units.length) return null;
    const call = callModelWithTool || require('./ai-gateway.js').callModelWithTool;
    const principles = units.map((u) => `- ${u.unit_id}: ${u.label || u.unit_id}${u.canonical_branch && u.canonical_branch.canonical_text ? ` — ${u.canonical_branch.canonical_text}` : ''}`).join('\n');
    const res = await call(HOOKS_SYSTEM, [{ role: 'user', content:
      `Student's field or interest: ${interest.trim()}\nCourse: ${(master && master.scope) || ''}\nPrinciples:\n${principles}` }],
    HOOKS_TOOL, { model: HOOKS_MODEL, max_tokens: 1500, endpoint: 'interest_hooks' });
    const block = res && Array.isArray(res.content) ? res.content.find((b) => b && b.type === 'tool_use' && b.name === HOOKS_TOOL.name) : null;
    const got = block && block.input && Array.isArray(block.input.hooks) ? block.input.hooks : null;
    if (!got) return null;
    const byUnit = new Map(got.map((h) => [h && h.unit_id, h && typeof h.hook === 'string' ? h.hook.trim() : '']));
    const out = units.map((u, i) => ({ principleIndex: master.decomposition.indexOf(u), unitId: u.unit_id, hook: (byUnit.get(u.unit_id) || '').slice(0, MAX_HOOK_CHARS) }));
    return out.every((h) => h.hook) ? out : null;   // all or nothing: a partial set would lens some principles only
  } catch (err) {
    console.error('[course-interest] hook generation failed:', err && err.message);
    return null;
  }
}

// The block the tutor reads. '' (declined) and null (never asked) produce nothing.
// With hooks for this session's units: each principle's sentence and the instruction to
// open with it word for word. Without them (not generated yet / failed): interest only.
function buildInterestBlock(learnerInterest, opts = {}) {
  if (typeof learnerInterest !== 'string' || learnerInterest.trim() === '') return '';
  const head = `\n\n---LEARNER'S INTEREST (asked in session 1)---\n${learnerInterest}`;
  const tail = "\n---END LEARNER'S INTEREST---";
  const { hooks, sessionUnits, master } = opts;
  if (!Array.isArray(hooks) || !hooks.length || !Array.isArray(sessionUnits)) return head + tail;
  const labels = new Map(((master && master.decomposition) || []).map((u) => [u && u.unit_id, u && u.label]));
  const mine = sessionUnits.map((id) => hooks.find((h) => h && h.unitId === id)).filter((h) => h && h.hook);
  if (!mine.length) return head + tail;
  // PROMPT CONTENT — wording pending Taylor's approval (status.md, item 3b).
  const lines = mine.map((h) => `- ${labels.get(h.unitId) || h.unitId}: ${h.hook}`).join('\n');
  return `${head}\nOpen each of today's principles with its sentence below, word for word, then its open_question:\n${lines}${tail}`;
}

module.exports = {
  INTEREST_QUESTION, shouldAskInterest, interestAnswerToSave, buildInterestBlock,
  buildInterestHooks, hooksEnabled, HOOKS_SYSTEM, HOOKS_MODEL,
};
