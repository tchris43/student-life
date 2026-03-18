// run this from the project root: `node experiments/evals/eval_estimator.js`
import fs from 'fs';
import path from 'path';

// ── Universal Admin Patterns (copied from estimator.js for post-processing) ─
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

// ── API Setup (Replicating estimator.js logic) ─────────────────────────
const GEMINI_API_KEY = 'AIzaSyAkJd-FWKvA2utk1xPcVLnZydHBc8FktmM';
const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

// ── Prompt Templates (Copy of current estimator logic for testing) ─────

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

function assemblePrompt(courseName, syllabusText, profile, assignment) {
    const isArray = Array.isArray(assignment);
    const assignments = isArray ? assignment : [assignment];

    const listText = assignments.map((a, i) => `\n--- ASSIGNMENT ${i + 1}: ${a.title} ---\n${a.details || ''}\n`).join('\n');

    return PROMPT_TEMPLATE
        .replaceAll('{{batch_count}}', assignments.length.toString())
        .replaceAll('{{course}}', courseName)
        .replaceAll('{{archetype}}', profile.archetype || 'balanced')
        .replaceAll('{{intensityMultiplier}}', (profile.intensityMultiplier || 1.0).toString())
        .replaceAll('{{syllabus}}', syllabusText)
        .replaceAll('{{assignments_list}}', listText);
}

async function callGemini(prompt) {
    const body = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: responseSchema,
            temperature: 0.1,
        },
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 second timeout

    try {
        const resp = await fetch(GEMINI_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!resp.ok) { throw new Error(`Gemini ${resp.status}`); }
        const data = await resp.json();
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
        const parsed = JSON.parse(rawText);
        return Array.isArray(parsed) ? parsed : [parsed];
    } catch (e) {
        clearTimeout(timeoutId);
        if (e.name === 'AbortError') {
            throw new Error('Gemini API timeout (30s limit exceeded)');
        }
        throw e;
    }
}

// ── Eval Framework Math ────────────────────────────────────────────────

function compareHours(expected, actual) {
    // We allow a 25% margin of error on the hours or absolute diff of 1 hour
    const diff = Math.abs(expected - actual);
    const percentDiff = diff / (expected || 0.1);
    return percentDiff <= 0.25 || diff <= 1.0;
}

function calculateScore(expected, actual) {
    const isArray = Array.isArray(expected);
    const expectedList = isArray ? expected : [expected];
    const actualList = Array.isArray(actual) ? actual : [actual];

    let totalScore = 0;
    let maxScore = 0;
    let feedback = [];

    expectedList.forEach((exp, i) => {
        const act = actualList[i] || { skipFromUI: !exp.skipFromUI, estimatedHours: -1, timeBlocks: [] };
        maxScore += 3;

        // 1. Did it skip correctly?
        if (exp.skipFromUI === act.skipFromUI) {
            totalScore += 1;
        } else {
            feedback.push(`[${exp.assignmentTitle}] skipFromUI Mismatch: Expected ${exp.skipFromUI}, got ${act.skipFromUI}.`);
        }

        // 2. Are hours reasonable?
        if (compareHours(exp.estimatedHours, act.estimatedHours)) {
            totalScore += 1;
        } else {
            feedback.push(`[${exp.assignmentTitle}] Hours Mismatch: Expected ~${exp.estimatedHours}, got ${act.estimatedHours}.`);
        }

        // 3. Are time blocks logical?
        const actualTotalBlockHours = act.timeBlocks?.reduce((sum, b) => sum + b.hours, 0) || 0;
        const expectedBlockCount = Array.isArray(exp.timeBlocks) ? exp.timeBlocks.length : null;
        const actualBlockCount = Array.isArray(act.timeBlocks) ? act.timeBlocks.length : 0;
        const enforceStrictBlockCount = exp.strictBlockCount === true;

        const blockHoursMatch = Math.abs(act.estimatedHours - actualTotalBlockHours) <= 0.5;
        const blockCountMatch = expectedBlockCount === null ? true : expectedBlockCount === actualBlockCount;
        const blockCountRequirementMet = enforceStrictBlockCount ? blockCountMatch : true;

        if (blockHoursMatch && blockCountRequirementMet) {
            totalScore += 1;
        } else {
            if (!blockHoursMatch) {
                feedback.push(`[${exp.assignmentTitle}] TimeBlock hours mismatch: Blocks sum to ${actualTotalBlockHours}, but total estimate is ${act.estimatedHours}.`);
            }
            if (enforceStrictBlockCount && !blockCountMatch) {
                feedback.push(`[${exp.assignmentTitle}] TimeBlock count mismatch: Expected ${expectedBlockCount} blocks, got ${actualBlockCount}.`);
            }
        }
    });

    return { score: totalScore, maxScore, passed: totalScore === maxScore, feedback };
}

// ── Runner ─────────────────────────────────────────────────────────────

