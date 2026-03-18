const test = require('node:test');
const assert = require('node:assert');
const { generateBlueprint } = require('../extension/scheduler.js');

test('Basic scheduling of a single task', (t) => {
    // Mock "Today" as Monday, March 9, 2026 at 12:00 PM (10 hours left, cap 8)
    const mockToday = new Date('2026-03-09T12:00:00Z');

    // Assignment due on Wednesday
    const data = [{
        id: "task1",
        originalTitle: "Read Chapter 1",
        courseName: "History 101",
        dueDate: "2026-03-11T23:59:00Z", // Due Wednesday
        timeBlocks: [
            { title: "Read Chapter 1", hours: 2.0 }
        ]
    }];

    const blueprint = generateBlueprint(data, mockToday);

    // Should place exactly one block on Tuesday
    assert.deepStrictEqual(Object.keys(blueprint), ['2026-03-10']);
    assert.strictEqual(blueprint['2026-03-10'][0].task, "Read Chapter 1");
    assert.strictEqual(blueprint['2026-03-10'][0].hours, 2.0);
});

test('Aggressive Spilling when previous day is full', (t) => {
    const mockToday = new Date('2026-03-09T12:00:00Z'); // Monday 

    const data = [
        {
            id: "task_huge",
            originalTitle: "Huge Project",
            courseName: "CS 260",
            dueDate: "2026-03-11T23:59:00Z", // Due Wednesday
            timeBlocks: [
                { title: "Part 1", hours: 3.0 },
                { title: "Part 2", hours: 3.0 },
                { title: "Part 3", hours: 3.0 } // 9 hours total, target max is 8.
            ]
        }
    ];

    const blueprint = generateBlueprint(data, mockToday);

    // The algorithm spreads chunks backwards:
    // Part 3 -> Tuesday (3-10)
    // Part 2 -> Monday (3-09)
    // Part 1 -> Tries to go to Friday (3-06), BUT "Today" is Monday (3-09). 
    // It cannot schedule in the past, so it falls back and packs Part 1 onto Monday.
    assert.ok(blueprint['2026-03-10'] !== undefined, 'Tuesday should have Part 3');
    assert.ok(blueprint['2026-03-09'] !== undefined, 'Monday should have Part 1 & 2');

    assert.strictEqual(blueprint['2026-03-10'].length, 1);
    assert.strictEqual(blueprint['2026-03-09'].length, 2);

    assert.strictEqual(blueprint['2026-03-10'][0].task, "Part 3");
    assert.strictEqual(blueprint['2026-03-09'][0].task, "Part 1");
    assert.strictEqual(blueprint['2026-03-09'][1].task, "Part 2");
});

test('Weekend Clamping - Sunday Due Dates', (t) => {
    // Thursday
    const mockToday = new Date('2026-03-12T12:00:00Z');

    const data = [{
        id: "task_sunday",
        originalTitle: "Sunday Quiz",
        dueDate: "2026-03-15T23:59:00Z", // Due Sunday (clamped to Saturday, mapped to Friday)
        timeBlocks: [
            { title: "Quiz Prep", hours: 1.0 }
        ]
    }];

    const blueprint = generateBlueprint(data, mockToday);

    // Due Sunday (15th) -> clamped to Saturday (14th).
    // Scheduled for previous workday: Friday (13th).
    assert.deepStrictEqual(Object.keys(blueprint), ['2026-03-13']);
    assert.strictEqual(blueprint['2026-03-13'][0].task, "Quiz Prep");
});

test('Spreading timeblocks over available days before packing', (t) => {
    const mockToday = new Date('2026-03-02T12:00:00Z'); // Monday of previous week

    // 4 parts of 2 hours each. Due Wednesday next week.
    const data = [{
        id: "task_spread",
        originalTitle: "Long Essay",
        dueDate: "2026-03-11T23:59:00Z", // Due Wednesday 3-11
        timeBlocks: [
            { title: "Part 1", hours: 2.0 },
            { title: "Part 2", hours: 2.0 },
            { title: "Part 3", hours: 2.0 },
            { title: "Part 4", hours: 2.0 }
        ]
    }];

    const blueprint = generateBlueprint(data, mockToday);

    // They should spread out perfectly backwards:
    // Part 4 -> Tue 3-10
    // Part 3 -> Mon 3-09
    // Part 2 -> Sat 3-07
    // Part 1 -> Fri 3-06

    assert.ok(blueprint['2026-03-10'], 'Tue 3-10 should have Part 4');
    assert.ok(blueprint['2026-03-09'], 'Mon 3-09 should have Part 3');
    assert.ok(blueprint['2026-03-07'], 'Sat 3-07 should have Part 2');
    assert.ok(blueprint['2026-03-06'], 'Fri 3-06 should have Part 1');

    assert.strictEqual(blueprint['2026-03-10'][0].task, "Part 4");
    assert.strictEqual(blueprint['2026-03-09'][0].task, "Part 3");
    assert.strictEqual(blueprint['2026-03-07'][0].task, "Part 2");
    assert.strictEqual(blueprint['2026-03-06'][0].task, "Part 1");
});

