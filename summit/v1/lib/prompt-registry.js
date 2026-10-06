// ============================================================
// MODULE: prompt-registry — SECRET: where prompt text lives (prompts/<agent>.md,
//   the .dev.md file, the prompt_drafts cache) and which viewer may see a draft.
// PUBLIC INTERFACE (what other code may call):
//   loadActivePromptFor(optedIn, agent) — the prompt string to run; draft only if optedIn
//   getDraftPromptForAgent(req, agent)  — the draft for THIS browser, or null (use the file)
//   browserOptedIntoDrafts(req)         — did this browser set the summit_draft_optin cookie?
//   VALID_AGENTS                        — the agent keys that may have drafts (admin panel list)
//   livePromptPath(agent) / devPromptPath(agent) — file paths, for the admin publish/save routes
//   readDevDraft(agent)                 — ADMIN ONLY: the saved draft, viewer-blind
//   setCachedDraft(agent, content|null) — admin save/delete keeps the in-memory cache in step
//   rehydrateDraftCache()               — boot: load saved drafts from the DB into the cache
// CALLED BY: server.js (chat, synthesis, admin prompt routes, boot), lib/probe/wiring.js,
//   lib/probe/modes/gapfinder/turn.js   ASKS: db.js (isEnabled, getAllDrafts), fs
// RULES IT ENFORCES: X6 — an unpublished draft runs ONLY for a browser that opted in;
//   every learner gets the published prompt. readDevDraft is the one viewer-blind door.
// TO CHANGE …:
//   add an agent the admin panel can draft/publish → add its key to VALID_AGENTS
//   resolve a learner-facing prompt → loadActivePromptFor(browserOptedIntoDrafts(req), key);
//     a background job captures that boolean at fire time and passes it later
//   make drafts multi-instance safe → swap the _draftCache read in readDevDraft for an
//     awaited DB read (its callers then become async)
// NOT YET: the draft cache is per process (one Render instance assumed — see _draftCache);
//   agent_master_architect_mode2 is registered but its loader never reads a draft.
// TESTS THAT PIN IT: tests/contracts/prompt-registry-border.test.js,
//   tests/contracts/read-dev-draft-callers.test.js, tests/contracts/probe-wiring-draft-gating.test.js,
//   tests/unit/prompt-draft-gating.test.js
// ============================================================
// =====================================================================
// prompt-registry.js — which prompt text runs for this agent and this viewer.
// =====================================================================
//
// IN ONE LINE: published prompts live in prompts/<agent>.md; an unpublished dev
// draft runs ONLY for a browser that opted in (the summit_draft_optin cookie).
//
// THE PUBLIC API:
//   loadActivePromptFor(optedIn, agent) -> string      the prompt to run, given an
//                                                      opt-in already decided
//   getDraftPromptForAgent(req, agent) -> string|null  the draft for THIS browser,
//                                                      or null (caller uses the file)
//   browserOptedIntoDrafts(req) -> boolean             did this browser opt in?
//   VALID_AGENTS                                       agents that may have drafts
//   livePromptPath(agent) / devPromptPath(agent)       where the files live
//   readDevDraft(agent) -> string|null                 the saved draft, VIEWER-BLIND
//                                                      (admin routes only)
//   setCachedDraft(agent, content|null)                keep the in-memory cache in
//                                                      step with an admin save/delete
//   rehydrateDraftCache()                              boot: load saved drafts from DB
//
// THE RULE THAT MATTERS (silent-expensive, prompt logic): a learner only ever gets
// the published prompt. On 2026-08-03 five probe-pipeline agents ran unpublished
// drafts for real learners through a loader that never asked who was viewing.
// Pinned by tests/unit/prompt-draft-gating.test.js and
// tests/contracts/prompt-registry-border.test.js (risk register X6).
//
// HISTORY. Moved VERBATIM out of server.js on 2026-10-05 (refactor step 1, Design B,
// rulings ledger #111). Two things changed, both mechanical: the prompts folder is
// now resolved from lib/ (one level up), and the admin routes update the cache
// through setCachedDraft instead of touching the Map directly.
//
// AUDIT: readDevDraft is VIEWER-BLIND. Any learner-facing caller must go through
// loadActivePromptFor or getDraftPromptForAgent, never readDevDraft directly.
// =====================================================================
'use strict';

