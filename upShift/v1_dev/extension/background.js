/**
 * background.js — UpShift service worker.
 * Orchestrates the pipeline: cookies → scrape → estimate → schedule → store.
 * Opens popup.html in a full tab on icon click.
 */

importScripts('canvas_api.js', 'ls_api.js', 'preprocessor.js', 'estimator.js?v=3', 'scheduler.js?v=2');

// ── Icon Click → Open Full Tab ─────────────────────────────────────────
chrome.action.onClicked.addListener(() => {
    chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') });
});

// ── Message Handler ─────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'sync') {
        runPipeline({ targetCourse: msg.targetCourse || null });
        sendResponse({ started: true });
    }
    if (msg.action === 'clearEstimationCacheForCourse') {
        clearEstimationCacheForCourse(msg.targetCourse)
            .then((result) => sendResponse({ ok: true, ...result }))
            .catch((e) => sendResponse({ ok: false, error: e?.message || 'Failed to clear course estimation cache' }));
    }
    if (msg.action === 'clearPipelineCache') {
        chrome.storage.local.remove([
            'estimationCache',
            'scrapeCache',
            'blueprint',
            'lastSync',
            'courseCount',
            'assignmentCount',
            'lastCourses'
        ]).then(() => sendResponse({ ok: true }))
            .catch((e) => sendResponse({ ok: false, error: e?.message || 'Failed to clear cache' }));
    }
    if (msg.action === 'checkTokens') {
        validateTokens()
            .then((result) => sendResponse(result))
            .catch(() => sendResponse({ hasCanvas: false, hasLS: false }));
    }
    if (msg.action === 'getStatus') {
        sendResponse({ ...pipelineStatus });
    }
    if (msg.action === 'buildExportBundle') {
        buildExportBundle()
            .then((bundle) => sendResponse({ ok: true, bundle }))
            .catch((e) => sendResponse({ ok: false, error: e?.message || 'Export failed' }));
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
const ESTIMATOR_VERSION = 'v2.0'; // v2.0: Added preprocessor, simplified estimator prompt
function getAssignmentHash(courseName, assignment) {
    // Hash title + course ONLY. 
    // Do NOT hash description or rubric, because the cached result from Gemini 
    // does not contain those fields, which causes a 100% cache miss rate on reload.
    const title = assignment.name || assignment.title || assignment.originalTitle || 'Unknown';
    const content = [ESTIMATOR_VERSION, courseName, title].join('|');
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

// ── Token Validation ────────────────────────────────────────────────────

async function validateTokens() {
    const [canvasCookies, lsCookies] = await Promise.all([getCanvasCookies(), getLSCookies()]);

    const results = { hasCanvas: false, hasLS: false };

    // Test Canvas: lightweight /users/self call
    if (canvasCookies) {
        try {
            const resp = await fetch('https://byu.instructure.com/api/v1/users/self', {
                headers: {
                    'accept': 'application/json',
                    'Cookie': canvasCookies,
                },
                credentials: 'include',
            });
            results.hasCanvas = resp.ok;
        } catch {
            results.hasCanvas = false;
        }
    }

    // Test LS: check if response contains a login redirect or valid content
    if (lsCookies) {
        try {
            const resp = await fetch('https://learningsuite.byu.edu/home', {
                headers: {
                    'Cookie': lsCookies,
                    'Accept': 'text/html',
                },
                credentials: 'include',
                redirect: 'manual',
            });
            // A 302/301 to a login page means expired session
            results.hasLS = resp.ok;
        } catch {
            results.hasLS = false;
        }
    }

    return results;
}

// ── Full Pipeline ───────────────────────────────────────────────────────

function normalizeCourseValue(value) {
    return String(value || '').trim().toLowerCase();
}

function isCourseMatch(course, targetCourse) {
    if (!targetCourse) return true;
    const target = normalizeCourseValue(targetCourse);
    const id = normalizeCourseValue(course.id);
    const name = normalizeCourseValue(course.name);
    return id === target || name === target || name.includes(target);
}

async function clearEstimationCacheForCourse(targetCourse) {
    if (!targetCourse) {
        throw new Error('No target course specified.');
    }

    const storage = await chrome.storage.local.get(['estimationCache', 'scrapeCache', 'lastCourses']);
    const estimationCache = storage.estimationCache || {};
    const scrapeCache = storage.scrapeCache || {};
    const lastCourses = Array.isArray(storage.lastCourses) ? storage.lastCourses : [];

    const target = normalizeCourseValue(targetCourse);

    let matchedCourse = lastCourses.find(c => isCourseMatch(c, target));
    let matchedCourseId = matchedCourse?.id;

    if (!matchedCourseId && scrapeCache[targetCourse]) {
        matchedCourseId = targetCourse;
    }

    if (!matchedCourseId) {
        for (const [courseId, entry] of Object.entries(scrapeCache)) {
            const fromSyllabus = entry?.lastScrapedData?.course;
            if (normalizeCourseValue(courseId) === target || normalizeCourseValue(fromSyllabus) === target || normalizeCourseValue(fromSyllabus).includes(target)) {
                matchedCourseId = courseId;
                break;
            }
        }
    }

    if (!matchedCourseId) {
        throw new Error(`No course matched "${targetCourse}".`);
    }

    const entry = scrapeCache[matchedCourseId];
    const assignments = entry?.lastScrapedData?.assignments || [];
    const scrapedCourseName = entry?.lastScrapedData?.course || '';
    const courseNameCandidates = [matchedCourse?.name, scrapedCourseName].filter(Boolean);

    let removedCount = 0;
    for (const assignment of assignments) {
        for (const courseName of courseNameCandidates) {
            const hash = getAssignmentHash(courseName, assignment);
            if (Object.prototype.hasOwnProperty.call(estimationCache, hash)) {
                delete estimationCache[hash];
                removedCount++;
            }
        }
    }

    await chrome.storage.local.set({ estimationCache });
    await chrome.storage.local.remove(['blueprint', 'lastSync', 'assignmentCount', 'courseCount']);

    return {
        removedCount,
        courseId: matchedCourseId,
        courseName: matchedCourse?.name || scrapedCourseName || String(targetCourse)
    };
}

async function runPipeline(options = {}) {
    const targetCourse = options.targetCourse || null;
    if (pipelineStatus.running) return;
    pipelineStatus.running = true;
    pipelineStatus.error = null;

    try {
        // 0. Load Cache
        const storage = await chrome.storage.local.get(['estimationCache', 'scrapeCache']);
        const cache = storage.estimationCache || {};
        const scrapeCache = storage.scrapeCache || {};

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

        const coursesToProcess = targetCourse
            ? allCourses.filter(c => isCourseMatch(c, targetCourse))
            : allCourses;

        if (targetCourse && coursesToProcess.length === 0) {
            throw new Error(`No course matched "${targetCourse}".`);
        }

        pipelineStatus.coursesTotal = coursesToProcess.length;
        pipelineStatus.coursesDone = 0;
        if (targetCourse) {
            setStatus('scraping', `Scraping ${coursesToProcess.length} selected course(s)...`);
        } else {
            setStatus('scraping', `Scraping ${coursesToProcess.length} courses in parallel...`);
        }

        // 3. Scrape and Estimate in parallel (Max 2 courses at a time for stability)
        const allAnalyzed = [];
        const newCache = { ...cache };

        const processCourse = async (course) => {
            try {
                const courseId = course.id;
                setStatus('scraping', `Checking ${course.name} for changes...`);

                // 1. Check Fingerprint
                const fingerprint = (course.type === 'canvas')
                    ? await getCanvasCourseFingerprint(courseId, canvasCookieStr)
                    : await getLSCourseFingerprint(course, lsCookieStr);

                let courseData;

                const cachedEntry = scrapeCache[courseId];
                const hasSyllabus = cachedEntry && cachedEntry.lastScrapedData && cachedEntry.lastScrapedData.syllabus;

                if (cachedEntry && cachedEntry.fingerprint === fingerprint && hasSyllabus) {
                    console.log(`⚡ Scrape Cache Hit for ${course.name}`);
                    courseData = cachedEntry.lastScrapedData;
                } else {
                    console.log(`🔍 Scrape Cache Miss for ${course.name}`);
                    setStatus('scraping', `Scraping ${course.name} details...`);
                    courseData = (course.type === 'canvas')
                        ? await scrapeCanvasCourse(course, canvasCookieStr)
                        : await scrapeLSCourse(course, lsCookieStr);

                    scrapeCache[courseId] = {
                        fingerprint,
                        lastScrapedData: { ...courseData }
                    };
                }

                // ── Preprocess: filter noise before LLM ──
                setStatus('estimating', `Preprocessing ${course.name}...`);
                const preprocessed = preprocessCourse(courseData);
                const courseResults = [...preprocessed.autoSkipped];

                // Check estimation cache for remaining items
                const assignmentsToEstimate = [];
                for (const a of preprocessed.toEstimate) {
                    const h = getAssignmentHash(course.name, a);
                    if (cache[h]) {
                        courseResults.push(cache[h]);
                    } else {
                        assignmentsToEstimate.push(a);
                    }
                }

                if (assignmentsToEstimate.length > 0) {
                    setStatus('estimating', `Estimating ${assignmentsToEstimate.length} assignments in ${course.name}...`);
                    const results = await estimateCourse(courseData, assignmentsToEstimate, preprocessed.archetype, (done, total, title) => {
                        setStatus('estimating', `${course.name}: ${done}/${total} new (${title})`);
                    }, preprocessed.annotations);

                    // Expand series results (clone representative to all members)
                    const expanded = expandSeriesResults(results, preprocessed.seriesGroups, course.name);

                    for (const res of expanded) {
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
        for (let i = 0; i < coursesToProcess.length; i += 6) {
            const chunk = coursesToProcess.slice(i, i + 6);
            await Promise.all(chunk.map(processCourse));
        }

        console.log(`✅ Collected ${allAnalyzed.length} assignments`);

        // 4. Generate schedule
        setStatus('scheduling', 'Building your realistic schedule...');
        const blueprint = generateBlueprint(allAnalyzed);

        // 5. Save to storage
        await chrome.storage.local.set({
            blueprint,
            estimationCache: newCache,
            scrapeCache: scrapeCache,
            lastSync: new Date().toISOString(),
            courseCount: coursesToProcess.length,
            assignmentCount: allAnalyzed.length,
            lastCourses: allCourses.map(c => ({ id: c.id, name: c.name, type: c.type })),
        });

        setStatus('done', `Synced • ${allAnalyzed.length} assignments across ${coursesToProcess.length} courses`);
        console.log('🎉 Pipeline complete!');

    } catch (e) {
        console.error('❌ Pipeline error:', e);
        pipelineStatus.error = e.message;
        setStatus('error', e.message);
    } finally {
        pipelineStatus.running = false;
        // Broadcast the final state so the popup UI un-spins the button and reloads data
        setStatus(pipelineStatus.stage, pipelineStatus.progress);
    }
}

// ── Export Bundle Builder ──────────────────────────────────────────────

/**
 * Reconstructs the full pipeline data per course for regression testing.
 * Returns everything needed to replay preprocessor + estimator without live scraping.
 */
async function buildExportBundle() {
    const storage = await chrome.storage.local.get([
        'scrapeCache', 'estimationCache', 'blueprint',
        'lastSync', 'lastCourses', 'feedbackLog'
    ]);

    const scrapeCache = storage.scrapeCache || {};
    const estimationCache = storage.estimationCache || {};
    const lastCourses = Array.isArray(storage.lastCourses) ? storage.lastCourses : [];
    const blueprint = storage.blueprint || {};

    // Build set of (course, title) pairs from blueprint — these are the
    // assignments the user actually saw and could have given feedback on.
    // AUDIT: If blueprint structure changes, this set will be empty and no
    // estimationResults will be exported — fail-safe but worth checking.
    const blueprintAssignments = new Set();
    for (const blocks of Object.values(blueprint)) {
        for (const b of blocks) {
            blueprintAssignments.add(b.course + '::' + (b.original || '').trim());
        }
    }

    const courses = {};

    for (const [courseId, entry] of Object.entries(scrapeCache)) {
        const courseData = entry.lastScrapedData;
        if (!courseData) continue;

        const courseName = courseData.course || courseId;

        // Only include estimation results for assignments in the blueprint
        // (the week the user actually evaluated), not every cached result
        const estimationResults = {};
        for (const a of (courseData.assignments || [])) {
            const title = a.name || a.title || 'Unknown';
            const key = courseName + '::' + title.trim();
            if (!blueprintAssignments.has(key)) continue;

            const h = getAssignmentHash(courseName, a);
            if (estimationCache[h]) {
                estimationResults[title] = estimationCache[h];
            }
        }

        courses[courseName] = {
            courseId,
            platform: lastCourses.find(c => String(c.id) === String(courseId))?.type || 'unknown',
            // Raw scraped data — same format as test_data/ fixtures
            scrapedData: courseData,
            // LLM results — only for assignments in the current blueprint
            estimationResults
        };
    }

    return {
        exportedAt: new Date().toISOString(),
        extensionVersion: chrome.runtime.getManifest().version,
        estimatorVersion: ESTIMATOR_VERSION,
        feedbackLog: storage.feedbackLog || {},
        blueprint: storage.blueprint || {},
        lastSync: storage.lastSync || null,
        courses
    };
}
