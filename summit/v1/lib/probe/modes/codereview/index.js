// ==== Coding-review mode — design talk + code upload + move-by-move review (batch 2026-11-27) ====
// PUBLIC API (every mode exports this shape; see lib/probe/modes/gapfinder/index.js)
//   turn:   parseInput, takeTurn, loadVariantPrompt, transcriptLabel   — Gap-Finder's, unchanged
//   grade:  scoringVariant, grade, gradeSchema                         — Gap-Finder's, unchanged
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

const gapfinder = require('../gapfinder/index.js');
const { acceptUpload, reviewUpload } = require('../../../coding-review/index.js');

module.exports = {
  ...gapfinder,
  name: 'codereview',
  // Ruling #194 (Taylor 2026-11-27): a design talk is one problem, so the prober wraps up
  // after a few answers; Gap-Finder's floor (more than 5) marked the staging walk
  // incomplete. 2+ exchanges score; 1 (the opener alone) does not.
  incompleteAtOrBelow: 1,
  codeReview: { acceptUpload, reviewUpload },
};
