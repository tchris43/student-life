/**
 * run_regression.js — Regression test suite for the estimator pipeline.
 *
 * Reads annotated feedback JSONs, runs each course through the pipeline,
 * and checks results against feedback assertions.
 *
 * Usage:
 *   node evals/run_regression.js                  # run all courses + check
 *   node evals/run_regression.js --check-only     # check latest runs only (no API calls)
 */
const fs = require('fs');
const path = require('path');
const { preprocessCourse, expandSeriesResults } = require('../extension/preprocessor.js');

// ── Config ──
const GEMINI_API_KEY = 'AIzaSyAkJd-FWKvA2utk1xPcVLnZydHBc8FktmM';
const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

const FEEDBACK_DIR = path.join(process.cwd(), 'evals/annotated_jsons');
const PIPELINE_RUNS_DIR = path.join(process.cwd(), 'evals/pipeline_runs');
const SCRAPE_DIR = path.join(process.cwd(), 'test_data');

// Map course names to scrape files
const COURSE_FILES = {
  'CS 301R - Agent Engineering (Winter 2026)': 'CS_301R_canvas.json',
  'C S 202-001: Software Engineering Lab 1': 'C_S_202-001_Software_Engineering_Lab_1_canvas.json',
  'C S 240: Adv Software Construction': 'C_S_240_Adv_Software_Construction_canvas.json',
  'C S 260: Web Programming': 'C_S_260_Web_Programming_canvas.json',
  'C S 291-001: Careers in CS': 'C_S_291-001_Careers_in_CS_canvas.json',
  'Foundations of the Restoration (REL C 225, sections 12, 16, 37. 40)': 'Foundations_of_the_Restoration_REL_C_225_sections_12_16_37_40_canvas.json',
  'SWELL 139 \u2013 Running': 'SWELL_139_ls.json',
  'C S 393 \u2013 Collaborative Probl Solving': 'C_S_393_ls.json',
  'SWELL 139 – Running': 'SWELL_139_Running_ls.json',
};

// ── Load feedback files ──
function loadFeedback() {
  const files = fs.readdirSync(FEEDBACK_DIR).filter(f => f.endsWith('.json'));
  const feedbackByCourse = {};
  for (const file of files) {
    const data = JSON.parse(fs.readFileSync(path.join(FEEDBACK_DIR, file), 'utf-8'));
    const course = data.course;
    if (!feedbackByCourse[course]) feedbackByCourse[course] = [];
    for (const r of data.results) {
      if (r.feedback && (r.feedback.rating || r.feedback.expectedHours || r.feedback.note)) {
        feedbackByCourse[course].push(r);
      }
    }
  }
  return feedbackByCourse;
}

// ── Find latest pipeline run for a course ──
function findLatestRun(courseName) {
  const files = fs.readdirSync(PIPELINE_RUNS_DIR)
    .filter(f => f.endsWith('.json') && !f.startsWith('feedback'))
    .sort()
    .reverse();

  for (const file of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(PIPELINE_RUNS_DIR, file), 'utf-8'));
      if (data.course === courseName) return data;
    } catch (e) { continue; }
  }
  return null;
}

