/**
 * course_scraper.js — Chrome Extension Content Script
 * 
 * Single content.js that runs on BOTH Canvas and Learning Suite.
 * Auto-detects which site it's on and runs the appropriate scraper.
 * Cookies are sent automatically — no manual cookie management.
 * 
 * manifest.json content_scripts should match:
 *   "matches": [
 *     "*://byu.instructure.com/*",
 *     "*://learningsuite.byu.edu/*"
 *   ]
 * 
 * Results are stored in chrome.storage.local (shared across the
 * entire extension — content scripts, popup, and background).
 *
 * Storage keys:
 *   scraper_canvas_enumeration — all Canvas courses
 *   scraper_canvas_courses     — per-course detail (in-scope only)
 *   scraper_ls_enumeration     — all LS courses
 *   scraper_ls_courses         — per-course detail
 *   scraper_last_run           — timestamp of last scrape
 *
 * Required manifest.json permissions: ["storage"]
 */

// ═══════════════════════════════════════════════════════════════════
//  SITE DETECTION
// ═══════════════════════════════════════════════════════════════════

function detectSite() {
    const host = window.location.hostname;
    if (host.includes("instructure.com") || host.includes("canvas")) return "canvas";
    if (host.includes("learningsuite")) return "ls";
    return null;
}

// ═══════════════════════════════════════════════════════════════════
//  CONFIG
// ═══════════════════════════════════════════════════════════════════

const CANVAS_BASE = "https://byu.instructure.com/api/v1";
const LS_BASE = "https://learningsuite.byu.edu";

// ═══════════════════════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════════════════════

function cleanHtml(html) {
    if (!html) return "";
    let text = html
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n\n")
        .replace(/<\/div>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/[ \t]+/g, " ")
        .replace(/\n\s*\n\s*\n/g, "\n\n");
    return text.trim();
}

