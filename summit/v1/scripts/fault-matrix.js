#!/usr/bin/env node
// Fault matrix: every model call × {error, timeout, garbage}, one student session per
// cell, on the free mock AI. Prints one table: what the student saw, and whether they
// got past it.
//
//   node scripts/fault-matrix.js                     every call in lib/fault-inject.js CALLS
//   node scripts/fault-matrix.js prober scoring      just these calls
//   FAIL_TIMES=all node scripts/fault-matrix.js ...  the call never recovers
//
// Each cell starts its own local server (tests/pilot, PILOT_FAULTS=1) with FAIL_AT set,
// runs tests/pilot/faults/fault-journey.spec.js, and reads test-results/faults/<cell>.json.
// "fired" comes from the server's own [fault-inject] log line: a cell whose call never
// ran is reported as NOT REACHED, never as a pass.
//
// AUDIT: three cells run at once, on ports 3091-3093. The suite's own port (3089) and
// the gate's (3088) are left alone.
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { CALLS } = require('../lib/fault-inject.js');

const ROOT = path.join(__dirname, '..');
// Same folder fault-journey.spec.js writes to (summit/v1/test-results/faults).
const OUT = path.join(ROOT, 'test-results', 'faults');
const LOGS = path.join(ROOT, '..', '..', 'test-results', 'faults'); // older runs wrote .out.txt here
const MODES = ['error', 'timeout', 'garbage'];
const calls = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CALLS);
const cells = calls.flatMap((c) => MODES.map((m) => `${c}:${m}`));
const PARALLEL = Number(process.env.FAULT_PARALLEL || 3);

function runCell(cell, port) {
  return new Promise((resolve) => {
    const env = {
      ...process.env, PILOT_FAULTS: '1', PILOT_WORKERS: '1', PILOT_PORT: String(port),
      FAIL_AT: cell, DEBUG: 'pw:webserver', PILOT_OUTPUT_DIR: `../../test-results/pilot-fault-${port}`,
    };
    const child = spawn('npx', ['playwright', 'test', '-c', 'tests/pilot/playwright.config.js', '--project=faults', '--reporter=line'],
      { cwd: ROOT, env, shell: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', () => {
      const fired = (out.match(/\[fault-inject\] FAIL_AT \S+ fired/g) || []).length;
      let log = null;
      try { log = JSON.parse(fs.readFileSync(path.join(OUT, `${cell.replace(/[^a-z0-9-]+/gi, '_')}.json`), 'utf8')); } catch (_) {}
      fs.writeFileSync(path.join(OUT, `${cell.replace(/[^a-z0-9-]+/gi, '_')}.out.txt`), out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, ''));
      console.error(`done ${cell} (fired ${fired})`);
      resolve({ cell, fired, log });
    });
  });
}

function verdict({ fired, log }) {
  if (!log) return 'HARNESS FAILED';
  if (!fired) return 'not reached';
  if (log.reportState === 'stuck') return 'STUCK';
  const failed = log.steps.filter((s) => s.ok === false);
  const unrecovered = failed.filter((s) => s.recovered === false);
  if (log.reportState === 'no report') return 'NO REPORT';
  if (unrecovered.length) return 'STUCK (step)';
  if (failed.length) return 'got past (retry)';
  return log.reportState === 'report' ? 'unnoticed' : log.reportState;
}

function seen({ log }) {
  if (!log) return '';
  const bad = log.steps.find((s) => s.ok === false);
  if (bad) return `${bad.step}: "${(bad.shown || '').slice(0, 110)}"`;
  const proj = log.steps.find((s) => s.step === 'project');
  const rep = log.steps.find((s) => s.step === 'report');
  if (rep && rep.state !== 'report') return `report: "${(rep.shown || '').slice(-110)}"`;
  if (proj && proj.chatReply) return `project chat: "${proj.chatReply.slice(0, 110)}"`;
  return 'normal';
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const queue = [...cells];
  const results = [];
  await Promise.all(Array.from({ length: PARALLEL }, async (_, i) => {
    while (queue.length) results.push(await runCell(queue.shift(), 3091 + i));
  }));
  results.sort((a, b) => cells.indexOf(a.cell) - cells.indexOf(b.cell));
  const rows = results.map((r) => `| ${r.cell} | ${r.fired} | ${verdict(r)} | ${seen(r).replace(/\|/g, '/')} |`);
  const table = ['| cell | fired | result | what the student saw |', '|---|---|---|---|', ...rows].join('\n');
  fs.writeFileSync(path.join(OUT, 'matrix.md'), table + '\n');
  console.log(table);
})();