// ── Calibration (mirrors estimator.js — keep in sync) ──
// AUDIT: Duplicated from estimator.js. If calibration data diverges, tests
// won't match production behavior. Consider extracting to shared module.
const CALIBRATION_BY_ARCHETYPE = {
  'reading-heavy': [
    'Assignment names like "Capstone" or "Final Project" vary wildly — in lighter courses these may be short papers (1-3h), not multi-week research projects. Weight the description and rubric complexity over the name.',
    'Weekly quizzes in reading-heavy courses often represent the READING work, not just the quiz itself. If the syllabus mentions required reading/preparation tied to a quiz, include that time.',
    'Reflection or discipleship-style quizzes with no description are usually trivial (skipFromUI).',
  ],
  'balanced': [
    'For elective and low-credit courses (fitness, arts, life skills), default toward the lower end of each anchor range. A "Final Exam" in a 1-credit fitness course is not comparable to an exam in a 3-credit technical course.',
    'If the course has very few assignments, each one is likely simpler than it sounds — the course is lightweight by design.',
  ],
  'exam-centric': [
    'Tutorials and guided labs are typically on the lower end (~1h) even when they involve tool setup — students follow step-by-step instructions, not open-ended problem solving.',
    'Distinguish between exams that test memorization (shorter study) vs. application/problem-solving (longer study). Check the syllabus for clues.',
  ],
  'project-based': [
    'Large projects with rubrics should be estimated from the rubric criteria, not the project name. Count the distinct deliverables.',
  ],
  'math/problem-sets': [
    'Problem set time depends on problem count and difficulty, not the assignment name. A "Homework" with 5 proof problems is very different from one with 20 drill problems.',
  ],
};
const DEFAULT_CALIBRATION = 'Estimate based on the actual deliverables described, not the assignment name or grade weight. Course difficulty varies widely.';

function getCalibrationText(archetype) {
  const examples = CALIBRATION_BY_ARCHETYPE[archetype];
  if (!examples || examples.length === 0) return DEFAULT_CALIBRATION;
  return examples.map((ex, i) => `  ${i + 1}. ${ex}`).join('\n');
}

// ── Run pipeline for a course (reuses logic from run_full_pipeline.js) ──
const PROMPT_TEMPLATE = fs.readFileSync(
  path.join(process.cwd(), 'evals/run_full_pipeline.js'), 'utf-8'
).match(/const PROMPT_TEMPLATE = `([\s\S]*?)`;/)?.[1] || '';

const responseSchema = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      "assignmentTitle": { type: "STRING" },
      "realWork": { type: "STRING" },
      "estimatedHours": { type: "NUMBER" },
      "type": { type: "STRING", enum: ["study", "completion", "admin"] },
      "timeBlocks": {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: { "title": { type: "STRING" }, "hours": { type: "NUMBER" } },
          required: ["title", "hours"]
        }
      },
      "skipFromUI": { type: "BOOLEAN" }
    },
    required: ["assignmentTitle", "realWork", "estimatedHours", "type", "timeBlocks", "skipFromUI"]
  }
};

function trimSyllabusBoilerplate(text) {
  const markers = [
    'University Policies', 'Honor Code', 'Title IX',
    'Disability Accommodation', 'Campus Resources',
    'Student Resources', 'Academic Integrity',
    'Accessibility Services', 'Mental Health',
  ];
  let earliest = text.length;
  for (const marker of markers) {
    const idx = text.indexOf(marker);
    if (idx !== -1 && idx < earliest) earliest = idx;
  }
  return text.slice(0, earliest).trimEnd();
}

function buildAssignmentDetails(a, annotations) {
  const parts = [];
  if (a.description) parts.push(`Description:\n${a.description}\n`);
  if (a.rubric) {
    parts.push('Grading Rubric:');
    parts.push(`Title: ${a.rubric.title || 'N/A'} (Total Points: ${a.rubric.pointsPossible || 0})`);
    for (const crit of (a.rubric.criteria || [])) {
      parts.push(`- ${crit.description} (${crit.points} pts)`);
    }
  }
  if (annotations) {
    const titleLower = (a.name || a.title || '').trim().toLowerCase();
    const hint = annotations.get(titleLower);
    if (hint) {
      parts.push(`\n⚠ PREPROCESSOR NOTE: ${hint}`);
    }
  }
  return parts.join('\n');
}

