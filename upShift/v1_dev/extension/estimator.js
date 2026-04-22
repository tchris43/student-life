/**
 * estimator.js — Gemini estimation for the Momentum extension.
 * Calls the Momentum Worker (Cloudflare) which proxies to Gemini.
 * API key now lives as a Worker secret — no longer embedded here.
 *
 * PROMPT VERSION: v2.0 — 2026-03-19 — Simplified after adding preprocessor.
 *   Removed UNIVERSAL_ADMIN_PATTERNS (now in preprocessor.js).
 *   Removed profileCourse LLM call (now deterministic in preprocessor.js).
 *   Removed IMPORTANT OVERRIDE clause (preprocessor handles structural noise).
 *
 * Exports: estimateCourse(courseData, assignmentsToEstimate, archetype, onProgress)
 */

// ── Worker endpoint ─────────────────────────────────────────────────────
// AUDIT: Both values must be set before shipping. The token is scrapable from
// the extension by anyone determined — it only filters casual bots. Real
// protection is the Worker's prompt-shape enforcement (Option B, pending).
const MOMENTUM_WORKER_URL = 'https://momentum-estimator.tchris.workers.dev';
const MOMENTUM_CLIENT_TOKEN = '55cefe6ccd830e96146db212b6c47b0a74befcc48fe50e6d68896093953e57bb';

// Max concurrent requests (avoid rate limiting on free tier)
const MAX_CONCURRENCY = 6;
// Number of assignments to send to the LLM in a single prompt
const BATCH_SIZE = 12;

// ── JSON Schema ─────────────────────────────────────────────────────────

const responseSchema = {
    type: "ARRAY",
    description: "List of estimated assignments corresponding to the input batch",
    items: {
        type: "OBJECT",
        properties: {
            "assignmentTitle": {
                type: "STRING",
                description: "The title of the assignment exactly as provided in the prompt"
            },
            "realWork": {
                type: "STRING",
                description: "What is the primary physical/mental action? (e.g., 'Read Chapter 4' vs 'Take Exam')"
            },
            "estimatedHours": {
                type: "NUMBER",
                description: "Estimated total execution time in hours (rounded to 0.5)"
            },
            "type": {
                type: "STRING",
                enum: ["study", "completion", "admin"],
                description: "Classification of work: 'study' (prep), 'completion' (deliverable), 'admin' (quick form)"
            },
            "timeBlocks": {
                type: "ARRAY",
                description: "The estimated work broken down into 1-3 hour blocks. Must include assignment name.",
                items: {
                    type: "OBJECT",
                    properties: {
                        "title": { type: "STRING" },
                        "hours": { type: "NUMBER" }
                    },
                    required: ["title", "hours"]
                }
            },
            "skipFromUI": {
                type: "BOOLEAN",
                description: "Set to true if this is a minor administrative task, simple survey, or trivial quick check that doesn't need scheduling. Use the syllabus context to decide; NEVER true for high-stakes quizzes, exams, or major deliverables."
            }
        },
        required: ["assignmentTitle", "realWork", "estimatedHours", "type", "timeBlocks", "skipFromUI"]
    }
};