const fs = require('fs');
const path = require('path');
const db = require('../db.js');

// AUDIT: prompts/ is a sibling of lib/, not a child. This code used to live in
// server.js, where __dirname WAS the v1 root; resolve one level up or every agent's
// published prompt read throws ENOENT (pinned by prompt-registry-border.test.js).
const PROMPTS_DIR = path.join(__dirname, '..', 'prompts');

// ============================================================
// DEV DRAFT PROMPTS — durable, file-backed
// ============================================================
// A dev draft is a FILE: prompts/<agent>.dev.md. Durable (survives restarts) and
// gitignored, so it only exists on the machine where someone is editing —
// production (deployed from git) has none and always serves the published
// prompts/<agent>.md. The runtime reads the .dev.md when present, so "Save dev
// draft" takes effect on that server immediately; Publish promotes it to the live
// file (+ GitHub) and removes the .dev.md.
const VALID_AGENTS = new Set([
  'agent1', 'agent2', 'agent3', 'agent4',
  // Added 2026-06-03 — admin panel needs editable access for Scott's prompt iteration
  'agent1_returning',      // session 2+ of a project (lighter intake)
  'agent_probe_triage',    // Probe Mode triage (scope/breadth, replaces mislabeled agent3_probe_upward_build)
  'agent3_single_gap',     // Simplified A3 for taste-first (upward-build-on-target-gap)
  // Added 2026-07-22 — two probe MODES the learner picks before the probe (Taylor).
  // Both are Prober variants; Scott authors the real pedagogy (placeholders for now).
  'agent_gapfinder',       // Gap-Finder: quick scope, rough estimates OK, explain-the-process
  'agent_pretest',         // Pre-Test: full practice-test, show-your-work, test/licensure prep (UI hidden 2026-08-17, mode still runs)
  // Added 2026-08-17 — Lecture Mode (dark behind LECTURE_MODE_ENABLED).
  'agent_lecture',         // Lecture Probe: probes ONLY the lecture's assumed_knowledge, never what it teaches
  // Added 2026-06-15 — Probe v2 pipeline prompts (Scott's pedagogy: handoff doc)
  'agent_decomposer',      // Probe v2 Agent 2 — material → diagnostic ground truth
  'agent_prober',          // Probe v2 Agent 3 — the diagnostic conversation
  'agent_scorer',          // Probe v2 Agent 4 — transcript → two reports
  // Added 2026-06-15 — Why Summit standalone-door variant prompts
  'agent1_why_summit',     // Why Summit Agent 1 (intake variant)
  'agent2_why_summit',     // Why Summit Agent 2 (brief variant)
  'agent3_why_summit',     // Why Summit Agent 3 (session variant)
  // Added 2026-06-23 — public Demo Mode standalone pipeline (Scott's demo prompts).
  // Slash keys: the prompt loader resolves prompts/<key>.md via path.join, so these
  // map to prompts/demo/agent*_demo_standalone.md exactly where the files live.
  'demo/agent1_demo_standalone',
  'demo/agent2_demo_standalone',
  'demo/agent3_demo_standalone',
  // Added 2026-07-03 — admin editability + cookie-gated hot-swap for the Fluency +
  // Curriculum Designer prompts. Their lib loaders now honor a dev-draft passed
  // from the server (getDraftPromptForAgent) so Save-draft + DEV mode lets Scott
  // test edits live; learners keep the published file. (agent_master_intake has a
  // slot but no runtime caller yet — Scott's #89 intake/architect split.)
  'agent5',                // Fluency Agent 5 — encoding capture (lib/encoding-record.js)
  'agent_fluency_drill',   // Fluency drill tutor (lib/fluency-drill.js)
  'agent_master_architect',// Curriculum Designer — architect (lib/curriculum-designer.js)
  'agent_master_intake',   // Curriculum Designer — intake (Scott's #89, wiring pending)
  // Added 2026-07-28 (#195 item 10, carried from #186) — the decompose-split Decomposer
  // prompt. curriculum-designer.js already loads it (loadPrompt('agent_master_decomposer.md'))
  // and server.js already resolves its dev-draft (draftDecomposer, ~L1812); registering it
  // here unlocks getDraftPromptForAgent so Scott can dev-draft it in DEV mode. The decompose
  // turn is NOT persisted (persistDesignExchange skips decomposeMode), so NO messages_agent_check label.
  'agent_master_decomposer',// Curriculum Designer — decomposer (decompose-split, dark behind DECOMPOSE_SPLIT_ENABLED)
  // Added 2026-08-20 (#285/#293) — the leaf-triage judge. Scott authored it and saved it
  // to prompt_drafts on 2026-08-20; without this registration the key could not be
  // published or edited through the admin panel at all (the gap agent_transfer_close
  // still has), so his prompt existed and was unreachable. lib/leaf-triage.js reads the
  // PUBLISHED prompts/agent_leaf_triage.md. Not persisted to messages (the triage call
  // is a design-time judge, not a learner turn), so no messages_agent_check label.
  'agent_leaf_triage',      // Leaf triage judge — keep/reject minted leaves (lib/leaf-triage.js)
  // Added 2026-08-21 (#305/#309) — the two prompts Scott still has to publish before a
  // project session can run. Both are ENFORCED PRECONDITIONS: without the file the
  // backend refuses (A3) or skips loudly (Mode 2). Registering them here is what makes
  // the admin panel able to reach them at all — same gap agent_leaf_triage had.
  'agent3_project',         // Project-mode Agent 3 (server.js PROJECT_A3_PROMPT) — draft-aware
  // AUDIT: publish-only. lib/architect-mode2.js loadMode2Prompt() reads the PUBLISHED
  // file and is never handed a dev draft, so "Save dev draft" on this key stores text
  // that no run will ever use. Wire it through getDraftPromptForAgent if Scott needs to
  // test Mode 2 before publishing.
  'agent_master_architect_mode2', // Curriculum Designer — Architect Mode 2 (episode authoring)
  // Added 2026-09-01 (#344) — the PRE-PROBE DESIGN SESSION. Scott's three prompts give
  // a professor publishing a probe the same experience a learner gets before a project:
  // a silent carve, a short design conversation, a compiled plan he confirms.
  // Registering the keys FIRST is item 1 of his ten, and it is the item that has bitten
  // twice already (agent_leaf_triage, agent3_project): without it the prompt cannot be
  // published or edited from the admin panel at all, so Scott authors a file the system
  // has no way to reach.
  'agent_probe_decomposer', // Probe carve on the decompose_source contract (+ per-node seed, depth_target)
  'agent_probe_intake',     // Professor-facing: the door (mode) and the budget
  'agent_probe_architect',  // Compiles propose_scan; display → confirm → publish
]);

