// ADOPT-SUMMIT-UI — link summit-ui.css into a page and map its ad-hoc hexes onto tokens.
//
// WHY THIS EXISTS (2026-09-01). 29 of 34 pages under public/ carried their own
// <style> block with its own near-miss of the product's palette, which is exactly
// the drift summit-ui.css was written to stop. Migrating them by hand is the same
// twenty substitutions each time, and doing it by hand is how project.html:123 got
// turned white -- a bulk replace that could not tell light ground from the navy band.
//
// This is a MECHANICAL AID, not an authority:
//   * It never touches a line carrying <polygon, favicon or data:image, so the coral
//     logo mark and the favicons survive the coral retirement, per Taylor's ruling.
//   * It never renames a class or an id. Gates that live in markup (.role-tile,
//     .hidden, .card.active) are untouched by construction.
//   * It cannot tell whether an element sits on light or dark ground. Anything drawn
//     on the navy band needs --su-on-accent or --su-accent-on-dark and must be fixed
//     BY HAND after a run. Check every swap on a header, band or dropdown.
//   * It cannot see contrast. Mapping #ccc to --su-hair once made disabled buttons
//     lighter than before -- white on near-white -- and only a screenshot caught it.
//
// Run:  node scripts/adopt-summit-ui.js public/faq.html [more.html ...]
//       node scripts/adopt-summit-ui.js --dry public/faq.html
'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Lines matching this keep their colours: the mark is the one place coral lives on.
const PROTECT = /<polygon|favicon|data:image|adopt-summit-ui/i;

// Ordered longest-first so #1a1a3e is consumed before a bare #1a1 could be.
const MAP = [
  // identity — coral and the older navies all collapse onto the one accent pair
  ['#e85d4a', 'var(--su-accent)'], ['#d04a37', 'var(--su-accent-deep)'],
  ['#3d3570', 'var(--su-accent)'], ['#3552cc', 'var(--su-accent)'],
  ['#2563eb', 'var(--su-accent)'], ['#2a2a52', 'var(--su-accent)'],
  ['#1a1a3e', 'var(--su-accent-deep)'],
  ['#f3f1fa', 'var(--su-accent-soft)'], ['#ecedf5', 'var(--su-accent-soft)'],
  // state — gap / shaky / held, text step vs wash
  ['#a8071a', 'var(--su-gap)'], ['#c0392b', 'var(--su-gap)'], ['#b91c1c', 'var(--su-gap)'],
  ['#ffa39e', 'var(--su-gap-wash)'], ['#f5c6cb', 'var(--su-gap-wash)'],
  ['#fff1f0', 'var(--su-gap-wash)'], ['#fff5f5', 'var(--su-gap-wash)'],
  ['#b8590f', 'var(--su-shaky)'], ['#fed7aa', 'var(--su-shaky)'],
  ['#fff7ed', 'var(--su-shaky-wash)'],
  ['#16a34a', 'var(--su-held)'], ['#10b981', 'var(--su-held)'], ['#2d8f47', 'var(--su-held-fill)'],
  // structure
  ['#cfcfd6', 'var(--su-hair)'], ['#e5e5e5', 'var(--su-hair)'], ['#e5e5ea', 'var(--su-hair)'],
  ['#f0f0f5', 'var(--su-hair)'], ['#eee', 'var(--su-hair)'], ['#ddd', 'var(--su-hair)'],
  ['#fafaff', 'var(--su-bg-alt)'], ['#f5f5f8', 'var(--su-bg-alt)'],
  ['#f9fafb', 'var(--su-bg-alt)'], ['#eef', 'var(--su-bg-alt)'],
  // ink — #888 (3.54:1) and #999 (2.85:1) were under the 4.5:1 floor for small
  // text; --su-mute is 4.67:1, so these two are a contrast fix, not just a swap.
  ['#888', 'var(--su-mute)'], ['#999', 'var(--su-mute)'], ['#777', 'var(--su-mute)'],
  ['#666', 'var(--su-mid)'], ['#555', 'var(--su-mid)'], ['#444', 'var(--su-mid)'],
  ['#333', 'var(--su-ink)'], ['#222', 'var(--su-ink)'],
];

const LINK = '<link rel="stylesheet" href="/summit-ui.css">';
const dry = process.argv.includes('--dry');
const files = process.argv.slice(2).filter((a) => a !== '--dry');
if (!files.length) { console.error('usage: node scripts/adopt-summit-ui.js [--dry] <file.html ...>'); process.exit(1); }

let grand = 0;
for (const file of files) {
  let src = fs.readFileSync(file, 'utf8');
  let linked = src.includes('summit-ui.css');
  if (!linked) {
    // Sit next to theme.css where there is one, else just before </head>.
    if (/<link[^>]+theme\.css[^>]*>/.test(src)) {
      src = src.replace(/(<link[^>]+theme\.css[^>]*>)/, `$1\n  ${LINK}`);
    } else {
      src = src.replace(/<\/head>/, `  ${LINK}\n</head>`);
    }
    linked = true;
  }

  let swaps = 0;
  const out = src.split('\n').map((line) => {
    if (PROTECT.test(line)) return line;
    for (const [from, to] of MAP) {
      const re = new RegExp(from.replace('#', '#') + '\\b', 'gi');
      const hit = line.match(re);
      if (hit) { swaps += hit.length; line = line.replace(re, to); }
    }
    return line;
  }).join('\n');

  if (!dry) fs.writeFileSync(file, out, 'utf8');
  grand += swaps;
  console.log(`  ${dry ? 'would map' : 'mapped'} ${String(swaps).padStart(3)}  ${path.basename(file)}`);
}
console.log(`${dry ? 'DRY RUN — ' : ''}${grand} swaps across ${files.length} file(s).`);
console.log('REMINDER: check anything on the navy band by hand, and LOOK at the page.');
