import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
// Since canvas_api.js is CommonJS, we'll handle the import carefully or just recreate the fetch logic
// Actually, I'll just use the logic from canvas_api here to make it self-contained.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COOKIE_FILE = path.join(__dirname, '..', '..', 'scraper', 'canvas_cookies.txt');
const BASE_URL = 'https://byu.instructure.com/api/v1';

const HEADERS = {
    "accept": "application/json+canvas-string-ids, application/json",
    "x-requested-with": "XMLHttpRequest"
};

async function fetchCanvas(endpoint, cookieString) {
    const url = `${BASE_URL}${endpoint}`;
    try {
        const response = await fetch(url, {
            headers: { ...HEADERS, 'Cookie': cookieString },
            credentials: 'include'
        });
        if (response.status === 403) {
            console.warn(`   ⚠️ Access Denied (403): ${endpoint}`);
            return null;
        }
        if (!response.ok) throw new Error(`Status: ${response.status}`);
        const text = await response.text();
        return JSON.parse(text.replace(/^while\(1\);/, '').trim());
    } catch (err) {
        console.error(`   ❌ Failed: ${endpoint} - ${err.message}`);
        return null;
    }
}

async function run() {
    console.log("🚀 Starting Canvas Super-Scraper (Tier 3 Discovery Experiment)...");

    if (!fs.existsSync(COOKIE_FILE)) {
        console.error("❌ Cookie file not found!");
        process.exit(1);
    }
    const cookies = fs.readFileSync(COOKIE_FILE, 'utf8').trim();

    try {
        console.log("📚 Fetching courses...");
        const courses = await fetchCanvas('/courses?enrollment_type=student&enrollment_state=active', cookies);

        let catalog = [];

        for (const course of courses) {
            console.log(`\n🔍 Cataloging: ${course.name} (${course.id})`);

            // 1. Fetch Files
            console.log("   📂 Fetching files...");
            const files = await fetchCanvas(`/courses/${course.id}/files?per_page=100`, cookies);

            // 2. Fetch Modules
            console.log("   📦 Fetching modules...");
            const modules = await fetchCanvas(`/courses/${course.id}/modules?include[]=items&per_page=100`, cookies);

            // 3. Fetch Pages
            console.log("   📄 Fetching pages...");
            const pages = await fetchCanvas(`/courses/${course.id}/pages?per_page=100`, cookies);

            catalog.push({
                courseId: course.id,
                courseName: course.name,
                counts: {
                    files: (files || []).length,
                    modules: (modules || []).length,
                    pages: (pages || []).length
                },
                files: (files || []).map(f => ({ id: f.id, name: f.display_name, size: f.size, url: f.url, type: f['content-type'] })),
                modules: (modules || []).map(m => ({
                    id: m.id,
                    name: m.name,
                    items: (m.items || []).map(i => ({ id: i.id, title: i.title, type: i.type, url: i.url || i.html_url }))
                })),
                pages: (pages || []).map(p => ({ id: p.page_id, title: p.title, url: p.html_url }))
            });
        }

        const outPath = path.join(__dirname, 'canvas_catalog.json');
        fs.writeFileSync(outPath, JSON.stringify(catalog, null, 2));
        console.log(`\n✅ Catalog complete! Saved to: ${outPath}`);
        console.log(`Captured ${catalog.length} courses.`);

    } catch (err) {
        console.error("❌ Error:", err.message);
    }
}

run();