// CONTRACT livePromptPath(agent: string) -> string   /   devPromptPath(agent: string) -> string
//   Absolute path of prompts/<agent>.md (published) or prompts/<agent>.dev.md (local draft).
//   PRECONDITIONS: agent is a known key — no validation here; a slash key ('demo/x')
//     resolves into a subfolder by design.
//   DON'T: read a learner-facing prompt through these directly; use loadActivePromptFor.
function livePromptPath(agent) { return path.join(PROMPTS_DIR, `${agent}.md`); }
function devPromptPath(agent) { return path.join(PROMPTS_DIR, `${agent}.dev.md`); }

// In-memory mirror of the prompt_drafts table (migration 035). Rehydrated from
// the DB at boot (rehydrateDraftCache) and updated on every save/delete, so the
// read path below stays SYNCHRONOUS — the hot chat path and probe pipeline never
// await a DB round-trip. The DB is the durable source of truth; this is the fast
// read. AUDIT: single-instance assumption — if Render ever scales to >1 web
// instance, a save on instance A won't appear in B's cache until B restarts.
// Same assumption the file-based SESSIONS_DIR path already makes; fine at current
// scale. To make multi-instance-safe, switch readDevDraft to an awaited DB read.
const _draftCache = new Map();

// CONTRACT rehydrateDraftCache() -> Promise<number | undefined>
//   Resolves the number of drafts loaded, or undefined when the DB is off.
//   SIDE EFFECTS: fills _draftCache (adds/overwrites; never clears entries).
//   ERRORS: a Supabase error degrades to [] inside db.getAllDrafts (cache stays empty,
//     every browser gets the published prompt); a thrown network error would reject.
//   ORDERING: call once at boot, before learner traffic, or saved drafts read as absent.
// Load all saved drafts into _draftCache. Called once at boot. Fail-safe: if the
// DB read errors (db.getAllDrafts catches → []), the cache stays empty and every
// browser falls back to the live prompt — a safe degrade, never a crash.
async function rehydrateDraftCache() {
  if (!db.isEnabled()) return;
  const drafts = await db.getAllDrafts();
  for (const d of drafts) _draftCache.set(d.agent, d.content);
  return drafts.length;
}

