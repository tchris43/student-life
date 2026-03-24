/**
 * eval_estimator.js — Evaluation harness for the upShift estimation prompt.
 *
 * Modes:
 *   --record   : Call Gemini live, save responses to snapshots/
 *   --live     : Call Gemini live, don't save snapshots
 *   --offline  : Use cached snapshots only (default). Warn if prompt changed.
 *   --test <id>: Run a single test case by ID
 *
 * Run from project root: node experiments/evals/eval_estimator.js [flags]
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { preprocessCourse } = require('../../extension/preprocessor.js');

// ── API Setup ────────────────────────────────────────────────────────────
const GEMINI_API_KEY = 'AIzaSyAkJd-FWKvA2utk1xPcVLnZydHBc8FktmM';
const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

// ── Prompt (must match estimator.js v2.0) ────────────────────────────────
const PROMPT_VERSION = 'v2.0';

const PROMPT_TEMPLATE = `You are an Expert Academic Assistant who has helped many students succeed in these classes.

Your goal is to look at the following batch of {{batch_count}} assignments for the course "{{course}}" and, using the syllabus as context, determine the ACTUAL WORK required in order to help the students understand how much work they will need to put in and when.

COURSE TYPE: "{{archetype}}"

SYLLABUS CONTEXT (course structure, grading, assignment descriptions):
{{syllabus}}

NOTE: Administrative items (attendance, time logging, lecture placeholders) have already been filtered out. Every assignment below requires real student work.

ESTIMATION METHOD (for each assignment, follow these steps in order):
Step 1 — Identify deliverables: What concrete things must the student produce or submit?
Step 2 — Estimate time for an average student. Use these anchors:
  - Micro task (reading check, weekly quiz, simple survey): 0-0.5h. If under 30 minutes, set 'skipFromUI' to true. DO NOT set to true if it's a high-stakes quiz.
  - Quick task (short writing, simple homework): 0.5-1.5h
  - Medium task (essay draft, moderate problem set, weekly reading block): 1.5-3h
  - Large task (research paper, major exam study, large project): 3-5h+ (For exams, cap at 4-5 hours total. For large projects, cap at 10 hours unless the syllabus explicitly requires more.)
Step 3 — Sum = estimatedHours (round to nearest 0.5)
Step 4 — Create timeBlocks: Split the work into logical 1-3 hour chunks.
  Each block title MUST include the assignment name or identifier (e.g., "Assignment 1: Draft Section 1").
  If the syllabus specifies a fixed duration for this type of work, use that exact duration as a SINGLE block (do not split it).

ASSIGNMENTS TO ESTIMATE:
{{assignments_list}}

TASK:
Evaluate each assignment above. Return a JSON array of exactly {{batch_count}} objects.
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

// ── Helpers ───────────────────────────────────────────────────────────────

function hashPrompt(prompt) {
    return crypto.createHash('sha256').update(prompt).digest('hex').slice(0, 16);
}

function assemblePrompt(courseName, syllabusText, profile, assignment) {
    const assignments = Array.isArray(assignment) ? assignment : [assignment];
    const archetype = profile?.archetype || 'balanced';

    const listText = assignments.map((a, i) =>
        `\n--- ASSIGNMENT ${i + 1}: ${a.title} ---\n${a.details || ''}\n`
    ).join('\n');

    return PROMPT_TEMPLATE
        .replaceAll('{{batch_count}}', assignments.length.toString())
        .replaceAll('{{course}}', courseName)
        .replaceAll('{{archetype}}', archetype)
        .replaceAll('{{syllabus}}', syllabusText)
        .replaceAll('{{assignments_list}}', listText);
}

// ── Snapshot I/O ─────────────────────────────────────────────────────────

const SNAPSHOTS_DIR = path.join(process.cwd(), 'experiments/evals/snapshots');

function ensureSnapshotsDir() {
    if (!fs.existsSync(SNAPSHOTS_DIR)) fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
}

function snapshotPath(testCaseId) {
    return path.join(SNAPSHOTS_DIR, `${testCaseId}.json`);
}

function readSnapshot(testCaseId) {
    const p = snapshotPath(testCaseId);
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, 'utf-8'));
}

function writeSnapshot(testCaseId, data) {
    ensureSnapshotsDir();
    fs.writeFileSync(snapshotPath(testCaseId), JSON.stringify({
        testCaseId,
        model: GEMINI_MODEL,
        promptVersion: PROMPT_VERSION,
        timestamp: new Date().toISOString(),
        ...data,
    }, null, 2));
}

// ── Gemini API Call ──────────────────────────────────────────────────────

async function callGeminiLive(prompt) {
    const body = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
            responseMimeType: 'application/json',
            responseSchema,
            temperature: 0.1,
        },
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    try {
        const resp = await fetch(GEMINI_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal
        });

        clearTimeout(timeoutId);
        if (!resp.ok) throw new Error(`Gemini ${resp.status}`);
        const data = await resp.json();
        return data.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
    } catch (e) {
        clearTimeout(timeoutId);
        if (e.name === 'AbortError') throw new Error('Gemini API timeout (30s)');
        throw e;
    }
}

// ── Scoring ──────────────────────────────────────────────────────────────

function compareHours(expected, actual) {
    const diff = Math.abs(expected - actual);
    const percentDiff = diff / (expected || 0.1);
    return percentDiff <= 0.25 || diff <= 1.0;
}

function calculateScore(expected, actual) {
    const expectedList = Array.isArray(expected) ? expected : [expected];
    const actualList = Array.isArray(actual) ? actual : [actual];

    let totalScore = 0;
    let maxScore = 0;
    let feedback = [];

    expectedList.forEach((exp, i) => {
        const act = actualList[i] || { skipFromUI: !exp.skipFromUI, estimatedHours: -1, timeBlocks: [] };
        maxScore += 3;

        if (exp.skipFromUI === act.skipFromUI) {
            totalScore += 1;
        } else {
            feedback.push(`[${exp.assignmentTitle}] skipFromUI: expected ${exp.skipFromUI}, got ${act.skipFromUI}`);
        }

        if (compareHours(exp.estimatedHours, act.estimatedHours)) {
            totalScore += 1;
        } else {
            feedback.push(`[${exp.assignmentTitle}] Hours: expected ~${exp.estimatedHours}, got ${act.estimatedHours}`);
        }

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
                feedback.push(`[${exp.assignmentTitle}] Block hours sum: ${actualTotalBlockHours}, total estimate: ${act.estimatedHours}`);
            }
            if (enforceStrictBlockCount && !blockCountMatch) {
                feedback.push(`[${exp.assignmentTitle}] Block count: expected ${expectedBlockCount}, got ${actualBlockCount}`);
            }
        }
    });

    return { score: totalScore, maxScore, passed: totalScore === maxScore, feedback };
}

// ── CLI Arg Parsing ──────────────────────────────────────────────────────

function parseArgs() {
    const args = process.argv.slice(2);
    const flags = {
        mode: 'offline', // default: use snapshots
        targetTest: null,
    };

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--record') flags.mode = 'record';
        else if (args[i] === '--live') flags.mode = 'live';
        else if (args[i] === '--offline') flags.mode = 'offline';
        else if (args[i] === '--test' && args[i + 1]) { flags.targetTest = args[++i]; }
    }

    return flags;
}

// ── Runner ───────────────────────────────────────────────────────────────

async function runEvals() {
    const flags = parseArgs();
    const startTime = Date.now();

    console.log(`\n  upShift Estimator Eval — Prompt ${PROMPT_VERSION} — Mode: ${flags.mode}\n`);

    const dataPath = path.join(process.cwd(), 'experiments/evals/golden_dataset.json');
    const dataset = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));

    const testCases = flags.targetTest
        ? dataset.cases.filter(c => c.id === flags.targetTest)
        : dataset.cases;

    if (testCases.length === 0) {
        console.log(`  No test cases found matching '${flags.targetTest}'`);
        return;
    }

    let totalPassed = 0;
    let reportMarkdown = `# AI Estimator Eval Report\nPrompt: ${PROMPT_VERSION} | Date: ${new Date().toLocaleString()} | Mode: ${flags.mode}\n\n`;
    const perCaseScores = {};

    for (const testCase of testCases) {
        // ── Build preprocessing context from test case ──
        const inputAssignments = Array.isArray(testCase.input.assignment)
            ? testCase.input.assignment
            : [testCase.input.assignment];

        // Build a fake courseData object for the preprocessor
        const fakeCourseData = {
            course: testCase.input.courseName,
            syllabus: { text: testCase.input.syllabusText },
            assignments: inputAssignments.map(a => ({
                name: a.title,
                description: a.details || '',
                category: a.category || 'Assignments',
                points: a.points ?? 10,
                type: a.type || ['online_upload'],
                published: true,
            })),
        };

        const preprocessResult = preprocessCourse(fakeCourseData);
        const preprocessingSummary = {
            rawInput: fakeCourseData.assignments.map(a => ({ name: a.name, category: a.category, points: a.points, type: a.type })),
            toEstimate: preprocessResult.toEstimate.map(a => a.name),
            autoSkipped: preprocessResult.autoSkipped.map(s => ({ title: s.originalTitle, reason: s.realWork })),
            seriesGroups: [...preprocessResult.seriesGroups.entries()].map(([k, g]) => ({ key: k, count: g.count, representative: g.representative.name })),
            archetype: preprocessResult.archetype,
        };

        // ── Build prompt from the assignments that survived preprocessing ──
        // For eval purposes, we still send ALL input assignments to the LLM
        // (the golden dataset tests LLM behavior, not preprocessing).
        // But we record what the preprocessor would have done.
        const prompt = assemblePrompt(
            testCase.input.courseName,
            testCase.input.syllabusText,
            testCase.input.profile,
            testCase.input.assignment
        );
        const promptHash = hashPrompt(prompt);

        let rawResponse;
        let source;

        try {
            if (flags.mode === 'offline') {
                const snap = readSnapshot(testCase.id);
                if (!snap) {
                    console.log(`  SKIP  ${testCase.id} — no snapshot (run --record first)`);
                    reportMarkdown += `## SKIP — \`${testCase.id}\`\nNo snapshot available.\n\n`;
                    continue;
                }
                if (snap.promptHash !== promptHash) {
                    console.log(`  WARN  ${testCase.id} — prompt changed since snapshot (hash: ${snap.promptHash} → ${promptHash})`);
                }
                rawResponse = snap.rawResponse;
                source = 'snapshot';
            } else {
                console.log(`  API   ${testCase.id}...`);
                rawResponse = await callGeminiLive(prompt);
                source = 'live';
                if (flags.mode === 'record') {
                    writeSnapshot(testCase.id, {
                        promptHash,
                        preprocessing: preprocessingSummary,
                        prompt,
                        rawResponse,
                    });
                }
            }

            const actualOutput = JSON.parse(rawResponse);
            const actualArray = Array.isArray(actualOutput) ? actualOutput : [actualOutput];

            const evalResult = calculateScore(testCase.expected, actualArray);
            const icon = evalResult.passed ? 'PASS' : 'FAIL';
            console.log(`  ${icon}  ${testCase.id} (${evalResult.score}/${evalResult.maxScore}) [${source}]`);

            perCaseScores[testCase.id] = { score: evalResult.score, max: evalResult.maxScore };
            if (evalResult.passed) totalPassed++;

            reportMarkdown += `## ${icon} — \`${testCase.id}\`\n`;
            if (evalResult.feedback.length > 0) {
                reportMarkdown += `${evalResult.feedback.map(f => '- ' + f).join('\n')}\n`;
            }
            reportMarkdown += `\n`;

        } catch (e) {
            console.log(`  ERR   ${testCase.id} — ${e.message}`);
            reportMarkdown += `## ERR — \`${testCase.id}\`\n${e.message}\n\n`;
        }
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    const summary = `**Score: ${totalPassed}/${testCases.length} passed** (${elapsed}s, ${flags.mode})`;
    console.log(`\n  ${summary}\n`);

    // Write latest report
    const reportsDir = path.join(process.cwd(), 'experiments/evals/reports');
    if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir, { recursive: true });

    const reportPath = path.join(reportsDir, 'latest_eval.md');
    fs.writeFileSync(reportPath, `${summary}\n\n${reportMarkdown}`);

    // Append to eval history JSONL
    const historyPath = path.join(reportsDir, 'eval_history.jsonl');
    const historyEntry = {
        timestamp: new Date().toISOString(),
        promptVersion: PROMPT_VERSION,
        model: GEMINI_MODEL,
        mode: flags.mode,
        totalCases: testCases.length,
        passedCases: totalPassed,
        elapsedSeconds: parseFloat(elapsed),
        scores: perCaseScores,
    };
    fs.appendFileSync(historyPath, JSON.stringify(historyEntry) + '\n');

    console.log(`  Report: ${reportPath}`);
    console.log(`  History: ${historyPath}`);
}

runEvals();
