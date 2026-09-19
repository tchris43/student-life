#!/usr/bin/env node
// Builds reports/guarantees.html — one page answering "are the things I'm worried
// about actually covered, and are those tests passing right now?"
//
// The three inputs, and who authors each:
//   1. the concerns  — parsed live from notes/risk_register.md (Taylor's doc)
//   2. the claim     — a `// @covers <ids>` line inside each test file
//   3. the status    — a real run of the unit suite, this second
//
// Nothing on the page is a human's assertion about whether a test passes. The only
// human-authored parts are the concern's own sentence and the @covers claim, and
// the page says which of those claims are still inherited-and-unconfirmed.
//
// Run: npm run guarantees

const fs = require('fs');
const path = require('path');
const { load: loadConcerns, REGISTER } = require('./parse-register.js');
const { scan, nameCovers } = require('./covers.js');
const { SUITE_DIRS, suiteDir } = require('../test-dirs.js');
const { runUnitSuite } = require('./run-suite.js');
const { annotate } = require('./locate.js');

const V1_ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(V1_ROOT, 'reports', 'guarantees.html');
const OUT_JSON = path.join(V1_ROOT, 'reports', 'guarantees.json');

const STATUS = {
  met: { label: 'Held', tone: 'ok' },
  partial: { label: 'Partly held', tone: 'warn' },
  pending: { label: 'Spec’d, not built', tone: 'warn' },
  deferred: { label: 'Written, never runs here', tone: 'mute' },
  failing: { label: 'FAILING', tone: 'bad' },
  unclaimed: { label: 'Nothing claims this', tone: 'bad' },
  unmeasured: { label: 'Browser spec — not run here', tone: 'mute' },
};