async function runPipeline(courseName) {
  const courseFile = COURSE_FILES[courseName];
  if (!courseFile) return null;

  const coursePath = path.join(SCRAPE_DIR, courseFile);
  if (!fs.existsSync(coursePath)) return null;

  const courseData = JSON.parse(fs.readFileSync(coursePath, 'utf-8'));
  const syllabusText = trimSyllabusBoilerplate(courseData.syllabus?.text || '');
  const pp = preprocessCourse(courseData);

  const assignmentsList = pp.toEstimate.map((a, i) => {
    const title = a.name || a.title || 'Unknown';
    const details = buildAssignmentDetails(a, pp.annotations);
    return `\n--- ASSIGNMENT ${i + 1}: ${title} ---\n${details}`;
  }).join('\n');

  const prompt = PROMPT_TEMPLATE
    .replaceAll('{{batch_count}}', pp.toEstimate.length.toString())
    .replaceAll('{{course}}', courseName)
    .replaceAll('{{calibration}}', getCalibrationText(pp.archetype))
    .replaceAll('{{syllabus}}', syllabusText)
    .replaceAll('{{assignments_list}}', assignmentsList);

  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema,
      temperature: 0.1,
    },
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);
  const resp = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: controller.signal
  });
  clearTimeout(timeoutId);

  if (!resp.ok) throw new Error(`Gemini ${resp.status}: ${await resp.text()}`);
  const data = await resp.json();
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
  const llmResponse = JSON.parse(rawText);
  const expanded = expandSeriesResults(llmResponse, pp.seriesGroups, courseName);

  // Save run
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const courseSlug = courseName.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase().slice(0, 30);
  const outPath = path.join(PIPELINE_RUNS_DIR, `${courseSlug}_${timestamp}.json`);

  const dueDateLookup = {};
  for (const a of (courseData.assignments || [])) {
    const key = (a.name || a.title || '').trim().toLowerCase();
    if (a.dueDate) dueDateLookup[key] = a.dueDate;
  }

  const output = {
    course: courseName,
    timestamp: new Date().toISOString(),
    rawAssignmentCount: courseData.assignments?.length || 0,
    preprocessing: {
      archetype: pp.archetype,
      skippedCount: pp.autoSkipped.length,
      sentToLLMCount: pp.toEstimate.length,
      seriesCount: pp.seriesGroups.size,
    },
    llmResponse,
    expandedResults: expanded.map(r => {
      const title = r.originalTitle || r.assignmentTitle;
      const titleKey = (title || '').trim().toLowerCase();
      return {
        title, estimatedHours: r.estimatedHours, type: r.type,
        skipFromUI: r.skipFromUI, timeBlocks: r.timeBlocks,
        cloned: r._clonedFromSeries || false,
        dueDate: r.dueDate || dueDateLookup[titleKey] || null,
      };
    }),
  };

  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
  return output;
}

// ── Test assertions ──
function checkAssignment(actual, feedback) {
  const errors = [];
  const title = feedback.assignmentTitle;
  const fb = feedback.feedback;

  // Check time blocks all <= 3h
  for (const block of (actual.timeBlocks || [])) {
    if (block.hours > 3) {
      errors.push(`[${title}] Time block "${block.title}" is ${block.hours}h (max 3h)`);
    }
  }

  // Check time blocks sum to estimatedHours
  const blockSum = (actual.timeBlocks || []).reduce((s, b) => s + b.hours, 0);
  if (Math.abs(blockSum - actual.estimatedHours) > 0.01) {
    errors.push(`[${title}] Blocks sum to ${blockSum}h but estimatedHours is ${actual.estimatedHours}h`);
  }

  if (fb.rating === 'up') {
    // Thumbs up = current values are correct, assert they stay in range
    const expected = fb.expectedHours || feedback.estimatedHours;
    if (Math.abs(actual.estimatedHours - expected) > 0.5) {
      errors.push(`[${title}] Hours drifted: expected ~${expected}h, got ${actual.estimatedHours}h`);
    }

    // For thumbs-up, don't assert type or skipFromUI — the user approved the
    // hours, not necessarily the classification. Only check these when the user
    // explicitly sets acceptableTypes or expectedType via thumbs-down feedback.
  }

  if (fb.rating === 'down') {
    // Thumbs down = needs fixing. If expectedHours is set, check we moved toward it.
    if (fb.expectedHours !== null && fb.expectedHours !== undefined) {
      if (Math.abs(actual.estimatedHours - fb.expectedHours) > 0.5) {
        errors.push(`[${title}] Expected ~${fb.expectedHours}h, got ${actual.estimatedHours}h (needs fix)`);
      }
    }
    // Check expectedType if specified
    if (fb.expectedType && actual.type !== fb.expectedType) {
      errors.push(`[${title}] Expected type "${fb.expectedType}", got "${actual.type}" (needs fix)`);
    }
    // Check expectedSkipFromUI if specified
    if (fb.expectedSkipFromUI !== undefined && actual.skipFromUI !== fb.expectedSkipFromUI) {
      errors.push(`[${title}] Expected skipFromUI=${fb.expectedSkipFromUI}, got ${actual.skipFromUI} (needs fix)`);
    }
  }

  return errors;
}

