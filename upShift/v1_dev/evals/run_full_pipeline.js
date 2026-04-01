/**
 * run_full_pipeline.js — Run the full preprocess → estimate → expand pipeline
 * on a real scraped course JSON file.
 *
 * Usage: node evals/run_full_pipeline.js <path-to-course-json>
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { preprocessCourse, expandSeriesResults } = require('../extension/preprocessor.js');

// ── Gemini Config (same as estimator.js) ─────────────────────────────────
const GEMINI_API_KEY = 'AIzaSyAkJd-FWKvA2utk1xPcVLnZydHBc8FktmM';
const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

const PROMPT_TEMPLATE = `You are an expert at estimating student workload for university courses.

Your goal is to look at the following batch of {{batch_count}} assignments for the course "{{course}}" and, using the syllabus as context, determine the ACTUAL WORK required in order to help the students understand how much work they will need to put in and when.

NOTE: Administrative items (attendance, time logging, lecture placeholders) have already been filtered out. Every assignment below requires real student work.

OUTPUT SCHEMA:
Return a JSON array of exactly {{batch_count}} objects matching this schema:
{
  "assignmentTitle": "exact assignment name",
  "realWork": "brief description of the actual deliverables",
  "estimatedHours": 3.0,
  "type": "completion | study | admin",
  "timeBlocks": [{ "title": "Assignment 1: Build the app", "hours": 1.5 }],
  "skipFromUI": false
}

Type definitions:
  - "completion": Student must produce and submit a deliverable (code, essay, project, homework).
  - "study": Preparation with no graded deliverable (exam review, practice quiz, reading).
  - "admin": Course logistics (setup, surveys, enrollment tasks).

ESTIMATION METHOD (for each assignment, follow these steps in order):
Step 1 — Identify deliverables: What concrete things must the student produce or submit? Base your estimate on the ACTUAL DELIVERABLES described, not the assignment name or grade weight. A "Capstone Project" in a light course may just be a short paper; a "Quiz" in a rigorous course may require hours of preparation.
Step 2a — Check for syllabus-stated hours FIRST. If the syllabus explicitly states how long a category of work should take (e.g., "3 hours per homework", "expect 2 hours of reading per week"), use that number as the estimate. Do not override it with the anchors below.
Step 2b — Otherwise, estimate using these anchors for a prepared student — not the fastest possible, not the struggling case:
  - Micro task (reading check, weekly quiz, simple survey): 0-0.5h. If the estimated time is 30 minutes or less, set 'skipFromUI' to true UNLESS it is a high-stakes or graded quiz worth significant points.
  - Quick task (short writing, simple homework): 0.5-1.5h
  - Medium task (essay draft, moderate problem set, weekly reading block): 1.5-3h
  - Large task (research paper, major exam study, large project): 3-5h+ (For exams, cap at 4-5 hours total. For large projects, cap at 10 hours unless the syllabus explicitly requires more.)
  - Retakeable quizzes: If a quiz is retakeable/unlimited attempts AND its content overlaps with an exam, treat it as "study" type (0.5-1h). These function as self-assessment tools, not just a checkbox.
Step 3 — Sum = estimatedHours (round to nearest 0.5)
Step 4 — Create timeBlocks: Split the work into logical 1-3 hour chunks.
  Each block title MUST include the assignment name or identifier (e.g., "Assignment 1: Draft Section 1").
  If the syllabus specifies a fixed duration for this type of work, use that exact duration as a SINGLE block (do not split it).
  IMPORTANT: The sum of all timeBlock hours MUST equal estimatedHours exactly.

CALIBRATION (real student feedback for this course type — use to calibrate your estimates):
{{calibration}}

SYLLABUS CONTEXT (course structure, grading, assignment descriptions):
{{syllabus}}

ASSIGNMENTS TO ESTIMATE:
{{assignments_list}}

TASK:
Evaluate each assignment above using the estimation method and return the JSON array described in the output schema.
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

/** Strip university boilerplate from syllabus (Honor Code, Title IX, etc.) */
function trimSyllabusBoilerplate(text) {
    // Cut at the earliest boilerplate section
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

async function callGemini(prompt) {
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
    return data.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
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
    // Inject preprocessor annotations as hints for the LLM
    if (annotations) {
        const titleLower = (a.name || a.title || '').trim().toLowerCase();
        const hint = annotations.get(titleLower);
        if (hint) {
            parts.push(`\n⚠ PREPROCESSOR NOTE: ${hint}`);
        }
    }
    return parts.join('\n');
}

async function run() {
    const inputPath = process.argv[2];
    if (!inputPath) {
        console.log('Usage: node evals/run_full_pipeline.js <path-to-course-json>');
        process.exit(1);
    }

    const courseData = JSON.parse(fs.readFileSync(inputPath, 'utf-8'));
    const courseName = courseData.course || 'Unknown';
    const syllabusText = trimSyllabusBoilerplate(courseData.syllabus?.text || '');

    console.log(`\n  Course: ${courseName}`);
    console.log(`  Raw assignments: ${courseData.assignments?.length || 0}`);

    // ── Step 1: Preprocess ──
    const pp = preprocessCourse(courseData);
    console.log(`  Archetype: ${pp.archetype}`);
    console.log(`  Auto-skipped: ${pp.autoSkipped.length}`);
    console.log(`  To estimate: ${pp.toEstimate.length}`);
    console.log(`  Series groups: ${pp.seriesGroups.size}`);

    // ── Step 2: Build prompt ──
    const assignmentsList = pp.toEstimate.map((a, i) => {
        const title = a.name || a.title || 'Unknown';
        const details = buildAssignmentDetails(a, pp.annotations);
        return `\n--- ASSIGNMENT ${i + 1}: ${title} ---\n${details}`;
    }).join('\n');

    const prompt = PROMPT_TEMPLATE
        .replaceAll('{{batch_count}}', pp.toEstimate.length.toString())
        .replaceAll('{{course}}', courseName)
        .replaceAll('{{syllabus}}', syllabusText)
        .replaceAll('{{assignments_list}}', assignmentsList);

    // ── Step 3: Call Gemini ──
    console.log(`\n  Calling Gemini (${pp.toEstimate.length} items)...`);
    const rawResponse = await callGemini(prompt);
    const llmResponse = JSON.parse(rawResponse);
    console.log(`  Got ${llmResponse.length} results from LLM`);

    // ── Step 4: Expand series ──
    const expanded = expandSeriesResults(llmResponse, pp.seriesGroups, courseName);
    console.log(`  Expanded to ${expanded.length} total results`);

    // ── Build title→dueDate lookup from original assignments ──
    const dueDateLookup = {};
    for (const a of (courseData.assignments || [])) {
        const key = (a.name || a.title || '').trim().toLowerCase();
        if (a.dueDate) dueDateLookup[key] = a.dueDate;
    }

    // ── Save output ──
    const outDir = path.join(process.cwd(), 'evals/pipeline_runs');
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const courseSlug = courseName.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase().slice(0, 30);
    const outPath = path.join(outDir, `${courseSlug}_${timestamp}.json`);

    const output = {
        course: courseName,
        timestamp: new Date().toISOString(),
        rawAssignmentCount: courseData.assignments?.length || 0,
        preprocessing: {
            archetype: pp.archetype,
            skippedCount: pp.autoSkipped.length,
            sentToLLMCount: pp.toEstimate.length,
            seriesCount: pp.seriesGroups.size,
            autoSkipped: pp.autoSkipped.map(s => ({ title: s.originalTitle, reason: s.realWork })),
            toEstimate: pp.toEstimate.map(a => ({ name: a.name, category: a.category, points: a.points })),
            seriesGroups: [...pp.seriesGroups.entries()].map(([k, g]) => ({
                key: k, count: g.count, representative: g.representative.name
            })),
        },
        prompt,
        llmResponse,
        expandedResults: expanded.map(r => {
            const title = r.originalTitle || r.assignmentTitle;
            const titleKey = (title || '').trim().toLowerCase();
            return {
                title,
                estimatedHours: r.estimatedHours,
                type: r.type,
                skipFromUI: r.skipFromUI,
                timeBlocks: r.timeBlocks,
                cloned: r._clonedFromSeries || false,
                dueDate: r.dueDate || dueDateLookup[titleKey] || null,
            };
        }),
    };

    fs.writeFileSync(outPath, JSON.stringify(output, null, 2));

    // Save the full prompt as input.txt for easy inspection
    fs.writeFileSync(path.join(outDir, 'input.txt'), prompt);

    // Write latest.js for auto-load in pipeline_viewer.html
    const latestJs = `window.__PIPELINE_LATEST = ${JSON.stringify(output, null, 2)};`;
    fs.writeFileSync(path.join(outDir, 'latest.js'), latestJs);

    console.log(`\n  Saved: ${outPath}`);

    // ── Print summary ──
    console.log('\n  ── Results ──');
    for (const r of llmResponse) {
        const blocks = r.timeBlocks?.map(b => `${b.hours}h`).join(' + ') || 'none';
        const skip = r.skipFromUI ? ' [SKIP]' : '';
        console.log(`  ${r.assignmentTitle}: ${r.estimatedHours}h (${r.type}) [${blocks}]${skip}`);
    }
    console.log('');
}

run().catch(e => { console.error(e); process.exit(1); });