function extractUrls(html) {
    if (!html) return [];
    const seen = new Set();
    const urls = [];
    const re = /href=["']?(https?:\/\/[^"'\s>]+)/g;
    let m;
    while ((m = re.exec(html)) !== null) {
        if (!seen.has(m[1]) && !m[1].includes("instructure.com")) {
            seen.add(m[1]);
            urls.push(m[1]);
        }
    }
    return urls;
}

function sanitizeFilename(name) {
    const short = name.split(" – ")[0].split(" - ")[0].trim();
    return short.replace(/[^\w\s-]/g, "").replace(/\s+/g, "_").replace(/^_|_$/g, "");
}

// ═══════════════════════════════════════════════════════════════════
//  CANVAS
// ═══════════════════════════════════════════════════════════════════

/**
 * Fetch from Canvas API, stripping the `while(1);` prefix.
 * Cookies are sent automatically in a Chrome extension context.
 */
async function canvasFetch(endpoint) {
    const url = endpoint.startsWith("http") ? endpoint : `${CANVAS_BASE}${endpoint}`;
    const resp = await fetch(url, {
        credentials: "include",
        headers: {
            accept: "application/json+canvas-string-ids, application/json",
            "x-requested-with": "XMLHttpRequest",
        },
    });

    if (resp.status === 401) {
        throw new Error("Canvas 401 — not logged in or session expired");
    }
    if (!resp.ok) throw new Error(`Canvas ${resp.status}: ${resp.statusText}`);

    let text = await resp.text();
    text = text.replace(/^while\(1\);/, "").trim();
    return JSON.parse(text);
}

/**
 * Fetch all pages from a paginated Canvas endpoint.
 */
async function canvasFetchAll(endpoint) {
    let results = [];
    let url = `${CANVAS_BASE}${endpoint}`;

    while (url) {
        const resp = await fetch(url, {
            credentials: "include",
            headers: {
                accept: "application/json+canvas-string-ids, application/json",
                "x-requested-with": "XMLHttpRequest",
            },
        });

        if (!resp.ok) throw new Error(`Canvas ${resp.status}`);

        let text = await resp.text();
        text = text.replace(/^while\(1\);/, "").trim();
        const data = JSON.parse(text);
        results = results.concat(Array.isArray(data) ? data : [data]);

        // Parse Link header for next page
        const link = resp.headers.get("Link") || "";
        const next = link.split(",").find((p) => p.includes('rel="next"'));
        url = next ? next.match(/<([^>]+)>/)?.[1] : null;

        if (url) await new Promise((r) => setTimeout(r, 150));
    }
    return results;
}

/**
 * Determine if a course is in-scope based on term dates.
 */
function isInScope(term) {
    if (!term) return false;
    const now = Date.now();
    const endStr = term.end_at;
    const startStr = term.start_at;

    const endDate = endStr ? new Date(endStr).getTime() : null;
    const startDate = startStr ? new Date(startStr).getTime() : null;

    if (startDate && endDate) {
        const grace = startDate - 30 * 24 * 60 * 60 * 1000;
        return grace <= now && now <= endDate;
    }
    if (endDate) return now <= endDate;
    return false;
}

const ROLE_MAP = {
    StudentEnrollment: "student",
    TeacherEnrollment: "teacher",
    TaEnrollment: "ta",
    ObserverEnrollment: "observer",
    DesignerEnrollment: "designer",
};

/**
 * 🎨 Enumerate all Canvas courses with role, term, and inScope flag.
 * @returns {Promise<Array>} List of course objects
 */
async function enumerateCanvasCourses() {
    const params = [
        "enrollment_state=active",
        "per_page=100",
        "include[]=total_scores",
        "include[]=syllabus_body",
        "include[]=term",
        "include[]=enrollments",
    ].join("&");

    const courses = await canvasFetchAll(`/courses?${params}`);
    if (!courses.length) return [];

    return courses.map((c) => {
        const enrollments = c.enrollments || [];
        const roles = [...new Set(enrollments.map((e) => ROLE_MAP[e.type] || e.type))];
        const term = c.term || {};
        const termStart = term.start_at
            ? new Date(term.start_at).toISOString().slice(0, 10)
            : null;
        const termEnd = term.end_at
            ? new Date(term.end_at).toISOString().slice(0, 10)
            : null;

        return {
            id: c.id,
            name: c.name || "",
            courseCode: c.course_code || "",
            role: roles[0] || "unknown",
            allRoles: roles,
            term: term.name || "Unknown",
            termStart,
            termEnd,
            inScope: isInScope(term),
        };
    });
}

/**
 * 🔍 Scrape full detail for a single Canvas course.
 * @returns {Promise<Object>} Course detail with syllabus + assignments
 */
async function scrapeCanvasCourse(courseInfo) {
    const { id, name, courseCode } = courseInfo;

    // Syllabus
    let rawSyllabus = "";
    try {
        const detail = await canvasFetch(
            `/courses/${id}?include[]=syllabus_body&include[]=term`
        );
        rawSyllabus = detail.syllabus_body || "";
    } catch (e) {
        console.warn(`⚠️ Could not fetch syllabus for ${name}:`, e.message);
    }

    // Assignment groups with nested assignments
    let groups = [];
    try {
        groups = await canvasFetchAll(
            `/courses/${id}/assignment_groups?include[]=assignments&include[]=submission&override_assignment_dates=false&per_page=100`
        );
    } catch (e) {
        console.warn(`⚠️ Could not fetch assignments for ${name}:`, e.message);
    }

    const assignments = [];
    for (const group of groups) {
        for (const a of group.assignments || []) {
            assignments.push({
                name: a.name || "",
                category: group.name || "Uncategorized",
                categoryWeight: group.group_weight || 0,
                points: a.points_possible || 0,
                dueDate: a.due_at,
                type: a.submission_types || [],
                description: cleanHtml(a.description || ""),
                htmlUrl: a.html_url || "",
                isQuiz: a.is_quiz_assignment || false,
                gradingType: a.grading_type || "",
                published: a.published ?? true,
            });
        }
    }

    return {
        course: name,
        courseId: id,
        courseCode,
        platform: "canvas",
        syllabus: {
            text: cleanHtml(rawSyllabus),
            links: extractUrls(rawSyllabus),
            isLinkOnly: extractUrls(rawSyllabus).length > 0 && cleanHtml(rawSyllabus).length < 100,
        },
        assignments,
    };
}

// ═══════════════════════════════════════════════════════════════════
//  LEARNING SUITE
// ═══════════════════════════════════════════════════════════════════

/**
 * Fetch from LS. Uses Connection: close to prevent hangs.
 */
async function lsFetch(url) {
    const resp = await fetch(url, {
        credentials: "include",
        headers: {
            Connection: "close",
            Accept: "text/html",
        },
        redirect: "manual",
    });

    // Handle redirects manually
    if ([301, 302, 303, 307].includes(resp.status)) {
        let location = resp.headers.get("Location") || "";
        if (location.startsWith("/")) location = LS_BASE + location;
        else if (!location.startsWith("http")) location = LS_BASE + "/" + location;
        const resp2 = await fetch(location, {
            credentials: "include",
            headers: { Connection: "close", Accept: "text/html" },
        });
        return resp2.text();
    }

    return resp.text();
}

/**
 * Extract subsession ID from LS splash/loading page.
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
 * Extract a JS global variable like `global_X = 'value'`.
 */
function extractGlobalVar(html, name) {
    const m = html.match(new RegExp(`global_${name}\\s*=\\s*['"]([^'"]+)['"]`));
    return m ? m[1] : null;
}

/**
 * Extract datastore pattern: `datastore.key.reset([...]);`
 */
function extractDatastore(html, key) {
    const m = html.match(new RegExp(`datastore\\.${key}\\.reset\\((\\[[\\s\\S]*?\\])\\);`));
    if (m) {
        try { return JSON.parse(m[1]); } catch { return null; }
    }
    return null;
}

/**
 * 📘 Enumerate all LS courses with role and term info.
 * @returns {Promise<Array>} List of course objects
 */
async function enumerateLSCourses() {
    // Step 1: Get subsession ID from splash page
    const splash = await lsFetch(LS_BASE);

    if (splash.includes("Central Authentication") || splash.includes("#byuSignInButton")) {
        throw new Error("LS session expired — please log in to Learning Suite first");
    }

    const subsession = findSubsession(splash);
    if (!subsession) throw new Error("Could not find LS subsession ID");

    // Step 2: Fetch course list
    const topHtml = await lsFetch(`${LS_BASE}/.${subsession}/student/top`);

    // Step 3: Parse courses from links
    const courses = {};
    const linkRe = /href="\.([A-Za-z0-9]{4})\/cid-([A-Za-z0-9_-]{12})\/[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while ((m = linkRe.exec(topHtml)) !== null) {
        const [, , cid, raw] = m;
        const name = raw.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
        if (name.length > 2 && (!courses[cid] || name.length > courses[cid].name.length)) {
            courses[cid] = { courseID: cid, name };
        }
    }

    // Step 4: For each course, get role + term from home page
    const results = [];
    for (const [cid, c] of Object.entries(courses)) {
        let role = "unknown", termStart = null, termEnd = null, termName = "Unknown";

        try {
            const homeHtml = await lsFetch(`${LS_BASE}/.${subsession}/cid-${cid}/student/home`);
            await new Promise((r) => setTimeout(r, 300));

            // Role detection
            const appId = extractGlobalVar(homeHtml, "appID");
            const enrollDiv = homeHtml.match(/id="studentEnrollmentId"[^>]*>(.*?)<\/div>/);
            const enrollText = enrollDiv ? enrollDiv[1].trim() : "";

            if (enrollText === "INSTRUCTOR") role = "instructor";
            else if (homeHtml.includes("Back to Instructor View")) role = "instructor";
            else if (appId === "student") role = "student";
            else if (appId) role = appId;

            // Term dates
            const firstDay = extractGlobalVar(homeHtml, "firstDayOfPeriod");
            const lastDay = extractGlobalVar(homeHtml, "lastDayOfPeriod");
            if (firstDay) {
                const [mo, da, yr] = firstDay.split("/");
                termStart = `${yr}-${mo.padStart(2, "0")}-${da.padStart(2, "0")}`;
            }
            if (lastDay) {
                const [mo, da, yr] = lastDay.split("/");
                termEnd = `${yr}-${mo.padStart(2, "0")}-${da.padStart(2, "0")}`;
            }

            // Term name from header
            const termMatch = homeHtml.match(/((?:Winter|Spring|Summer|Fall)\s+\d{4})/);
            if (termMatch) termName = termMatch[1];
        } catch (e) {
            console.warn(`⚠️ Could not fetch details for ${c.name}:`, e.message);
        }

        results.push({
            courseID: cid,
            name: c.name,
            subsession,
            role,
            term: termName,
            termStart,
            termEnd,
            inScope: true, // LS only shows active courses
            icsLink: `https://learningsuite.byu.edu/iCalFeed/ical.php?courseID=${cid}`,
        });
    }

    return results;
}

