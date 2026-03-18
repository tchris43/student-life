import fs from 'fs';
import path from 'path';
import { estimateCourse } from '../../extension/estimator.js';
import { generateBlueprint } from '../../extension/scheduler.js';

async function runPipeline() {
    console.log("🚀 Starting Headless End-to-End Pipeline test...");

    // 1. Load Dummy Canvas Data
    // We will just construct a mock object here instead of reading from file for simplicity.
    const mockCourseData = {
        course: "CS 260 - Web Programming",
        syllabus: { text: "Heavy building and coding course. We build a large React project." },
        assignments: [
            {
                name: "React Quiz",
                dueDate: "2026-03-12T23:59:00Z",
                description: "Short 5 question multiple choice quiz."
            },
            {
                name: "React Project: Startup Login",
                dueDate: "2026-03-13T23:59:00Z",
                description: "Build the login page using JWT and Bcrypt.",
                rubric: { title: "Login Page", pointsPossible: 100, criteria: [{ description: "Works", points: 100 }] }
            }
        ]
    };

    console.log(`\n📦 Loaded Canvas Data for: ${mockCourseData.course}`);
    console.log(`   Found ${mockCourseData.assignments.length} assignments.`);

    // 2. Run Estimator (Hits Gemini)
    console.log(`\n🧠 Sending to Gemini for Estimation... (Please wait ~3 seconds)`);
    console.time('Gemini Time');

    let finalAssignments;
    try {
        finalAssignments = await estimateCourse(mockCourseData, mockCourseData.assignments, null, (completed, total, title) => {
            console.log(`   -> Estimated: ${title} (${completed}/${total})`);
        });
    } catch (e) {
        console.error("💥 Gemini Failed:", e);
        process.exit(1);
    }

    console.timeEnd('Gemini Time');

    console.log("Saving final assignments to disk...");
    fs.writeFileSync('test_out.json', JSON.stringify(finalAssignments, null, 2));

    // 3. Run Scheduler
    console.log(`\n🗓️ Running Scheduler Algorithm...`);
    // Pass Monday so it behaves deterministically
    const mockToday = new Date('2026-03-09T12:00:00Z');
    const blueprint = generateBlueprint(finalAssignments, mockToday);

    // 4. Output the beautiful terminal calendar
    console.log('\n=============================================');
    console.log('🗓️ FINAL SCHEDULE BLUEPRINT');
    console.log('=============================================\n');

    let totalBlocks = 0;
    Object.keys(blueprint).forEach(date => {
        console.log(`[ ${date} ]`);
        blueprint[date].forEach(block => {
            totalBlocks++;
            const squeezeMark = block.squeezedHours > 0 ? ` ⚠️ (Dropped ${block.squeezedHours}h)` : '';
            console.log(`   └─ [${block.hours}h] ${block.task} ${squeezeMark}`);
        });
        console.log('');
    });

    if (totalBlocks === 0) {
        console.log("   (No tasks scheduled. Check if skipFromUI triggered or dates were in the past.)");
    }

    console.log('=============================================');
    console.log(`✅ Pipeline Complete.`);
}

runPipeline();
