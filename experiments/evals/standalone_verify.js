
const https = require('https');

const GEMINI_API_KEY = 'AIzaSyAkJd-FWKvA2utk1xPcVLnZydHBc8FktmM';
const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_URL = `/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
const GEMINI_HOST = 'generativelanguage.googleapis.com';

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
  - Large task (research paper, major exam study, large project): 3-5h+ (CRITICAL: For exams, strictly cap base time at 4-5 hours total NO MATTER how many chapters there are. For large projects, cap total base time across all components to 8-10 hours max.)
Step 3 — Sum = estimatedHours (round to nearest 0.5)
Step 4 — Create timeBlocks: Split the work into logical 1-3 hour chunks. 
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

const syllabusText = `Lecture attendance is required. The maximum grade you can earn in the class is capped by how many lectures you attend... Homework: Each lecture has an associated homework assignment. Your homework has two parts: Complete the required tasks. Work at least 3 hours on the course material.`;

const assignments = [
    { title: "Lecture 5", details: "Description:\nAttend the lecture." },
    { title: "Homework: Lecture 5", details: "Description:\nComplete the required tasks and study course material." },
    { title: "Log Hours: Lecture 5", details: "Description:\nPlease report how many hours you spent on the assignment. 3 hours is full credit." }
];

function performRequest(options, postData) {
    return new Promise((resolve, reject) => {
        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => { resolve(data); });
        });
        req.on('error', (e) => { reject(e); });
        req.write(postData);
        req.end();
    });
}

async function runVerification() {
    console.log("🚀 Starting verification with manual HTTPS check...");

    const assignmentsList = assignments.map((a, i) => `${i + 1}. ${a.title}\n${a.details}`).join('\n\n');

    let prompt = PROMPT_TEMPLATE
        .replace("{{batch_count}}", assignments.length)
        .replace("{{batch_count}}", assignments.length)
        .replace("{{batch_count}}", assignments.length)
        .replace("{{course}}", "Agentic Engineering")
        .replace("{{archetype}}", "project-based")
        .replace("{{intensityMultiplier}}", "1.0")
        .replace("{{syllabus}}", syllabusText)
        .replace("{{assignments_list}}", assignmentsList);

    const postData = JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
            responseMimeType: "application/json",
            responseSchema: responseSchema
        }
    });

    const options = {
        hostname: GEMINI_HOST,
        path: GEMINI_URL,
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Content-Length': postData.length
        }
    };

    try {
        console.log("📡 Sending request to Gemini...");
        const responseData = await performRequest(options, postData);
        console.log("📥 Response received. Parsing...");

        const json = JSON.parse(responseData);
        if (json.error) {
            console.error("Gemini Error:", json.error);
            return;
        }

        const text = json.candidates[0].content.parts[0].text;
        const results = JSON.parse(text);

        console.log("\n--- RESULTS ---\n");
        results.forEach(res => {
            console.log(`Assignment: ${res.assignmentTitle}`);
            console.log(`- Real Work: ${res.realWork}`);
            console.log(`- Hours: ${res.estimatedHours}`);
            console.log(`- Skip from UI: ${res.skipFromUI}`);
            console.log(`- TimeBlocks: ${JSON.stringify(res.timeBlocks)}`);
            console.log("------------------\n");
        });

        const totalHoursVisible = results.filter(r => !r.skipFromUI).reduce((sum, r) => sum + r.estimatedHours, 0);
        console.log(`Total Visible Hours: ${totalHoursVisible} (Target: 3.0)`);

        if (totalHoursVisible === 3) {
            console.log("\n✅ SUCCESS: Only 3 hours are visible. Double-counting is handled.");
        } else {
            console.log(`\n❌ FAILURE: Found ${totalHoursVisible} hours visible.`);
        }

    } catch (e) {
        console.error("Script Error:", e);
    }
}

runVerification();
