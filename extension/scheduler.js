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
 * @param {Array} data - The array of assignments
 * @param {Date} mockDate - Optional. Used inject a fake 'today' so testing is deterministic.
 */
function generateBlueprint(data, mockDate = null) {
    const assignments = [];
    const dailyLoad = {}; // dateStr -> total hours scheduled so far

    // Determine the start date (Today)
    const now = mockDate || new Date();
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
        if (dueStr.includes('T00:00') || dueStr.includes('T23:59') || dueStr.includes('T06:59:00.000Z') || dueStr.includes('T05:59:00.000Z')) {
            // For midnight or late night GMT times that generally equal 11:59 PM local, 
            // Just drop the time and use the previous day if it's 00:00.
            if (dueStr.includes('T00:00')) {
                dueDt.setDate(dueDt.getDate() - 1); // Shift back 1 day
            }
        }

        // Strip UTC timezone offsets locally before normalizing to Noon, 
        // preventing the browser from rolling the date back internally
        let localDateStr = dueDt.toISOString().split('T')[0];
        if (dueStr.includes('T05:') || dueStr.includes('T06:')) {
            localDateStr = dueStr.split('T')[0];
        } else {
            localDateStr = fmt(dueDt);
        }

        dueDt = new Date(localDateStr + 'T12:00:00'); // Normalize to noon for sorting

        // Filter out completely past-due assignments globally by date string
        if (localDateStr < todayStr) continue;

        // Weekend Clamping:
        // If the final parsed due date falls on a Sunday (0), pull it back to Saturday (6).
        // This ensures the task appears on the visible 6-day dashboard column.
        if (dueDt.getDay() === 0) {
            dueDt.setDate(dueDt.getDate() - 1);
            localDateStr = fmt(dueDt); // Re-calculate local string if clamped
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

    function findSpaceBackward(targetDate, hours) {
        let cursor = skipSundaysBackward(targetDate);

        // If the target is already in the past, cannot schedule
        if (cursor < todayDate) return null;

        while (true) {
            const dateStr = fmt(cursor);
            const cap = getLoadCap(cursor);

            if ((dailyLoad[dateStr] || 0) + hours <= cap) {
                return cursor;
            }

            cursor = previousWorkday(cursor);

            // 1. Global Constraint: Never schedule in the past
            // If we run out of valid days all the way back to today, return null to squeeze.
            if (cursor < todayDate) {
                return null;
            }

            // Safety break to prevent infinite loops (shouldn't happen with todayDate check)
            const dayDiff = (targetDate - cursor) / (1000 * 86400);
            if (dayDiff > 90) return null;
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
            squeezedHours: block.squeezedHours || 0,
        });
        // Note: dailyLoad is updated at the placement decision point to prevent overfilling.
    }

    // 2. Process Assignments
    for (const task of assignments) {
        const finalDates = [];
        let lastPlacedDate = previousWorkday(task.dueDate);

        // For multi-block, we go backwards from the end
        let unscheduledHours = 0;
        const placedBlocks = [];
        let packingFallbackDate = null;

        for (let i = task.blocks.length - 1; i >= 0; i--) {
            const block = task.blocks[i];

            // Ideal start point for this block
            let searchStart = lastPlacedDate;

            // Find space backward - look all the way back to today
            let validDate = findSpaceBackward(searchStart, block.hours);

            // If we ran out of valid days trying to spread it out, fallback to packing it
            // on the same day as the part we scheduled just after this one.
            if (!validDate && packingFallbackDate) {
                validDate = findSpaceBackward(packingFallbackDate, block.hours);
            }

            if (validDate) {
                placedBlocks.unshift({ block, date: validDate });

                // Update load immediately so sibling blocks don't overfill the same day
                const dateStr = fmt(validDate);
                dailyLoad[dateStr] = (dailyLoad[dateStr] || 0) + block.hours;

                // For the next block backward (Part i-1), we WANT to spread it to the previous day
                lastPlacedDate = previousWorkday(validDate);
                packingFallbackDate = validDate; // Allow packing on this date if spreading fails
            } else {
                // Drop the block and tally the lost hours
                unscheduledHours += block.hours;
            }
        }

        // Guarantee at least one block exists to show the user the assignment.
        // If entirely unschedulable, force Part 1 onto the day before it's due, ignoring constraints.
        if (placedBlocks.length === 0 && task.blocks.length > 0) {
            let forcedDate = skipSundaysBackward(previousWorkday(task.dueDate));
            if (forcedDate < todayDate) forcedDate = todayDate; // absolute minimum

            placedBlocks.push({ block: task.blocks[0], date: forcedDate });

            // Track the load even for forced blocks so other tasks don't pile on top
            const dateStr = fmt(forcedDate);
            dailyLoad[dateStr] = (dailyLoad[dateStr] || 0) + task.blocks[0].hours;

            // Re-calculate the dropped hours since we rescued one block
            unscheduledHours = task.blocks.slice(1).reduce((sum, b) => sum + b.hours, 0);
        }

        // Output placed blocks to the blueprint, bubbling up the unscheduled hours warning to the FIRST visible block
        if (placedBlocks.length > 0 && unscheduledHours > 0) {
            placedBlocks[0].block.squeezedHours = unscheduledHours;
        }

        placedBlocks.forEach(p => placeBlock(task, p.block, p.date));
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

// Export for Node.js Testing
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { generateBlueprint };
}