// ── Main ──
async function main() {
  const checkOnly = process.argv.includes('--check-only');
  const feedbackByCourse = loadFeedback();
  const courses = Object.keys(feedbackByCourse);

  console.log(`\n  Regression Test Suite`);
  console.log(`  ${courses.length} courses with feedback, ${Object.values(feedbackByCourse).flat().length} test cases\n`);

  let totalPass = 0;
  let totalFail = 0;
  const allErrors = [];

  for (const course of courses) {
    const feedbackItems = feedbackByCourse[course];
    console.log(`  ── ${course} (${feedbackItems.length} assertions) ──`);

    let runData;
    if (checkOnly) {
      runData = findLatestRun(course);
      if (!runData) {
        console.log(`    SKIP: No pipeline run found\n`);
        continue;
      }
      console.log(`    Using latest run from ${runData.timestamp}`);
    } else {
      console.log(`    Running pipeline...`);
      try {
        runData = await runPipeline(course);
      } catch (e) {
        console.log(`    ERROR: ${e.message}\n`);
        allErrors.push(`[${course}] Pipeline error: ${e.message}`);
        continue;
      }
    }

    // Match feedback assignments to run results
    const allResults = [...(runData.llmResponse || []), ...(runData.expandedResults || [])];

    for (const fb of feedbackItems) {
      const title = fb.assignmentTitle;
      const actual = allResults.find(r =>
        (r.assignmentTitle || r.title || '').trim().toLowerCase() === title.trim().toLowerCase()
      );

      if (!actual) {
        // If we expected this to be skipped, "not found" means the preprocessor
        // correctly removed it — that's a PASS.
        if (fb.feedback?.rating === 'down' && fb.feedback?.expectedSkipFromUI === true) {
          console.log(`    PASS: ${title} (preprocessor-skipped as expected)`);
          totalPass++;
          continue;
        }
        const msg = `[${title}] Not found in results`;
        allErrors.push(msg);
        console.log(`    FAIL: ${msg}`);
        totalFail++;
        continue;
      }

      const errors = checkAssignment(actual, fb);
      if (errors.length === 0) {
        console.log(`    PASS: ${title} (${actual.estimatedHours}h, ${actual.type})`);
        totalPass++;
      } else {
        for (const e of errors) {
          console.log(`    FAIL: ${e}`);
          allErrors.push(e);
        }
        totalFail++;
      }
    }
    console.log('');
  }

  // Summary
  console.log(`  ══════════════════════════════════`);
  console.log(`  PASS: ${totalPass}  FAIL: ${totalFail}  TOTAL: ${totalPass + totalFail}`);
  if (allErrors.length > 0) {
    console.log(`\n  Failures:`);
    for (const e of allErrors) console.log(`    - ${e}`);
  }
  console.log('');

  process.exit(totalFail > 0 ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
