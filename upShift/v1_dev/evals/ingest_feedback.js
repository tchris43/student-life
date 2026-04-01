/**
 * ingest_feedback.js — Converts an upShift extension export JSON into:
 *   1. Course fixtures in test_data/ (if new)
 *   2. Annotated feedback JSONs in evals/annotated_jsons/ (for run_regression.js)
 *   3. Updates COURSE_FILES mapping in run_regression.js (if new course)
 *
 * Usage:
 *   node evals/ingest_feedback.js evals/feedback_inbox/upshift-feedback-2026-03-27.json
 *   node evals/ingest_feedback.js evals/feedback_inbox/*.json   (multiple files)
 *
 * The export JSON is produced by the "Export Feedback" button in the extension popup.
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const TEST_DATA_DIR = path.join(ROOT, 'test_data');
const ANNOTATED_DIR = path.join(ROOT, 'evals/annotated_jsons');
const REGRESSION_FILE = path.join(ROOT, 'evals/run_regression.js');

// ── Helpers ────────────────────────────────────────────────────────────

function slugify(name, maxLen = 40) {
  return name
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, maxLen);
}

function fixtureFilename(courseName, platform) {
  const slug = slugify(courseName);
  const suffix = platform === 'ls' ? '_ls' : '_canvas';
  return `${slug}${suffix}.json`;
}

/**
 * Read the COURSE_FILES object from run_regression.js as a plain object.
 * Returns { mapping: {}, raw: string } where raw is the full file text.
 */
