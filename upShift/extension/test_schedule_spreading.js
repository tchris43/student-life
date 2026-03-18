const fs = require('fs');

// Create a mock DOM/self environment for the script
global.self = global;

// Load the scheduler code
const code = fs.readFileSync('scheduler.js', 'utf8');
eval(code);

// Mock a future date (e.g., next Friday)
const today = new Date();
const nextFriday = new Date(today);
nextFriday.setDate(today.getDate() + 5);

// Create a mock multi-block task (e.g., 9 hours total -> 3 parts)
const mockData = [
    {
        id: "mock1",
        task: "Huge Research Paper",
        originalTitle: "Research Paper",
        courseName: "CS 260",
        dueDate: nextFriday.toISOString(),
        estimatedHours: 9.0, // This will be split into 3x 3.0h blocks by pre-processor
    }
];

console.log("=== RUNNING SCHEDULER ===");
const blueprint = generateBlueprint(mockData);

console.log("\n=== BLUEPRINT OUTPUT ===");
for (const [dateStr, tasks] of Object.entries(blueprint)) {
    console.log(`\n📅 ${dateStr}:`);
    tasks.forEach(t => {
        console.log(`  - [${t.course}] ${t.original} (Part ${t.blockIndex}/${t.totalBlocks}): ${t.hours}h`);
    });
}