/**
 * 🔍 Scrape full detail for a single LS course.
 * @returns {Promise<Object>} Course detail with syllabus + assignments
 */
async function scrapeLSCourse(courseInfo) {
    const { courseID, name, subsession } = courseInfo;
    const base = `${LS_BASE}/.${subsession}/cid-${courseID}/student`;

    // Syllabus
    let syllabusText = "", syllabusLinks = [], isLinkOnly = false;
    try {
        const html = await lsFetch(`${base}/syllabus`);
        await new Promise((r) => setTimeout(r, 300));

        const mainMatch = html.match(/<main[^>]*id="mainContent"[^>]*>([\s\S]*?)<\/main>/i);
        let raw = mainMatch ? mainMatch[1] : html;
        raw = raw.replace(/require\(\[[\s\S]*?\]\);?/g, "").replace(/<script[\s\S]*?<\/script>/gi, "");
        syllabusText = cleanHtml(raw);
        syllabusLinks = extractUrls(raw);
        isLinkOnly = syllabusLinks.length > 0 && syllabusText.length < 100;
    } catch (e) {
        console.warn(`⚠️ Could not fetch syllabus for ${name}:`, e.message);
    }

    // Assignments
    const assignments = [];
    try {
        const html = await lsFetch(`${base}/home/assignments`);
        await new Promise((r) => setTimeout(r, 300));

        const categories = extractDatastore(html, "categories") || [];
        const catLookup = {};
        for (const cat of categories) {
            catLookup[cat.id] = {
                name: cat.title || "Uncategorized",
                weight: cat.weight || 0,
                extraCredit: cat.extraCredit || false,
            };
        }

        const rawAssignments = extractDatastore(html, "assignments") || [];
        for (const a of rawAssignments) {
            const cat = catLookup[a.categoryID] || { name: "Uncategorized", weight: 0 };
            assignments.push({
                name: a.name || "",
                category: cat.name,
                categoryWeight: cat.weight,
                points: a.points || 0,
                weight: a.weight || 0,
                dueDate: a.dueDate,
                fullDueTime: a.fullDueTime || "",
                type: a.type || "assignment",
                description: cleanHtml(a.description || ""),
                extraCredit: a.extraCredit || false,
                allowLateSubmission: a.allowLateSubmission || false,
                latePenalty: a.latePenalty ?? null,
                onlineSubmission: a.onlineSubmission || "",
                graded: a.graded ?? true,
            });
        }
    } catch (e) {
        console.warn(`⚠️ Could not fetch assignments for ${name}:`, e.message);
    }

    return {
        course: name,
        courseID,
        platform: "ls",
        syllabus: { text: syllabusText, links: syllabusLinks, isLinkOnly },
        assignments,
    };
}