// internal — not part of the interface (test seam)
// Test-only: seed (or clear, with content === null) one agent's entry in the draft
// cache, so the draft-gating contract test can prove a saved draft does NOT reach a
// non-opted-in browser WITHOUT touching the real prompt_drafts table or writing a
// prompts/<agent>.dev.md file. Requires db.isEnabled() — pair with db.__setMockClient.
// Production code never calls this.
function __seedDraftForTest(agent, content) {
  if (content === null) _draftCache.delete(agent);
  else _draftCache.set(agent, content);
}

// CONTRACT readDevDraft(agent: string) -> string | null      (synchronous)
//   The saved draft text, or null. With the DB on: the in-memory cache only. With the
//   DB off: prompts/<agent>.dev.md from disk (read error -> null).
//   DON'T: call from any learner-facing path — it ignores who is viewing (see the AUDIT
//     in the block below the header). Pinned to its allowed callers by
//     tests/contracts/read-dev-draft-callers.test.js.
// The dev draft for an agent, or null if none. DB-backed via the in-memory cache
// when Supabase is configured; falls back to the local prompts/<agent>.dev.md
// file for local dev with no DB (where the filesystem is durable anyway).
function readDevDraft(agent) {
  if (db.isEnabled()) return _draftCache.has(agent) ? _draftCache.get(agent) : null;
  try { return fs.readFileSync(devPromptPath(agent), 'utf8'); }
  catch (e) { return null; }
}

// NOTE: there used to be a loadActivePrompt(agent) here — draft-if-present, else
// live, with NO notion of who is asking. It was DELETED 2026-08-05, not just
// unused: every prompt that reaches a learner must be resolved against a specific
// browser's opt-in, and an un-gated loader sitting in scope is exactly how the
// probe pipeline ended up serving unpublished drafts to real learners. Use
// loadActivePromptFor(optedIn, agent) below, or getDraftPromptForAgent(req, agent).

// CONTRACT browserOptedIntoDrafts(req: { headers: { cookie?: string } }) -> boolean
//   TRUE only when the cookie header carries exactly summit_draft_optin=1.
//   PRECONDITIONS: req.headers must exist (a sweep passes { headers: {} }).
//   PROMISES: never throws on a missing cookie header; false is the safe default.
// Per-browser draft opt-in. A saved dev draft lives in ONE global file
// (prompts/<agent>.dev.md), but only a browser that has explicitly opted in by
// saving a draft (the summit_draft_optin cookie) gets it served as its system
// prompt. Every other browser — testers, Scott, anyone — keeps getting the
// published prompts/<agent>.md. The cookie is intentionally non-sensitive: it
// only toggles draft-vs-live for THIS browser and never exposes draft text
// (draft content stays behind the admin password at GET /api/prompt/draft), so
// a forged cookie buys an attacker nothing but the draft's runtime behavior.
function browserOptedIntoDrafts(req) {
  const raw = req.headers.cookie || '';
  // AUDIT: Minimal cookie parse — no cookie-parser dependency. The token match
  // is anchored on `;`/start/end so summit_draft_optin_x=1 can't false-match.
  return /(?:^|;\s*)summit_draft_optin=1(?:\s*;|\s*$)/.test(raw);
}

