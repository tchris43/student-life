const express = require('express');
const Anthropic = require('@anthropic-ai/sdk').default;
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');
const officeparser = require('officeparser');

// Load environment variables from .env file
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// AUDIT: Required for rate limiting to work behind reverse proxies (Railway, Render).
// Without this, all users share one IP (the proxy's) and hit the rate limit together.
app.set('trust proxy', 1);

// Parse JSON request bodies
app.use(express.json());

// AUDIT: CORS restricts which websites can call our API. Without this, any site
// on the internet could make requests if they know the URL. The origin is set to
// the deployed URL — update it when the domain changes.
const ALLOWED_ORIGINS = [
  'http://localhost:3000',
  process.env.ALLOWED_ORIGIN, // Set this in .env to your deployed URL
].filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (!origin || ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// ============================================================
// RATE LIMITING
// ============================================================

// AUDIT: Rate limiter protects API credits from abuse. 10 requests per minute
// per IP is generous for a study chatbot. If testers hit this limit during
// normal use, increase windowMs or max. If deploying behind a reverse proxy
// (Railway, Render), set app.set('trust proxy', 1) so the limiter sees real IPs.
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 requests per minute per IP
  message: { error: 'Too many requests. Please wait a moment and try again.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Apply rate limiting to all API routes that cost money
app.use('/api/chat', apiLimiter);
app.use('/api/session/summary', apiLimiter);
app.use('/api/session/audit', apiLimiter);

// ============================================================
// FILE UPLOAD — session-based file storage
// ============================================================

// AUDIT: Uploaded file content is stored in server memory, keyed by session ID.
// Files disappear on server restart. This is intentional for v1 — no persistence.
// When switching to RAG later, replace this in-memory store with vector DB storage.
// The sessionFiles map will grow unbounded if sessions are never cleaned up.
// For 5-10 testers this is fine. At scale, add a TTL or cleanup interval.
const sessionFiles = new Map();

// Max extracted text: ~50k chars ≈ 12k tokens. Enough for ~50 pages of notes.
// AUDIT: If users hit this limit, they need RAG (retrieval), not a bigger cap.
// Increasing this cap inflates every API call's cost for the whole conversation.
const MAX_TEXT_LENGTH = 50000;

// Max upload file size: 10MB raw. Most PDFs/PPTX under 50 pages are well under this.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// Supported text file types and their extractors
const TEXT_EXTENSIONS = ['.txt', '.md', '.csv'];
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];

async function extractText(buffer, filename) {
  const ext = path.extname(filename).toLowerCase();

  if (TEXT_EXTENSIONS.includes(ext)) {
    return buffer.toString('utf-8');
  }

  if (ext === '.pdf') {
    const data = await pdfParse(buffer);
    return data.text;
  }

  if (ext === '.docx') {
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  if (ext === '.pptx') {
    // AUDIT: officeparser.parseOffice works on buffers for pptx, docx, xlsx.
    // If it fails on certain pptx files, check if the file uses embedded images
    // for text (common in heavily designed slides) — those won't be extracted.
    const text = await officeparser.parseOffice(buffer);
    return text;
  }

  throw new Error(`Unsupported file type: ${ext}`);
}

// Serve static files (index.html, intro.html, etc.) from the public folder
app.use(express.static(path.join(__dirname, 'public')));

// ============================================================
// API KEY CHECK
// ============================================================

// AUDIT: If switching to Vertex AI (Google Cloud) or AWS Bedrock, this check
// and the Anthropic client initialization below will need to change.
// Vertex AI uses Google Cloud auth (service account JSON), not an API key.
// AWS Bedrock uses IAM credentials, not an API key.
// See DEBUGGING.md for details on switching API providers.
function hasApiKey() {
  return process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY !== 'your-api-key-here';
}

// Only create the Anthropic client if we have a real API key
let anthropicClient = null;
if (hasApiKey()) {
  anthropicClient = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
  });
}

// ============================================================
// PROMPT LOADING
// ============================================================