// ── Prompt Template ─────────────────────────────────────────────────────
// v2.0: Simplified. Preprocessor handles structural noise (attendance, hours, lectures).
// The LLM only sees real assignments that need effort estimation.
const PROMPT_TEMPLATE = `You are an Expert Academic Assistant who has helped many students succeed in these classes.

Your goal is to look at the following batch of {{batch_count}} assignments for the course "{{course}}" and, using the syllabus as context, determine the ACTUAL WORK required in order to help the students understand how much work they will need to put in and when.

COURSE TYPE: "{{archetype}}"

SYLLABUS CONTEXT (course structure, grading, assignment descriptions):
{{syllabus}}

NOTE: Administrative items (attendance, time logging, lecture placeholders) have already been filtered out. Every assignment below requires real student work.

ESTIMATION METHOD (for each assignment, follow these steps in order):
Step 1 — Identify deliverables: What concrete things must the student produce or submit? Base your estimate on the ACTUAL DELIVERABLES described, not the assignment name or grade weight. A "Capstone Project" in a light course may just be a short paper; a "Quiz" in a rigorous course may require hours of preparation.
Step 2 — Estimate time for an average student. Use these anchors:
  - Micro task (reading check, weekly quiz, simple survey): 0-0.5h. If under 30 minutes, set 'skipFromUI' to true. DO NOT set to true if it's a high-stakes quiz.
  - Quick task (short writing, simple homework): 0.5-1.5h
  - Medium task (essay draft, moderate problem set, weekly reading block): 1.5-3h
  - Large task (research paper, major exam study, large project): 3-5h+ (For exams, cap at 4-5 hours total. For large projects, cap at 10 hours unless the syllabus explicitly requires more.)
Step 3 — Sum = estimatedHours (round to nearest 0.5)
Step 4 — Create timeBlocks: Split the work into logical 1-3 hour chunks.
  Each block title MUST include the assignment name or identifier (e.g., "Assignment 1: Draft Section 1").
  If the syllabus specifies a fixed duration for this type of work, use that exact duration as a SINGLE block (do not split it).

CALIBRATION (real student feedback for this course type — use to calibrate your estimates):
{{calibration}}

ASSIGNMENTS TO ESTIMATE:
{{assignments_list}}

TASK:
Evaluate each assignment above. Return a JSON array of exactly {{batch_count}} objects.
`;


// ── Calibration Guidance ─────────────────────────────────────────────────
// AUDIT: These are generic structural guidelines, not course-specific examples.
// Future improvement: generate per-user calibration from their own feedback history.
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

// ── Context Builder ─────────────────────────────────────────────────────

/**
 * Build context from the scraped course data
 */
function extractCourseContext(courseData) {
    const courseName = courseData.course || 'Unknown Course';
    const syllabusText = (courseData.syllabus && courseData.syllabus.text) || '';

    // We already have dueDate from the scraper, so we don't need the LLM to find it.
    // We'll attach it locally after Gemini returns the batch.
    const assignments = (courseData.assignments || []).map(a => {
        const title = a.name || 'Unknown';
        let dueDate = a.dueDate || '';
        if (dueDate && dueDate.includes('T')) dueDate = dueDate.split('T')[0];

        // Build rubric text
        const parts = [];
        if (a.description) parts.push(`Description:\n${a.description}\n`);
        if (a.rubric) {
            parts.push('Grading Rubric:');
            parts.push(`Title: ${a.rubric.title || 'N/A'} (Total Points: ${a.rubric.pointsPossible || 0})`);
            for (const crit of (a.rubric.criteria || [])) {
                parts.push(`- ${crit.description} (${crit.points} pts)`);
            }
        }

        return {
            title,
            dueDate,
            details: parts.join('\n')
        };
    });

    return { courseName, syllabusText, assignments };
}

/**
 * Assemble the batched prompt for multiple assignments.
 */
function assembleBatchPrompt(batch, courseName, syllabusText, archetype) {
    let assignmentsListText = '';
    batch.forEach((a, idx) => {
        assignmentsListText += `\n--- ASSIGNMENT ${idx + 1}: ${a.title} ---\n`;
        assignmentsListText += `${a.details || '(No additional details or rubric provided)'}\n`;
    });

    return PROMPT_TEMPLATE
        .replaceAll('{{batch_count}}', batch.length.toString())
        .replaceAll('{{course}}', courseName)
        .replaceAll('{{archetype}}', archetype || 'balanced')
        .replaceAll('{{syllabus}}', syllabusText)
        .replaceAll('{{calibration}}', getCalibrationText(archetype || 'balanced'))
        .replaceAll('{{assignments_list}}', assignmentsListText);
}

// ── Gemini API Call ─────────────────────────────────────────────────────

async function callGeminiBatch(prompt) {
    const body = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: responseSchema,
            temperature: 0.1,
        },
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);

    try {
        const resp = await fetch(MOMENTUM_WORKER_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Momentum-Client': MOMENTUM_CLIENT_TOKEN,
            },
            body: JSON.stringify(body),
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!resp.ok) {
            let errText = await resp.text();
            // AUDIT: 403 here means the client token is wrong or not being sent.
            // 5xx means the Worker or Gemini upstream failed — check Worker logs.
            throw new Error(`Momentum Worker ${resp.status}: ${errText.slice(0, 200)}`);
        }

        const data = await resp.json();
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '[]';

        try {
            return JSON.parse(rawText);
        } catch {
            console.warn('Gemini returned invalid JSON somehow:', rawText.slice(0, 200));
            return [];
        }
    } catch (e) {
        clearTimeout(timeoutId);
        if (e.name === 'AbortError') {
            throw new Error('Gemini API timeout (45s limit exceeded)');
        }
        throw e;
    }
}

