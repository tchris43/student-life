// Renders "build-on" probe chat frames: chat_frame_01..14, each showing the first
// N turns of the session (bottom-anchored). Cut between them and the chat reads as
// progressing live — no overlays. Usage: node render_chat_frames.js
const { chromium } = require('playwright');
const { pathToFileURL } = require('url');
const path = require('path');
const fs = require('fs');

const OUT = path.resolve(__dirname, 'stills', 'chat_frames');
fs.mkdirSync(OUT, { recursive: true });
const SCENE = pathToFileURL(path.resolve(__dirname, 'probe_chat_scene.html')).href;
const TOTAL = 14;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  for (let n = 1; n <= TOTAL; n++) {
    await page.goto(`${SCENE}?upto=${n}`, { waitUntil: 'networkidle' });
    const nn = String(n).padStart(2, '0');
    await page.screenshot({ path: path.join(OUT, `chat_frame_${nn}.png`) });
  }
  await browser.close();
  console.log(`done -> ${TOTAL} frames in ${OUT}`);
})().catch(e => { console.error(e); process.exit(1); });
