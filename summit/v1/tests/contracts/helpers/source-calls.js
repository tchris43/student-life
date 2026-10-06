// Shared scanner for the source-scan guard contracts: where in Summit's own code is
// a given function CALLED? Walks the v1 tree (skipping node_modules, tests and other
// non-source folders), ignores comment lines and the function's own definition, and
// returns { 'relative/path.js': [lineNumbers...] }.
//
// HONEST FLOOR: a text scan. It catches a direct call by name. It does NOT catch a
// call through an alias (`const f = legacyRawClient; f()`), a destructure under a
// new name, or dynamic dispatch. Its job is to stop the obvious drift, not a
// determined workaround.
'use strict';

const fs = require('fs');
const path = require('path');

const V1_ROOT = path.join(__dirname, '..', '..', '..');
const SKIP_DIRS = new Set(['node_modules', 'tests', 'coverage', 'qa-reports', '.claude', '.git',
  'sessions', 'experiments', 'scott-draft-kit', 'probe_source', 'source-materials', 'sample_uploads']);

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), out);
    } else if (entry.name.endsWith('.js')) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

function callSites(fnName) {
  const call = new RegExp(`(?<!function\\s)\\b${fnName}\\(`);
  const sites = {};
  for (const abs of walk(V1_ROOT, [])) {
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      const t = line.trim();
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
      if (!call.test(line)) return;
      const rel = path.relative(V1_ROOT, abs).split(path.sep).join('/');
      (sites[rel] = sites[rel] || []).push(i + 1);
    });
  }
  return sites;
}

module.exports = { callSites, V1_ROOT };
