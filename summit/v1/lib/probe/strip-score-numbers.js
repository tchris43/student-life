// stripScoreNumbers(report) → { text, removed }
//
// Removes any line of a STUDENT report that shows a score number: "59/100", "Overall: 59",
// "Score: 72 / 100", "Grade: B", or a percentage used as a score ("overall score: 85%").
// Batch 2026-11-20 A2 (Taylor approved): the prompt now forbids score numbers, and this is
// the deterministic backstop for when the model ignores it (prod wandyw, probe-v2-2e39e2bd,
// printed "**Overall: 59/100**").
//
// Text only (ruling #184): it never sees or changes a score field. Callers apply it to the
// student report only — the professor's report keeps its numbers (ruling #185).
// Lines inside ``` code fences are never touched: code can legitimately contain "59/100".
//
// AUDIT: whole LINES go, not just the number, as the spec asks. A long paragraph that
// mentions a score loses its other sentences too. Accepted: a score line in this report
// is nearly always its own short line, and `removed` is logged so a bad cut is findable.
// AUDIT: the "N%" rule fires only with a score word on the line, so "50% of the list"
// survives. A score phrased without one of those words ("you hit 85%") gets through.

const OUT_OF_100 = /\b\d{1,3}\s*\/\s*100\b/;
const LABELLED_NUMBER = /\b(overall|score|scored|grade|mark)\b\s*\**\s*[:=\-–—]?\s*\**\s*(\d|[A-F][+-]?\b)/i;
const SCORE_PERCENT = /\b(overall|score|scored|grade|mark|mastery)\b[^\n]*\b\d{1,3}\s*%|\b\d{1,3}\s*%\s*(overall|score)\b/i;

function isScoreLine(line) {
  return OUT_OF_100.test(line) || LABELLED_NUMBER.test(line) || SCORE_PERCENT.test(line);
}

function stripScoreNumbers(report) {
  if (typeof report !== 'string' || report === '') return { text: report, removed: [] };
  const removed = [];
  let inFence = false;
  const kept = report.split('\n').filter((line) => {
    if (/^\s*```/.test(line)) { inFence = !inFence; return true; }
    if (inFence || !isScoreLine(line)) return true;
    removed.push(line);
    return false;
  });
  if (!removed.length) return { text: report, removed };
  // Collapse the blank-line run a removed line can leave behind, and trim a blank lead.
  const text = kept.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\s*\n/, '');
  return { text, removed };
}

module.exports = { stripScoreNumbers, _isScoreLine: isScoreLine };