// Reads the system prompt fresh on every request so edits via SSH
// take effect immediately without restarting the server
function loadSystemPrompt() {
  // AUDIT: If prompt.md is missing, this will crash.
  const promptPath = path.join(__dirname, 'prompt.md');
  return fs.readFileSync(promptPath, 'utf-8');
}

// ============================================================
// MODEL CALL (the one function to swap when changing providers)
// ============================================================

// AUDIT: This is the single abstraction point for the LLM provider.
// To switch from Anthropic direct to Vertex AI or Bedrock:
//   1. Change the client initialization above (line ~34)
//   2. Change this function (method names and params may differ)
//   3. The streaming workaround below (toReadableStream) may not exist on
//      other SDKs — test streaming thoroughly after any provider swap
//   4. If switching to Vertex AI, also update the route's ReadableStream
//      parser — Vertex may send chunks in a different format
// Returns a streaming response from the Anthropic API.
//
// AUDIT: Uses messages.create({ stream: true }) instead of messages.stream().
// messages.stream() returns a MessageStream with a custom async iterator that
// hangs inside Express 5 route handlers on Node 24. The create() variant
// returns a raw Stream whose toReadableStream() works reliably.
// If Node or the SDK is upgraded, test whether messages.stream() works again.
async function callModel(systemPrompt, messages) {
  const model = process.env.MODEL || 'claude-opus-4-6';

  // AUDIT: max_tokens controls the maximum response length.
  // 4096 is generous for a single response. If the AI is getting cut off,
  // increase this. If costs are too high, decrease this.
  return anthropicClient.messages.create({
    model: model,
    max_tokens: 4096,
    stream: true,
    system: systemPrompt,
    messages: messages,
  });
}

// ============================================================
// ROUTES
// ============================================================

// Check if a session's uploaded file still exists in server memory
// AUDIT: This is called on page load when sessionStorage has an old sessionId.
// If the server was restarted (deploy), the file is gone but the browser still
// shows the indicator. This endpoint lets the frontend detect that and clean up.
app.get('/api/session-files/:sessionId', (req, res) => {
  const session = sessionFiles.get(req.params.sessionId);
  if (session && ((session.texts && session.texts.length > 0) || session.images.length > 0)) {
    const filenames = [
      ...(session.texts || []).map(t => t.filename),
      ...session.images.map(i => i.filename),
    ];
    res.json({ hasFile: true, filenames });
  } else {
    res.json({ hasFile: false });
  }
});

// Setup instructions endpoint — returns what's needed to get the API working
app.get('/api/setup-status', (req, res) => {
  if (hasApiKey()) {
    res.json({
      ready: true,
      model: process.env.MODEL || 'claude-opus-4-6',
    });
  } else {
    res.json({
      ready: false,
      instructions: [
        '1. Get an Anthropic API key from https://console.anthropic.com',
        '   OR set up Google Cloud Vertex AI for Claude access',
        '   OR set up AWS Bedrock for Claude access',
        '2. Copy .env.example to .env',
        '3. Paste your API key into the .env file',
        '4. Restart the server (npm start)',
        '',
        'Note: If using Vertex AI or Bedrock, the server code will need',
        'modification in server.js — see the AUDIT comments and DEBUGGING.md',
      ],
    });
  }
});

// ============================================================
// FILE UPLOAD ENDPOINT
// ============================================================

// AUDIT: Multer throws MulterError for files over 10MB before the route runs.
// This wrapper catches it and returns a clear error message instead of a 500.
const handleUpload = (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File too large. Maximum size is 10MB.' });
      }
      return res.status(400).json({ error: `Upload error: ${err.message}` });
    }
    next();
  });
};

