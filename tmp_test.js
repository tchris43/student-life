const fs = require('fs');

// We simulate the environment
const code = fs.readFileSync('c:/Users/taych/projects/student-life/extension/estimator.js', 'utf8');
eval(code);

// We can just use the global fetch because node > 18 has fetch

async function run() {
    const courseData = {
        course: "Agentic Engineering",
        syllabus: {
            text: `
Agentic Engineering CS 260
Class schedule: 3 hour lectures every week.
Homework: There is 3 hours of homework per Lecture.
Attendance is required.
            `
        },
        assignments: [
            { name: "Lecture 1 (Attendance)", dueDate: "2026-03-10T00:00:00Z" },
            { name: "Lecture 1", description: "Read chapters 1 and 2, write a short agent." }
        ]
    };

    console.log("Fetching profile...");
    const profile = await estimateCourseProfile(courseData);
    console.log(JSON.stringify(profile, null, 2));

    console.log("Estimating assignments...");
    const result = await estimateCourse(courseData, courseData.assignments);
    console.log(JSON.stringify(result, null, 2));
}

run().catch(console.error);
