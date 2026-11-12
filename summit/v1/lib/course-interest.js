// Per-student interest question for course projects (Taylor, 2026-11-12).
//
// A course copy skips the intake (the professor set the course up), so nothing ever
// asks the student what they are into. On the copy's FIRST teaching session the server
// answers the kickoff itself with one fixed question — no model call — and the project
// tutor's opening then reads the answer (prompts/agent3_project.md § THE LEARNER'S
// INTEREST). Deterministic on purpose: "don't use a model where a function will do".
//
// Hides: what counts as "a course copy's first session" and the question's wording.
// AUDIT: the answer is NOT stored anywhere but the transcript; session 2+ only keeps it
// if the session summary mentions it. Storing it on the copy is the agreed follow-up.

'use strict';

const INTEREST_QUESTION = 'What are you studying, or what are you into? I’ll use it for examples — or just say skip.';

// True only for the opening kickoff of a course copy's first teaching session:
// project track, the request carries just the kickoff message, the project is a
// student's copy of a course item (not the template), and no session has closed yet.
function shouldAskInterest({ projectTrack, messages, project, closedSessions }) {
  return !!projectTrack
    && Array.isArray(messages) && messages.length === 1 && messages[0] && messages[0].role === 'user'
    && !!project && !project.isTemplate && !!project.courseId
    && closedSessions === 0;
}

module.exports = { INTEREST_QUESTION, shouldAskInterest };