// A skipped test is one of two very different things, and collapsing them hides the
// one that matters. A KNOWN GAP skip is a spec with no implementation behind it — a
// real hole. An opt-in skip (`set SUMMIT_LIVE_DB_TESTS=1`) is a finished test held
// out of the gate on purpose, per the live-API tier rule. M4's refund contract is
// the second kind, and the register's ✅ for it never said so.
const GAP_SKIP = /known gap|not (yet )?(built|implemented|written)|no fix|awaiting a ruling/i;
function skipKind(reason) {
  if (!reason) return 'gap';
  if (GAP_SKIP.test(reason)) return 'gap';
  if (/\bset\s+[A-Z_]+=|env|opt-in|excluded from the deploy gate|live-?(db|api)/i.test(reason)) return 'tier';
  return 'gap';
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Strip the markdown the register uses inside its cells. */
function plain(s) {
  return String(s).replace(/`([^`]+)`/g, '$1').replace(/\*\*/g, '').replace(/~~/g, '').trim();
}

function build({ fresh = false } = {}) {
  const concerns = loadConcerns();
  // Every suite dir (tests/unit + tests/verify) plus the browser specs. A @covers
  // line in a directory missing from this list claims nothing and shows nowhere.
  const files = scan([...SUITE_DIRS.map((d) => suiteDir(d)), path.join(__dirname, '..', 'browser')]);
  const { byFile, totals, silentFiles, exitCode, cached } = runUnitSuite({ fresh });

  // file -> concern ids, and concern id -> files. Built from the @covers headers,
  // never from the register's coverage column.
  const claimsByConcern = new Map();
  for (const entry of files.values()) {
    for (const id of entry.covers) {
      if (!claimsByConcern.has(id)) claimsByConcern.set(id, []);
      claimsByConcern.get(id).push(entry);
    }
  }

  // A single test may claim a concern its file does not, via a `[X1]` name tag.
  const taggedTests = new Map();
  for (const [file, tests] of byFile) {
    for (const t of tests) {
      for (const id of nameCovers(t.name)) {
        if (!taggedTests.has(id)) taggedTests.set(id, []);
        taggedTests.get(id).push({ ...t, file });
      }
    }
  }

  const rows = concerns.map((c) => {
    const claimed = claimsByConcern.get(c.id) || [];
    const unitClaimed = claimed.filter((f) => f.file.endsWith('.test.js'));
    const browserClaimed = claimed.filter((f) => f.file.endsWith('.spec.js'));

    const tests = [
      ...unitClaimed.flatMap((f) => (byFile.get(f.file) || []).map((t) => ({ ...t, file: f.file }))),
      ...(taggedTests.get(c.id) || []),
    ];
    // De-dupe: a test reachable both by its file's @covers and by a name tag.
    const seen = new Set();
    const unique = tests.filter((t) => {
      const key = `${t.file}::${t.name}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const counts = unique.reduce(
      (a, t) => ((a[t.status] = (a[t.status] || 0) + 1), a),
      { pass: 0, fail: 0, pending: 0 });

    const pendingKinds = unique.filter((t) => t.status === 'pending').map((t) => skipKind(t.reason));
    const hasGap = pendingKinds.includes('gap');

    let status;
    if (claimed.length === 0) status = 'unclaimed';
    else if (counts.fail > 0) status = 'failing';
    else if (unique.length === 0) status = browserClaimed.length ? 'unmeasured' : 'unclaimed';
    else if (counts.pass === 0) status = hasGap ? 'pending' : 'deferred';
    else if (hasGap) status = 'partial';
    else status = 'met';

    const seededOnly = claimed.length > 0 && claimed.every((f) =>
      /\(seeded from risk_register\.md/.test(fs.readFileSync(f.path, 'utf8').split(/\r?\n/, 3).join('\n')));

    return { ...c, tests: unique, counts, status, browserClaimed, unitClaimed, seededOnly };
  });

  const sections = [];
  for (const r of rows) {
    let s = sections.find((x) => x.name === r.section);
    if (!s) sections.push((s = { name: r.section, rows: [] }));
    s.rows.push(r);
  }

  // A failing test in a file that claims no concern is invisible on the map — the
  // concern tally reads "0 failing" while the suite is red. That is the map being
  // confidently wrong, which is the one thing it must never do, so these are hoisted
  // to the top of the page instead of being left to the per-concern cards.
  // AUDIT: a file counts as claimed only if at least one of its @covers ids is a REAL
  // register id. Counting any @covers line was worse than counting none: a typo'd or
  // invented id (`@covers PV0`) put the file in this set, so its failures were neither
  // attributed to a concern — there is no such concern — nor hoisted as orphans. The
  // test went red and the page said nothing at all. Origin: Taylor 2026-09-19, found
  // while wiring tests/verify/.
  const knownIds = new Set(concerns.map((c) => c.id));
  const claimedFileNames = new Set(
    [...files.values()].filter((f) => f.covers.some((id) => knownIds.has(id))).map((f) => f.file));

  // Files whose every claim names a concern the register does not have. Surfaced by
  // name, because the claim LOOKS like coverage in the source and delivers none.
  const unknownClaims = [...files.values()]
    .filter((f) => f.covers.length > 0 && !f.covers.some((id) => knownIds.has(id)))
    .map((f) => ({ file: f.file, ids: f.covers }));
  const orphanFailures = [];
  for (const [file, tests] of byFile) {
    for (const t of tests) {
      if (t.status === 'fail' && !claimedFileNames.has(file)) orphanFailures.push({ ...t, file });
    }
  }

  const tally = rows.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {});
  const needsAttention = rows.filter((r) =>
    (r.status === 'failing' || r.status === 'unclaimed' || r.status === 'pending') && !r.resolvedInRegister);

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, page({ rows, sections, tally, totals, silentFiles, exitCode, needsAttention, cached, orphanFailures, unknownClaims }));

  // The same content as data, so a surface other than this one page can render it
  // (the ops page, a CI summary). It carries builtAt because, unlike /api/ops, this
  // is a BUILD-TIME artifact: whatever renders it must be able to say how old it is
  // rather than implying it is live.
  fs.writeFileSync(OUT_JSON, JSON.stringify({
    builtAt: new Date().toISOString(),
    suite: { ...totals, exitCode },
    tally,
    concerns: rows.map((r) => ({
      id: r.id, section: r.section, rank: r.rank, silent: r.silent,
      failureMode: plain(r.failureMode), experience: plain(r.experience),
      status: r.status, counts: r.counts, seededOnly: r.seededOnly,
      tests: annotate(r.tests).map((t) => ({
        name: t.name, file: t.file, line: t.line, status: t.status,
        reason: t.reason, source: t.source, sourceTruncated: t.sourceTruncated,
      })),
    })),
  }, null, 2));

  return { rows, tally, totals, needsAttention, orphanFailures, unknownClaims, out: OUT, outJson: OUT_JSON, cached };
}

