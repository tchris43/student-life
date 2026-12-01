// ==== Coding-review mode — design talk + code upload + move-by-move review (batch 2026-11-27) ====
// PUBLIC API (every mode exports this shape; see lib/probe/modes/gapfinder/index.js)
//   turn:   parseInput, loadVariantPrompt, transcriptLabel — Gap-Finder's, unchanged;
//           takeTurn — Gap-Finder's, with the interview-prep block added to the prompt
//   grade:  grade, gradeSchema — Gap-Finder's; scoringVariant → 'codereview' (the Scorer's label)
//   report: studentReportView, shapeReportSection, shapeCompletionCounts — Gap-Finder's, unchanged
//   codeReview: { acceptUpload, reviewUpload }   — the extras this mode adds (lib/coding-review)
// USED BY: lib/probe/modes/index.js (→ engine), server.js code-upload / code-review routes
// ====
// IN ONE LINE: the design talk IS a probe conversation (Taylor 2026-11-27: "a probe mode,
// like challenge / gapfinder"), run and scored exactly as Gap-Finder runs it today (batch
// item 3); after it, the student uploads their code file + recording, and the review is
// built from lib/coding-review. Recording logic stays behind that folder's interface.
//
// AUDIT: the design talk reuses Gap-Finder's transcriptLabel on purpose. A new
// messages.agent label needs a migration widening messages_agent_check IN THE SAME
// COMMIT, or every design-talk message is dropped (the persist-drift failure, 3 times).
// The review (2026-12-01): lib/coding-review/review.js writes it with Taylor's approved
// prompt (prompts/agent_code_review.md); the upload route starts it after a good upload.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const gapfinder = require('../gapfinder/index.js');

// Interview-prep framing (Taylor approved the exact wording 2026-12-01 16:32 UTC). The talk is
// Gap-Finder's turn with this block appended to its prompt, so the student hears "interview
// prep", never "diagnostic scan / placement / 10–15 minutes". Gap-Finder itself is unchanged.
// PROMPT CONTENT: prompts/agent_codereview_frame.md — any wording change goes back to Taylor.
const FRAME_PATH = path.join(__dirname, '..', '..', '..', '..', 'prompts', 'agent_codereview_frame.md');
let _frame = null;
const frame = () => (_frame ??= fs.readFileSync(FRAME_PATH, 'utf8'));
// A question may not use a word that only the answer key holds unless the student wrote it
// (risk L52). Runs inside the existing supplied-content gate: nothing reaches the student, one
// retry with the existing regenerate note, and the original goes out if the retry trips too.
// A turn is held until 400 characters or its end, then checked.
const answerTerms = require('../../../coding-review/answer-terms.js');
function suppliedGate({ history, material }) {
  const terms = material && material.payload && material.payload.protected_terms;
  if (!Array.isArray(terms) || !terms.length) return false;
  const studentText = (history || []).filter((m) => m.role === 'user' && typeof m.content === 'string').map((m) => m.content).join('\n');
  return { window: 400, detect: (reply) => answerTerms.detect(reply, { protectedTerms: terms, studentText }) };
}
function takeTurn(doors, args) {
  const loadPrompt = (variant) => `${doors.loadPrompt(variant)}\n\n${frame()}`;
  return gapfinder.takeTurn({ ...doors, loadPrompt }, { ...args, suppliedGate });
}
const { acceptUpload, reviewUpload } = require('../../../coding-review/index.js');

module.exports = {
  ...gapfinder,
  name: 'codereview',
  takeTurn,
  // The Scorer is told CODING INTERVIEW PREP (grading.js SCORER_MODE_LABELS), not Gap-Finder's
  // placement framing (same approval). Only the label changes; scoring is Gap-Finder's.
  scoringVariant: () => 'codereview',
  // Ruling #194 (Taylor 2026-11-27): a design talk is one problem, so the prober wraps up
  // after a few answers; Gap-Finder's floor (more than 5) marked the staging walk
  // incomplete. 2+ exchanges score; 1 (the opener alone) does not.
  incompleteAtOrBelow: 1,
  codeReview: { acceptUpload, reviewUpload },
};
