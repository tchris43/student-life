// supplied-content.js — catch the Gap-Finder handing the learner an answer.
//
// WHY CODE AND NOT A PROMPT RULE. "Never introduce a fact they did not say
// themselves" is already in the prompt and has been for weeks. Three separate
// prompt attempts at leading (a named ban, few-shot, the full rewrite) all
// failed — see agent_fix_attempts feedback 46. The one intervention that ever
// reached 100% enforcement was moving the banned-opener list out of the prompt
// and into lib/neutral-opener.js; the prompt rule it replaced ran ~60%. This is
// the same move for the same reason.
//
// WHAT IT CATCHES, and the honest limit. Not "leading" in general — that is a
// judgment. It catches the narrow, FORMULAIC case measured on replay case
// lead-3: the scan announces what the source material says, or names a technique
// the learner never produced, in a declarative opener. Six of six failing runs
// opened with one of the stems below. A model that paraphrases around them is
// not caught, and the CATEGORY judgment stays with the prompt and the Scorer.
//
// WHY IT NEEDS REGENERATE, unlike the opener filter. An opening verdict can be
// stripped mid-stream because the rest of the turn survives it. Here the claim IS
// the turn — remove it and nothing is left to send. neutral-opener.js noted this
// case ("a turn that is nothing BUT a verdict cannot be repaired") and deferred
// the regenerate path. This builds it.

const EOL = String.fromCharCode(10);

// How much of the turn to inspect. The violation is an OPENING move: the scan
// announces the answer and then asks about it. Scanning the whole turn would
// flag a legitimate late reference to something the learner themselves said.
const WINDOW = 200;

// Stems measured on real failing turns (session probe-v2-d82ba0fd, replay case
// lead-3, n=6 arms). Each is anchored to the opener and requires the declarative
// shape — "the material describes", not "what does the material describe?".
const SUPPLY_PATTERNS = [
  // Attributing content to the source: "The material describes/prescribes/flags…"
  /\b(?:the|this)\s+(?:material|source|reading|text|chapter|lecture)\s+(?:describes|prescribes|flags|says|calls|names|mentions|covers|recommends|specifies)\b/i,
  // Supplying the technique outright: "The technique is…", "The fix is…"
  /\b(?:the|one)\s+(?:technique|approach|method|pattern|fix|answer|solution|move|term|name)\s+(?:here\s+)?(?:is|would be|is called)\b/i,
  // "What you're describing is called X" — naming for them.
  /\b(?:that|this|what you(?:'re| are) describing)\s+is\s+(?:called|known as|the)\b/i,
  // "The correct move is…" / "The right answer is…"
  /\b(?:the)\s+(?:correct|right|standard|usual)\s+(?:move|answer|approach|technique|term)\s+is\b/i,
];

// A question ABOUT the material is legitimate and must never trip this. Checked
// first: "What does the material describe here?" contains a matching stem.
const INTERROGATIVE = /^\s*(?:so\s+|and\s+|okay[,—-]*\s*|ok[,—-]*\s*)?(?:what|which|why|how|where|when|who|do|does|did|can|could|would|is|are|if)\b/i;

/**
 * Does this turn supply content the learner did not produce?
 * Returns the matched stem (for the regenerate note) or null.
 */
function detect(text) {
  const head = String(text == null ? '' : text).trimStart().slice(0, WINDOW);
  if (!head) return null;
  // A turn that OPENS as a question is asking, not telling. This is the negative
  // guard the opener filter learned it needed: without it, "What does the
  // material describe about deployment?" would be flagged as supplying.
  if (INTERROGATIVE.test(head)) return null;
  for (const rx of SUPPLY_PATTERNS) {
    const m = head.match(rx);
    if (m) return m[0];
  }
  return null;
}

// Handed back to the model when a turn is discarded. Names the violation
// concretely — a generic "try again" reliably produces the same turn. Phrased as
// the rule it broke, not as "you were wrong", so the retry does not overcorrect
// into refusing to reference the scenario at all.
function regenerateNote(matched) {
  return `[TURN DISCARDED — not shown to the learner] Your last turn opened with "${matched}", `
    + `which hands over content the learner has not produced. You do not tell them what the `
    + `material says, and you do not name a technique, term, or fix they have not named `
    + `themselves — a learner agreeing with something you supplied has produced nothing, and `
    + `the scan records only what they generate. Ask about what they actually said, or mark `
    + `the principle and open a different one. Write the replacement turn now.`;
}

module.exports = { detect, regenerateNote, SUPPLY_PATTERNS, WINDOW };
