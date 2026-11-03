#!/usr/bin/env node
// Turn one persona run folder into transcript.md: the conversation as the student saw
// it, with each tool call the persona made marked where it happened, plus the
// persona's own notes between calls.
//   node tools/persona-mcp/render-transcript.js test-results/personas/<run>
//
// Reads tool-calls.jsonl (what the server served, in order) and agent-log.jsonl (the
// agent's stream, for its notes). The two line up by order: the server answers one
// tool call at a time.
"use strict";
const fs = require("fs");
const path = require("path");

const dir = process.argv[2];
if (!dir) { console.error("usage: render-transcript.js <run folder>"); process.exit(1); }
const read = (f) => fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];

const calls = read("tool-calls.jsonl");
const agent = read("agent-log.jsonl");
const runName = path.basename(path.resolve(dir));

// The agent's stream in order: tool uses and its own text. The last text is the report.
const steps = [];
for (const e of agent) {
  if (e.type !== "assistant") continue;
  for (const b of e.message.content) {
    if (b.type === "tool_use") steps.push({ kind: "tool" });
    else if (b.type === "text" && b.text.trim()) steps.push({ kind: "note", text: b.text.trim() });
  }
}
const lastNote = [...steps].reverse().find((s) => s.kind === "note");
if (lastNote && /^##\s/m.test(lastNote.text)) lastNote.isReport = true;
// No agent log (or it didn't parse): fall back to the calls alone.
if (!steps.some((s) => s.kind === "tool")) calls.forEach(() => steps.push({ kind: "tool" }));

const quote = (s) => String(s || "").split("\n").map((l) => `> ${l}`).join("\n");
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const refused = (r) => `**Refused:** HTTP ${r.status}, \`${r.error}\`${r.phase ? ` (phase \`${r.phase}\`)` : ""}${r.message ? ` - ${r.message}` : ""}`;

const out = [];
const first = calls[0] || {};
out.push(`# Persona run: ${runName}`, "");
out.push(`Started ${first.at || "?"} - ${calls.length} tool calls - persona report: [report.md](report.md)`, "");
out.push("Each `### n. tool` heading is one tool call the persona made, in order. **Student** lines are what it typed; **Tutor** lines are what the screen showed.", "");

let n = 0;
let session = null;
for (const step of steps) {
  if (step.kind === "note") {
    if (step.isReport) continue;
    out.push(`*Persona's note: ${step.text.replace(/\n+/g, " ")}*`, "");
    continue;
  }
  const c = calls[n++];
  if (!c) continue;
  const r = c.result || {};
  out.push(`### ${n}. \`${c.tool}\` - ${secs(c.ms)}`, "");

  if (c.tool === "start_probe") {
    if (r.sessionId && r.sessionId !== session) {
      out.push(`${session ? "**New session**" : "Session"} \`${r.sessionId}\` - name typed: "${c.args.name}"`, "");
      session = r.sessionId;
    }
    if (r.disclosure && r.disclosure.notice) out.push(`Disclosure shown: *${r.disclosure.notice}*`, "");
    if (r.shown) out.push("**Tutor:**", quote(r.shown), "");
    if (r.error) out.push(refused(r), "");
  } else if (c.tool === "answer") {
    out.push("**Student:**", quote(c.args.text), "");
    if (r.shown) out.push("**Tutor:**", quote(r.shown), "");
    if (r.closingProblem) out.push("**Closing problem posed:**", quote(r.closingProblem), "");
    if (r.probeEnded) out.push("-> *Probe ended here and moved to scoring.*", "");
    if (r.ok === false && r.error) out.push(refused(r), "");
    else if (r.error) out.push(`**Error in the stream:** \`${r.error}\``, "");
  } else if (c.tool === "finish_probe") {
    out.push("*Pressed Finish.*", "");
    if (r.closingProblem) out.push("**Closing problem posed:**", quote(r.closingProblem), "");
    else if (r.error) out.push(refused(r), "");
    else out.push(`Result: \`${JSON.stringify(r)}\``, "");
  } else if (c.tool === "get_result") {
    out.push(`*Checked the report screen.* Status: **${r.status || "?"}**`, "");
    if (r.status === "ready") out.push("```json", JSON.stringify(r, null, 2), "```", "");
    if (r.error) out.push(refused(r), "");
  } else {
    out.push("```json", JSON.stringify({ args: c.args, result: r }, null, 2), "```", "");
  }
}

fs.writeFileSync(path.join(dir, "transcript.md"), out.join("\n"));
console.log(path.join(dir, "transcript.md"));
