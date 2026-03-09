// ── Configuration ───────────────────────────────────────────────────────
const DAILY_TARGET_HOURS = 8.0;

// ── Helpers ─────────────────────────────────────────────────────────────

function skipSundaysBackward(date) {
    const d = new Date(date);
    while (d.getDay() === 0) d.setDate(d.getDate() - 1);
    return d;
}

function previousWorkday(date) {
    const d = new Date(date);
    d.setDate(d.getDate() - 1);
    return skipSundaysBackward(d);
}

function fmt(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Generate the day-by-day blueprint using Aggressive Spilling.
 */
function generateBlueprint(data) {
    const assignments = [];
    const dailyLoad = {}; // dateStr -> total hours scheduled so far

    // Determine the start date (Today)
    const now = new Date();
    const todayStr = fmt(now);
    const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    // For today, we might only have a fraction of hours left.
    // Let's assume a workday ends at 10 PM (22:00). 
    // If it's 2 PM, we have 8 hours left. If it's 10 PM, 0 hours.
    const endOfWorkDay = new Date(now);
    endOfWorkDay.setHours(22, 0, 0, 0);
    const hoursLeftToday = Math.max(0, (endOfWorkDay - now) / (1000 * 60 * 60));
    const todayCap = Math.min(DAILY_TARGET_HOURS, hoursLeftToday);

    // 1. Pre-process and Sort
    for (const item of data) {
        if (item.error || item.skipFromUI || !item.dueDate) continue;

        let dueStr = item.dueDate; // e.g., '2026-03-10T23:59:00Z'
        let dueDt = new Date(dueStr);

        // Midnight/11:59PM Fix:
        // If the date includes a time component that is 11:59 PM or exactly midnight
        // then we should consider it due on the day before the rollover.
        // Even simpler: Since the user just wants the date visually correct, and date math handles
        // 23:59 as late in the day, we just parse using T12:00:00 to avoid timezone rollovers.
        // However, if the scraper gives "2026-03-10T00:00:00Z" (midnight), that actually means due on 3-09 at 11:59 PM.
        if (dueStr.includes('T00:00') || dueStr.includes('T23:59') || dueStr.includes('T06:59:00.000Z') || dueStr.includes('T05:59:00.000Z')) {
            // For midnight or late night GMT times that generally equal 11:59 PM local, 
            // Just drop the time and use the previous day if it's 00:00.
            if (dueStr.includes('T00:00')) {
                dueDt.setDate(dueDt.getDate() - 1); // Shift back 1 day
            }
        }

        let localDateStr = fmt(dueDt);
        dueDt = new Date(localDateStr + 'T12:00:00'); // Normalize to noon for sorting

        // Filter out completely past-due assignments
        if (dueDt < todayDate) continue;

        // Weekend Clamping:
        // If the final parsed due date falls on a Sunday (0), pull it back to Saturday (6).
        // This ensures the task appears on the visible 6-day dashboard column.
        if (dueDt.getDay() === 0) {
            dueDt.setDate(dueDt.getDate() - 1);
        }

        if (isNaN(dueDt.getTime())) continue;

        const originalTitle = item.originalTitle || item.realWork || 'Unknown';
        const courseName = item.courseName || 'Unknown';
        const itemId = item.id || (Math.random().toString(36).substring(7)); // Fallback ID

        let blocks = [];
        if (item.timeBlocks && item.timeBlocks.length > 0) {
            blocks = item.timeBlocks.map((b, idx) => ({
                title: b.title,
                hours: Math.round(b.hours * 10) / 10,
                index: idx + 1,
            }));
        } else {
            const totalHours = item.estimatedHours || 1.0;
            if (totalHours <= 3.0) {
                blocks = [{ title: item.realWork || originalTitle, hours: Math.round(totalHours * 10) / 10, index: 1 }];
            } else {
                let remaining = totalHours;
                let idx = 1;
                while (remaining > 0) {
                    const h = Math.min(3.0, remaining);
                    blocks.push({
                        title: `${item.realWork || originalTitle} (Part ${idx})`,
                        hours: Math.round(h * 10) / 10,
                        index: idx
                    });
                    remaining -= 3.0;
                    idx++;
                }
            }
        }

        assignments.push({
            id: itemId,
            original: originalTitle,
            course: courseName,
            due: item.dueDate.slice(0, 10),
            dueDate: dueDt,
            blocks: blocks,
        });
    }

    // Sort by due date (earliest due first to be processed later? No, backward scheduling means
    // we should process latest-due first so they can spill into early weeks without blocking early-due tasks.)
    // Actually, processing Earliest-Due first is better because they have less "slack" to spill backward.
    assignments.sort((a, b) => a.dueDate - b.dueDate);

    const blueprint = {};

    function getLoadCap(date) {
        return (fmt(date) === todayStr) ? todayCap : DAILY_TARGET_HOURS;
    }

    function findSpaceBackward(targetDate, hours, earliestAllowed = null, maxLookbackDate = null) {
        let cursor = skipSundaysBackward(targetDate);

        // If the target is already in the past, clamp immediately to today
        if (cursor < todayDate) return todayDate;

        while (true) {
            const dateStr = fmt(cursor);
            const cap = getLoadCap(cursor);

            if ((dailyLoad[dateStr] || 0) + hours <= cap) {
                return cursor;
            }

            cursor = previousWorkday(cursor);

            // 1. Global Constraint: Never schedule in the past
            if (cursor < todayDate) return todayDate;

            // 2. Safety break: maxLookbackDate (Option 1)
            if (maxLookbackDate && cursor < maxLookbackDate) {
                return (maxLookbackDate < todayDate) ? todayDate : maxLookbackDate;
            }

            // 3. Earliest allowed (for dependencies) (Option 3)
            if (earliestAllowed && cursor < earliestAllowed) {
                return (earliestAllowed < todayDate) ? todayDate : earliestAllowed;
            }

            // Fallback safety break if no maxLookbackDate is provided
            if (!maxLookbackDate) {
                const dayDiff = (targetDate - cursor) / (1000 * 86400);
                if (dayDiff > 30) return (cursor < todayDate) ? todayDate : cursor;
            }
        }
    }

    function placeBlock(task, block, date) {
        const dateStr = fmt(date);
        if (!blueprint[dateStr]) blueprint[dateStr] = [];
        blueprint[dateStr].push({
            id: task.id,
            task: block.title,
            original: task.original,
            hours: block.hours,
            course: task.course,
            due: task.due,
            blockIndex: block.index,
            totalBlocks: task.blocks.length,
        });
        dailyLoad[dateStr] = (dailyLoad[dateStr] || 0) + block.hours;
    }

    // 2. Process Assignments
    for (const task of assignments) {
        const finalDates = [];
        let lastPlacedDate = previousWorkday(task.dueDate);

        // Option 1: Dynamic Lookback Window from Due Date
        const totalHours = task.blocks.reduce((sum, b) => sum + b.hours, 0);
        // Afford at least 5 days, max 21 days, scaling at 1.0 day/hour
        const maxLookbackDays = Math.min(21, Math.max(5, Math.ceil(totalHours * 1.0)));
        let maxLookbackDate = new Date(task.dueDate);
        maxLookbackDate.setDate(maxLookbackDate.getDate() - maxLookbackDays);
        maxLookbackDate = skipSundaysBackward(maxLookbackDate);

        // Option 3: Enforce maximum block-to-block gap
        let earliestAllowed = null;

        // For multi-block, we go backwards from the end
        for (let i = task.blocks.length - 1; i >= 0; i--) {
            const block = task.blocks[i];

            // Ideal start point for this block
            let searchStart = lastPlacedDate;

            // Find space backward with Option 1 and 3 constraints
            const placedDate = findSpaceBackward(searchStart, block.hours, earliestAllowed, maxLookbackDate);
            finalDates.unshift(placedDate);

            // For the next block (Part i-1), it MUST be at least one workday earlier
            lastPlacedDate = previousWorkday(placedDate);

            // Option 3: Next block backwards cannot be more than 4 days earlier than this one
            let nextEarliest = new Date(placedDate);
            nextEarliest.setDate(nextEarliest.getDate() - 4);
            earliestAllowed = skipSundaysBackward(nextEarliest);
        }

        // Apply Placements
        finalDates.forEach((date, i) => placeBlock(task, task.blocks[i], date));
    }

    // Final Sort by Date
    const sorted = {};
    Object.keys(blueprint).sort().forEach(k => {
        sorted[k] = blueprint[k];
    });
    return sorted;
}

// Export for service worker
if (typeof self !== 'undefined') {
    self.generateBlueprint = generateBlueprint;
}

// Export for service worker
if (typeof self !== 'undefined') {
    self.generateBlueprint = generateBlueprint;
}