// CONTRACT getDraftPromptForAgent(req, agent: string) -> string | null
//   The draft to swap in, or null meaning "caller reads the published file itself".
//   PROMISES: null for an agent outside VALID_AGENTS and for any browser not opted in.
//   DON'T: treat null as an error — it is the normal learner answer.
// Used by /api/chat (A1/A3) + synthesis (A2): returns the dev draft to swap in, or
// null → caller falls back to the live file. The draft is served ONLY to a browser
// that opted in (see browserOptedIntoDrafts); all other requests get live.
function getDraftPromptForAgent(req, agent) {
  if (!VALID_AGENTS.has(agent)) return null;
  if (!browserOptedIntoDrafts(req)) return null;
  return readDevDraft(agent);
}

// CONTRACT loadActivePromptFor(optedIn: boolean, agent: string) -> string   (synchronous)
//   The draft when optedIn AND agent is in VALID_AGENTS AND a draft exists; otherwise
//   the published prompts/<agent>.md.
//   ERRORS: THROWS (fs ENOENT) when the published file is missing — callers decide
//     whether that is fatal (resolveProberPrompt catches it for variants).
//   DON'T: pass true unless the request's browser actually opted in (see AUDIT below).
// Resolve a whole prompt STRING for a caller that has already decided whether the
// requesting browser is opted into drafts: draft if opted in and one exists, else
// the published file. The sibling of getDraftPromptForAgent (which returns
// draft-or-null and reads the cookie itself).
//
// Takes the opt-in as a BOOLEAN, not a req, so a background job (runDecomposeJob)
// can capture the flag at fire time and still resolve correctly after its request
// object is gone.
//
// AUDIT: `optedIn` false is the safe direction — the learner sees published
// pedagogy. Never default it to true, and never resolve a learner-facing prompt
// without an opt-in in hand: that was the 2026-08-03 probe-pipeline bug, where
// agent_prober, agent_gapfinder, agent_pretest, agent_scorer and agent_decomposer
// all ran unpublished drafts for real learners, with no publish step and no signal.
function loadActivePromptFor(optedIn, agent) {
  const draft = optedIn && VALID_AGENTS.has(agent) ? readDevDraft(agent) : null;
  return draft ?? fs.readFileSync(livePromptPath(agent), 'utf8');
}

// CONTRACT setCachedDraft(agent: string, content: string | null) -> void
//   SIDE EFFECTS: sets (string) or deletes (null) this process's cache entry only.
//   ORDERING: write the durable copy (db.upsertDraft / db.deleteDraft) FIRST, then call
//     this — the cache must never hold a draft the DB does not.
// Keep the in-memory draft cache in step with an admin save (content) or delete
// (null). Production sibling of __seedDraftForTest: the admin routes write the
// durable copy (db.upsertDraft / db.deleteDraft) first, then call this so THIS
// instance serves the change immediately.
// AUDIT: same single-instance assumption as the cache itself (see _draftCache).
function setCachedDraft(agent, content) {
  if (content === null) _draftCache.delete(agent);
  else _draftCache.set(agent, content);
}

module.exports = {
  loadActivePromptFor,
  getDraftPromptForAgent,
  browserOptedIntoDrafts,
  VALID_AGENTS,
  livePromptPath,
  devPromptPath,
  readDevDraft,
  setCachedDraft,
  rehydrateDraftCache,
  __seedDraftForTest,
};