function readCourseFilesMapping() {
  if (!fs.existsSync(REGRESSION_FILE)) return { mapping: {}, raw: '' };
  const raw = fs.readFileSync(REGRESSION_FILE, 'utf-8');
  const match = raw.match(/const COURSE_FILES\s*=\s*\{([\s\S]*?)\};/);
  if (!match) return { mapping: {}, raw };

  const mapping = {};
  const entryRe = /['"](.+?)['"]\s*:\s*['"](.+?)['"]/g;
  let m;
  while ((m = entryRe.exec(match[1])) !== null) {
    mapping[m[1]] = m[2];
  }
  return { mapping, raw };
}

/**
 * Inject a new entry into COURSE_FILES in run_regression.js.
 */
function addCourseFileMapping(courseName, fixtureFile) {
  const { mapping, raw } = readCourseFilesMapping();
  if (!raw) {
    console.log(`    WARN: Could not read ${REGRESSION_FILE}, skipping mapping update`);
    return;
  }
  if (mapping[courseName]) return; // already mapped

  // Find "const COURSE_FILES = {" then scan for its closing "};"
  const startMatch = raw.match(/const COURSE_FILES\s*=\s*\{/);
  if (!startMatch) {
    console.log(`    WARN: Could not find COURSE_FILES block to update`);
    return;
  }

  // Find the matching closing "};" by counting braces from the opening
  let braceDepth = 1;
  let i = startMatch.index + startMatch[0].length;
  while (i < raw.length && braceDepth > 0) {
    if (raw[i] === '{') braceDepth++;
    else if (raw[i] === '}') braceDepth--;
    i++;
  }
  // i now points to the character after the closing "}"
  const closingBraceIdx = i - 1;

  const escapedName = courseName.replace(/'/g, "\\'");
  const newEntry = `  '${escapedName}': '${fixtureFile}',\n`;
  const updated = raw.slice(0, closingBraceIdx) + newEntry + raw.slice(closingBraceIdx);
  fs.writeFileSync(REGRESSION_FILE, updated);
  console.log(`    Added COURSE_FILES mapping: "${courseName}" -> "${fixtureFile}"`);
}

// ── Main Processing ────────────────────────────────────────────────────

function processExportFile(filePath) {
  console.log(`\n  Processing: ${path.basename(filePath)}`);

  const bundle = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

  // Detect old export format (pre-buildExportBundle) — courses is an array, not an object with scrapedData
  if (Array.isArray(bundle.courses) || !bundle.estimatorVersion) {
    console.log(`  ERROR: This is an old-format export (pre-buildExportBundle).`);
    console.log(`         Re-export from the extension to get the new format with full pipeline data.`);
    return { fixturesCreated: 0, annotatedCreated: 0 };
  }

  const courses = bundle.courses || {};
  const feedbackLog = bundle.feedbackLog || {};
  const feedbackCount = Object.keys(feedbackLog).length;

  // Build set of (course, title) from blueprint — only these assignments were
  // actually shown to the user and can be treated as evaluated.
  const blueprint = bundle.blueprint || {};
  const blueprintAssignments = new Set();
  for (const blocks of Object.values(blueprint)) {
    for (const b of blocks) {
      blueprintAssignments.add(b.course + '::' + (b.original || '').trim());
    }
  }

  console.log(`  Exported at: ${bundle.exportedAt}`);
  console.log(`  Estimator: ${bundle.estimatorVersion}`);
  console.log(`  Courses: ${Object.keys(courses).length}`);
  console.log(`  Feedback entries: ${feedbackCount}`);
  console.log(`  Blueprint assignments: ${blueprintAssignments.size}`);

  let fixturesCreated = 0;
  let annotatedCreated = 0;

  for (const [courseName, courseEntry] of Object.entries(courses)) {
    console.log(`\n  ── ${courseName} ──`);

    // ── 1. Extract fixture ──────────────────────────────────────────
    const platform = courseEntry.platform || 'canvas';
    const fixtureName = fixtureFilename(courseName, platform);
    const fixturePath = path.join(TEST_DATA_DIR, fixtureName);

    if (fs.existsSync(fixturePath)) {
      console.log(`    Fixture exists: ${fixtureName} (skipped)`);
    } else if (courseEntry.scrapedData) {
      fs.writeFileSync(fixturePath, JSON.stringify(courseEntry.scrapedData, null, 2));
      console.log(`    Created fixture: ${fixtureName}`);
      fixturesCreated++;
    } else {
      console.log(`    WARN: No scrapedData for ${courseName}, skipping fixture`);
    }

    // ── 2. Update COURSE_FILES mapping in run_regression.js ─────────
    addCourseFileMapping(courseName, fixtureName);

    // ── 3. Build annotated feedback JSON ────────────────────────────
    const estimationResults = courseEntry.estimationResults || {};
    const resultEntries = Object.entries(estimationResults);

    if (resultEntries.length === 0) {
      console.log(`    No estimation results, skipping annotated JSON`);
      continue;
    }

    // Build a lookup of feedback entries for this course
    const courseFeedback = {};
    for (const [assignmentId, fb] of Object.entries(feedbackLog)) {
      if (fb.course === courseName) {
        courseFeedback[fb.title] = fb;
      }
    }

    const results = [];

    let skippedNotInBlueprint = 0;

    for (const [title, est] of resultEntries) {
      const fb = courseFeedback[title];
      const inBlueprint = blueprintAssignments.has(courseName + '::' + title.trim());

      // Skip assignments not in the blueprint and without explicit feedback —
      // the user never saw these, so they can't be positive or negative tests.
      if (!fb && !inBlueprint) {
        skippedNotInBlueprint++;
        continue;
      }

      const result = {
        assignmentTitle: est.originalTitle || est.assignmentTitle || title,
        estimatedHours: est.estimatedHours,
        type: est.type,
        skipFromUI: est.skipFromUI || false,
        timeBlocks: est.timeBlocks || [],
      };

      if (fb) {
        // User flagged this item
        result.feedback = {
          rating: 'down',
          expectedHours: fb.suggestedHours,
          note: fb.direction === 'too_high'
            ? `User says estimate too high (was ${fb.originalEstimate}h, should be ~${fb.suggestedHours}h)`
            : `User says estimate too low (was ${fb.originalEstimate}h, should be ~${fb.suggestedHours}h)`,
        };
        // If suggested hours is 0, they probably want it skipped
        if (fb.suggestedHours === 0) {
          result.feedback.expectedSkipFromUI = true;
        }
      } else {
        // Assignment in blueprint but no feedback — user saw it and approved
        result.feedback = {
          rating: 'up',
          expectedHours: null,
          note: null,
        };
      }

      results.push(result);
    }

    const annotated = {
      course: courseName,
      timestamp: bundle.exportedAt,
      evaluatedAt: new Date().toISOString(),
      source: path.basename(filePath),
      results,
    };

    const courseSlug = slugify(courseName, 30).toLowerCase();
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const annotatedName = `feedback_${courseSlug}_${ts}.json`;
    const annotatedPath = path.join(ANNOTATED_DIR, annotatedName);

    fs.writeFileSync(annotatedPath, JSON.stringify(annotated, null, 2));
    console.log(`    Created annotated JSON: ${annotatedName}`);
    console.log(`      ${results.filter(r => r.feedback.rating === 'up').length} positive assertions`);
    console.log(`      ${results.filter(r => r.feedback.rating === 'down').length} flagged items`);
    if (skippedNotInBlueprint > 0) {
      console.log(`      ${skippedNotInBlueprint} skipped (not in blueprint, not evaluated)`);
    }
    annotatedCreated++;
  }

  return { fixturesCreated, annotatedCreated };
}

// ── CLI ────────────────────────────────────────────────────────────────

function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    console.log('Usage: node evals/ingest_feedback.js <export-file.json> [<export-file2.json> ...]');
    console.log('  Converts extension export JSONs into test fixtures and regression assertions.');
    console.log('  Files should be placed in evals/feedback_inbox/');
    process.exit(1);
  }

  // Ensure output dirs exist
  if (!fs.existsSync(ANNOTATED_DIR)) fs.mkdirSync(ANNOTATED_DIR, { recursive: true });
  if (!fs.existsSync(TEST_DATA_DIR)) fs.mkdirSync(TEST_DATA_DIR, { recursive: true });

  let totalFixtures = 0;
  let totalAnnotated = 0;

  for (const arg of args) {
    const filePath = path.resolve(arg);
    if (!fs.existsSync(filePath)) {
      console.log(`  SKIP: File not found: ${arg}`);
      continue;
    }
    const result = processExportFile(filePath);
    totalFixtures += result.fixturesCreated;
    totalAnnotated += result.annotatedCreated;
  }

  console.log(`\n  ══════════════════════════════════`);
  console.log(`  Done. ${totalFixtures} fixtures created, ${totalAnnotated} annotated JSONs created.`);
  console.log(`\n  Next steps:`);
  console.log(`    node evals/run_regression.js --check-only   # check against latest runs`);
  console.log(`    node evals/run_regression.js                # re-run pipeline + check`);
  console.log('');
}

main();
