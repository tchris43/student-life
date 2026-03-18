const fs = require('fs');

// Load global variables from estimator.js
const estimatorCode = fs.readFileSync('./estimator.js', 'utf8');
eval(estimatorCode);

async function checkArchetypeAndSkip() {
    const courseData = {
        course: "Agentic Engineering 501",
        syllabus: {
            text: `
                COURSE OVERVIEW:
                This is a heavy lecture-based course. Expect to spend 3 hours of focused study/work per lecture.
                
                GRADING & ASSIGNMENTS:
                - There are weekly lectures. You must attend and synthesis the material.
                - Canvas holds the course readings. Each week I will post 5 separate PDF reading pages to Canvas.
                - You do not turn in the reading pages, they are just materials. The only real work is the "Lecture Synthesis" submission due on Fridays.
            `
        },
        assignments: [
            { name: "Lecture Synthesis - Week 1", description: "Submit your 3 hour synthesis notes.", points: 10 },
            { name: "Required Reading: Page 1 intro", description: "Read this PDF", points: 0 },
            { name: "Required Reading: Page 2 background", description: "Read this PDF", points: 0 },
            { name: "Required Reading: Page 3 methods", description: "Read this PDF", points: 0 },
            { name: "Required Reading: Page 4 results", description: "Read this PDF", points: 0 },
            { name: "Required Reading: Page 5 conclusion", description: "Read this PDF", points: 0 },
        ]
    };

    console.log("1. Generating Profile...");
    const profile = await estimateCourseProfile(courseData);

    console.log("\n--- EXTRACTED COURSE PROFILE ---");
    console.log(JSON.stringify(profile, null, 2));

    console.log("\n2. Estimating Assignments...");
    const results = await estimateCourse(courseData, courseData.assignments, profile);

    console.log("\n--- ESTIMATION RESULTS ---");
    results.forEach(r => {
        console.log(`\nTitle: ${r.originalTitle}`);
        console.log(`SkipFromUI: ${r.skipFromUI} (Reason: ${r.realWork})`);
        console.log(`Hours: ${r.estimatedHours}`);
    });
}

checkArchetypeAndSkip();
