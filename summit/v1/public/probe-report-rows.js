// probe-report-rows.js — build the probe report's per-concept rows from DATA first,
// prose second. Pure function, no DOM, no fetch — testable in Node.
//
// Loaded via <script src="/probe-report-rows.js"> in probe.html (global), and via
// require() in node:test. Dual-export pattern at the bottom handles both.
//
// WHY THIS EXISTS (2026-08-03). The structured report view was gated on
// REGEX-SCRAPING the Scorer's free prose: renderReport only rendered it when
// parseStudentReport() found headings shaped exactly `**P1 — Name**`. The Scorer is
// free to format however it likes, so a report that wrote its headings as
// "Two Sum / Two Pointers" matched nothing, the view was skipped, and the learner got
// a raw markdown wall instead — with the "Overall lecture score: NN" line the view
// deliberately hides. Live: probe-v2-fc41a329 (Taylor). Eight principle scores were
// stored and ready to render; none of them reached the screen.
//
// It also explains "I'm not sure why it changed": whether you get the structured card
// or the wall depended on how the model happened to word its headings that run.
//
// THE INVERSION: `principle_gaps` is the authoritative list — it is structured data
// keyed by principle_id, it always exists when a probe was scored, and the UI already
// joins on it for scores. So rows are built FROM it. Prose is now an enrichment
// (blurbs), never a gate. Worst case the labels come from the ids themselves, which
// are human-readable slugs; the view still renders.
//
// AUDIT: every value here is MODEL-AUTHORED (ids, names, blurbs). Callers MUST render
// names with escaping and blurbs through the same markdown path as before.

// 'two_pointers_discriminator' -> 'Two pointers discriminator'.
// Used only when neither a structured `name` nor a prose heading is available, so a
// report predating the structured fields still gets a readable label instead of a slug.
function humanizePrincipleId(id) {
  var s = String(id == null ? '' : id).replace(/[_-]+/g, ' ').trim();
  if (!s) return 'Concept';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// parsed: the output of parseStudentReport (may have zero principles — that is the
//         normal case now, not a failure).
// principleGaps: [{ principle_id, score, name?, blurb? }] straight from the session row.
// Returns [{ id, name, blurb, score }] in the SAME order as principleGaps (the caller
// sorts by status/score). Returns [] when there are no gaps to render, which is the
// caller's signal to fall back to plain prose.
function buildConceptRows(parsed, principleGaps) {
  var gaps = Array.isArray(principleGaps) ? principleGaps : [];
  var parsedPrinciples = (parsed && Array.isArray(parsed.principles)) ? parsed.principles : [];

  // Index the prose blocks by id so a report that DOES use the `**P1 — Name**` shape
  // still binds its blurbs. Case-insensitive: the prose writes "P1", the stored id may
  // be "p1".
  var proseById = {};
  parsedPrinciples.forEach(function (p) {
    if (p && p.id != null) proseById[String(p.id).toUpperCase()] = p;
  });

  var rows = [];
  gaps.forEach(function (g) {
    if (!g || g.principle_id == null) return;   // a malformed entry must not create a blank row
    var key = String(g.principle_id).toUpperCase();
    var prose = proseById[key] || null;
    // Precedence is deliberate: structured field > prose heading > humanized id.
    // The structured field is the only one that cannot drift with the model's wording.
    var name = (g.name && String(g.name).trim())
      || (prose && prose.name && String(prose.name).trim())
      || humanizePrincipleId(g.principle_id);
    var blurb = (g.blurb && String(g.blurb).trim())
      || (prose && prose.blurb && String(prose.blurb).trim())
      || null;
    rows.push({
      id: String(g.principle_id),
      name: name,
      blurb: blurb,
      score: (typeof g.score === 'number') ? g.score : null,
    });
  });
  return rows;
}

// True when NOT ONE row got a blurb — i.e. the prose never bound and the Scorer has not
// filled the structured field yet. The caller keeps the full prose report visible below
// the concept list in that case, so switching to data-first rendering can never LOSE
// the read the learner would have seen before.
function rowsMissingAllBlurbs(rows) {
  var list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) return false;
  return list.every(function (r) { return !r || !r.blurb; });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { buildConceptRows, humanizePrincipleId, rowsMissingAllBlurbs };
}
