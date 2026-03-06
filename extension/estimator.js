/**
 * estimator.js — Gemini API estimation for UpShift extension.
 * Calls the Gemini REST API directly from the service worker.
 * API key is embedded — no server needed.
 *
 * Exports: estimateCourse(courseData)
 */

// ── API Key (embedded for zero-setup) ───────────────────────────────────
// TODO: Replace with your actual Gemini API key
const GEMINI_API_KEY = 'AIzaSyAkJd-FWKvA2utk1xPcVLnZydHBc8FktmM';
const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

// Max concurrent requests (avoid rate limiting on free tier)
const MAX_CONCURRENCY = 3;

// ── Prompt Template ─────────────────────────────────────────────────────
const PROMPT_TEMPLATE = `You are a former BYU student who has taken these classes.

Your goal is to look at the {{assignment_title}} assignment of {{course}} and using the syllabus and calendar as context, determine the ACTUAL WORK required in order to help the students this semester understand how much work they will need to put in and when. 

CALENDAR CONTEXT (due dates for all assignments in this course):
{{calendar}}

SYLLABUS CONTEXT (course structure, grading, assignment descriptions):
{{syllabus}}

RUBRIC (grading criteria — use this to understand what "done" looks like and how much work is required):
{{rubric}}

TASK:

1. Identify the 'realWork': What is the primary physical/mental action? (e.g., "Read Chapter 4" vs "Take Exam")

2. Estimate 'estimatedHours' using the ESTIMATION METHOD below.

3. Classify 'type': 'study' (preparation), 'completion' (it's the core deliverable), or 'admin' (quick form).

4. Logic Check: Skip quick quizzes, surveys, or minor admin tasks. Focus on the core learning or work.

5. Identify 'dueDate': Search the calendar for the specific assignment title ('{{assignment_title}}') and return in YYYY-MM-DD format.

ESTIMATION METHOD (follow these steps in order):

Step 1 — Identify deliverables: What concrete things must the student produce or submit?
Step 2 — Estimate execution time: For each deliverable, estimate the time for an average student. Use these anchors:
  - Quick task (short writing, simple exercise, config): 0.5-1h
  - Medium task (essay draft, moderate problem set, single feature): 1.5-2.5h
  - Large task (research paper, multi-part project, full integration): 3-4h
Step 3 — Add refinement buffer: Add 15% of the execution time for revisions and refinement.
Step 4 — Sum = estimatedHours (round to nearest 0.5)
Step 5 — Create timeBlocks: Split the work into 1-3 hour blocks. 
IMPORTANT: Each block title MUST include the assignment name or identifier so it is clear which class it belongs to (e.g., "{{assignment_title}}: Draft Section 1").

OUTPUT FORMAT:

Return ONLY valid JSON in this exact format:

{
  "realWork": "string",
  "estimatedHours": float,
  "type": "study | completion | admin",
  "timeBlocks": [
    { "title": "string", "hours": float }
  ],
  "dueDate": "YYYY-MM-DD",
  "skipFromUI": boolean
}

JSON RESPONSE:`;

// ── Context Builder ─────────────────────────────────────────────────────

/**
 * Build context from the scraped course data (same logic as context_builder.py)
 */
function extractCourseContext(courseData) {
    const courseName = courseData.course || 'Unknown Course';
    const syllabusText = (courseData.syllabus && courseData.syllabus.text) || '';
    const assignments = (courseData.assignments || []).map(a => {
        const title = a.name || 'Unknown';
        let dueDate = a.dueDate || '';
        if (dueDate && dueDate.includes('T')) dueDate = dueDate.split('T')[0];

        // Build rubric text
        const parts = [];
        if (a.description) parts.push(`### Description:\n${a.description}\n`);
        if (a.rubric) {
            parts.push('### Grading Rubric:');
            parts.push(`Title: ${a.rubric.title || 'N/A'} (Total Points: ${a.rubric.pointsPossible || 0})`);
            for (const crit of (a.rubric.criteria || [])) {
                parts.push(`- ${crit.description} (${crit.points} pts)`);
            }
        }

        return { title, dueDate, details: parts.join('\n') };
    });

    // Calendar overview
    const calendarLines = ['# Course Calendar Overview'];
    for (const a of assignments) {
        calendarLines.push(`- **${a.title}** (Due: ${a.dueDate || 'No Date'})`);
    }

    return {
        courseName,
        syllabusText,
        calendarText: calendarLines.join('\n'),
        assignments,
    };
}

/**
 * Assemble the prompt for a single assignment.
 */
function assemblePrompt(assignmentTitle, course, calendarText, syllabusText, rubricText) {
    return PROMPT_TEMPLATE
        .replaceAll('{{assignment_title}}', assignmentTitle)
        .replaceAll('{{course}}', course)
        .replaceAll('{{calendar}}', calendarText)
        .replaceAll('{{syllabus}}', syllabusText)
        .replaceAll('{{rubric}}', rubricText || '(No rubric provided)');
}

// ── Gemini API Call ─────────────────────────────────────────────────────

async function callGemini(prompt) {
    const body = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
        },
    };

    const resp = await fetch(GEMINI_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });

    if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`Gemini ${resp.status}: ${errText.slice(0, 200)}`);
    }

    const data = await resp.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '';

    try {
        return JSON.parse(rawText);
    } catch {
        console.warn('Gemini returned non-JSON:', rawText.slice(0, 200));
        return null;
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
 * Estimate all assignments in a scraped course.
 * @param {Object} courseData — output from scrapeCanvasCourse() or LS equivalent
 * @param {Function} onProgress — optional callback(current, total, title)
 * @returns {Array} analyzed assignments ready for the scheduler
 */
async function estimateCourse(courseData, onProgress = null) {
    const ctx = extractCourseContext(courseData);
    const total = ctx.assignments.length;

    let completed = 0;

    const tasks = ctx.assignments.map((assignment, idx) => {
        return async () => {
            const prompt = assemblePrompt(
                assignment.title,
                ctx.courseName,
                ctx.calendarText,
                ctx.syllabusText,
                assignment.details
            );

            let parsed = null;
            try {
                parsed = await callGemini(prompt);
            } catch (e) {
                console.error(`Estimation failed for "${assignment.title}":`, e.message);
            }

            completed++;
            if (onProgress) onProgress(completed, total, assignment.title);

            const result = {
                originalTitle: assignment.title,
                courseName: ctx.courseName,
                dueDate: assignment.dueDate,
                error: parsed ? null : 'Estimation failed',
            };

            if (parsed) {
                Object.assign(result, parsed);
            }

            return result;
        };
    });

    return runWithConcurrency(tasks, MAX_CONCURRENCY);
}

// Export for service worker
if (typeof self !== 'undefined') {
    self.estimateCourse = estimateCourse;
    self.GEMINI_API_KEY = GEMINI_API_KEY;
}