// ═══════════════════════════════════════════════════════════════════
//  STORAGE (chrome.storage.local, shared across extension)
// ═══════════════════════════════════════════════════════════════════

const THROTTLE_MS = 60 * 60 * 1000; // 1 hour

/**
 * Read a value from chrome.storage.local.
 */
function storageGet(keys) {
    return new Promise((resolve) => {
        chrome.storage.local.get(keys, (result) => resolve(result));
    });
}

/**
 * Write values to chrome.storage.local.
 */
function storageSet(obj) {
    return new Promise((resolve, reject) => {
        chrome.storage.local.set(obj, () => {
            if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
            else resolve();
        });
    });
}

/**
 * Store data only if it has changed. Tracks lastFetched and lastChanged.
 * @returns {boolean} true if data was actually different
 */
async function storeIfChanged(key, newData) {
    const storageKey = `scraper_${key}`;
    const metaKey = `scraper_${key}_meta`;
    const newJson = JSON.stringify(newData);

    // Read existing data
    const existing = await storageGet([storageKey, metaKey]);
    const existingJson = JSON.stringify(existing[storageKey]);

    const now = new Date().toISOString();
    const meta = existing[metaKey] || {};

    if (existingJson === newJson) {
        // Data unchanged — update lastFetched only
        await storageSet({ [metaKey]: { ...meta, lastFetched: now } });
        console.log(`📦 ${storageKey}: unchanged, skipping write`);
        return false;
    }

    // Data changed — write new data + update both timestamps
    await storageSet({
        [storageKey]: newData,
        [metaKey]: { lastFetched: now, lastChanged: now },
    });
    console.log(`💾 ${storageKey}: updated (${newJson.length} chars)`);
    return true;
}

