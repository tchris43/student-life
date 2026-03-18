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

// Universal admin patterns that apply to ALL courses (can be overridden by course-specific rules)
const UNIVERSAL_ADMIN_PATTERNS = [
    { titlePattern: 'homework hours', forceSkipFromUI: true },
    { titlePattern: 'log hours', forceSkipFromUI: true },
    { titlePattern: 'report hours', forceSkipFromUI: true },
    { titlePattern: 'interview questions', forceSkipFromUI: true },
    { titlePattern: 'attendance', forceSkipFromUI: true },
    { titlePattern: 'participation', forceSkipFromUI: true },
    { titlePattern: 'time log', forceSkipFromUI: true },
    { titlePattern: 'hour submission', forceSkipFromUI: true },
    { titlePattern: 'reflection survey', forceSkipFromUI: true },
];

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

const courseProfileSchema = {
    type: "OBJECT",
    properties: {
        "archetype": {
            type: "STRING",
            enum: ["reading-heavy", "project-based", "exam-centric", "lab/studio", "math/problem-sets", "balanced"],
            description: "The dominant learning style and deliverable type of the course."
        },
        "intensityMultiplier": {
            type: "NUMBER",
            description: "Difficulty multiplier from 0.8 (easy) to 1.5 (very intense) based on level, tone, and workload."
        },
        "flags": {
            type: "OBJECT",
            properties: {
                "isGroupProjectHeavy": { type: "BOOLEAN", description: "Are large portions of the grade based on team work?" },
                "hasDiscussionBoards": { type: "BOOLEAN", description: "Does the course use weekly discussion board posts and replies?" },
                "isSelfPaced": { type: "BOOLEAN", description: "Is this course primarily self-paced or independent study?" }
            }
        },
        "ruleOverrides": {
            type: "ARRAY",
            description: "A list of explicit workload or grading rules extracted from the syllabus. Used to override generic LLM estimation if an assignment title matches the pattern.",
            items: {
                type: "OBJECT",
                properties: {
                    "titlePattern": { type: "STRING", description: "A simple lowercase substring to match against assignment titles (e.g., 'lecture', 'reading check', 'attendance', 'participation')." },
                    "forceHours": { type: "NUMBER", description: "If the syllabus explicitly states how long this takes or how many hours should be allocated, set it here. Optional." },
                    "forceSkipFromUI": { type: "BOOLEAN", description: "Set to true if this pattern represents an administration bucket, attendance grade, or filler that requires no actual work outside class. Optional." }
                },
                required: ["titlePattern"]
            }
        }
    },
    required: ["archetype", "intensityMultiplier", "flags"]
};

// ── Prompt Template ─────────────────────────────────────────────────────
const PROMPT_TEMPLATE = `You are an Expert Academic Assistant who has helped many students succeed in these classes.

Your goal is to look at the following batch of {{batch_count}} assignments for the course "{{course}}" and, using the syllabus as context, determine the ACTUAL WORK required in order to help the students understand how much work they will need to put in and when.

COURSE PROFILE:
This is a "{{archetype}}" course. The intensity multiplier is {{intensityMultiplier}}x. Use this to scale your effort estimations up or down based on the baseline difficulty.

SYLLABUS CONTEXT (course structure, grading, assignment descriptions):
{{syllabus}}

ESTIMATION METHOD (for each assignment, follow these steps in order):
Step 1 — Identify deliverables: What concrete things must the student produce or submit? (IMPORTANT: Do NOT include literal class attendance, lecture time, or in-class labs in your estimates. If an assignment is strictly attendance, a lecture placeholder, or a meta-task like "Log Hours", "Report Time", or "Attendance Survey", MUST set 'skipFromUI' to true and estimateHours to 0.5, EVEN IF the syllabus says these activities are for credit. If an item is clearly a reading page or informational PDF with 0 points, MUST set 'skipFromUI' to true and estimateHours to 0.5).
Step 2 — Estimate BASE time: For each deliverable, estimate the time for an average student. Use these anchors (scale these with the intensity multiplier):
  - Micro task (reading check, weekly quiz, simple survey): 0-0.5h. If under 30 minutes, set 'skipFromUI' to true. DO NOT set to true if it's a high-stakes quiz.
  - Quick task (short writing, simple homework): 0.5-1.5h
  - Medium task (essay draft, moderate problem set, weekly reading block): 1.5-3h
    - Large task (research paper, major exam study, large project): 3-5h+ (CRITICAL: For exams, strictly cap base time at 4-5 hours total NO MATTER how many chapters there are. For large projects, final estimatedHours MUST NOT exceed 10 hours unless the syllabus explicitly requires more.)
Step 3 — Sum = estimatedHours (round to nearest 0.5)
Step 4 — Create timeBlocks: Split the work into logical 1-3 hour chunks.
IMPORTANT OVERRIDE: If the syllabus specifies an explicit fixed duration for this assignment pattern (for example, 'homework is 3 hours per lecture/section'), create a SINGLE time block with that exact duration and DO NOT split it into multiple smaller blocks.
IMPORTANT: Each block title MUST include the assignment name or identifier so it is clear which class it belongs to (e.g., "Assignment 1: Draft Section 1").

ASSIGNMENTS TO ESTIMATE:
{{assignments_list}}

TASK:
Evaluate each of the assignments listed above using the syllabus context and the estimation method. 
Return a JSON array containing exactly {{batch_count}} objects, one for each assignment. The JSON schema constraints must be strictly followed.
`;

