'use strict';

// =====================================================================
// architect-mode2.js — the Architect's post-session episode authoring (#305)
// =====================================================================
// Scott's project-mode cut moves per-session episode authoring off Agent 2 and
// onto the Master-Architect, in a NEW second mode:
//
//   Mode 1 (existing, unchanged) — the design-time curriculum compiler, run with
//     a human watching, which now ALSO authors session 1's episode.
//   Mode 2 (this file) — a post-session, server-side pass with NO learner
//     display, authoring the NEXT session's episode against the world's real end
//     state rather than a forecast.
//
// THE CHAIN it closes: A3 close → A4 (score) → A5 (writes world_state) → HERE.
//
// WHY IT IS FIRE-AND-FORGET (Taylor ruled 2026-08-20): it reuses the pattern
// already working in encoding-record.js rather than introducing job-queue
// infrastructure mid-cutover. The retry-on-next-visit weakness does not bite,
// because the only consumer of the episode IS the learner returning — so the heal
// happens exactly when it is needed.
//
// WHAT THIS FILE DOES NOT DECIDE: what happens when the learner returns and the
// episode is still missing. Scott ruled (#308 q1, 2026-08-24): block the session
// and re-invoke Mode 2. That lives in lib/episode-gate.js, which calls
// runEpisodeAuthoring again at session open. This module's only responsibility is
// to author when it can and report honestly when it cannot.
//
// AUDIT: never throws. Its caller is a fire-and-forget chain at the end of a
// learner's close; an unhandled rejection there would surface as a crashed
// background job on a session the learner has already finished.

const fs = require('fs');
const path = require('path');

const episodeSchema = require('./episode-schema.js');

const MAX_RETRIES = 2;

// The structured-output contract Mode 2 must satisfy. Mirrors the episode shape
// in schemas/episode.json — that file is the validator's source of truth, this is
// what the model is asked for, and validateEpisode is what reconciles them.
//
// AUDIT: `authored_contents` and `world_episode` are intentionally loose here
// (an object / a string). Their INNER structure is per-archetype pedagogy that
// Scott owns; pinning it in a tool schema would reject a valid episode the first
// time he adds an archetype, and a forced tool call that fails validation writes
// NOTHING (the #290 failure mode).
const EPISODE_TOOL = {
  name: 'author_episode',
  description:
    "Author the world SCRIPT for the project's next session. Do NOT author "
    + 'positioning, calibration, or the opening — Agent 3 does those live against '
    + 'the learner in front of it.',
  input_schema: {
    type: 'object',
    additionalProperties: true,
    required: [
      'session_index', 'world_episode', 'authored_contents',
      'bet_settling_beat', 'close_spec',
    ],
    properties: {
      session_index: { type: 'integer', minimum: 1 },
      world_episode: { type: 'string' },
      authored_contents: { type: 'object' },
      bet_settling_beat: {
        type: 'string',
        description:
          'WHERE in the episode the learner\'s committed guess gets settled — a '
          + 'LOCATION, not a specific guess. The guess is the learner\'s and is '
          + 'collected live by Agent 3.',
      },
      close_spec: {
        type: 'object',
        additionalProperties: true,
        required: ['form', 'scope', 'rubric'],
        properties: {
          form: { type: 'string' },
          scope: { type: 'string' },
          rubric: { type: 'array', items: { type: 'string' } },
        },
      },
      // #332 — the session's tension, COPIED WHOLE off the decomposition unit, plus
      // the Architect's one authored addition: which instance to lead with.
      //
      // NAMED IN THE CONTRACT, not only in Scott's prompt prose — a field a model is
      // merely told about in prose is one it omits under load, and an omitted tension
      // is the condition that makes Agent 3 improvise (the #320 reasoning, verbatim).
      //
      // NOT REQUIRED, and not yet enforced. Requiring it would fail every episode
      // authored against a master carved before 2026-08-26, which is all of them.
      // Enforcing "lead_instance must be one of instances" and "the tension matches
      // the source unit's" is a SEPARATE step Taylor is holding until Scott answers
      // shared-todo #329 Q1 — it decides whether a mismatched episode is healed or
      // thrown away, and a thrown-away episode writes NOTHING (see runEpisodeAuthoring
      // below), so the learner returns days later to a session with no episode at all.
      //
      // The four inner fields ARE required and blanks ARE rejected — that is not
      // part of the deferral above, which covers only lead_instance membership and
      // the verbatim-copy check. Without these an Architect can emit `tension: {}`,
      // the episode validates, it persists, and Agent 3 opens on nothing.
      tension: {
        type: 'object',
        additionalProperties: true,
        required: ['payoff_withheld', 'instances', 'pointer', 'hypothesis_line'],
        properties: {
          payoff_withheld: { type: 'string', pattern: '\S' },
          instances: {
            type: 'array', minItems: 1, items: { type: 'string', pattern: '\S' },
          },
          pointer: { type: 'string', pattern: '\S' },
          hypothesis_line: { type: 'string', pattern: '\S' },
          lead_instance: {
            type: 'string',
            description:
              'One of `instances`, copied verbatim. SELECT it — do not reword it, and '
              + 'do not write a new one. This is the only field the Architect adds.',
          },
        },
      },
      analogical_map: { type: 'array', items: { type: 'object' } },
      moves: { type: 'array', items: { type: 'object' } },
    },
  },
};