app.post('/api/upload', handleUpload, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const { sessionId } = req.body;
  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId is required' });
  }

  const filename = req.file.originalname;
  const ext = path.extname(filename).toLowerCase();
  const buffer = req.file.buffer;

  // Handle image files — store as base64 for Claude vision
  if (IMAGE_EXTENSIONS.includes(ext)) {
    const mimeTypes = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
    };

    // AUDIT: Images are stored as base64 in memory. A large image (5MB) becomes
    // ~6.7MB in base64. For 5-10 testers this is fine. At scale, store on disk or S3.
    const imageData = {
      type: 'image',
      filename: filename,
      mediaType: mimeTypes[ext],
      base64: buffer.toString('base64'),
    };

    // Get or create session entry
    if (!sessionFiles.has(sessionId)) {
      sessionFiles.set(sessionId, { texts: [], images: [] });
    }
    sessionFiles.get(sessionId).images.push(imageData);

    console.log(`Image uploaded: ${filename} for session ${sessionId}`);
    return res.json({ success: true, filename, type: 'image' });
  }

  // Handle text-based files — extract text
  try {
    let text = await extractText(buffer, filename);

    // Enforce the text length cap
    if (text.length > MAX_TEXT_LENGTH) {
      text = text.slice(0, MAX_TEXT_LENGTH);
      console.log(`File "${filename}" truncated from ${text.length} to ${MAX_TEXT_LENGTH} chars`);
    }

    // Get or create session entry
    if (!sessionFiles.has(sessionId)) {
      sessionFiles.set(sessionId, { texts: [], images: [] });
    }

    // Multiple files are supported — each one is stored separately.
    // AUDIT: Watch the total text size across all files. If combined text exceeds
    // MAX_TEXT_LENGTH, earlier files get crowded out. For large multi-file use
    // cases, RAG is the right solution.
    sessionFiles.get(sessionId).texts.push({ filename, content: text });

    console.log(`File uploaded: ${filename} (${text.length} chars) for session ${sessionId}`);
    res.json({
      success: true,
      filename,
      type: 'text',
      charCount: text.length,
      truncated: text.length >= MAX_TEXT_LENGTH,
    });
  } catch (err) {
    console.error(`File extraction error for ${filename}:`, err.message);
    res.status(400).json({ error: `Could not extract text from ${filename}: ${err.message}` });
  }
});

// Delete uploaded files for a session
app.delete('/api/upload/:sessionId', (req, res) => {
  const { sessionId } = req.params;
  if (sessionFiles.has(sessionId)) {
    sessionFiles.delete(sessionId);
    console.log(`Files cleared for session ${sessionId}`);
  }
  res.json({ success: true });
});

