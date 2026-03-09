/**
 * estimator.js — Gemini API estimation for UpShift extension.
 * Calls the Gemini REST API directly from the service worker.
 * API key is embedded — no server needed.
 *
 * Exports: estimateCourse(courseData)
 */

// ── API Key (embedded for zero-setup) ───────────────────────────────────
const GEMINI_API_KEY = 'AIzaSyAkJd-FWKvA2utk1xPcVLnZydHBc8FktmM';
const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

// Max concurrent requests (avoid rate limiting on free tier)
const MAX_CONCURRENCY = 3;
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
                description: "Set to true if this is a minor admin task, simple survey, or quick quiz that shouldn't take up schedule blocks."
            }
        },
        required: ["assignmentTitle", "realWork", "estimatedHours", "type", "timeBlocks", "skipFromUI"]
    }
};

// ── Prompt Template ─────────────────────────────────────────────────────
const PROMPT_TEMPLATE = `You are a former BYU student who has taken these classes.

Your goal is to look at the following batch of {{batch_count}} assignments for the course "{{course}}" and, using the syllabus as context, determine the ACTUAL WORK required in order to help the students this semester understand how much work they will need to put in and when.

SYLLABUS CONTEXT (course structure, grading, assignment descriptions):
{{syllabus}}

ESTIMATION METHOD (for each assignment, follow these steps in order):
Step 1 — Identify deliverables: What concrete things must the student produce or submit?
Step 2 — Estimate execution time: For each deliverable, estimate the time for an average student. Use these anchors:
  - Quick task (short writing, simple exercise, config): 0.5-1h
  - Medium task (essay draft, moderate problem set, single feature): 1.5-2.5h
  - Large task (research paper, multi-part project, full integration): 3-4h
Step 3 — Add refinement buffer: Add 15% of the execution time for revisions and refinement.
Step 4 — Sum = estimatedHours (round to nearest 0.5)
Step 5 — Create timeBlocks: Split the work into 1-3 hour blocks. 
IMPORTANT: Each block title MUST include the assignment name or identifier so it is clear which class it belongs to (e.g., "Assignment 1: Draft Section 1").

ASSIGNMENTS TO ESTIMATE:
{{assignments_list}}

TASK:
Evaluate each of the assignments listed above using the syllabus context and the estimation method. 
Return a JSON array containing exactly {{batch_count}} objects, one for each assignment. The JSON schema constraints must be strictly followed.
`;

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
function assembleBatchPrompt(batch, courseName, syllabusText) {
    let assignmentsListText = '';
    batch.forEach((a, idx) => {
        assignmentsListText += \`\n--- ASSIGNMENT \${idx + 1}: \${a.title} ---\n\`;
        assignmentsListText += \`\${a.details || '(No additional details or rubric provided)'}\n\`;
    });

    return PROMPT_TEMPLATE
        .replaceAll('{{batch_count}}', batch.length.toString())
        .replaceAll('{{course}}', courseName)
        .replaceAll('{{syllabus}}', syllabusText)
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

    const resp = await fetch(GEMINI_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });

    if (!resp.ok) {
        let errText = await resp.text();
        throw new Error(\`Gemini \${resp.status}: \${errText.slice(0, 200)}\`);
    }

    const data = await resp.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '[]';

    try {
        return JSON.parse(rawText);
    } catch {
        console.warn('Gemini returned invalid JSON somehow:', rawText.slice(0, 200));
        return [];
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
 * Estimate all assignments in a scraped course in batches.
 * @param {Object} courseData — output from scrapeCanvasCourse() or LS equivalent
 * @param {Function} onProgress — optional callback(current, total)
 * @returns {Array} analyzed assignments ready for the scheduler
 */
async function estimateCourse(courseData, onProgress = null) {
    const ctx = extractCourseContext(courseData);
    const total = ctx.assignments.length;
    let completed = 0;

    // Split assignments into chunks
    const batches = [];
    for (let i = 0; i < ctx.assignments.length; i += BATCH_SIZE) {
        batches.push(ctx.assignments.slice(i, i + BATCH_SIZE));
    }

    const tasks = batches.map((batch, batchIdx) => {
        return async () => {
            const prompt = assembleBatchPrompt(batch, ctx.courseName, ctx.syllabusText);

            let parsedArray = [];
            try {
                parsedArray = await callGeminiBatch(prompt);
            } catch (e) {
                console.error(\`Estimation batch \${batchIdx + 1} failed:\`, e.message);
            }

            // Map the results back to the original assignments
            const batchResults = batch.map(assignment => {
                // Find matching result from Gemini (it might have slightly modified the title)
                let parsed = parsedArray.find(p => p.assignmentTitle === assignment.title);
                
                // If it missed the explicit title but returned the right number of items, fallback to index
                if (!parsed && parsedArray.length === batch.length) {
                    const idx = batch.indexOf(assignment);
                    parsed = parsedArray[idx];
                }

                completed++;
                if (onProgress) onProgress(completed, total, assignment.title);

                const result = {
                    originalTitle: assignment.title,
                    courseName: ctx.courseName,
                    dueDate: assignment.dueDate, // Attaching the local due date!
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

    // Run batches concurrently (e.g. 3 network requests at once)
    const resultsGroups = await runWithConcurrency(tasks, MAX_CONCURRENCY);
    
    // Flatten array of batch-arrays into single array of assignments
    return resultsGroups.flat();
}

// Export for service worker
if (typeof self !== 'undefined') {
    self.estimateCourse = estimateCourse;
    self.GEMINI_API_KEY = GEMINI_API_KEY;
}