/**
 * Check if we should scrape based on the throttle interval.
 * @returns {boolean} true if enough time has passed since last fetch
 */
async function shouldScrape(site) {
    const metaKeys = site === "canvas"
        ? ["scraper_canvas_enumeration_meta"]
        : ["scraper_ls_enumeration_meta"];

    const existing = await storageGet(metaKeys);
    const meta = existing[metaKeys[0]];

    if (!meta || !meta.lastFetched) return true; // Never fetched

    const elapsed = Date.now() - new Date(meta.lastFetched).getTime();
    if (elapsed < THROTTLE_MS) {
        const minutesAgo = Math.round(elapsed / 60000);
        console.log(`⏳ ${site}: last fetched ${minutesAgo}m ago, skipping (throttle: 60m)`);
        return false;
    }
    return true;
}

// ═══════════════════════════════════════════════════════════════════
//  AUTO-EXECUTE: detect site, throttle, and scrape
// ═══════════════════════════════════════════════════════════════════

(async function main() {
    const site = detectSite();
    if (!site) {
        console.log("course_scraper.js: not on a recognized site, skipping");
        return;
    }

    // Throttle: skip if we fetched recently
    if (!(await shouldScrape(site))) return;

    console.log(`🚀 course_scraper.js running on: ${site}`);

    if (site === "canvas") {
        try {
            const enumeration = await enumerateCanvasCourses();
            await storeIfChanged("canvas_enumeration", enumeration);

            const inScope = enumeration.filter((c) => c.inScope);
            const courses = [];
            for (const c of inScope) {
                try {
                    courses.push(await scrapeCanvasCourse(c));
                    await new Promise((r) => setTimeout(r, 500));
                } catch (e) {
                    console.error(`❌ Canvas course ${c.name}:`, e.message);
                }
            }
            await storeIfChanged("canvas_courses", courses);
            console.log(`✅ Canvas done: ${enumeration.length} enumerated, ${courses.length} scraped`);
        } catch (e) {
            console.error("❌ Canvas scraper failed:", e.message);
        }
    }

    if (site === "ls") {
        try {
            const enumeration = await enumerateLSCourses();
            await storeIfChanged("ls_enumeration", enumeration);

            const courses = [];
            for (const c of enumeration) {
                try {
                    courses.push(await scrapeLSCourse(c));
                    await new Promise((r) => setTimeout(r, 500));
                } catch (e) {
                    console.error(`❌ LS course ${c.name}:`, e.message);
                }
            }
            await storeIfChanged("ls_courses", courses);
            console.log(`✅ LS done: ${enumeration.length} enumerated, ${courses.length} scraped`);
        } catch (e) {
            console.error("❌ LS scraper failed:", e.message);
        }
    }
})();
