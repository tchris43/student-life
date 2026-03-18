const fs = require('fs');
const vm = require('vm');

const code = fs.readFileSync('estimator.js', 'utf8');
vm.runInThisContext(code);

async function testPipelineBug() {
    const rawAssignment = {
        name: "Test HW",
        dueDate: "2026-03-10T11:59:00Z",
        description: "Just a test"
    };

    const courseData = {
        course: "CS 101",
        assignments: [rawAssignment],
        syllabus: { text: "Placeholder" }
    };

    // Override the actual gemini call so we don't need network
    global.callGeminiBatch = async function (prompt) {
        return [{
            assignmentTitle: "Test HW",
            realWork: "Test HW",
            estimatedHours: 2,
            type: "completion",
            timeBlocks: [{ title: "Test HW", hours: 2 }],
            skipFromUI: false
        }];
    };

    global.estimateCourseProfile = async function () {
        return { archetype: "Unknown", intensityMultiplier: 1.0 };
    };

    console.log("Mocking passed data...");
    const results = await estimateCourse(courseData, [rawAssignment]);

    console.log("Resulting Object from Estimator:");
    console.log(JSON.stringify(results[0], null, 2));

    if (!results[0].dueDate) {
        console.log("\n❌ BUG IDENTIFIED: dueDate was undefined after estimation!");
    } else {
        console.log("\n✅ dueDate survived!");
    }
}

testPipelineBug();
