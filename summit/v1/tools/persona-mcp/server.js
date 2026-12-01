#!/usr/bin/env node
// Persona MCP server: four tools that let an agent take a Summit probe as a student.
// (Taylor, 2026-11-02 — simulated-student personas for the CS111 pilot.)
//
// One server process = one persona = one fresh staging account, made on the first
// start_probe. The agent only sees what a student's screen shows; every call is one
// the probe page itself makes (tests/pilot/helpers/probe-client.js). No new routes.
//
// PAID: start_probe and answer run Summit's real model on staging (Summit's API key,
// not the persona's). The persona agent itself can run on `claude -p`.
//
// Settings (summit/v1/.env.pilot): PILOT_DB_URL, PILOT_DB_ANON_KEY, PILOT_DB_SERVICE_KEY
// for the account; PERSONA_BASE_URL (default staging) and PERSONA_MATERIAL_ID (the
// shared published probe). Optional PILOT_EMAIL_TEMPLATE.
//
// Protocol: MCP over stdio, newline-delimited JSON-RPC 2.0, same shape as tools/jev-mcp.
"use strict";
const fs = require("fs");
const path = require("path");
const readline = require("readline");
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env.pilot"), quiet: true });
const { ProbeClient, stripProbeTags } = require("../../tests/pilot/helpers/probe-client");
const { ChallengeClient } = require("../../tests/pilot/helpers/challenge-client");

// PERSONA_MODE=challenge: the student takes a challenge-mode interview (challenge.html)
// instead of a Gap-Finder probe. Same tool names, so personas and the runner's
// allow-list don't fork; the tool descriptions and arguments say what differs.
const CHALLENGE = process.env.PERSONA_MODE === "challenge";

const PROTOCOL = "2025-06-18";
const BASE_URL = process.env.PERSONA_BASE_URL || "https://summit-staging-qgb7.onrender.com";
// "CS 111 - Exam 1 V3 (Pre-Test, staging)": the one published staging probe carved by
// the REAL model (2026-09-30). The pilot suite's own probes are carved by the mock AI and
// ask canned "[mock]" economics questions; a persona run on one of those tests nothing.
// Challenge mode has no shared default: without PERSONA_MATERIAL_ID each persona picks
// its own self-serve problem, the way a student on challenge.html does (paid).
const MATERIAL_ID = process.env.PERSONA_MATERIAL_ID || (CHALLENGE ? null : "d565367a-df73-4ff8-a396-9108a2218006");

const client = CHALLENGE
  ? new ChallengeClient({ baseUrl: BASE_URL, materialId: MATERIAL_ID, emailTemplate: process.env.PILOT_EMAIL_TEMPLATE })
  : new ProbeClient({ baseUrl: BASE_URL, materialId: MATERIAL_ID, emailTemplate: process.env.PILOT_EMAIL_TEMPLATE });

// PERSONA_LOG_DIR: every tool call goes to tool-calls.jsonl, and transcript.json is
// rewritten after each call with the conversation as the screen showed it.
const LOG_DIR = process.env.PERSONA_LOG_DIR || null;
if (LOG_DIR) fs.mkdirSync(LOG_DIR, { recursive: true });
function logCall(entry) {
  if (!LOG_DIR) return;
  fs.appendFileSync(path.join(LOG_DIR, "tool-calls.jsonl"), JSON.stringify(entry) + "\n");
  const turns = client.messages.map((m) => ({ role: m.role === "assistant" ? "tutor" : "student", shown: m.role === "assistant" ? stripProbeTags(m.content) : m.content, raw: m.content }));
  fs.writeFileSync(path.join(LOG_DIR, "transcript.json"), JSON.stringify({ mode: CHALLENGE ? "challenge" : "gapfinder", baseUrl: BASE_URL, materialId: client.materialId, editor: client.editor, account: client.creds && client.creds.email, sessionId: client.sessionId, spec: client.spec || null, turns }, null, 2));
}

