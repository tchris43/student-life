#!/usr/bin/env node
/**
 * report-proof.js — run the probe report in a real browser and PROVE the claims.
 *
 * WHY THIS EXISTS. Over one evening the report shipped three layout bugs that every
 * check I wrote agreed with: a stray `+` that reparented the session pane, a
 * truncation test that can never fire on a line-clamped box, and a scroll lock left
 * behind by an edit that matched the wrong copy of a rule. In each case the answer
 * came from Taylor opening the page, not from my tests — because my tests shared the
 * code's assumptions. This does not: it drives a real Chromium, at a deliberately
 * SHORT viewport, and asserts what a person would check with their eyes.
 *
 *   node tests/tools/report-proof.js [sessionId]
 *
 * Writes screenshots next to the assertions so a claim like "it scrolls now" arrives
 * with a picture of the top and the bottom of the page.
 *
 * Not part of the deploy gate: it needs Playwright, a browser download, and the
 * database. It is the thing to run before telling Taylor a layout claim is true.
 */
'use strict';

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SESSION = process.argv[2] || 'probe-v2-3a1f561d-1a07-4cd1-9ee5-457e90acdda7';
const OUT = path.join(__dirname, '..', '..', 'qa-reports', 'report-proof');

// Deliberately short. Every layout bug this evening was invisible at 900px tall and
// obvious at 620 — the failure mode is always "there was less room than I assumed".
const VIEWPORTS = [
  { w: 1440, h: 900, name: 'roomy' },
  { w: 1360, h: 768, name: 'laptop' },
  { w: 1280, h: 620, name: 'short' },
];

function loadReportFns(html) {
  const block = [...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1]).pop();
  const src = block.slice(block.indexOf('function gvEsc'));
  return src.slice(0, src.indexOf('function renderReport'));
}

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (_) { console.error('playwright not installed — run from summit/v1'); process.exit(2); }

  const db = require('../../db.js');
  const result = await db.getProbeResult(SESSION);
  const turns = await db.getProbeTranscriptForOwner(SESSION);
  if (!result || !result.cards) { console.error(`no cards on ${SESSION}`); process.exit(2); }

  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'probe.html'), 'utf8');
  const fns = loadReportFns(html);
  fs.mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch();
  let failures = 0;

  for (const vp of VIEWPORTS) {
    const page = await browser.newPage({ viewport: { width: vp.w, height: vp.h } });
    await page.setContent(
      html.replace(/<script(?![^>]*src=)[\s\S]*?<\/script>/g, '')
          .replace(/<script src[^>]*><\/script>/g, ''),
      { waitUntil: 'domcontentloaded' },
    );
    // theme.css by hand: setContent leaves <link href="/theme.css"> unresolved, and
    // without it the screenshots show unstyled transcript text rather than the chat
    // bubbles the learner actually sees — which is most of what a screenshot is for.
    await page.addStyleTag({ path: path.join(__dirname, '..', '..', 'public', 'theme.css') });
    await page.evaluate(([code, cards, ts]) => {
      ['startScreen', 'chatScreen', 'bootLoading'].forEach((id) => {
        const e = document.getElementById(id); if (e) e.style.display = 'none';
      });
      document.getElementById('resultScreen').style.display = '';
      window.sessionId = 'proof';
      // Run the page's OWN functions. A re-implementation here would re-introduce
      // exactly the class of bug this file exists to catch.
      (0, eval)(code + '\nwindow.__rep={repBuild,repRenderNote,repGoTo,repWire,setTurns(t){repTurns=t;}};');
      window.__rep.setTurns(ts);
      document.getElementById('report').innerHTML =
        window.__rep.repBuild(cards, 'report proof', ts.length);
      window.__rep.repWire();
      window.__rep.repGoTo(0, false);
    }, [fns, result.cards, turns]);
    await page.waitForTimeout(200);

    const top = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const box = (s) => { const e = q(s); return e ? e.getBoundingClientRect() : null; };
      const rep = q('.rep');
      const fix = q('.rep .fix');
      const clamped = fix.style.webkitLineClamp;
      fix.style.webkitLineClamp = 'unset';
      const fixFull = fix.scrollHeight;
      fix.style.webkitLineClamp = clamped;
      return {
        // Does the report scroll AT ALL, and by how much?
        scrollable: rep.scrollHeight - rep.clientHeight,
        panesSideBySide: Math.abs(box('.rep .pane.work').y - box('.rep .pane.live').y) < 10,
        // Everything the learner reads must be present and non-empty.
        beliefH: Math.round(box('.rep .belief').height),
        saidH: Math.round(box('.rep .said').height),
        fixH: Math.round(box('.rep .fix').height),
        // Text hidden with no control to open it is the failure that keeps shipping.
        fixHidden: fixFull > fix.clientHeight + 2,
        moreShown: q('.rep .fix-more').style.display !== 'none',
        sessionScrolls: (() => { const p = q('.rep .pane-scroll'); return p.scrollHeight - p.clientHeight > 4; })(),
      };
    });
    await page.screenshot({ path: path.join(OUT, `${vp.name}-top.png`) });

    // Actually scroll it, the way a person would, and look at the bottom.
    const bottom = await page.evaluate(() => {
      const rep = document.querySelector('.rep');
      const before = rep.scrollTop;
      rep.scrollTop = rep.scrollHeight;
      const moved = rep.scrollTop - before;
      const stepper = document.querySelector('.rep .actions').getBoundingClientRect();
      return { moved: Math.round(moved), stepperVisible: stepper.bottom <= window.innerHeight + 2 };
    });
    await page.screenshot({ path: path.join(OUT, `${vp.name}-bottom.png`) });

    const problems = [];
    if (top.scrollable > 4 && bottom.moved < 4) problems.push('content overflows but will not scroll');
    if (!top.panesSideBySide) problems.push('panes stacked');
    if (top.beliefH < 8) problems.push('belief not rendered');
    if (top.saidH < 8) problems.push("learner's quote not rendered");
    if (top.fixH < 8) problems.push('correction not rendered');
    if (top.fixHidden && !top.moreShown) problems.push('correction cut with no control to open it');
    if (!bottom.stepperVisible) problems.push('stepper unreachable after scrolling to the bottom');

    const ok = problems.length === 0;
    if (!ok) failures += 1;
    console.log(`${vp.w}x${vp.h} ${ok ? 'OK  ' : 'FAIL'} scroll=${top.scrollable}px moved=${bottom.moved}px `
      + `belief=${top.beliefH} said=${top.saidH} fix=${top.fixH} `
      + `${top.fixHidden ? (top.moreShown ? 'clamped+control' : 'CLAMPED SILENTLY') : 'whole'}`
      + (ok ? '' : `\n     ${problems.join('; ')}`));
    await page.close();
  }

  await browser.close();
  console.log(`screenshots: ${OUT}`);
  console.log(failures ? `${failures} viewport(s) FAILED` : 'ALL VIEWPORTS OK');
  process.exit(failures ? 1 : 0);
})();
