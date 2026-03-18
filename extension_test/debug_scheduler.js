const fs = require('fs');
const vm = require('vm');

// Load scheduler.js into this context so we have raw access to internal functions
const code = fs.readFileSync('scheduler.js', 'utf8');
vm.runInThisContext(code);

// --- TEST SETTINGS ---
// The assignment from the scraper:
const MOCK_ASSIGNMENT = {
    id: "test1",
    originalTitle: "Test Assignment",
    courseName: "CS 101",
    dueDate: "2026-03-10T11:59:00", // E.g., Due tonight
    estimatedHours: 2.5
};

// Test different due date formats typical of Canvas/Learning Suite
const testDates = [
    "2026-03-09T05:59:00.000Z", // Canvas midnight GMT
    "2026-03-10T23:59:00",      // LS end of day
    "2026-03-09T00:00:00"       // Canvas exact 12am 
];

console.log('Today:', new Date().toISOString());
console.log('---------------------------------');

testDates.forEach((rawDate) => {
    console.log(`\nTEST INPUT: ${rawDate}`);
    const data = [{ ...MOCK_ASSIGNMENT, dueDate: rawDate }];
    const blueprint = generateBlueprint(data);

    // Check if it was placed or filtered
    const datesPlaced = Object.keys(blueprint);
    if (datesPlaced.length === 0) {
        console.log('Result: ❌ DROPPED (Filtered as Past-Due)');
    } else {
        console.log(`Result: ✅ PLACED on ${datesPlaced[0]}`);
        console.log(JSON.stringify(blueprint, null, 2));
    }
});
