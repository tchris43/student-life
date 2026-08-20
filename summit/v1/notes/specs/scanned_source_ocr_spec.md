# SPEC — Scanned source material: page selection + OCR

Status: DRAFT — skeleton only. Taylor authors. Do not build against this yet.
Date: 2026-08-20
Author: Taylor

---

## WHY — the value and the stakes

> "Why is so that reynolds does not have to convert his pdfs to readable text
> each time. It can be handled for him in summit"
> — Taylor, 2026-08-20

Reynolds assigns chapters that are photographed or scanned pages, and often only
wants a probe on a few of them. Today that conversion happens outside Summit, by
hand. The value is removing that step entirely — he uploads what he was given,
says which pages matter, and Summit does the rest.

The stakes: this is the buyer. Every upload of his that Summit can't read is a
session he doesn't run.


---

## WHAT — the behavior contract

### Inputs / state read

- The uploaded document (PDF or other accepted format).
- A page selection made by the professor. Required — see F4.
- Whether the selected pages already contain machine-readable text.

### Core behavior (Taylor, 2026-08-20)

> "when prof uploads a pdf or other acceptable document, then he can select how
> many pages. if it is ready to go text, then OCR is skipped. If it is a picture
> and has to be read, then OCR is applied."

### Outputs / effects

- Extracted text for the selected pages — OCR'd, extracted, or a mix.
- That text, shown to the professor for review/correction BEFORE the carve runs.
- The professor's corrected text is what the carve consumes.

### What the professor sees at the review gate

<!-- LOCKED DECISION: OCR runs automatically and its extracted text is shown at
     the existing review-before-publish step. Describe what "shown" means to him
     and what he can DO there. -->

RULED 2026-08-20 — a NEW stop point after extraction, before the carve.

Today the carve fires immediately on upload (server.js:9604) and review happens
after it. That order makes a text correction useless, so the pipeline becomes:

    upload -> select pages -> extract/OCR -> PROF REVIEWS TEXT -> carve -> publish

At that stop the professor can:
- read the extracted text
- correct minor errors inline
- retry OCR on the pages outright for major errors (fresh vision call, cheap at
  page-selection scale, genuinely can return better text)

RULED 2026-08-20 — the stop fires ONLY when OCR ran. A document that already
carries machine-readable text flows straight to the carve exactly as it does
today; the stop exists because OCR is lossy, and clean extraction isn't.


### The parked state (RULED 2026-08-20)

A material waiting at the review stop is a REAL, PERSISTED state, not a live
page. Specifically:

- Corrections survive leaving the page. The professor can close the tab mid-edit
  and find his work when he returns.
- The material appears in his materials list under its own status — waiting on
  him. It is not decomposing, not ready, and not failed, and must not be
  displayed as any of those.
- It stays parked until he acts. Nothing expires it out from under him.

Precedent for naming it explicitly: the hung-carve watchdog existed only because
a job could stall in a state nobody had named.

**AC6 — a parked material survives the professor leaving**
- Given the professor has corrected some of the OCR'd text
- When he closes the page and returns later
- Then his corrections are still there and the material is still awaiting his
  acceptance

---

## ACCEPTANCE CRITERIA

<!-- Given / When / Then. Each one a pass/fail check against the running system.
     Observable outcomes only — no file names, no schemas. -->

**AC1 — page selection is required**
- Given a professor has chosen a document to upload
- When he tries to continue without a page selection
- Then he is blocked until he picks a range or explicitly chooses the whole document

**AC2 — clean text skips the stop**
- Given the selected pages already contain machine-readable text
- When the upload completes
- Then no OCR runs, no review stop appears, and the carve begins as it does today

**AC3 — image pages trigger OCR and the review stop**
- Given the selected pages are images
- When extraction completes
- Then the professor is shown the OCR'd text and the carve has NOT started

**AC4 — the carve consumes the accepted text**
- Given the professor corrected the OCR'd text at the review stop
- When he accepts it
- Then the carve runs on the corrected text, not on the original OCR output

**AC5 — retry produces a fresh read**
- Given the professor rejects the OCR'd text
- When he retries
- Then OCR runs again over the same pages and replaces the shown text

---

## FAILURE CASES

<!-- Same Given/When/Then shape. These are the four Claude flagged; add your own. -->

### F1 — Page range exceeds the document
Pages 61–78 requested on a 40-page file.
- Given
- When
- Then

### F2 — OCR returns garbage
Text comes back, but it's wrong or unreadable.

> "he can review and correct if it is a minor mistake. Major mistakes can be
> retried"

- Given OCR produced text for the selected pages
- When the professor sees it at the review stop
- Then minor errors are correctable inline, and a retry re-runs OCR on the same
  pages
- Then the carve does not run until he accepts the text

### F3 — Mixed document
Some selected pages have real text, some are images.

> "OCR tries to extract everything. Text is just extracted as the same text"

- Given a selection mixing machine-readable and image pages
- When extraction runs
- Then image pages are OCR'd, text pages are extracted normally, and the result
  is one continuous text in page order

### F4 — No page selection on a huge scanned document
Page field left blank on a 400-page image PDF.

> "Cannot continue until choose pages or entire doc"

- Given no page selection
- When the professor tries to continue
- Then he is blocked until he either picks a range or explicitly chooses the
  entire document

<!-- CLAUDE: "entire document" on a 400-page scan needs a ceiling. Filling with a
     recommended cap + explicit refusal above it. -->

### F5 —
<!-- yours -->

---

## DIVERGENCES FROM THE OBVIOUS DEFAULT

**The review stop optimizes for ACCEPT, not for editing.** (Confirmed by Taylor,
2026-08-20.)

The obvious build, given a correction feature, is a text editor the professor is
expected to proofread. That is wrong here. The WHY of this feature is REMOVING
work from Reynolds, and a stop that implicitly asks him to read a chapter he
already knows is work we just added back.

So: text on screen, accept in one click, correction available if he happens to
spot something wrong. Editing is the escape hatch, never the expected path. Any
future change that makes the stop feel like a proofreading task contradicts this
spec.

---

## OUT OF SCOPE

<!-- What this explicitly does NOT do. TAYLOR — a few lines. -->

-

---

## FLAGGED — not a build blocker

Storing OCR'd text of copyrighted textbook chapters in Summit's database. The
pasted-text path already does this, but page-selected OCR makes it routine and
larger. Worth a sentence with Reynolds before the pilot.

---

## Claude fills

- Page-range syntax and parsing rules. Range, not a count (settled by F1).
- **Page ceiling on "entire document."** Choosing the whole document does not
  license an unbounded OCR job. Above the ceiling the professor is refused and
  told to select a range — the same red-error shape as F1, never a silent
  truncation to the first N pages.
- **Page order on mixed documents** is the document's own order. OCR'd and
  natively-extracted pages interleave by page number, never grouped by kind.
- Retry ceiling on OCR so a stuck professor can't spend without bound.
- Error-code naming and where each 400 surfaces.
- Interaction with the existing 10MB upload cap.