// Chat endpoint — receives messages, streams response back via SSE
app.post('/api/chat', async (req, res) => {
  // Check for API key before attempting a call
  if (!hasApiKey()) {
    return res.status(503).json({
      error: 'API not configured',
      message: 'No API key found. Visit /api/setup-status for instructions.',
    });
  }

  const { messages, sessionId } = req.body;

  // AUDIT: No auth on this endpoint. Anyone with the URL can make API calls
  // on our dime. For friends testing this is fine. Before scaling, add auth.
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  // ---- Message validation (prevents fake conversation history injection) ----
  // AUDIT: The client controls the message history. Without validation, someone
  // could inject fake assistant messages via dev tools to bypass prompt defenses.
  // This checks: (1) first message is from user, (2) messages alternate roles,
  // (3) conversation isn't absurdly long. See DEBUGGING.md "Prompt Security".
  if (messages.length > 0 && messages[0].role !== 'user') {
    return res.status(400).json({ error: 'First message must be from user' });
  }
  if (messages.length > 100) {
    return res.status(400).json({ error: 'Conversation too long. Please refresh and start a new session.' });
  }
  for (let i = 1; i < messages.length; i++) {
    if (messages[i].role === messages[i - 1].role) {
      return res.status(400).json({ error: 'Invalid message sequence' });
    }
  }

  // Load the system prompt fresh (so SSH edits take effect immediately)
  let systemPrompt;
  try {
    systemPrompt = loadSystemPrompt();
  } catch (err) {
    console.error('Failed to load system prompt:', err.message);
    return res.status(500).json({ error: 'Failed to load system prompt' });
  }

  // ---- Append uploaded file content to system prompt ----
  // AUDIT: File text is appended to the system prompt so Anthropic's automatic
  // prompt caching kicks in — the system prompt (including file) stays identical
  // across messages, so subsequent calls pay ~10% for the cached portion.
  // When switching to RAG, replace this block with a retrieval call that fetches
  // only relevant chunks instead of the whole document.
  const session = sessionId ? sessionFiles.get(sessionId) : null;
  if (session && session.texts && session.texts.length > 0) {
    for (const file of session.texts) {
      systemPrompt += `\n\n--- STUDENT'S UPLOADED STUDY MATERIAL: ${file.filename} ---\n${file.content}\n--- END OF STUDY MATERIAL ---`;
    }
  }

  // ---- Handle uploaded images in messages ----
  // AUDIT: Images are sent as part of the first user message using Claude's
  // vision API. They are NOT cached like the system prompt text — each call
  // re-sends the image. Keep image count low to control costs.
  let processedMessages = messages;
  if (session && session.images.length > 0) {
    processedMessages = messages.map((msg, i) => {
      if (i === 0 && msg.role === 'user') {
        // Attach images to the first user message
        const content = [
          ...session.images.map(img => ({
            type: 'image',
            source: {
              type: 'base64',
              media_type: img.mediaType,
              data: img.base64,
            },
          })),
          { type: 'text', text: msg.content },
        ];
        return { role: 'user', content };
      }
      return msg;
    });
  }

  // Set up SSE headers — this keeps the connection open for streaming
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  // AUDIT: flushHeaders() is required in Express 5 to prevent buffering.
  // Without it, SSE events get buffered and the client receives nothing.
  res.flushHeaders();

  // AUDIT: Do NOT use req.on('close') before the streaming loop.
  // On Node 24 + Express 5, registering a close listener before await
  // causes the async call to hang indefinitely.
  let clientDisconnected = false;

  try {
    const stream = await callModel(systemPrompt, processedMessages);

    // AUDIT: Node 24 has a bug where for-await on the Anthropic SDK's Stream
    // class stalls inside Express route handlers. Workaround: convert to a
    // Web ReadableStream and parse the raw SSE chunks manually.
    const readable = stream.toReadableStream();
    const reader = readable.getReader();
    const decoder = new TextDecoder();
    let fullResponse = '';

    // Now safe to listen for disconnect since the stream is already open
    req.on('close', () => {
      clientDisconnected = true;
    });

    while (true) {
      const { done, value } = await reader.read();
      if (done || clientDisconnected) break;

      const chunk = decoder.decode(value, { stream: true });

      // Each chunk is a JSON object from the Anthropic SSE stream
      try {
        const event = JSON.parse(chunk);
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          fullResponse += event.delta.text;
          res.write(`data: ${JSON.stringify({ type: 'token', content: event.delta.text })}\n\n`);
        }
      } catch {
        // Non-JSON chunk (e.g. empty line), skip
      }
    }

    // Send the complete response as a final event (for debug sidebar)
    if (!clientDisconnected) {
      res.write(`data: ${JSON.stringify({ type: 'done', fullResponse: fullResponse })}\n\n`);
      res.end();
    }
  } catch (err) {
    console.error('Claude API error:', err.message);

    // AUDIT: If the error is a rate limit (429) or overloaded (529),
    // the user should retry. If it's auth (401), the API key is wrong.
    // If it's a 400, our request format is wrong.
    // The error message is sent as an SSE event so the UI can display it.
    if (!clientDisconnected) {
      res.write(`data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`);
      res.end();
    }
  }
});

// ============================================================
// ADMIN — Password-protected prompt editor
// ============================================================

