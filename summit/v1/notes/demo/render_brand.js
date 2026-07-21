// Renders the title card + a fresh dashboard still to high-res PNGs.
// Serves summit/v1/public/ statically so the dashboard's /theme.css + mock render exactly as in prod.
// Usage: node render_brand.js   (from summit/v1/notes/demo/)
const { chromium } = require('playwright');
const http = require('http');
const path = require('path');
const fs = require('fs');

const PUBLIC_DIR = path.resolve(__dirname, '..', '..', 'public');
const OUT = path.resolve(__dirname, 'stills');
fs.mkdirSync(OUT, { recursive: true });

const MIME = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.svg':'image/svg+xml', '.png':'image/png', '.json':'application/json', '.ico':'image/x-icon' };

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const file = path.join(PUBLIC_DIR, p);
      if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

(async () => {
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch();

  // 1) Title card — exact 1920x1080 video frame, 2x -> 4K crisp
  {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto('file://' + path.resolve(__dirname, 'title_card.html').replace(/\\/g, '/'), { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(OUT, 'title_card.png') });
    await ctx.close();
  }

  // 2) Dashboard mock — real page, 3x
  {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${port}/class-gap-map.html`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.concept-row');            // wait for mock render
    await page.screenshot({ path: path.join(OUT, 'dashboard_mock.png'), fullPage: true });

    // 2b) Same, with the weakest concept expanded to its histogram (the drill-down shot)
    const rows = await page.locator('.concept-row.expandable').all();
    if (rows.length) {
      await rows[0].click();                               // weakest-first → first row is "The unwind"
      await page.waitForSelector('.hist-bars');
      await page.screenshot({ path: path.join(OUT, 'dashboard_drilldown.png'), fullPage: true });
    }
    await ctx.close();
  }

  // 3) Student home / launchpad — laptop-screen framing, 2x
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto('file://' + path.resolve(__dirname, 'student_home.html').replace(/\\/g, '/'), { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(OUT, 'student_home.png') });
    await ctx.close();
  }

  // 4) Decomposition view — CROPPED to intro + the concepts card (the legible
  //    "review & edit" beat; the answer-key/rubric detail below is too much for a 3s shot).
  //    Full version also saved for reference.
  {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 1500 }, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${port}/decomposition-view.html`, { waitUntil: 'networkidle' });
    try { await page.waitForSelector('.principle', { timeout: 8000 }); } catch (e) { /* screenshot whatever rendered */ }
    await page.screenshot({ path: path.join(OUT, 'decomposition_full.png'), fullPage: true });
    // crop from the top through the bottom of the concepts card (the .card that holds the principles)
    const conceptsCard = page.locator('.card').filter({ has: page.locator('.principle') }).first();
    const box = await conceptsCard.boundingBox();
    if (box) {
      await page.screenshot({ path: path.join(OUT, 'decomposition_view.png'), clip: { x: 0, y: 0, width: 900, height: Math.ceil(box.y + box.height + 22) } });
    } else {
      await page.screenshot({ path: path.join(OUT, 'decomposition_view.png') });
    }
    await ctx.close();
  }

  // 5) Publish card (step 3) — laptop framing, 2x
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto('file://' + path.resolve(__dirname, 'publish_card.html').replace(/\\/g, '/'), { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(OUT, 'publish_card.png') });
    await ctx.close();
  }

  // 6) Student score (the individual->class bridge), 3x
  {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    await page.goto('file://' + path.resolve(__dirname, 'student_score.html').replace(/\\/g, '/'), { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(OUT, 'student_score.png'), fullPage: true });
    await ctx.close();
  }

  // 7) Demo end-card — full 1920x1080 video frame (real QR via /lib/qr.js), 2x -> 4K
  {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${port}/demo-endcard.html`, { waitUntil: 'networkidle' });
    try { await page.waitForSelector('#qr svg', { timeout: 8000 }); } catch (e) { /* fallback text will show */ }
    await page.screenshot({ path: path.join(OUT, 'end_card.png') });
    await ctx.close();
  }

  // 8) Probe chat background — empty session frame (1920x1080) for the bubble overlay, 2x
  {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto('file://' + path.resolve(__dirname, 'probe_chat_bg.html').replace(/\\/g, '/'), { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(OUT, 'probe_chat_bg.png') });
    await ctx.close();
  }

  await browser.close();
  server.close();
  console.log('done -> all stills incl. publish_card.png, student_score.png, end_card.png, probe_chat_bg.png');
})().catch(e => { console.error(e); process.exit(1); });
