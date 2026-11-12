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

// The block the tutor reads in later sessions. '' (declined) and null (never asked)
// produce nothing.
function buildInterestBlock(learnerInterest) {
  if (typeof learnerInterest !== 'string' || learnerInterest.trim() === '') return '';
  return `\n\n---LEARNER'S INTEREST (asked in session 1)---\n${learnerInterest}\n---END LEARNER'S INTEREST---`;
}

module.exports = { INTEREST_QUESTION, shouldAskInterest, interestAnswerToSave, buildInterestBlock };
