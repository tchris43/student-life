/**
 * canvas_catalog.mjs — Snap-shot RAG Content Scraper
 *
 * Crawls all active Canvas courses and builds a rich content catalog for vectorization.
 *
 * For each course it collects:
 *   - Course metadata + syllabus text
 *   - Module tree (structure the instructor intended)
 *   - Full HTML body of every Page item (where the actual instructions live)
 *   - Assignment descriptions from the module tree
 *
 * Output: canvas_content.json  (git-ignored, can be large)
 *
 * Run: node experiments/super_scraper/canvas_catalog.mjs
 */

import fs from 'fs';
import path from 'path';
import https from 'https';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COOKIE_FILE = path.join(__dirname, '..', '..', 'scraper', 'canvas_cookies.txt');
const BASE_URL = 'https://byu.instructure.com/api/v1';

const HEADERS = {
    "accept": "application/json+canvas-string-ids, application/json",
    "x-requested-with": "XMLHttpRequest"
};

// ── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Fetch a Canvas API endpoint and return parsed JSON.
 * Returns null on 403 (permission denied) instead of throwing.
 */
/**
 * Fetch a Canvas API endpoint using Node's https module (avoids Windows Node v24 fetch crash).
 * Returns parsed JSON, or null on 403 (permission denied).
let totalRequests = 0;
let forbiddenRequests = 0;

function fetchCanvas(endpoint, cookieString) {
    totalRequests++;
    return new Promise((resolve) => {
        // Build path directly (don't use new URL — it encodes [] to %5B%5D, breaking Canvas params)
        const options = {
            hostname: 'byu.instructure.com',
            path: `/api/v1${endpoint}`,
            method: 'GET',
            headers: {
                ...HEADERS,
                'Cookie': cookieString,
                'Connection': 'close',
            },
        };
        const req = https.request(options, (res) => {
            if (res.statusCode === 403) {
                forbiddenRequests++;
                console.warn(`   ⚠️  Access Denied (403): ${endpoint}`);
                res.resume(); // drain the response
                return resolve(null);
            }
            if (res.statusCode < 200 || res.statusCode >= 300) {
                console.error(`   ❌ Failed: ${endpoint} — HTTP ${res.statusCode}`);
                res.resume();
                return resolve(null);
            }
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    const clean = body.replace(/^while\(1\);/, '').trim();
                    resolve(JSON.parse(clean));
                } catch (e) {
                    console.error(`   ❌ JSON parse error: ${endpoint} — ${e.message}`);
                    resolve(null);
                }
            });
        });
        req.on('error', (e) => {
            console.error(`   ❌ Request error: ${endpoint} — ${e.message} (code: ${e.code})`);
            resolve(null);
        });
        req.end();
    });
}

/**
 * Strip HTML tags and normalize whitespace into clean plain text.
 * Used so the vectorizer gets readable text, not raw HTML.
 */
function cleanHTML(html) {
    if (!html) return '';
    return html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<\/div>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n\s*\n\s*\n/g, '\n\n')
        .trim();
}

/**
 * Extract the page URL slug from a Canvas API page URL.
 *
 * Canvas module items give us URLs like:
 *   https://byu.instructure.com/api/v1/courses/32193/pages/module-1-overview
 * We need just the slug: "module-1-overview"
 */
