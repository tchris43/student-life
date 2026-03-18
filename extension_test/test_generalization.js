const fs = require('fs');

// We need to load global variables from estimator.js
const estimatorCode = fs.readFileSync('./estimator.js', 'utf8');

// Using a dangerous eval here just for quick testing without altering module.exports
eval(estimatorCode);

async function runTest() {
    const courseData = {
        course: "CS 450 - Computer Networking",
        syllabus: {
            text: "This is a rigorous project-based networking course. There is a lot of coding in C. The final grade is based on 4 large projects. We also have simple weekly reading checks."
        },
        assignments: [
            {
                name: "Reading Check 1",
                description: "Did you read the syllabus? 5 points.",
                dueDate: "2026-03-15T00:00:00Z"
            },
            {
                name: "Final Quiz (Proctored, 2 Hours)",
                description: "Cumulative quiz on Chapters 1-10. Worth 20% of the grade.",
                dueDate: "2026-04-20T00:00:00Z"
            },
            {
                name: "Project 1: Reliable Transport Protocol",
                description: "Build a reliable transport protocol over UDP. This is a very large project that requires significant design and testing. Worth 15% of the grade.",
                dueDate: "2026-03-30T00:00:00Z"
            }
        ]
    };

    console.log("Starting estimation test...");

    // Instead of full estimateCourse, let's just use estimateCourseProfile and estimateCourse
    try {
        const assignmentsToEstimate = courseData.assignments;
        const finalResults = await estimateCourse(courseData, assignmentsToEstimate);

        fs.writeFileSync('test_output.json', JSON.stringify(finalResults, null, 2));
        console.log("Wrote test_output.json");
    } catch (e) {
        console.error(e);
    }
}

runTest();