// Scott's two-mode Architect prompt. Returns null when it has not been published.
// Same posture as the project Agent 3 prompt: NO silent fallback to the existing
// design-time Architect. That prompt has no Mode 2 and would author something
// shaped like a curriculum proposal, which would then fail validation on every
// attempt — burning three model calls per close to produce nothing.
function loadMode2Prompt() {
  try {
    return fs.readFileSync(
      path.join(__dirname, '..', 'prompts', 'agent_master_architect_mode2.md'), 'utf8',
    );
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------
// buildMode2Messages — PURE, so the payload is testable without a model.
// ---------------------------------------------------------------------
// Everything Scott named as Mode 2's input: the world's real end state, the gaps
// carried out of the session just closed, that session's score, and the curriculum
// entry for the session being authored.
function buildMode2Messages({ master, worldState, gaps, score, nextSessionIndex }) {
  const curriculum = Array.isArray(master && master.curriculum) ? master.curriculum : [];
  const entry = curriculum.find((c) => c && c.session_index === nextSessionIndex) || null;

  // #332 — the session's units, WITH their minted tensions.
  //
  // WHY THIS EXISTS AT ALL. `curriculum_next_session.units` is an array of unit_id
  // STRINGS. Asking the Architect to "copy the session's first principle's tension
  // onto the episode" while handing it no tension is not a prompt problem — it is
  // unsatisfiable, and a model asked for something unsatisfiable invents it. That
  // is precisely the seam Scott closed: "the Architect selects, never authors."
  //
  // THREE FIELDS, NOT THE WHOLE UNIT (Taylor ruled 2026-08-26). The Architect
  // selects an instance; it has no business holding canonical_branch or the
  // scoring_path answer key. Same reasoning as the #320 strip on Agent 2's tool —
  // a model that can see an answer key is a model that can author a competing one.
  //
  // ORDER IS THE CURRICULUM'S. The backend deliberately does NOT compute "the
  // first principle" — the ordering that exists is curriculum[].units[], and
  // picking the session's tension is a pedagogy call that lives in Scott's prompt,
  // not a topological sort in here.
  //
  // AUDIT: tension is normalized to null rather than left undefined, so a legacy
  // master (every project alive today) shows the Architect an explicit absence
  // instead of a missing key it has to reason about. An empty units_this_session
  // and a master that predates the field must not look the same.
  const byId = new Map(
    (Array.isArray(master && master.decomposition) ? master.decomposition : [])
      .filter((u) => u && u.unit_id)
      .map((u) => [u.unit_id, u]),
  );
  //
  // AUDIT: an id that resolves to NO node keeps its slot rather than being filtered
  // out. Dropping it would silently re-rank the list, so if the session's FIRST
  // principle is the unresolvable one (re-carved out, renamed, grafted with a
  // changed id) the Architect would select the SECOND unit's tension and the whole
  // session would open on the wrong bet with nothing logged.
  const unitsThisSession = (Array.isArray(entry && entry.units) ? entry.units : [])
    .map((id) => {
      const u = byId.get(id);
      return u
        ? { unit_id: u.unit_id, label: u.label, tension: u.tension ?? null }
        : { unit_id: id, label: null, tension: null };
    });

  const payload = {
    next_session_index: nextSessionIndex,
    mastery_archetype: master && master.mastery_archetype,
    spine: master && master.spine,
    curriculum_next_session: entry,
    units_this_session: unitsThisSession,
    world_state: worldState ?? null,
    carried_gaps: gaps || [],
    last_session_score: score ?? null,
  };

  return [{
    role: 'user',
    content:
      'Author the next session\'s episode from the following project state. '
      + 'Use the author_episode tool.\n\n--- PROJECT STATE ---\n'
      + `${JSON.stringify(payload, null, 2)}\n--- END OF PROJECT STATE ---`,
  }];
}

// ---------------------------------------------------------------------
// runEpisodeAuthoring(projectId, { db, callModelWithTool, sessionId, draftPrompt })
//   -> Promise<{ authored: boolean, reason?: string }>
// ---------------------------------------------------------------------
async function runEpisodeAuthoring(projectId, {
  db, callModelWithTool, sessionId, draftPrompt,
} = {}) {
  try {
    if (!projectId || !db || !callModelWithTool) {
      return { authored: false, reason: 'missing_dependencies' };
    }

    const prompt = draftPrompt || loadMode2Prompt();
    if (!prompt) {
      // Loud, because the consequence is delayed and invisible: no episode is
      // authored, and the learner meets that fact at the START of their next
      // session, potentially days from now.
      console.error(
        `[architect-mode2] SKIPPED project=${projectId}: `
        + 'prompts/agent_master_architect_mode2.md is not published',
      );
      return { authored: false, reason: 'prompt_not_published' };
    }

    const [master, worldState, gaps, closedCount, score] = await Promise.all([
      db.getProjectMasterGameplan(projectId),
      db.getProjectWorldState(projectId),
      db.getMostRecentScoreGaps(projectId),
      db.countClosedSessions({ projectId }),
      sessionId && db.getSessionScore ? db.getSessionScore(sessionId) : null,
    ]);

    if (!master) return { authored: false, reason: 'no_master_gameplan' };

    // The session that just closed is already counted, so the NEXT one is
    // closedCount + 1. AUDIT: this is the same derivation the session-open path
    // uses, and the two must agree — if they drift, the Architect authors an
    // episode for a session index Agent 3 never asks for, and every session opens
    // with "no episode authored" while episodes silently pile up unused.
    const nextSessionIndex = (closedCount || 0) + 1;

    const messages = buildMode2Messages({
      master, worldState, gaps, score, nextSessionIndex,
    });

    let episode = null;
    let lastErrors = null;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      let candidate;
      try {
        const resp = await callModelWithTool(prompt, messages, EPISODE_TOOL, {
          tool_choice: { type: 'tool', name: EPISODE_TOOL.name },
          model: process.env.ARCHITECT_MODE2_MODEL || 'claude-sonnet-4-6',
          endpoint: 'architect_mode2',
          sessionId,
        });
        const block = (resp.content || []).find((b) => b.type === 'tool_use');
        candidate = block && block.input;
      } catch (err) {
        console.error(`[architect-mode2] attempt ${attempt + 1} threw:`, err.message);
        continue;
      }
      if (!candidate) continue;

      // Validate BEFORE writing. An episode is read days later by an Agent 3 with
      // no other source for the authored world, and nothing downstream re-checks
      // it — a bad one produces a fluent session about the wrong material.
      const check = episodeSchema.validateEpisode(candidate, master);
      if (check.valid) { episode = candidate; break; }
      lastErrors = check.errors;
      console.warn(
        `[architect-mode2] attempt ${attempt + 1} rejected project=${projectId}: `
        + `${check.errors.join('; ')}`,
      );
    }

    if (!episode) {
      console.error(
        `[architect-mode2] FAILED project=${projectId} after ${MAX_RETRIES + 1} attempts`
        + `${lastErrors ? `: ${lastErrors.join('; ')}` : ''}`,
      );
      return { authored: false, reason: 'authoring_failed' };
    }

    const written = await db.setProjectNextEpisode(projectId, episode);
    if (!written.updated) {
      // The write reports failure rather than swallowing it precisely so this
      // line can exist: a lost episode is not a lost diagnostic, it is the next
      // session having no world.
      console.error(`[architect-mode2] episode did not persist project=${projectId}`);
      return { authored: false, reason: 'write_failed' };
    }

    console.log(
      `[architect-mode2] authored episode project=${projectId} session_index=${nextSessionIndex}`,
    );
    return { authored: true };
  } catch (err) {
    console.error(`[architect-mode2] crashed project=${projectId}:`, err && err.message);
    return { authored: false, reason: 'crashed' };
  }
}

module.exports = {
  runEpisodeAuthoring,
  buildMode2Messages,
  loadMode2Prompt,
  EPISODE_TOOL,
  MAX_RETRIES,
};