function extractPageSlug(apiUrl) {
    if (!apiUrl) return null;
    const match = apiUrl.match(/\/pages\/([^/?]+)/);
    return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Small delay between requests to be a polite API citizen.
 */
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// ── Module Walker ─────────────────────────────────────────────────────────────

/**
 * Walk every module in a course, fetch full content for Page items,
 * and return a structured array of modules with enriched items.
 *
 * Each enriched item includes:
 *   - title, type, apiUrl
 *   - pageText: cleaned plain-text body (for Page items only)
 */
async function walkModules(courseId, cookieString) {
    // Step 1: Fetch the module list with nested items
    const params = new URLSearchParams();
    params.append('include[]', 'items');
    params.append('per_page', '100');
    const modules = await fetchCanvas(`/courses/${courseId}/modules?${params.toString()}`, cookieString);

    if (!modules) return [];

    const enrichedModules = [];

    for (const mod of modules) {
        console.log(`      📦 Module: "${mod.name}" (${(mod.items || []).length} items)`);

        const enrichedItems = [];

        for (const item of (mod.items || [])) {
            const enrichedItem = {
                id: item.id,
                title: item.title,
                type: item.type,           // "Page", "Assignment", "Quiz", "ExternalUrl", etc.
                apiUrl: item.url || null,
                htmlUrl: item.html_url || null,
                pageText: null,            // only populated for Page items
            };

            // For Page items: fetch the actual HTML body
            if (item.type === 'Page' && item.url) {
                const slug = extractPageSlug(item.url);
                if (slug) {
                    await sleep(150); // be polite — ~6 req/sec max
                    const page = await fetchCanvas(`/courses/${courseId}/pages/${slug}`, cookieString);
                    if (page && page.body) {
                        const cleaned = cleanHTML(page.body);
                        if (cleaned) {
                            enrichedItem.pageText = cleaned;
                            const preview = cleaned.substring(0, 80).replace(/\n/g, ' ');
                            console.log(`         ✅ Page "${item.title}": ${cleaned.length} chars — "${preview}..."`);
                        } else {
                            console.log(`         ⚠️  Page "${item.title}": empty after stripping HTML`);
                        }
                    } else {
                        console.log(`         ⚠️  Page "${item.title}": no body returned`);
                    }
                }
            }

            enrichedItems.push(enrichedItem);
        }

        enrichedModules.push({
            id: mod.id,
            name: mod.name,
            position: mod.position,
            items: enrichedItems,
        });
    }

    return enrichedModules;
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function run() {
    console.log('🚀 Canvas Module Walker — RAG Content Scraper\n');

    if (!fs.existsSync(COOKIE_FILE)) {
        console.error('❌ Cookie file not found at:', COOKIE_FILE);
        console.error('   Paste your canvas_cookies.txt content and try again.');
        process.exit(1);
    }
    const rawCookies = fs.readFileSync(COOKIE_FILE, 'utf8').trim();
    // Normalize: remove spaces around = (handles `canvas_session = VALUE` → `canvas_session=VALUE`)
    const cookies = rawCookies.replace(/\s*=\s*/g, '=');

    // 1. Fetch active courses (include syllabus body)
    console.log('📚 Fetching courses...');
    const courses = await fetchCanvas(
        '/courses?enrollment_type=student&enrollment_state=active&include[]=syllabus_body&include[]=term&per_page=50',
        cookies
    );
    if (!courses || courses.length === 0) {
        console.error('❌ No active courses found. Check your cookies.');
        process.exit(1);
    }
    console.log(`✅ Found ${courses.length} courses:\n`);
    courses.forEach(c => console.log(`   - [${c.id}] ${c.name}`));

    const catalog = [];

    for (const course of courses) {
        console.log(`\n${'─'.repeat(60)}`);
        console.log(`🎓 ${course.name} (ID: ${course.id})`);
        console.log(`${'─'.repeat(60)}`);

        const syllabusText = cleanHTML(course.syllabus_body);
        if (syllabusText) {
            console.log(`   ✅ Syllabus: ${syllabusText.length} chars`);
        } else {
            console.log(`   ⚠️  No syllabus found`);
        }

        // 2. Walk modules and fetch all page content
        console.log(`   🔍 Walking modules...`);
        const modules = await walkModules(course.id, cookies);

        // 3. Count what we got
        const totalItems = modules.reduce((sum, m) => sum + m.items.length, 0);
        const pageItems = modules.reduce((sum, m) =>
            sum + m.items.filter(i => i.type === 'Page' && i.pageText).length, 0);

        console.log(`\n   📊 Summary: ${modules.length} modules, ${totalItems} items, ${pageItems} pages with content`);

        catalog.push({
            courseId: course.id,
            courseName: course.name,
            courseCode: course.course_code,
            term: course.term?.name || null,
            syllabusText,
            modules,
            counts: {
                modules: modules.length,
                totalItems,
                pagesWithContent: pageItems,
            }
        });
    }

    // GUARD: Check if we hit too many 403s before saving garbage
    if (totalRequests > 0 && (forbiddenRequests / totalRequests) > 0.5) {
        console.error(`\n❌ CRITICAL: ${forbiddenRequests} out of ${totalRequests} API requests returned 403 Forbidden.`);
        console.error(`   Your Canvas session cookie has likely expired. Aborting save to prevent overwriting with an empty skeleton.`);
        process.exit(1);
    }

    // 4. Save to file
    const outPath = path.join(__dirname, 'canvas_content.json');
    fs.writeFileSync(outPath, JSON.stringify(catalog, null, 2));

    const totalPages = catalog.reduce((sum, c) => sum + c.counts.pagesWithContent, 0);
    const totalModules = catalog.reduce((sum, c) => sum + c.counts.modules, 0);

    console.log(`\n${'═'.repeat(60)}`);
    console.log(`✅ Done! Saved to: canvas_content.json`);
    console.log(`   ${catalog.length} courses | ${totalModules} modules | ${totalPages} pages scraped`);
    console.log(`${'═'.repeat(60)}`);
}

run();
