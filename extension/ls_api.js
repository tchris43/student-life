/**
 * ls_api.js — Learning Suite scraper for UpShift extension.
 * Port of ls_scraper.py. Fetches HTML and parses embedded datastore JSON.
 *
 * Exports: scrapeAllLSCourses(cookieStr)
 */

const LS_BASE = 'https://learningsuite.byu.edu';

/**
 * Fetch an LS page with proper headers.
 */
async function lsFetch(url, cookieStr) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
        const resp = await fetch(url, {
            headers: {
                'Cookie': cookieStr,
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Connection': 'close',
                'Accept': 'text/html',
            },
            credentials: 'include',
            redirect: 'follow',
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!resp.ok && resp.status !== 302 && resp.status !== 301) {
            throw new Error(`LS ${resp.status}: ${resp.statusText}`);
        }

        return await resp.text();
    } catch (e) {
        clearTimeout(timeoutId);
        if (e.name === 'AbortError') {
            throw new Error('Learning Suite network timeout (stalled response).');
        }
        throw e;
    }
}

/**
 * Extract subsession ID from LS splash page.
 */
function findSubsession(html) {
    let m = html.match(/location\.href\s*=\s*".*?\.([A-Za-z0-9]{4})"/);
    if (m) return m[1];
    m = html.match(/global_subsessionID\s*=\s*"([^"]+)"/);
    if (m) return m[1];
    m = html.match(/\.([A-Za-z0-9]{4})[/"]/);
    return m ? m[1] : null;
}

/**
 * Extract datastore.key.reset([...]) data from an LS HTML page.
 */
function extractDatastore(html, key) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`datastore\\.${escaped}\\.reset\\((\\[[\\s\\S]*?\\])\\);`);
    const m = html.match(pattern);
    if (!m) return null;
    try { return JSON.parse(m[1]); }
    catch { return null; }
}

/**
 * Strip HTML tags to plain text.
 */
function lsCleanHtml(html) {
    if (!html) return '';
    return html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<\/div>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n\s*\n\s*\n/g, '\n\n')
        .trim();
}

async function getLSCourseFingerprint(courseInfo, cookieStr) {
    const { courseID, subsession } = courseInfo;
    const url = `${LS_BASE}/.${subsession}/cid-${courseID}/student/home/assignments`;
    const html = await lsFetch(url, cookieStr);

    // We can use the raw length or hash of the categories/assignments datastore as a fingerprint
    const rawAssignments = extractDatastore(html, 'assignments') || [];
    return rawAssignments
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        .map(a => `${a.id}:${a.title}:${a.dueDate}`)
        .join('|');
}

/**
 * Enumerate all LS courses.
 */
async function enumerateLSCourses(cookieStr) {
    // Step 1: Hit base URL to get subsession
    const splashHtml = await lsFetch(LS_BASE, cookieStr);

    if (splashHtml.includes('Central Authentication') || splashHtml.includes('#byuSignInButton')) {
        throw new Error('LS session expired — please log into Learning Suite and try again.');
    }

    const subsession = findSubsession(splashHtml);
    if (!subsession) throw new Error('Could not find LS subsession ID.');

    // Step 2: Fetch course list
    const topHtml = await lsFetch(`${LS_BASE}/.${subsession}/student/top`, cookieStr);

    // Step 3: Parse courses from links
    const courses = {};
    const coursePattern = /href="\.([A-Za-z0-9]{4})\/cid-([A-Za-z0-9_-]{12})\/[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
    let match;
    while ((match = coursePattern.exec(topHtml)) !== null) {
        const [, sub, cid, rawName] = match;
        const name = rawName.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        if (name.length > 2 && (!courses[cid] || name.length > courses[cid].name.length)) {
            courses[cid] = { courseID: cid, subsession, name };
        }
    }

    return Object.values(courses);
}

/**
 * Scrape a single LS course.
 */
async function scrapeLSCourse(courseInfo, cookieStr) {
    const { courseID, subsession, name } = courseInfo;

    const buildUrl = (tab) => `${LS_BASE}/.${subsession}/cid-${courseID}/student/${tab}`;

    // Syllabus
    let syllabusText = '';
    try {
        const html = await lsFetch(buildUrl('syllabus'), cookieStr);
        const mainMatch = html.match(/<main[^>]*id="mainContent"[^>]*>([\s\S]*?)<\/main>/i);
        let raw = mainMatch ? mainMatch[1] : html;
        raw = raw.replace(/require\(\[[\s\S]*?\]\);?/g, '');
        raw = raw.replace(/<script[\s\S]*?<\/script>/gi, '');
        syllabusText = lsCleanHtml(raw);
    } catch (_) { /* non-fatal */ }

    // Assignments
    const assignments = [];
    try {
        const html = await lsFetch(buildUrl('home/assignments'), cookieStr);

        // Categories
        const rawCats = extractDatastore(html, 'categories') || [];
        const catLookup = {};
        for (const cat of rawCats) {
            catLookup[cat.id || ''] = {
                name: cat.title || 'Uncategorized',
                weight: cat.weight || 0,
            };
        }

        // Rubrics
        const rubricLookup = {};
        const rawRubrics = extractDatastore(html, 'rubrics') || [];
        const rawCriteria = extractDatastore(html, 'rubricCriteria') || [];
        for (const rub of rawRubrics) {
            const rubId = rub.id || '';
            const assignmentId = rub.assignmentID || rub.assignmentId || '';
            const criteria = rawCriteria
                .filter(c => (c.rubricID || c.rubricId || '') === rubId)
                .map(c => ({
                    description: c.description || c.name || '',
                    points: c.points || 0,
                }));
            if (assignmentId) {
                rubricLookup[assignmentId] = {
                    title: rub.title || rub.name || '',
                    pointsPossible: rub.points || rub.pointsPossible || 0,
                    criteria,
                };
            }
        }

        // Assignments
        const rawAssignments = extractDatastore(html, 'assignments') || [];
        for (const a of rawAssignments) {
            const catId = a.categoryID || '';
            const catInfo = catLookup[catId] || { name: 'Uncategorized', weight: 0 };
            const aId = a.id || '';

            assignments.push({
                name: a.name || '',
                category: catInfo.name,
                categoryWeight: catInfo.weight,
                points: a.points || 0,
                dueDate: a.dueDate || null,
                type: a.type || 'assignment',
                description: lsCleanHtml(a.description || ''),
                rubric: rubricLookup[aId] || null,
            });
        }
    } catch (_) { /* non-fatal */ }

    return {
        course: name,
        courseID,
        platform: 'ls',
        syllabus: { text: syllabusText },
        assignments,
    };
}

// Export for service worker
if (typeof self !== 'undefined') {
    self.enumerateLSCourses = enumerateLSCourses;
    self.scrapeLSCourse = scrapeLSCourse;
    self.getLSCourseFingerprint = getLSCourseFingerprint;
}