const COURSE_PROFILE_PROMPT_TEMPLATE = `You are an academic advisor. Analyze the following course syllabus and provide a high-level course profile.

COURSE NAME: {{course}}

SYLLABUS:
{{syllabus}}

TASK:
Identify the course archetype, a general intensity multiplier, and any structural edge-case flags (like whether it's group project heavy, uses discussion boards, or is self-paced). 
Also, extract any explicit workload or grading rules into the 'ruleOverrides' array. Prioritize explicit hour rules over generic estimation whenever they are stated in the syllabus.
If the syllabus says each homework/lecture section requires a fixed amount of work (for example, 3 hours), add a specific rule like { titlePattern: 'homework', forceHours: 3 } and, when applicable, additional specific patterns such as '3d homework'.
If there are 'Attendance', 'Participation', 'Homework Hours', 'Log Hours', or similar reporting-only submission buckets that aren't actual work, add rules with forceSkipFromUI: true.
Return the profile strict to the requested JSON schema.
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
function assembleBatchPrompt(batch, courseName, syllabusText, profile) {
    let assignmentsListText = '';
    batch.forEach((a, idx) => {
        assignmentsListText += `\n--- ASSIGNMENT ${idx + 1}: ${a.title} ---\n`;
        assignmentsListText += `${a.details || '(No additional details or rubric provided)'}\n`;
    });

    return PROMPT_TEMPLATE
        .replaceAll('{{batch_count}}', batch.length.toString())
        .replaceAll('{{course}}', courseName)
        .replaceAll('{{archetype}}', profile.archetype || 'balanced')
        .replaceAll('{{intensityMultiplier}}', (profile.intensityMultiplier || 1.0).toString())
        .replaceAll('{{syllabus}}', syllabusText)
        .replaceAll('{{assignments_list}}', assignmentsListText);
}

// ── Gemini API Call ─────────────────────────────────────────────────────

async function profileCourse(courseName, syllabusText) {
    if (!syllabusText || syllabusText.length < 50) {
        return {
            archetype: "balanced",
            intensityMultiplier: 1.0,
            flags: { isGroupProjectHeavy: false, hasDiscussionBoards: false, isSelfPaced: false }
        };
    }

    const prompt = COURSE_PROFILE_PROMPT_TEMPLATE
        .replaceAll('{{course}}', courseName)
        .replaceAll('{{syllabus}}', syllabusText);

    const body = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: courseProfileSchema,
            temperature: 0.1,
        },
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);

    try {
        const resp = await fetch(GEMINI_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!resp.ok) {
            console.warn(`Gemini Profile Failed: ${resp.status}`);
            return { archetype: "balanced", intensityMultiplier: 1.0, flags: {} };
        }

        const data = await resp.json();
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';

        try {
            const profile = JSON.parse(rawText);
            profile.flags = profile.flags || {};
            return profile;
        } catch {
            return { archetype: "balanced", intensityMultiplier: 1.0, flags: {} };
        }
    } catch (e) {
        clearTimeout(timeoutId);
        console.warn(`Gemini Profile Timeout/Error: ${e.message}`);
        return { archetype: "balanced", intensityMultiplier: 1.0, flags: {} };
    }
}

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
        const resp = await fetch(GEMINI_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!resp.ok) {
            let errText = await resp.text();
            throw new Error(`Gemini ${resp.status}: ${errText.slice(0, 200)}`);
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
 * High-level profiling of a course syllabus.
 */
async function estimateCourseProfile(courseData) {
    const ctx = extractCourseContext(courseData);
    const profile = await profileCourse(ctx.courseName, ctx.syllabusText);
    console.log("Course Profile Generated:", profile);
    return profile;
}

/**
 * Estimate specific assignments in a course.
 * @param {Object} courseData — Full course object
 * @param {Array} assignmentsToEstimate — Subset of assignments needing estimation
 * @param {Object} profile — Pre-computed course profile (optional)
 * @param {Function} onProgress — Callback
 */
async function estimateCourse(courseData, assignmentsToEstimate, profile = null, onProgress = null) {
    const ctx = extractCourseContext(courseData);
    const total = assignmentsToEstimate.length;
    let completed = 0;

    // Use existing profile or generate fresh
    const courseProfile = profile || await estimateCourseProfile(courseData);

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
        return {
            title: a.name || 'Unknown',
            dueDate: a.dueDate || a.due_at || null,
            details: parts.join('\n')
        };
    });

    // Separate assignments into those that need LLM estimation vs those that can be auto-skipped
    const needsEstimation = [];
    const autoSkipped = [];

    targetAssignments.forEach(a => {
        // Simple heuristic: If it explicitly has a rubric with 0 points possible, it's likely a reading page/info post.
        const isZeroPoint = a.details.includes('Total Points: 0');

        if (isZeroPoint) {
            autoSkipped.push({
                originalTitle: a.title,
                assignmentTitle: a.title,
                courseName: ctx.courseName,
                dueDate: a.dueDate,
                realWork: "Informational Reading / 0 Point Item",
                estimatedHours: 0.5,
                type: "study",
                timeBlocks: [{ title: a.title + ": Read PDF", hours: 0.5 }],
                skipFromUI: true,
                error: null
            });
        } else {
            needsEstimation.push(a);
        }
    });

    // Split assignments needing estimating into chunks
    const batches = [];
    for (let i = 0; i < needsEstimation.length; i += BATCH_SIZE) {
        batches.push(needsEstimation.slice(i, i + BATCH_SIZE));
    }

    const tasks = batches.map((batch, batchIdx) => {
        return async () => {
            const prompt = assembleBatchPrompt(batch, ctx.courseName, ctx.syllabusText, courseProfile);

            let parsedArray = [];
            try {
                parsedArray = await callGeminiBatch(prompt);
            } catch (e) {
                console.error(`Estimation batch ${batchIdx + 1} failed:`, e.message);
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

    // Flatten array of batch-arrays into single array of assignments, then add back the auto-skipped ones
    let finalAssignments = resultsGroups.flat();
    finalAssignments = finalAssignments.concat(autoSkipped);

    // --- Post-Processing: Apply Universal + Course-Specific Rules ---
    finalAssignments.forEach(result => {
        if (!result.error && result.estimatedHours !== undefined) {
            const allRules = [
                ...UNIVERSAL_ADMIN_PATTERNS,
                ...(courseProfile.ruleOverrides || [])
            ];

            allRules.forEach(rule => {
                if (rule.titlePattern && result.originalTitle.toLowerCase().includes(rule.titlePattern.toLowerCase())) {
                    if (typeof rule.forceHours === 'number') {
                        result.estimatedHours = rule.forceHours;
                        result.timeBlocks = [{ title: result.originalTitle, hours: rule.forceHours }];
                        result.skipFromUI = false;
                    }
                    if (rule.forceSkipFromUI === true) {
                        result.skipFromUI = true;
                        result.timeBlocks = [];
                        result.estimatedHours = 0;
                    }
                }
            });
        }
    });

    return finalAssignments;
}

// Export for service worker
if (typeof self !== 'undefined') {
    self.estimateCourse = estimateCourse;
    self.estimateCourseProfile = estimateCourseProfile;
    self.GEMINI_API_KEY = GEMINI_API_KEY;
}

// Export for Node.js Testing
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { estimateCourse, estimateCourseProfile };
}
