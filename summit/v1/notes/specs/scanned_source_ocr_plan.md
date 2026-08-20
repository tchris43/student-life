# PLAN — Scanned source material: page selection + OCR

Spec: `scanned_source_ocr_spec.md`. Decisions ruled by Taylor 2026-08-20.

---

## The four ruled decisions

**1. The parked state = a new `payload_status` value.**
`awaiting_text`, added to the existing CHECK constraint, sitting BEFORE `decomposing`
in the lifecycle. Mirrors how migration 029 added `failed` — additive, no existing
row affected, one source of truth about what a material is doing.
Rejected: a separate column (two places to ask "what is this material doing").

**2. The extracted text lives in a new `probe_materials.source_text` column.**
Nothing persists source text today — `createProbeMaterial` (db.js:5747) never stores
it; it goes straight into `runDecomposeJob` in memory. The parked state has to
survive the professor closing his laptop, so the text needs a home.
Consequence: stored source text becomes a real thing for the first time. That is
the copyright flag in the spec becoming concrete.

**3. Slicing + the vision call live in `lib/ocr.js`.**
A separate module, not inline in server.js. Two reasons: it is the seam the unit
tests mock (testability rule), and server.js is already ~10k lines.

**4. The review stop hands off via a new endpoint.**
`POST /api/probe/v2/materials/:id/accept-text` — owner-scoped, status-guarded,
flips `awaiting_text` -> `decomposing` and fires `runDecomposeJob` on the
ACCEPTED text. Rejected: reusing `/configure`, which would mean re-uploading the
file just to accept its text.

---

## Resulting pipeline

    upload + page range
      -> slice PDF to those pages
      -> extract text
      -> [clean text]  -> decomposing -> ready -> published      (unchanged, no stop)
      -> [image pages] -> OCR -> awaiting_text
                              -> prof reads / corrects / retries
                              -> accept -> decomposing -> ready -> published

---

## Claude-owned details (not Taylor decisions)

- **Page range syntax.** A range, not a count (settled by spec F1). Accepts
  `61-78`, `61`, and comma-joined lists. 1-indexed, inclusive, matching how a
  human reads a book.
- **Page ceiling on "entire document".** OCR is bounded at a fixed maximum page
  count. Above it the professor is refused and told to select a range — the same
  red-error shape as an out-of-range request, never a silent truncation to the
  first N pages.
- **Mixed documents** come back in the document's own page order. OCR'd and
  natively-extracted pages interleave by page number, never grouped by kind.
- **Retry ceiling** so a professor facing bad OCR cannot spend without bound.
- **Model + call shape.** `claude-opus-5`, PDF as a base64 `document` block
  (native vision — no separate OCR engine, no image rendering step). Adaptive
  thinking is on by default on this model; no sampling parameters are sent.
  Streaming above the non-streaming token ceiling.

---

## What is NOT in this plan

The learner side. Nothing about how a probe runs changes — this feature ends
when the carve receives its text.
