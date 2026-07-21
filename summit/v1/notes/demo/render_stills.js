// Renders the recursion probe transcript to high-res PNG stills.
// Usage: node render_stills.js   (from summit/v1/notes/demo/)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

(async () => {
  const htmlPath = path.resolve(__dirname, 'probe_recursion_video_transcript.html');
  const fileUrl = 'file://' + htmlPath.replace(/\\/g, '/');
  const outDir = path.resolve(__dirname, 'stills');
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 900, height: 1400 },
    deviceScaleFactor: 3,            // 3x -> crisp at any zoom in the editor
  });
  const page = await context.newPage();
  await page.goto(fileUrl, { waitUntil: 'networkidle' });

  // 1) Full page (gray Summit ground) — overview + pan/scroll B-roll source
  await page.screenshot({ path: path.join(outDir, 'probe_full.png'), fullPage: true });

  // 2) Each turn as its own transparent PNG (drop-in for reveals/holds)
  await page.addStyleTag({ content: 'body{background:transparent!important}' });
  const turns = await page.locator('.turn').all();
  let i = 1;
  for (const t of turns) {
    const cls = (await t.getAttribute('class')) || '';
    const role = cls.includes('student') ? 'student' : 'summit';
    const n = String(i).padStart(2, '0');
    await t.screenshot({ path: path.join(outDir, `turn_${n}_${role}.png`), omitBackground: true });
    i++;
  }

  await browser.close();
  console.log(`done: probe_full.png + ${turns.length} per-turn PNGs -> ${outDir}`);
})().catch(e => { console.error(e); process.exit(1); });
