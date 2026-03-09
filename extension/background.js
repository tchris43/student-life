/**
 * background.js — UpShift service worker.
 * Orchestrates the pipeline: cookies → scrape → estimate → schedule → store.
 * Opens popup.html in a full tab on icon click.
 */

// Import pipeline modules
importScripts('canvas_api.js', 'ls_api.js', 'estimator.js', 'scheduler.js');

// ── Icon Click → Open Full Tab ─────────────────────────────────────────
chrome.action.onClicked.addListener(() => {
    chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') });
});

// ── Message Handler ─────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'sync') {
        runPipeline(msg.efficiency || 1.0);
        sendResponse({ started: true });
    }
    if (msg.action === 'getStatus') {
        sendResponse({ ...pipelineStatus });
    }
    return true; // Keep channel open for async
});

// ── Helpers ─────────────────────────────────────────────────────────────

function hashString(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash |= 0;
    }
    return Math.abs(hash).toString(16);
}

function getAssignmentHash(courseName, assignment) {
    // Hash title + course ONLY. 
    // Do NOT hash description or rubric, because the cached result from Gemini 
    // does not contain those fields, which causes a 100% cache miss rate on reload.
    const title = assignment.name || assignment.title || assignment.originalTitle || 'Unknown';
    const content = [courseName, title].join('|');
    return hashString(content);
}

// ── Pipeline Status ─────────────────────────────────────────────────────
const pipelineStatus = {
    running: false,
    stage: 'idle',     // idle | cookies | scraping | estimating | scheduling | done | error
    progress: '',
    coursesTotal: 0,
    coursesDone: 0,
    error: null,
};

function setStatus(stage, progress = '') {
    pipelineStatus.stage = stage;
    pipelineStatus.progress = progress;
    // Broadcast status update to any open popup tabs
    chrome.runtime.sendMessage({ type: 'statusUpdate', ...pipelineStatus }).catch(() => { });
}

// ── Cookie Extraction ───────────────────────────────────────────────────

async function getCanvasCookies() {
    const cookies = await chrome.cookies.getAll({ domain: '.instructure.com' });
    return cookies.map(c => `${c.name}=${c.value}`).join('; ');
}

async function getLSCookies() {
    const cookies = await chrome.cookies.getAll({ domain: 'learningsuite.byu.edu' });
    return cookies.map(c => `${c.name}=${c.value}`).join('; ');
}

// ── Full Pipeline ───────────────────────────────────────────────────────

async function runPipeline(efficiency = 1.0) {
    if (pipelineStatus.running) return;
    pipelineStatus.running = true;
    pipelineStatus.error = null;

    try {
        // 0. Load Cache
        const storage = await chrome.storage.local.get(['estimationCache']);
        const cache = storage.estimationCache || {};

        // 1. Extract cookies
        setStatus('cookies', 'Extracting session cookies...');
        const canvasCookieStr = await getCanvasCookies();
        const lsCookieStr = await getLSCookies();

        if (!canvasCookieStr) {
            throw new Error('No Canvas cookies found. Please log into Canvas first.');
        }

        // 2. Scrape course lists
        setStatus('scraping', 'Finding courses...');
        const [canvasCourses, lsCourses] = await Promise.all([
            enumerateCanvasCourses(canvasCookieStr),
            lsCookieStr ? enumerateLSCourses(lsCookieStr).catch(() => []) : Promise.resolve([])
        ]);

        const allCourses = [
            ...canvasCourses.map(c => ({ ...c, type: 'canvas' })),
            ...lsCourses.map(c => ({ ...c, type: 'ls' }))
        ];

        pipelineStatus.coursesTotal = allCourses.length;
        pipelineStatus.coursesDone = 0;
        setStatus('scraping', `Scraping ${allCourses.length} courses in parallel...`);

        // 3. Scrape and Estimate in parallel (Max 2 courses at a time for stability)
        const allAnalyzed = [];
        const newCache = { ...cache };

        const processCourse = async (course) => {
            try {
                setStatus('scraping', `Scraping ${course.name}...`);
                const courseData = (course.type === 'canvas')
                    ? await scrapeCanvasCourse(course, canvasCookieStr)
                    : await scrapeLSCourse(course, lsCookieStr);

                setStatus('estimating', `Checking cache for ${course.name}...`);

                // Identify which assignments need fresh estimation
                const assignmentsToEstimate = [];
                const courseResults = [];

                for (const a of (courseData.assignments || [])) {
                    const h = getAssignmentHash(course.name, a);
                    if (cache[h]) {
                        courseResults.push(cache[h]);
                    } else {
                        assignmentsToEstimate.push(a);
                    }
                }

                if (assignmentsToEstimate.length > 0) {
                    setStatus('estimating', `Estimating ${assignmentsToEstimate.length} new assignments in ${course.name}...`);
                    const freshData = { ...courseData, assignments: assignmentsToEstimate };
                    const analyzed = await estimateCourse(freshData, (done, total, title) => {
                        setStatus('estimating', `${course.name}: ${done}/${total} new (${title})`);
                    });

                    // Save to local list and update cache
                    for (const res of analyzed) {
                        const h = getAssignmentHash(course.name, res);
                        newCache[h] = res;
                        courseResults.push(res);
                    }
                }

                allAnalyzed.push(...courseResults);
                pipelineStatus.coursesDone++;
            } catch (e) {
                console.error(`Failed on ${course.name}:`, e);
            }
        };

        // Run courses with limit
        for (let i = 0; i < allCourses.length; i += 2) {
            const chunk = allCourses.slice(i, i + 2);
            await Promise.all(chunk.map(processCourse));
        }

        console.log(`✅ Collected ${allAnalyzed.length} assignments`);

        // Apply Efficiency Multiplier if != 1.0
        if (efficiency !== 1.0) {
            allAnalyzed.forEach(a => {
                if (a.estimatedHours) a.estimatedHours *= (1 / efficiency);
                if (a.timeBlocks) {
                    a.timeBlocks.forEach(b => { if (b.hours) b.hours *= (1 / efficiency); });
                }
            });
        }

        // 4. Generate schedule
        setStatus('scheduling', 'Building your realistic schedule...');
        const blueprint = generateBlueprint(allAnalyzed);

        // 5. Save to storage
        await chrome.storage.local.set({
            blueprint,
            estimationCache: newCache,
            lastSync: new Date().toISOString(),
            courseCount: allCourses.length,
            assignmentCount: allAnalyzed.length,
        });

        setStatus('done', `Synced • ${allAnalyzed.length} assignments across ${allCourses.length} courses`);
        console.log('🎉 Pipeline complete!');

    } catch (e) {
        console.error('❌ Pipeline error:', e);
        pipelineStatus.error = e.message;
        setStatus('error', e.message);
    } finally {
        pipelineStatus.running = false;
    }
}
