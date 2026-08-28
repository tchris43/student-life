#!/usr/bin/env node
// ── Canonical legal markdown → the live public/legal/*.html pages ───────────
//
// IN ONE LINE: renders `notes/legal/reviewed/CANONICAL_*.md` into the existing
// legal-page shell so the published policy and the reviewed source can never
// drift apart by hand-editing.
//
// WHY A SCRIPT AND NOT A ONE-TIME PASTE (Taylor, 2026-08-27): the live pages sat
// at "Effective: 2026-05-21" for three months while the product grew an entire
// professor-facing surface, because updating them meant hand-editing HTML nobody
// wanted to touch. Re-running this is cheap; re-doing the paste is not.
//
// AUDIT: this is a DELIBERATELY SMALL markdown subset — headings, bold, italic,
// links, bullets, and pipe tables — matched to what the canonical documents
// actually use. It is not a general markdown renderer. If a future edit reaches
// for a feature that is not here (nested lists, code fences, images), it will
// render as literal text rather than break loudly, so eyeball the output.

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'notes', 'legal', 'reviewed');
const OUT = path.join(ROOT, 'public', 'legal');

const FAVICON =
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28'>" +
  "<polygon points='14,4 26,24 2,24' fill='%238a8ab0' opacity='0.6'/>" +
  "<polygon points='14,4 20,24 8,24' fill='%23c0c0d8'/>" +
  "<polygon points='14,4 17,10 11,10' fill='white'/>" +
  "<line x1='14' y1='4' x2='14' y2='1' stroke='white' stroke-width='0.8'/>" +
  "<polygon points='14,1 19,2.5 14,4' fill='%23e85d4a'/></svg>";

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Inline: bold, italic, links, and bare emails. Order matters — links before
// bold, so a bolded link keeps its href.
function inline(s) {
  let t = esc(s);
  t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  // A bare email becomes a mailto — the contact address is the single most
  // useful link on either page and it should not be a dead string.
  t = t.replace(/(?<!["'>])\b([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\b/gi,
    '<a href="mailto:$1">$1</a>');
  return t;
}

const NL = String.fromCharCode(10);

function render(md) {
  const lines = md.split('\n');
  const out = [];
  let i = 0;
  let inList = false;

  const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };

  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();

    if (t === '' || t === '---') { closeList(); i++; continue; }

    // Pipe table — header row, separator, then body until a non-pipe line.
    if (t.startsWith('|') && (lines[i + 1] || '').trim().startsWith('|--')) {
      closeList();
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      out.push('<table>');
      out.push('<thead><tr>' + cells(t).map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead>');
      out.push('<tbody>');
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        out.push('<tr>' + cells(lines[i]).map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>');
        i++;
      }
      out.push('</tbody></table>');
      continue;
    }

    const h = /^(#{1,4})\s+(.*)$/.exec(t);
    if (h) {
      closeList();
      // The document's own H1 is dropped — the page shell supplies the title.
      if (h[1].length > 1) out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      i++; continue;
    }

    // Blockquote — the agreement uses these for the "why this term exists"
    // asides, which are the most-read part of the document. Rendering them as
    // literal "&gt;" made section 2 unreadable.
    if (t.startsWith('>')) {
      closeList();
      const q = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        q.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      out.push('<blockquote>' + render(q.join(NL)) + '</blockquote>');
      continue;
    }

    // Ordered list. A numbered item may carry indented continuation lines and a
    // nested bullet block; both belong INSIDE the <li>, or the numbering restarts
    // and the document reads as though the terms are unrelated.
    if (/^\d+\.\s+/.test(t)) {
      closeList();
      out.push('<ol>');
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const chunk = [lines[i].trim().replace(/^\d+\.\s+/, '')];
        i++;
        while (i < lines.length) {
          const raw = lines[i];
          const n = raw.trim();
          if (n === '') { chunk.push(''); i++; continue; }
          if (/^\d+\.\s+/.test(n)) break;
          if (!/^\s/.test(raw) && !n.startsWith('>')) break;
          chunk.push(n); i++;
        }
        while (chunk.length && chunk[chunk.length - 1] === '') chunk.pop();
        out.push(`<li>${render(chunk.join(NL)).replace(/^<p>|<\/p>$/g, '')}</li>`);
      }
      out.push('</ol>');
      continue;
    }

    if (/^[-*]\s+/.test(t)) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${inline(t.replace(/^[-*]\s+/, ''))}</li>`);
      i++; continue;
    }

    // Paragraph — join wrapped source lines until a blank or a new block.
    closeList();
    const buf = [t];
    i++;
    while (i < lines.length) {
      const n = lines[i].trim();
      if (n === '' || n === '---' || /^#{1,4}\s/.test(n) || /^[-*]\s/.test(n)
        || /^\d+\.\s/.test(n) || n.startsWith('|') || n.startsWith('>')) break;
      buf.push(n); i++;
    }
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }
  closeList();
  return out.join('\n    ');
}

function page({ title, effective, body }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Summit — ${title}</title>
  <link rel="icon" href="${FAVICON}">
  <link rel="stylesheet" href="/theme.css">
  <style>
    body { margin: 0; padding: 0; font-family: system-ui, -apple-system, sans-serif; color: #222; line-height: 1.6; background: white; }
    .legal { max-width: 720px; margin: 0 auto; padding: 60px 24px; }
    h1 { font-size: 1.8em; margin: 0 0 8px 0; }
    .effective { color: #888; margin: 0 0 24px 0; font-size: 0.9em; }
    h2 { font-size: 1.15em; margin: 28px 0 8px 0; }
    h3 { font-size: 1.02em; margin: 20px 0 6px 0; }
    p, li { font-size: 0.97em; }
    ul { padding-left: 20px; }
    li { margin: 4px 0; }
    table { border-collapse: collapse; width: 100%; margin: 14px 0; font-size: 0.92em; display: block; overflow-x: auto; }
    th, td { border: 1px solid #e5e5e0; padding: 8px 10px; text-align: left; vertical-align: top; }
    th { background: #faf9f7; font-weight: 600; }
    ol { padding-left: 22px; }
    ol > li { margin: 10px 0; }
    blockquote { margin: 10px 0 10px 0; padding: 8px 14px; border-left: 3px solid #e5e5e0; background: #faf9f7; color: #444; font-size: 0.94em; }
    blockquote p { margin: 6px 0; }
    a { color: #e85d4a; }
    @media (max-width: 600px) { .legal { padding: 32px 18px; } h1 { font-size: 1.5em; } }
  </style>
</head>
<body>
  <main class="legal">
    <h1>${title}</h1>
    <p class="effective">Effective: ${effective} &middot; <a href="/">Back to Summit</a></p>

    ${body}
  </main>
</body>
</html>
`;
}

// `dir` decides who can read it. PUBLISHED pages go to public/legal/ and are
// world-readable; the Reynolds understanding is a private agreement between two
// parties and MUST NOT land there. Getting this wrong publishes a named
// professor's signed terms to the open internet, so the destination is explicit
// on every job rather than defaulted.
const PUBLISHED = OUT;
const PRIVATE = path.join(ROOT, 'notes', 'legal', 'to_send');

const JOBS = [
  { src: 'CANONICAL_privacy_policy.md', out: 'privacy.html', title: 'Privacy Policy', dir: PUBLISHED },
  { src: 'CANONICAL_terms_of_service.md', out: 'terms.html', title: 'Terms of Service', dir: PUBLISHED },
  // Generated as of 2026-08-28. It was hand-maintained until then, which is exactly how it
  // sat at "Effective: 2026-05-21" naming a sole proprietorship and a personal gmail while
  // the Terms next door said something different about the same refund.
  { src: 'CANONICAL_refund_policy.md', out: 'refund-policy.html', title: 'Refund Policy', dir: PUBLISHED },
  { src: '08_Reynolds_Pilot_Understanding_draft.md', out: 'REYNOLDS_pilot_understanding.html',
    title: 'Summit Pilot — Written Understanding', dir: PRIVATE, noDateCheck: true },
];

let failed = false;
for (const job of JOBS) {
  const srcPath = path.join(SRC, job.src);
  if (!fs.existsSync(srcPath)) {
    console.error(`[legal] MISSING SOURCE: ${srcPath}`);
    failed = true;
    continue;
  }
  // CRLF normalisation is load-bearing, not cosmetic: the front-matter strip and
  // the table lookahead both match on "\n", and these files are edited on Windows.
  // Without this the whole header block leaks into the rendered body.
  const md = fs.readFileSync(srcPath, 'utf8').replace(/\r\n/g, '\n');

  // The effective date is read from the document, never passed in — the source
  // of truth for "when did this take effect" is the document itself.
  const m = /Effective date:\s*\*\*([^*]+)\*\*/.exec(md);
  if (!m && !job.noDateCheck) {
    console.error(`[legal] ${job.src}: no "Effective date: **...**" line found`);
    failed = true;
    continue;
  }
  const effective = m ? m[1] : 'Draft — prepared 2026-08-27';

  // Strip the front matter block (title through the first ---) so the shell's
  // own <h1> and effective line are not duplicated in the body.
  //
  // NOT for the agreement: its front matter is the PARTIES BLOCK -- who is bound,
  // which courses, what term, who to contact. Dropping that leaves a document that
  // never says who signed it. Only the H1 comes off.
  const body = render(job.noDateCheck
    ? md.replace(/^#\s+.*\n/, '')
    : md.replace(/^[\s\S]*?\n---\n/, ''));

  // A leftover bracket means an unresolved decision reached the public page.
  const brackets = job.dir === PUBLISHED ? body.match(/\[[A-Z][A-Z \/–-]{4,}\]/g) : null;
  if (brackets) {
    console.error(`[legal] ${job.src}: UNFILLED PLACEHOLDERS -> ${brackets.join(', ')}`);
    failed = true;
    continue;
  }

  fs.mkdirSync(job.dir, { recursive: true });
  fs.writeFileSync(path.join(job.dir, job.out), page({ title: job.title, effective, body }));
  const where = job.dir === PUBLISHED ? 'PUBLIC' : 'private';
  console.log(`[legal] wrote ${job.out}  [${where}]  (${effective}, ${body.length} chars)`);
}

process.exit(failed ? 1 : 0);