/** Opens the page in the default browser. The page IS the deliverable; printing a
 *  path and trusting it to be clicked is how the first version shipped, and the
 *  path wrapped in the terminal so only "s.html" was visible. */
function openInBrowser(file) {
  const { spawn } = require('child_process');
  const cmd = process.platform === 'win32'
    ? ['cmd', ['/c', 'start', '', file]]
    : process.platform === 'darwin' ? ['open', [file]] : ['xdg-open', [file]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref(); } catch { /* printing the path is the fallback */ }
}

function tile(n, label, tone) {
  return `<div class="tile ${tone}"><b>${n}</b><span>${esc(label)}</span></div>`;
}

function testRow(t) {
  const icon = { pass: '✓', fail: '✗', pending: '○' }[t.status] || '?';
  return `<li class="t ${t.status}"><i>${icon}</i><div><span class="tn">${esc(t.name)}</span>`
    + `<span class="tf">${esc(t.file)}</span>`
    + (t.reason ? `<span class="tr">${esc(t.reason)}</span>` : '')
    + `</div></li>`;
}

function concernCard(r) {
  const st = STATUS[r.status];
  const open = r.status === 'failing' || r.status === 'unclaimed' || r.status === 'pending';
  const claimNote = r.claimedFiles.length && r.status === 'unclaimed'
    ? `<p class="note">The register names <code>${r.claimedFiles.map(esc).join('</code>, <code>')}</code>, but no such file carries an <code>@covers ${esc(r.id)}</code> line.</p>`
    : '';
  const browserNote = r.browserClaimed.length
    ? `<p class="note">Also claimed by browser spec${r.browserClaimed.length > 1 ? 's' : ''} `
      + `<code>${r.browserClaimed.map((f) => esc(f.file)).join('</code>, <code>')}</code> — Playwright is not run by this page, so those tests contribute no status.</p>`
    : '';
  const seedNote = r.seededOnly
    ? `<p class="note seed">Claim inherited from the register and not yet confirmed by a human.</p>`
    : '';

  return `<details id="c-${esc(r.id)}" class="card ${st.tone}" ${open ? 'open' : ''} data-rank="${esc(r.rank)}" data-status="${r.status}" data-silent="${r.silent}">
  <summary>
    <span class="badge ${st.tone}">${esc(st.label)}</span>
    <span class="cid">${esc(r.id)}</span>
    <span class="cfm">${esc(plain(r.failureMode))}</span>
    <span class="meta">${r.rank !== '?' ? `<em class="rank r${esc(r.rank)}">${esc(r.rank)}</em>` : ''}${r.silent ? '<em class="sil">silent</em>' : ''}${r.tests.length ? `<em class="cnt">${r.counts.pass}✓${r.counts.fail ? ` ${r.counts.fail}✗` : ''}${r.counts.pending ? ` ${r.counts.pending}○` : ''}</em>` : ''}</span>
  </summary>
  <div class="body">
    <p class="exp"><b>What the user experiences:</b> ${esc(plain(r.experience))}</p>
    ${claimNote}${seedNote}${browserNote}
    ${r.tests.length ? `<ul class="tests">${r.tests.map(testRow).join('')}</ul>` : '<p class="note">No test in this run asserts it.</p>'}
  </div>
</details>`;
}

