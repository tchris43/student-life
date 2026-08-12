#!/usr/bin/env node
// report.js — render a replay run as a self-contained side-by-side HTML page.
//
//   node experiments/gapfinder/report.js              # newest run
//   node experiments/gapfinder/report.js <runId>
//   node experiments/gapfinder/report.js <runId> --open
//
// Two comparisons on one page:
//   1. PROMPTS  — baseline vs each variant, line-level diff, expandable.
//   2. TRANSCRIPTS — what the live prompt actually said at each cut point,
//      beside what each variant says, in parallel columns.
//
// Writes results/<runId>.html. No network, no dependencies.

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const DIR = __dirname;
const RESULTS_DIR = path.join(DIR, 'results');
const VARIANT_DIR = path.join(DIR, 'variants');

function newestRunId() {
  const files = fs.readdirSync(RESULTS_DIR).filter((f) => f.endsWith('.json'));
  if (!files.length) throw new Error('no runs in results/ — run replay.js first');
  return path.basename(files.sort().pop(), '.json');
}

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Line-level LCS diff. Small prompts, so the O(n*m) table is fine.
function diffLines(aText, bText) {
  const a = aText.split('\n');
  const b = bText.split('\n');
  const n = a.length; const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out = [];
  let i = 0; let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ t: 'same', a: a[i], b: b[j], ai: i + 1, bi: j + 1 }); i += 1; j += 1; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) { out.push({ t: 'del', a: a[i], ai: i + 1 }); i += 1; }
    else { out.push({ t: 'add', b: b[j], bi: j + 1 }); j += 1; }
  }
  while (i < n) { out.push({ t: 'del', a: a[i], ai: i + 1 }); i += 1; }
  while (j < m) { out.push({ t: 'add', b: b[j], bi: j + 1 }); j += 1; }
  return out;
}

// Collapse long unchanged stretches so the diff stays scannable.
function foldContext(rows, ctx = 3) {
  const keep = new Set();
  rows.forEach((r, idx) => {
    if (r.t !== 'same') {
      for (let k = Math.max(0, idx - ctx); k <= Math.min(rows.length - 1, idx + ctx); k += 1) keep.add(k);
    }
  });
  const out = [];
  let skipped = 0;
  rows.forEach((r, idx) => {
    if (keep.has(idx)) {
      if (skipped) { out.push({ t: 'fold', n: skipped }); skipped = 0; }
      out.push(r);
    } else skipped += 1;
  });
  if (skipped) out.push({ t: 'fold', n: skipped });
  return out;
}

function renderDiff(rows) {
  return rows.map((r) => {
    if (r.t === 'fold') return `<tr class="fold"><td colspan="4">⋯ ${r.n} unchanged line${r.n === 1 ? '' : 's'}</td></tr>`;
    const cls = r.t;
    return `<tr class="${cls}">`
      + `<td class="ln">${r.ai || ''}</td><td class="side old">${r.t === 'add' ? '' : esc(r.a)}</td>`
      + `<td class="ln">${r.bi || ''}</td><td class="side new">${r.t === 'del' ? '' : esc(r.b)}</td>`
      + '</tr>';
  }).join('\n');
}

function checkBadges(row) {
  if (row.error) return `<span class="badge err">error</span>`;
  const b = [];
  const c = row.checks || {};
  if ((c.bannedOpener || []).length) b.push(`<span class="badge err">banned opener: ${esc(c.bannedOpener.join(', '))}</span>`);
  if (row.firedEndProbe) b.push('<span class="badge">fired end_probe</span>');
  if (c.endsWithQuestion) b.push('<span class="badge warn">ends on a question</span>');
  if (typeof c.questionCount === 'number') b.push(`<span class="badge">${c.questionCount} question${c.questionCount === 1 ? '' : 's'}</span>`);
  if (typeof c.charCount === 'number') b.push(`<span class="badge">${c.charCount} chars</span>`);
  return b.join(' ');
}

