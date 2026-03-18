/**
 * scheduler_legacy.js — Original backward-scheduling logic (Strictly Backward).
 * Preserved for comparison purposes.
 */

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

function scheduleBackward(dueDate, numBlocks) {
    if (numBlocks === 0) return [];
    let cursor = previousWorkday(dueDate);
    const placed = [];
    let consecutive = 0;
    for (let i = 0; i < numBlocks; i++) {
        placed.push(new Date(cursor));
        consecutive++;
        if (consecutive >= 2 && placed.length < numBlocks) {
            cursor = previousWorkday(cursor);
            consecutive = 0;
        }
        if (placed.length < numBlocks) {
            cursor = previousWorkday(cursor);
        }
    }
    placed.reverse();
    return placed;
}

function md5Hash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const chr = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + chr;
        hash |= 0;
    }
    return Math.abs(hash).toString(16).slice(0, 8);
}

function fmt(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function generateBlueprint(data) {
    const blueprint = {};
    for (const item of data) {
        if (item.error) continue;
        if (item.skipFromUI) continue;
        const dueStr = item.dueDate;
        if (!dueStr) continue;
        const dueDt = new Date(dueStr.slice(0, 10) + 'T12:00:00');
        if (isNaN(dueDt.getTime())) continue;
        const originalTitle = item.originalTitle || item.realWork || 'Unknown';
        const courseName = item.courseName || 'Unknown';
        const itemId = item.id || md5Hash(`${courseName}${originalTitle}`);
        const taskType = item.type || 'study';
        const blocks = item.timeBlocks || [];
        if (blocks.length > 0) {
            const dates = scheduleBackward(dueDt, blocks.length);
            blocks.forEach((block, idx) => {
                const dateStr = fmt(dates[idx]);
                if (!blueprint[dateStr]) blueprint[dateStr] = [];
                blueprint[dateStr].push({
                    id: itemId,
                    task: `${item.realWork || originalTitle}: ${block.title || 'Work'}`,
                    original: originalTitle,
                    hours: block.hours || 1.0,
                    course: courseName,
                    type: taskType,
                    due: dueStr.slice(0, 10),
                    blockIndex: idx + 1,
                    totalBlocks: blocks.length,
                });
            });
        } else {
            const totalHours = item.estimatedHours || 1.0;
            if (totalHours <= 3.0) {
                const dates = scheduleBackward(dueDt, 1);
                const dateStr = fmt(dates[0]);
                if (!blueprint[dateStr]) blueprint[dateStr] = [];
                blueprint[dateStr].push({
                    id: itemId,
                    task: item.realWork || originalTitle,
                    original: originalTitle,
                    hours: totalHours,
                    course: courseName,
                    type: taskType,
                    due: dueStr.slice(0, 10),
                    blockIndex: 1,
                    totalBlocks: 1,
                });
            } else {
                const blockList = [];
                let remaining = totalHours;
                while (remaining > 0) {
                    blockList.push(Math.min(3.0, remaining));
                    remaining -= 3.0;
                }
                const dates = scheduleBackward(dueDt, blockList.length);
                blockList.forEach((hours, idx) => {
                    const dateStr = fmt(dates[idx]);
                    if (!blueprint[dateStr]) blueprint[dateStr] = [];
                    blueprint[dateStr].push({
                        id: itemId,
                        task: `${item.realWork || originalTitle} (Part ${idx + 1}/${blockList.length})`,
                        original: originalTitle,
                        hours,
                        course: courseName,
                        type: taskType,
                        due: dueStr.slice(0, 10),
                        blockIndex: idx + 1,
                        totalBlocks: blockList.length,
                    });
                });
            }
        }
    }
    const sorted = {};
    Object.keys(blueprint).sort().forEach(k => { sorted[k] = blueprint[k]; });
    return sorted;
}

if (typeof self !== 'undefined') {
    self.generateBlueprintLegacy = generateBlueprint;
}