const PROBE_TOOLS = [
  {
    name: "start_probe",
    description: "Open the probe link and press Begin as a new student. Returns the first question exactly as the screen shows it.",
    inputSchema: { type: "object", properties: { name: { type: "string", description: "The name you type on the start screen." } }, required: ["name"] },
    run: (a) => client.start(a.name),
  },
  {
    name: "answer",
    description: "Type an answer and press Send. Returns the tutor's reply as shown on screen. If it includes closingProblem, your next answer is the one unaided closing answer and gets no reply. probeEnded: true means the probe moved to scoring.",
    inputSchema: { type: "object", properties: { text: { type: "string", description: "Exactly what the student types." } }, required: ["text"] },
    run: (a) => client.answer(a.text),
  },
  {
    name: "finish_probe",
    description: "Press Finish. Either scoring starts, or a closingProblem comes back for you to answer with the answer tool first.",
    inputSchema: { type: "object", properties: {} },
    run: () => client.finish(),
  },
  {
    name: "refresh_page",
    description: "Press the browser's reload button. The page reloads the probe you were in and shows what it remembers of your conversation; the last thing it shows is the question on screen.",
    inputSchema: { type: "object", properties: {} },
    run: () => client.refresh(),
  },
  {
    name: "get_result",
    description: "Look at the report screen. Waits up to a minute while scoring runs, like the page's poll. status is ready (report included), incomplete (probe not finished), or results_delayed (still scoring after a minute; call again).",
    inputSchema: { type: "object", properties: {} },
    run: async () => {
      // The page polls /result; do the same here so the agent doesn't spend turns on it.
      const until = Date.now() + 60_000;
      let r = await client.result();
      while (r.status === "results_delayed" && Date.now() < until) {
        await new Promise((ok) => setTimeout(ok, 5_000));
        r = await client.result();
      }
      return r;
    },
  },
];

const CHALLENGE_TOOLS = [
  {
    name: "start_probe",
    description: "Open the coding-interview page, pick a practice problem, and press Start. Returns the problem panel (statement, function signature, constraints, examples) and the interviewer's opening line. Generating the problem can take a minute or two.",
    inputSchema: { type: "object", properties: {
      name: { type: "string", description: "Your name." },
      difficulty: { type: "string", enum: ["Easy", "Medium", "Hard"], description: "The difficulty picker. Default Medium." },
      focus: { type: "string", description: "Optional focus box, e.g. 'arrays' or 'strings'." },
    }, required: ["name"] },
    run: (a) => client.start(a.name, { difficulty: a.difficulty, focus: a.focus }),
  },
  {
    name: "answer",
    description: "Type a message to the interviewer and press Send. If you pass code, it replaces what is in the code box first; the code box is sent with every message. Returns the interviewer's reply. probeEnded: true means the interview moved to grading.",
    inputSchema: { type: "object", properties: {
      text: { type: "string", description: "Exactly what you type in the chat box." },
      code: { type: "string", description: "Optional: the full contents of the code box." },
    }, required: ["text"] },
    run: (a) => client.answer(a.text, a.code),
  },
  {
    name: "finish_probe",
    description: "Press End interview (and confirm). The current code box goes with it. Grading starts, or you are told it is too short to review.",
    inputSchema: { type: "object", properties: { code: { type: "string", description: "Optional: the full contents of the code box." } } },
    run: (a) => client.finish(a.code),
  },
  {
    name: "refresh_page",
    description: "Press the browser's reload button. Shows what the page remembers: the problem, the conversation, and the code box.",
    inputSchema: { type: "object", properties: {} },
    run: () => client.refresh(),
  },
  PROBE_TOOLS.find((t) => t.name === "get_result"),
];
const TOOLS = CHALLENGE ? CHALLENGE_TOOLS : PROBE_TOOLS;

function send(msg) { process.stdout.write(JSON.stringify(msg) + "\n"); }
function reply(id, result) { send({ jsonrpc: "2.0", id, result }); }
function fail(id, code, message) { send({ jsonrpc: "2.0", id, error: { code, message } }); }
function toolText(id, obj, isError) {
  reply(id, { content: [{ type: "text", text: JSON.stringify(obj) }], structuredContent: obj, isError: !!isError });
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  let msg; try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  if (id === undefined) return;   // notifications need no reply
  try {
    if (method === "initialize") return reply(id, { protocolVersion: (params && params.protocolVersion) || PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: "summit-persona", version: "0.1.0" } });
    if (method === "ping") return reply(id, {});
    if (method === "tools/list") return reply(id, { tools: TOOLS.map(({ run, ...t }) => t) });
    if (method === "tools/call") {
      const tool = TOOLS.find((t) => params && t.name === params.name);
      if (!tool) return fail(id, -32602, "Unknown tool");
      const started = Date.now();
      let out;
      try { out = await tool.run(params.arguments || {}); }
      catch (e) { out = { ok: false, error: String((e && e.message) || e) }; }
      logCall({ at: new Date(started).toISOString(), ms: Date.now() - started, tool: tool.name, args: params.arguments || {}, result: out });
      return toolText(id, out, out.ok === false || !!out.error);
    }
    return fail(id, -32601, "Method not found: " + method);
  } catch (e) { return fail(id, -32603, String((e && e.message) || e)); }
});