function main() {
  const argv = process.argv.slice(2).filter((a) => a !== '--open');
  const wantOpen = process.argv.includes('--open');
  const runId = argv[0] || newestRunId();
  const runPath = path.join(RESULTS_DIR, `${runId}.json`);
  if (!fs.existsSync(runPath)) throw new Error(`no such run: ${runId}`);
  const run = JSON.parse(fs.readFileSync(runPath, 'utf8'));

  const variantNames = run.variants.map((v) => v.name);
  const base = variantNames.includes('baseline') ? 'baseline' : variantNames[0];
  const baseText = fs.readFileSync(path.join(VARIANT_DIR, `${base}.md`), 'utf8');

  // ── prompt diffs ──────────────────────────────────────────────────────────
  const promptSections = variantNames.filter((n) => n !== base).map((n) => {
    const text = fs.readFileSync(path.join(VARIANT_DIR, `${n}.md`), 'utf8');
    const rows = foldContext(diffLines(baseText, text));
    const changed = rows.filter((r) => r.t === 'add' || r.t === 'del').length;
    return `<details class="card">
      <summary><strong>${esc(base)} → ${esc(n)}</strong> <span class="muted">${changed} changed line${changed === 1 ? '' : 's'}</span></summary>
      <div class="scroll"><table class="diff">
        <thead><tr><th></th><th>${esc(base)}</th><th></th><th>${esc(n)}</th></tr></thead>
        <tbody>${renderDiff(rows)}</tbody>
      </table></div>
    </details>`;
  }).join('\n');

  const promptBlock = promptSections || `<p class="muted">Only <code>${esc(base)}</code> in this run — nothing to diff yet. Add a variant to <code>variants/</code> and re-run.</p>`;

  // ── transcripts ───────────────────────────────────────────────────────────
  const byCase = new Map();
  run.results.forEach((r) => {
    if (!byCase.has(r.caseId)) byCase.set(r.caseId, []);
    byCase.get(r.caseId).push(r);
  });

  const caseSections = [...byCase.entries()].map(([caseId, rows]) => {
    const first = rows[0];
    const cols = [
      `<div class="col live">
         <h4>LIVE <span class="muted">msg ${first.realMessageId}</span></h4>
         <div class="turn">${esc(first.real)}</div>
       </div>`,
      ...rows.map((r) => `<div class="col">
         <h4>${esc(r.variant)}</h4>
         <div class="badges">${checkBadges(r)}</div>
         <div class="turn">${esc(r.error ? r.error : (r.dryRun ? '(dry run — not called)' : r.output))}</div>
       </div>`),
    ].join('\n');

    return `<section class="card">
      <h3>${esc(caseId)} <span class="pill ${esc(first.group)}">${esc(first.group)}</span></h3>
      <p class="expected"><strong>Expected:</strong> ${esc(first.expected)}</p>
      <div class="learner"><span class="lbl">learner (msg ${first.cutAfterMessageId})</span>${esc(first.learnerSaid)}</div>
      <div class="cols" style="--n:${rows.length + 1}">${cols}</div>
    </section>`;
  }).join('\n');

  const variantMeta = run.variants.map((v) => `<li><code>${esc(v.name)}</code> · ${v.chars} chars · sha <code>${esc(v.sha.slice(0, 12))}</code></li>`).join('');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Gap-Finder replay — ${esc(runId)}</title>
<style>
  :root{--bg:#fff;--fg:#16181d;--muted:#6b7280;--line:#e5e7eb;--card:#fafafa;
        --add:#e6ffed;--addfg:#046c2e;--del:#ffeef0;--delfg:#a01021;--accent:#2563eb;}
  @media (prefers-color-scheme:dark){:root{--bg:#0f1115;--fg:#e6e8eb;--muted:#9aa1ab;--line:#2a2f3a;--card:#161a21;
        --add:#0f2d1a;--addfg:#7ee2a8;--del:#2d1214;--delfg:#ff9aa5;--accent:#7aa2ff;}}
  :root[data-theme=dark]{--bg:#0f1115;--fg:#e6e8eb;--muted:#9aa1ab;--line:#2a2f3a;--card:#161a21;
        --add:#0f2d1a;--addfg:#7ee2a8;--del:#2d1214;--delfg:#ff9aa5;--accent:#7aa2ff;}
  :root[data-theme=light]{--bg:#fff;--fg:#16181d;--muted:#6b7280;--line:#e5e7eb;--card:#fafafa;
        --add:#e6ffed;--addfg:#046c2e;--del:#ffeef0;--delfg:#a01021;--accent:#2563eb;}
  *{box-sizing:border-box}
  body{margin:0;padding:1.5rem;background:var(--bg);color:var(--fg);
       font:15px/1.55 ui-sans-serif,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-x:hidden}
  header{max-width:1400px;margin:0 auto 1.5rem}
  main{max-width:1400px;margin:0 auto}
  h1{font-size:1.35rem;margin:0 0 .4rem} h2{font-size:1.05rem;margin:2rem 0 .75rem}
  h3{font-size:1rem;margin:0 0 .5rem} h4{font-size:.8rem;margin:0 0 .4rem;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}
  .muted{color:var(--muted);font-weight:400}
  .meta{list-style:none;padding:0;margin:.5rem 0;font-size:.85rem;color:var(--muted)}
  .meta li{margin:.15rem 0}
  code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.85em}
  .card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:1rem;margin:0 0 1rem}
  details.card>summary{cursor:pointer;list-style:revert}
  .scroll{overflow-x:auto;max-height:70vh;overflow-y:auto;margin-top:.75rem}
  table.diff{border-collapse:collapse;width:100%;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
  table.diff th{position:sticky;top:0;background:var(--card);text-align:left;padding:.35rem .5rem;border-bottom:1px solid var(--line);font-size:11px;color:var(--muted)}
  table.diff td{padding:.1rem .5rem;vertical-align:top;white-space:pre-wrap;word-break:break-word}
  td.ln{width:3.2em;text-align:right;color:var(--muted);user-select:none;white-space:nowrap}
  td.side{width:47%}
  tr.del td.old{background:var(--del);color:var(--delfg)}
  tr.add td.new{background:var(--add);color:var(--addfg)}
  tr.fold td{color:var(--muted);text-align:center;padding:.3rem;font-style:italic}
  .cols{display:grid;gap:.75rem;grid-template-columns:repeat(var(--n),minmax(260px,1fr));overflow-x:auto}
  @media(max-width:800px){.cols{grid-template-columns:1fr}}
  .col{border:1px solid var(--line);border-radius:8px;padding:.7rem;background:var(--bg);min-width:0}
  .col.live{border-color:var(--accent)}
  .turn{white-space:pre-wrap;word-break:break-word;font-size:.88rem}
  .learner{background:var(--bg);border:1px dashed var(--line);border-radius:8px;padding:.6rem;margin:.6rem 0;font-size:.88rem;white-space:pre-wrap}
  .learner .lbl{display:block;font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin-bottom:.25rem}
  .expected{font-size:.85rem;color:var(--muted);margin:.2rem 0 .6rem}
  .badges{margin-bottom:.5rem;display:flex;flex-wrap:wrap;gap:.3rem}
  .badge{display:inline-block;font-size:.68rem;padding:.12rem .4rem;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
  .badge.err{background:var(--del);color:var(--delfg);border-color:transparent}
  .badge.warn{border-color:var(--accent);color:var(--accent)}
  .pill{font-size:.68rem;padding:.12rem .5rem;border-radius:999px;border:1px solid var(--line);color:var(--muted);font-weight:400}
  #theme{position:fixed;top:.75rem;right:.75rem;background:var(--card);color:var(--fg);
         border:1px solid var(--line);border-radius:8px;padding:.3rem .6rem;cursor:pointer;font-size:.8rem}
</style></head><body>
<button id="theme">light / dark</button>
<header>
  <h1>Gap-Finder replay <span class="muted">${esc(runId)}</span></h1>
  <ul class="meta">
    <li>model <code>${esc(run.model)}</code> · fixture <code>${esc(run.fixture)}</code> · ${run.results.length} result rows${run.label ? ` · ${esc(run.label)}` : ''}</li>
    ${variantMeta}
  </ul>
</header>
<main>
  <h2>Prompts</h2>
  ${promptBlock}
  <h2>Transcripts</h2>
  ${caseSections}
</main>
<script>
  const b=document.getElementById('theme');
  b.onclick=()=>{const r=document.documentElement;
    const cur=r.dataset.theme||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');
    r.dataset.theme=cur==='dark'?'light':'dark';};
</script>
</body></html>`;

  const out = path.join(RESULTS_DIR, `${runId}.html`);
  fs.writeFileSync(out, html);
  console.log(`report → ${out}`);
  if (wantOpen) {
    try { execSync(`start "" "${out}"`, { shell: 'cmd.exe' }); } catch (_) { /* non-fatal */ }
  }
}

main();