async function runEvals() {
    console.log("🚀 Starting Estimator Eval Harness...");
    const dataPath = path.join(process.cwd(), 'experiments/evals/golden_dataset.json');
    const dataset = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));

    // Check for cherry-picking arg
    const testArgIndex = process.argv.indexOf('--test');
    let targetTest = null;
    if (testArgIndex !== -1 && process.argv.length > testArgIndex + 1) {
        targetTest = process.argv[testArgIndex + 1];
        console.log(`🎯 Cherry-picking single test: ${targetTest}`);
    }

    const testCases = targetTest
        ? dataset.cases.filter(c => c.id === targetTest)
        : dataset.cases;

    if (testCases.length === 0) {
        console.log(`❌ No test cases found matching '${targetTest}'`);
        return;
    }

    let totalPassed = 0;
    let reportMarkdown = `# AI Estimator Evaluation Report\nDate: ${new Date().toLocaleString()}\n\n`;

    const results = [];
    for (const testCase of testCases) {
        console.log(`⏳ Evaluating: ${testCase.id}...`);

        try {
            const prompt = assemblePrompt(
                testCase.input.courseName,
                testCase.input.syllabusText,
                testCase.input.profile,
                testCase.input.assignment
            );

            console.log(`📡 Sending prompt to Gemini...`);
            const actualOutput = await callGemini(prompt);
            console.log(`📥 Received response from Gemini.`);

            // Apply post-processing rules (mirrors production pipeline)
            const ruleOverrides = testCase.input.profile?.ruleOverrides || [];
            const allRules = [...UNIVERSAL_ADMIN_PATTERNS, ...ruleOverrides];
            actualOutput.forEach(result => {
                allRules.forEach(rule => {
                    if (rule.titlePattern && result.assignmentTitle.toLowerCase().includes(rule.titlePattern.toLowerCase())) {
                        if (typeof rule.forceHours === 'number') {
                            result.estimatedHours = rule.forceHours;
                            result.timeBlocks = [{ title: result.assignmentTitle, hours: rule.forceHours }];
                            result.skipFromUI = false;
                        }
                        if (rule.forceSkipFromUI === true) {
                            result.skipFromUI = true;
                            result.timeBlocks = [];
                            result.estimatedHours = 0;
                        }
                    }
                });
            });

            const evalResult = calculateScore(testCase.expected, actualOutput);
            console.log(`🎯 Evaluated score: ${evalResult.score}/${evalResult.maxScore}`);

            const statusIcon = evalResult.passed ? '✅ PASS' : '❌ FAIL';
            results.push({ testCase, success: true, evalResult, actualOutput, statusIcon });

        } catch (e) {
            console.error(`💥 Error running ${testCase.id}:`, e.message);
            results.push({ testCase, success: false, error: e });
        }
    }

    console.log(`\n✅ Finished running evals.`);

    for (const result of results) {
        const { testCase, success } = result;

        if (success) {
            const { evalResult, actualOutput, statusIcon } = result;
            if (evalResult.passed) totalPassed++;

            console.log(`${statusIcon} (${evalResult.score}/${evalResult.maxScore}) - ${testCase.id}`);

            // Build Markdown Report
            reportMarkdown += `## ${statusIcon} - \`${testCase.id}\`\n\n`;
            if (evalResult.feedback.length > 0) {
                reportMarkdown += `**Feedback:**\n${evalResult.feedback.map(f => '- ' + f).join('\n')}\n\n`;
            }

            const expArray = Array.isArray(testCase.expected) ? testCase.expected : [testCase.expected];
            const actArray = Array.isArray(actualOutput) ? actualOutput : [actualOutput];

            const expHours = expArray.reduce((sum, e) => sum + (e.estimatedHours || 0), 0);
            const actHours = actArray.reduce((sum, a) => sum + (a.estimatedHours || 0), 0);
            const expSkip = expArray.every(e => e.skipFromUI) ? 'true' : (expArray.some(e => e.skipFromUI) ? 'partial' : 'false');
            const actSkip = actArray.every(a => a.skipFromUI) ? 'true' : (actArray.some(a => a.skipFromUI) ? 'partial' : 'false');

            reportMarkdown += `### Diff (Expected vs Actual Hours/Skips)\n`;
            reportMarkdown += `| Metric | Expected | Actual |\n|---|---|---|\n`;
            reportMarkdown += `| **Hours (Sum)** | ${expHours} | ${actHours} |\n`;
            reportMarkdown += `| **Skip (All)** | ${expSkip} | ${actSkip} |\n\n`;

            reportMarkdown += `**Actual Response Generated:**\n\`\`\`json\n${JSON.stringify(actualOutput, null, 2)}\n\`\`\`\n\n`;
        } else {
            const { error } = result;
            reportMarkdown += `## 💥 ERROR - \`${testCase.id}\`\n\`\`\`\n${error.message}\n\`\`\`\n\n`;
        }
    }

    const summary = `\n---\n**Final Score: ${totalPassed} / ${testCases.length} Passed**\n`;
    reportMarkdown = summary + reportMarkdown;

    // Write report
    const reportPath = path.join(process.cwd(), 'experiments/evals/reports/latest_eval.md');
    fs.writeFileSync(reportPath, reportMarkdown);
    console.log(`\n📄 Report generated at: ${reportPath}`);
}

runEvals();