// AUDIT: Password is stored in ADMIN_PASSWORD env var. If not set, admin
// endpoints return 503. The password is sent via X-Admin-Password header,
// not in the URL or query string, so it won't appear in server logs.
function checkAdminPassword(req, res) {
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    res.status(503).json({ error: 'Admin not configured — set ADMIN_PASSWORD env var' });
    return false;
  }
  const provided = req.headers['x-admin-password'];
  if (provided !== adminPassword) {
    res.status(401).json({ error: 'Wrong password' });
    return false;
  }
  return true;
}

// GET /api/prompt — read current prompt
app.get('/api/prompt', (req, res) => {
  if (!checkAdminPassword(req, res)) return;
  try {
    const prompt = loadSystemPrompt();
    res.json({ prompt });
  } catch (err) {
    res.status(500).json({ error: 'Failed to read prompt' });
  }
});

// POST /api/prompt — save new prompt as live (takes effect on next chat message)
app.post('/api/prompt', (req, res) => {
  if (!checkAdminPassword(req, res)) return;
  const { prompt } = req.body;
  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'prompt string is required' });
  }
  try {
    const promptPath = path.join(__dirname, 'prompt.md');
    fs.writeFileSync(promptPath, prompt, 'utf-8');
    console.log(`Prompt updated via admin (${prompt.length} chars)`);
    res.json({ success: true, length: prompt.length });
  } catch (err) {
    console.error('Failed to save prompt:', err.message);
    res.status(500).json({ error: 'Failed to save prompt' });
  }
});

// Prompt version snapshots — stored in prompt-versions/ directory
const versionsDir = path.join(__dirname, 'prompt-versions');

// POST /api/prompt/snapshot — save a named snapshot of the current editor content
app.post('/api/prompt/snapshot', (req, res) => {
  if (!checkAdminPassword(req, res)) return;
  const { name, prompt } = req.body;
  if (!name || typeof name !== 'string') {
    return res.status(400).json({ error: 'name is required' });
  }
  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'prompt is required' });
  }
  // AUDIT: Sanitize name to prevent path traversal. Only allow alphanumeric, dash, underscore, dot.
  const safeName = name.replace(/[^a-zA-Z0-9._-]/g, '_');
  try {
    if (!fs.existsSync(versionsDir)) {
      fs.mkdirSync(versionsDir);
    }
    const filename = `${safeName}.md`;
    fs.writeFileSync(path.join(versionsDir, filename), prompt, 'utf-8');
    console.log(`Prompt snapshot saved: ${filename} (${prompt.length} chars)`);
    res.json({ success: true, filename });
  } catch (err) {
    console.error('Failed to save snapshot:', err.message);
    res.status(500).json({ error: 'Failed to save snapshot' });
  }
});

// GET /api/prompt/versions — list all saved snapshots
app.get('/api/prompt/versions', (req, res) => {
  if (!checkAdminPassword(req, res)) return;
  try {
    if (!fs.existsSync(versionsDir)) {
      return res.json({ versions: [] });
    }
    const files = fs.readdirSync(versionsDir)
      .filter(f => f.endsWith('.md'))
      .map(f => {
        const stat = fs.statSync(path.join(versionsDir, f));
        return { name: f.replace('.md', ''), filename: f, modified: stat.mtime.toISOString() };
      })
      .sort((a, b) => new Date(b.modified) - new Date(a.modified));
    res.json({ versions: files });
  } catch (err) {
    res.status(500).json({ error: 'Failed to list versions' });
  }
});

// GET /api/prompt/version/:name — load a specific snapshot
app.get('/api/prompt/version/:name', (req, res) => {
  if (!checkAdminPassword(req, res)) return;
  const safeName = req.params.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  try {
    const content = fs.readFileSync(path.join(versionsDir, `${safeName}.md`), 'utf-8');
    res.json({ prompt: content });
  } catch (err) {
    res.status(404).json({ error: 'Version not found' });
  }
});

// ============================================================
// SESSION END — Summary + Audit
// ============================================================

// Loads a prompt from a JSON file (summary-prompt.json or audit-prompt.json)
function loadPromptFile(filename) {
  const filePath = path.join(__dirname, filename);
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw);
}