function page({ rows, sections, tally, totals, silentFiles, exitCode, needsAttention, cached, orphanFailures = [], unknownClaims = [] }) {
  const when = new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Summit guarantees</title>
<style>
:root{--bg:#fbfbf9;--fg:#16181c;--dim:#5d6470;--line:#dcdcd6;--card:#fff;
--ok:#1a7f4b;--okbg:#eaf6ef;--warn:#9a6a00;--warnbg:#fdf4e3;--bad:#b0202f;--badbg:#fdecee;--mute:#6b7280;--mutebg:#f2f2f0;}
@media(prefers-color-scheme:dark){:root{--bg:#131417;--fg:#e9e9e6;--dim:#9aa1ad;--line:#2c2f35;--card:#191b1f;
--ok:#54c98a;--okbg:#14251c;--warn:#e0aa4a;--warnbg:#2a2113;--bad:#f0808f;--badbg:#2b1519;--mute:#8b929d;--mutebg:#1e2024;}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;}
.wrap{max-width:1040px;margin:0 auto;padding:28px 16px 80px}
h1{font:600 26px/1.2 ui-serif,Georgia,serif;margin:0 0 4px}
.sub{color:var(--dim);font-size:13px;margin:0 0 20px}
.sub code{font-size:12px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(122px,1fr));gap:8px;margin:0 0 18px}
.tile{border:1px solid var(--line);border-radius:3px;background:var(--card);padding:10px 12px;display:flex;flex-direction:column;gap:2px}
.tile b{font:600 24px/1 ui-monospace,SFMono-Regular,Menlo,monospace}
.tile span{font-size:11px;letter-spacing:.03em;text-transform:uppercase;color:var(--dim)}
.tile.ok b{color:var(--ok)}.tile.warn b{color:var(--warn)}.tile.bad b{color:var(--bad)}.tile.mute b{color:var(--mute)}
/* Every concern as one cell, so the whole picture is one glance and no scrolling.
   Colour carries the status; the number is how many real tests passed for it. */
.alarm{border:2px solid var(--bad);background:var(--badbg);color:var(--bad);border-radius:3px;padding:12px 14px;margin:0 0 16px}
.alarm b{display:block;font-size:14px;margin-bottom:8px}
.alarm ul{margin:0;padding-left:18px;font-size:13px}
.alarm li{margin:0 0 5px}
.alarm li span{display:block;font-size:12px;opacity:.85;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.alarm p{margin:9px 0 0;font-size:12.5px;opacity:.9}
.alarm code{font-size:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(54px,1fr));gap:3px;margin:0 0 16px}
.cell{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;
padding:7px 2px;border-radius:2px;text-decoration:none;border:1px solid transparent}
.cell b{font:700 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace}
.cell s{text-decoration:none;font:10px/1 ui-monospace,SFMono-Regular,Menlo,monospace;opacity:.75}
.cell.ok{background:var(--okbg);color:var(--ok)}
.cell.warn{background:var(--warnbg);color:var(--warn)}
.cell.bad{background:var(--badbg);color:var(--bad)}
.cell.mute{background:var(--mutebg);color:var(--mute)}
.cell:hover{border-color:currentColor}
.card:target{outline:2px solid var(--fg);outline-offset:2px}
.bar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 22px;padding:10px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
button{font:inherit;font-size:13px;padding:4px 10px;border:1px solid var(--line);border-radius:999px;background:var(--card);color:var(--fg);cursor:pointer}
button[aria-pressed=true]{background:var(--fg);color:var(--bg);border-color:var(--fg)}
h2{font:600 13px/1 ui-sans-serif,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);margin:26px 0 8px}
.card{border:1px solid var(--line);border-left-width:3px;border-radius:3px;background:var(--card);margin:0 0 6px}
.card.ok{border-left-color:var(--ok)}.card.warn{border-left-color:var(--warn)}.card.bad{border-left-color:var(--bad)}.card.mute{border-left-color:var(--mute)}
summary{cursor:pointer;padding:9px 12px;display:grid;grid-template-columns:auto auto 1fr auto;gap:10px;align-items:baseline;list-style:none}
summary::-webkit-details-marker{display:none}
.badge{font-size:10px;letter-spacing:.04em;text-transform:uppercase;padding:2px 7px;border-radius:999px;white-space:nowrap;font-weight:600}
.badge.ok{background:var(--okbg);color:var(--ok)}.badge.warn{background:var(--warnbg);color:var(--warn)}
.badge.bad{background:var(--badbg);color:var(--bad)}.badge.mute{background:var(--mutebg);color:var(--mute)}
.cid{font:600 12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--dim)}
.cfm{font-weight:500}
.meta{display:flex;gap:5px;align-items:center;white-space:nowrap}
.meta em{font-style:normal;font-size:10px;padding:1px 5px;border-radius:2px;background:var(--mutebg);color:var(--dim)}
.meta .rA{background:var(--badbg);color:var(--bad);font-weight:700}
.meta .sil{border:1px solid var(--line);background:transparent}
.meta .cnt{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.body{padding:2px 12px 12px;border-top:1px solid var(--line)}
.exp{margin:10px 0;font-size:13.5px;color:var(--dim)}
.exp b{color:var(--fg)}
.note{margin:8px 0;font-size:12.5px;color:var(--dim);background:var(--mutebg);padding:7px 9px;border-radius:2px}
.note.seed{background:var(--warnbg);color:var(--warn)}
.note code{font-size:12px}
ul.tests{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:1px}
li.t{display:grid;grid-template-columns:18px 1fr;gap:8px;padding:5px 7px;border-radius:2px;align-items:start}
li.t:nth-child(odd){background:color-mix(in srgb,var(--mutebg) 60%,transparent)}
li.t i{font-style:normal;font-weight:700;text-align:center;line-height:1.5}
li.t.pass i{color:var(--ok)}li.t.fail i{color:var(--bad)}li.t.pending i{color:var(--warn)}
li.t div{display:flex;flex-direction:column;gap:1px;min-width:0}
.tn{font-size:13.5px}
.tf{font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--dim)}
.tr{font-size:12px;color:var(--warn);margin-top:2px}
li.t.fail .tr{color:var(--bad)}
footer{margin-top:40px;padding-top:16px;border-top:1px solid var(--line);color:var(--dim);font-size:12.5px}
footer summary{cursor:pointer;margin-bottom:10px}
footer h3{font-size:12px;letter-spacing:.06em;text-transform:uppercase;margin:0 0 8px;color:var(--fg)}
footer li{margin:0 0 5px}
.hide{display:none!important}
</style></head><body><div class="wrap">

<h1>Are my concerns covered?</h1>
<p class="sub">${rows.length} concerns parsed live from <code>notes/risk_register.md</code> &middot;
status from a real run of ${totals.total} unit tests &middot; ${esc(when)} &middot;
suite exit code <b>${exitCode}</b></p>

<div class="tiles">
${tile(tally.met || 0, 'Held', 'ok')}
${tile((tally.partial || 0) + (tally.pending || 0), 'Partly / not built', 'warn')}
${tile((tally.unclaimed || 0) + (tally.failing || 0), 'Uncovered or failing', 'bad')}
${tile((tally.unmeasured || 0) + (tally.deferred || 0), 'Not run here', 'mute')}
${tile(totals.pass, 'Tests passing', 'ok')}
${tile(totals.fail, 'Tests failing', totals.fail ? 'bad' : 'mute')}
${tile(totals.pending, 'Tests pending', totals.pending ? 'warn' : 'mute')}
</div>

${orphanFailures.length ? `<div class="alarm"><b>${orphanFailures.length} test${orphanFailures.length > 1 ? 's are' : ' is'} failing in file(s) that claim no concern</b><ul>${orphanFailures.map((t) => `<li><code>${esc(t.file)}</code> — ${esc(t.name)}${t.reason ? `<span>${esc(t.reason)}</span>` : ''}</li>`).join('')}</ul><p>They cannot show on the map until their file carries an <code>@covers</code> line, so the concern tally above reads 0 failing while the suite is red.</p></div>` : ''}
<div class="grid">
${rows.map((r) => `<a class="cell ${STATUS[r.status].tone}" href="#c-${esc(r.id)}" title="${esc(r.id)} — ${esc(STATUS[r.status].label)} — ${esc(plain(r.failureMode))}"><b>${esc(r.id)}</b><s>${r.counts.pass}</s></a>`).join('')}
</div>

<div class="bar">
  <button data-f="all" aria-pressed="true">All ${rows.length}</button>
  <button data-f="attention" aria-pressed="false">Needs attention ${needsAttention.length}</button>
  <button data-f="A" aria-pressed="false">Rank A</button>
  <button data-f="silent" aria-pressed="false">Silent failures</button>
  <button data-f="pending" aria-pressed="false">Spec&rsquo;d, not built</button>
</div>

${sections.map((s) => `<section><h2>${esc(s.name)}</h2>${s.rows.map(concernCard).join('')}</section>`).join('')}

<footer>
<details><summary><h3 style="display:inline">What this page does not prove</h3></summary>
<ul>
<li><b>A green row means the named tests pass, not that they are strong.</b> Mutation
scoring is what measures strength, and it is not wired in here yet. The one surface
measured so far &mdash; <code>lib/computed-score.js</code> &mdash; scored 83.7%, with every
surviving mutant on an unexercised malformed-input guard.</li>
<li><b>Claims marked &ldquo;inherited&rdquo; were seeded from the register&rsquo;s old coverage
column</b>, which its own honest-floor note says was established by filename plus grep,
never by reading the assertion. Seeding carried the claim forward; it did not verify it.</li>
<li><b>Browser specs contribute no status.</b> Playwright is a separate runner and this
page runs only the unit suite, so a concern resting on a <code>.spec.js</code> shows as
unmeasured rather than green.</li>
<li><b>The register is the list of concerns anyone wrote down.</b> A failure mode nobody
has thought of cannot appear here, and no amount of green changes that.</li>
${unknownClaims.length ? `<li><b>${unknownClaims.length} test file(s) claim a concern the register does not have</b> — the claim buys no coverage and its failures show nowhere: ${unknownClaims.map((u) => `<code>${esc(u.file)}</code> (${esc(u.ids.join(', '))})`).join(', ')}</li>` : ''}
${silentFiles.length ? `<li><b>${silentFiles.length} test file(s) reported no tests at all</b> and may have thrown at require time: <code>${silentFiles.map(esc).join('</code>, <code>')}</code></li>` : ''}
</ul></details>
</footer>
</div>
<script>
const buttons = [...document.querySelectorAll('.bar button')];
const cards = [...document.querySelectorAll('.card')];
const matches = {
  all: () => true,
  attention: (c) => ['failing','unclaimed','pending'].includes(c.dataset.status),
  A: (c) => c.dataset.rank === 'A',
  silent: (c) => c.dataset.silent === 'true',
  pending: (c) => c.dataset.status === 'pending',
};
buttons.forEach((b) => b.addEventListener('click', () => {
  buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  const test = matches[b.dataset.f];
  cards.forEach((c) => c.classList.toggle('hide', !test(c)));
  document.querySelectorAll('section').forEach((s) => {
    s.classList.toggle('hide', ![...s.querySelectorAll('.card')].some((c) => !c.classList.contains('hide')));
  });
}));
</script>
</body></html>`;
}

if (require.main === module) {
  const fresh = process.argv.includes('--fresh');
  const noOpen = process.argv.includes('--no-open');
  const started = Date.now();
  const r = build({ fresh });
  const t = r.tally;

  console.log(`\n  held ${t.met || 0} | uncovered ${t.unclaimed || 0} | failing ${t.failing || 0} `
    + `| not built ${t.pending || 0} | not run here ${(t.unmeasured || 0) + (t.deferred || 0)}`);
  console.log(`  ${r.totals.pass} passing, ${r.totals.fail} failing, ${r.totals.pending} pending`
    + `${r.cached ? '  (cached — nothing changed since the last run)' : ''}`);
  if (r.needsAttention.length) {
    console.log(`\n  needs attention (${r.needsAttention.length}):`);
    for (const c of r.needsAttention) console.log(`    ${c.rank} ${c.id}  ${plain(c.failureMode)}`);
  }
  console.log(`\n  built in ${((Date.now() - started) / 1000).toFixed(1)}s${r.cached ? ' — run with --fresh to re-run the suite' : ''}`);
  if (noOpen) console.log(`  ${r.out}`);
  else { console.log('  opening in your browser...'); openInBrowser(r.out); }
}

module.exports = { build };
