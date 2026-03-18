/**
 * canvas_api.js — Canvas REST API scraper for UpShift extension.
 * Port of canvas_scraper.py. Runs in the service worker context.
 *
 * Exports: scrapeAllCanvasCourses(cookieStr)
 */

const CANVAS_BASE = 'https://byu.instructure.com/api/v1';

/**
 * Fetch from Canvas API, stripping the `while(1);` prefix.
 */
async function canvasFetch(endpoint, cookieStr) {
    const url = `${CANVAS_BASE}${endpoint}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
        const resp = await fetch(url, {
            headers: {
                'accept': 'application/json+canvas-string-ids, application/json',
                'x-requested-with': 'XMLHttpRequest',
                'Cookie': cookieStr,
            },
            credentials: 'include',
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (resp.status === 401) {
            throw new Error('Canvas 401 — session expired. Please log into Canvas and try again.');
        }
        if (!resp.ok) throw new Error(`Canvas ${resp.status}: ${resp.statusText}`);

        let text = await resp.text();
        text = text.replace(/^while\(1\);/, '').trim();
        return JSON.parse(text);
    } catch (e) {
        clearTimeout(timeoutId);
        if (e.name === 'AbortError') throw new Error('Canvas network timeout.');
        throw e;
    }
}

/**
 * Fetch all pages from a paginated Canvas endpoint.
 */
async function canvasFetchAll(endpoint, cookieStr) {
    let results = [];
    let url = `${CANVAS_BASE}${endpoint}`;
    let loopGuard = 0;

    while (url) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        try {
            const resp = await fetch(url, {
                headers: {
                    'accept': 'application/json+canvas-string-ids, application/json',
                    'x-requested-with': 'XMLHttpRequest',
                    'Cookie': cookieStr,
                },
                credentials: 'include',
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            if (resp.status === 401) throw new Error('Canvas 401 — session expired.');
            if (!resp.ok) throw new Error(`Canvas ${resp.status}`);

            let text = await resp.text();
            text = text.replace(/^while\(1\);/, '').trim();
            const data = JSON.parse(text);
            results = results.concat(data);

            // Parse Link header for next page
            const link = resp.headers.get('Link') || '';
            const nextMatch = link.match(/<([^>]+)>;\s*rel="next"/);

            const nextUrl = nextMatch ? nextMatch[1] : null;
            if (nextUrl === url) {
                console.warn('Canvas pagination loop detected, breaking.');
                break;
            }
            url = nextUrl;

            if (loopGuard++ > 50) throw new Error('Canvas infinite pagination loop triggered.');
        } catch (e) {
            clearTimeout(timeoutId);
            if (e.name === 'AbortError') throw new Error('Canvas network timeout.');
            throw e;
        }
    }

    return results;
}

/**
 * Strip HTML tags and normalize whitespace.
 */
function cleanHtml(html) {
    if (!html) return '';
    let text = html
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
        .replace(/\n\s*\n\s*\n/g, '\n\n');
    return text.trim();
}

/**
 * Enumerate all Canvas courses, filtering to in-scope student enrollments.
 */
async function enumerateCanvasCourses(cookieStr) {
    const endpoint = '/courses?enrollment_state=active&per_page=100' +
        '&include[]=syllabus_body&include[]=term&include[]=enrollments';

    const courses = await canvasFetchAll(endpoint, cookieStr);
    if (!courses.length) return [];

    const now = new Date();
    return courses
        .map(c => {
            const enrollments = c.enrollments || [];
            const roles = [...new Set(enrollments.map(e => {
                const t = e.type || '';
                if (t.includes('Student')) return 'student';
                if (t.includes('Teacher')) return 'teacher';
                if (t.includes('Ta')) return 'ta';
                return t;
            }))];

            // Check if course is current semester
            const term = c.term || {};
            let inScope = roles.includes('student');
            if (term.end_at) {
                inScope = inScope && new Date(term.end_at) > now;
            }

            return {
                id: String(c.id),
                name: c.name || 'Unknown',
                courseCode: c.course_code || '',
                roles,
                inScope,
                syllabusBody: c.syllabus_body || '',
            };
        })
        .filter(c => c.inScope);
}

async function getCanvasCourseFingerprint(courseId, cookieStr) {
    const endpoint = `/courses/${courseId}/assignments?per_page=100&include[]=submission&fields[]=id&fields[]=updated_at&fields[]=due_at&fields[]=name`;
    const assignments = await canvasFetchAll(endpoint, cookieStr);
    // Create a stable string of IDs and timestamps
    return assignments
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        .map(a => `${a.id}:${a.updated_at}:${a.due_at}:${a.name}`)
        .join('|');
}

/**
 * Scrape a single Canvas course: syllabus, assignments, rubrics.
 * Returns the same JSON shape as the Python scraper.
 */
async function scrapeCanvasCourse(courseInfo, cookieStr) {
    const { id, name, courseCode } = courseInfo;

    // 1. Syllabus
    let syllabusText = '';
    try {
        const detail = await canvasFetch(`/courses/${id}?include[]=syllabus_body&include[]=term`, cookieStr);
        syllabusText = cleanHtml(detail.syllabus_body || '');
    } catch (_) { /* non-fatal */ }

    // 2. Assignment groups with assignments
    let groups = [];
    try {
        groups = await canvasFetchAll(
            `/courses/${id}/assignment_groups?include[]=assignments&include[]=submission&override_assignment_dates=false&per_page=100`,
            cookieStr
        );
    } catch (_) { /* non-fatal */ }

    // 3. Rubrics
    const rubricLookup = {};
    // OPTIMIZATION: We skip making a separate API call for every single rubric. 
    // Canvas provides `inlineRubrics` inside the assignment objects which are detailed 
    // enough for our estimation prompt. This turns 30+ network requests per course into just 2!
    /*
    try {
        const rubrics = await canvasFetchAll(`/courses/${id}/rubrics?per_page=100`, cookieStr);
        for (const r of rubrics) {
            try {
                const rubId = r.rubric_id || r.id;
                const full = await canvasFetch(`/courses/${id}/rubrics/${rubId}?include[]=assignment_associations`, cookieStr);
                // ... heavy processing ...
                await sleep(150); // Rate limit
            } catch (_) { }
        }
    } catch (_) { }
    */

    // 4. Build assignments list
    const assignments = [];
    for (const group of groups) {
        const catName = group.name || 'Uncategorized';
        const catWeight = group.group_weight || 0;

        for (const a of (group.assignments || [])) {
            const aid = String(a.id || '');

            // Check for inline rubric
            let inlineRubric = null;
            if (a.rubric) {
                inlineRubric = {
                    title: (a.rubric_settings || {}).title || '',
                    pointsPossible: (a.rubric_settings || {}).points_possible || 0,
                    criteria: a.rubric.map(c => ({
                        description: c.description || '',
                        points: c.points || 0,
                        ratings: (c.ratings || []).map(rt => ({
                            description: rt.description || '',
                            points: rt.points || 0,
                        })),
                    })),
                };
            }

            assignments.push({
                name: a.name || '',
                category: catName,
                categoryWeight: catWeight,
                points: a.points_possible || 0,
                dueDate: a.due_at || null,
                type: a.submission_types || [],
                description: cleanHtml(a.description || ''),
                rubric: rubricLookup[aid] || inlineRubric || null,
            });
        }
    }

    return {
        course: name,
        courseId: id,
        courseCode,
        platform: 'canvas',
        syllabus: { text: syllabusText },
        assignments,
    };
}

function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
}

// Export for service worker importScripts
if (typeof self !== 'undefined') {
    self.enumerateCanvasCourses = enumerateCanvasCourses;
    self.scrapeCanvasCourse = scrapeCanvasCourse;
    self.getCanvasCourseFingerprint = getCanvasCourseFingerprint;
}