// Session summary — visible to the learner
app.post('/api/session/summary', async (req, res) => {
  if (!hasApiKey()) {
    return res.status(503).json({ error: 'API not configured' });
  }

  const { messages } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  try {
    const { summaryPrompt } = loadPromptFile('summary-prompt.json');
    const systemPrompt = loadSystemPrompt();

    // AUDIT: We combine the main system prompt with the summary instruction.
    // The summary prompt tells the AI to reflect on the session, not teach.
    const combinedPrompt = systemPrompt + '\n\n' + summaryPrompt;

    // Non-streaming call — summary is short, no need to stream
    const response = await anthropicClient.messages.create({
      model: process.env.MODEL || 'claude-opus-4-6',
      max_tokens: 1024,
      system: combinedPrompt,
      messages: messages,
    });

    const summaryText = response.content[0].text;
    res.json({ summary: summaryText });
  } catch (err) {
    console.error('Summary error:', err.message);
    res.status(500).json({ error: 'Failed to generate summary' });
  }
});

// Session audit — internal only, logged to CSV
app.post('/api/session/audit', async (req, res) => {
  if (!hasApiKey()) {
    return res.status(503).json({ error: 'API not configured' });
  }

  const { messages } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  try {
    const { auditPrompt } = loadPromptFile('audit-prompt.json');

    // AUDIT: The audit uses a completely separate prompt from the main
    // system prompt. It's a different "personality" — an auditor, not a tutor.
    // This prevents the audit from leaking into user-facing responses.
    const response = await anthropicClient.messages.create({
      model: process.env.MODEL || 'claude-opus-4-6',
      max_tokens: 2048,
      system: auditPrompt,
      messages: messages,
    });

    const auditText = response.content[0].text;

    // Parse the violations JSON from the AI's response
    let violations = [];
    try {
      violations = JSON.parse(auditText);
    } catch {
      // AUDIT: If the AI doesn't return valid JSON, log the raw response
      // so we can debug the audit prompt.
      console.error('Audit response was not valid JSON:', auditText);
      violations = [{ message_number: 0, violation_type: 'audit_parse_error', description: auditText }];
    }

    // Write to CSV
    const csvPath = path.join(__dirname, 'audit-log.csv');
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const sessionMessages = messages.length;

    // Create CSV header if file doesn't exist
    if (!fs.existsSync(csvPath)) {
      fs.writeFileSync(csvPath, 'timestamp,session_messages,violation_number,message_number,violation_type,description\n');
    }

    if (violations.length === 0) {
      // No violations — log a clean session row
      const row = `${timestamp},${sessionMessages},0,0,none,"No violations detected"\n`;
      fs.appendFileSync(csvPath, row);
    } else {
      for (let i = 0; i < violations.length; i++) {
        const v = violations[i];
        // Escape quotes in description for CSV
        const desc = String(v.description || '').replace(/"/g, '""');
        const row = `${timestamp},${sessionMessages},${i + 1},${v.message_number || 0},${v.violation_type || 'unknown'},"${desc}"\n`;
        fs.appendFileSync(csvPath, row);
      }
    }

    console.log(`Audit logged: ${violations.length} violation(s) from ${sessionMessages}-message session`);
    res.json({ violations: violations.length, logged: true });
  } catch (err) {
    console.error('Audit error:', err.message);
    res.status(500).json({ error: 'Failed to run audit' });
  }
});

// ============================================================
// START SERVER
// ============================================================

app.listen(PORT, () => {
  console.log(`Summit v1 server running on http://localhost:${PORT}`);
  if (!hasApiKey()) {
    console.log('');
    console.log('⚠  No API key configured. The chat will show setup instructions.');
    console.log('   Copy .env.example to .env and add your Anthropic API key.');
    console.log('   If using Vertex AI or Bedrock, see AUDIT comments in server.js.');
    console.log('');
  } else {
    console.log(`Using model: ${process.env.MODEL || 'claude-opus-4-6'}`);
  }
});