// ── Concurrency Limiter ─────────────────────────────────────────────────

async function runWithConcurrency(tasks, limit) {
    const results = [];
    const executing = new Set();

    for (const task of tasks) {
        const p = task().then(result => {
            executing.delete(p);
            return result;
        });
        executing.add(p);
        results.push(p);

        if (executing.size >= limit) {
            await Promise.race(executing);
        }
    }

    return Promise.all(results);
}

// ── Main Entry Point ────────────────────────────────────────────────────

/**
 * Estimate specific assignments in a course.
 * Expects preprocessor to have already filtered the assignments.
 *
 * @param {Object} courseData — Full course object (for syllabus context)
 * @param {Array} assignmentsToEstimate — Pre-filtered assignments from preprocessor
 * @param {string} archetype — Course archetype from preprocessor's detectArchetype()
 * @param {Function} onProgress — Callback(completed, total, title)
 * @param {Map} annotations — Preprocessor annotations keyed by lowercase title
 */
async function estimateCourse(courseData, assignmentsToEstimate, archetype = 'balanced', onProgress = null, annotations = new Map()) {
    const ctx = extractCourseContext(courseData);
    const total = assignmentsToEstimate.length;
    let completed = 0;

    // Map the titles into the format the prompter expects
    const targetAssignments = assignmentsToEstimate.map(a => {
        const parts = [];
        if (a.description) parts.push(`Description:\n${a.description}\n`);
        if (a.rubric) {
            parts.push('Grading Rubric:');
            parts.push(`Title: ${a.rubric.title || 'N/A'} (Total Points: ${a.rubric.pointsPossible || 0})`);
            for (const crit of (a.rubric.criteria || [])) {
                parts.push(`- ${crit.description} (${crit.points} pts)`);
            }
        }
        // Inject preprocessor annotations as hints for the LLM
        const titleLower = (a.name || a.title || '').trim().toLowerCase();
        const hint = annotations.get(titleLower);
        if (hint) {
            parts.push(`\n⚠ PREPROCESSOR NOTE: ${hint}`);
        }
        return {
            title: a.name || 'Unknown',
            dueDate: a.dueDate || a.due_at || null,
            details: parts.join('\n')
        };
    });

    // Split into batches
    const batches = [];
    for (let i = 0; i < targetAssignments.length; i += BATCH_SIZE) {
        batches.push(targetAssignments.slice(i, i + BATCH_SIZE));
    }

    const tasks = batches.map((batch, batchIdx) => {
        return async () => {
            const prompt = assembleBatchPrompt(batch, ctx.courseName, ctx.syllabusText, archetype);

            let parsedArray = [];
            try {
                parsedArray = await callGeminiBatch(prompt);
            } catch (e) {
                console.error(`Estimation batch ${batchIdx + 1} failed:`, e.message);
            }

            const batchResults = batch.map(assignment => {
                let parsed = parsedArray.find(p => p.assignmentTitle === assignment.title);

                if (!parsed && parsedArray.length === batch.length) {
                    const idx = batch.indexOf(assignment);
                    parsed = parsedArray[idx];
                }

                completed++;
                if (onProgress) onProgress(completed, total, assignment.title);

                const result = {
                    originalTitle: assignment.title,
                    courseName: ctx.courseName,
                    dueDate: assignment.dueDate,
                    error: parsed ? null : 'Estimation failed or missing from batch',
                };

                if (parsed) {
                    Object.assign(result, parsed);
                }

                return result;
            });

            return batchResults;
        };
    });

    const resultsGroups = await runWithConcurrency(tasks, MAX_CONCURRENCY);
    return resultsGroups.flat();
}

// Export for service worker
if (typeof self !== 'undefined') {
    self.estimateCourse = estimateCourse;
}

// Export for Node.js Testing
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { estimateCourse };
}
