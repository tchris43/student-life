// neutral-opener.js — deterministic enforcement of the Gap-Finder / Prober
// never-evaluate rule.
//
// WHY THIS IS CODE AND NOT A PROMPT RULE (Origin: Taylor 2026-08-07)
// agent_gapfinder.md banned "good / right / exactly / close / not quite" BY NAME
// and the model opened with them anyway — 4 literal violations in one real
// session (msgs 13896/13898/13900/13908, feedback id 48). Replay at n=25 showed
// prose could not fix it: rewriting the ban as a closed allow-list scored no
// better than baseline.
//
// The rule is trivial to CHECK and hard to REMEMBER mid-sentence, which is the
// signature of something that belongs in code. Judging whether an answer is
// hollow is judgment and stays in the prompt; "does this turn open with a
// verdict word" is a string match and belongs here. Enforcement is 100% instead
// of ~60%, it costs no tokens and no latency, and it lets the whole
// NEVER-EVALUATE section leave the prompt — which matters on its own, because
// prompt LENGTH was the largest measured driver of the teaching defect.
//
// AUDIT: only the OPENING of a turn is policed. These words are innocuous
// mid-sentence ("the right metric", "close the gap"), and stripping them there
// would mangle legitimate prose. A verdict leaks when it leads.

// The prompt's own ban list (agent_gapfinder.md:57). Keep in sync — a word
// added there and not here is silently unenforced.
const BANNED_OPENERS = [
  'good', 'right', 'exactly', 'correct', 'close', 'nice', 'perfect',
  "that's it", 'thats it', 'not quite', 'almost', 'great', 'nope',
  'yes', 'no', 'yep', 'bingo', 'spot on', 'well done',
];

// Openers the prompt permits. Used only to describe the contract in errors and
// tests — the filter does not rewrite a turn into one of these, because
// inventing a connective would put words in the agent's mouth.
const ALLOWED_OPENERS = ['Okay —', 'Got it —', 'Alright —', 'Noted —', 'Moving on —'];

// Leading punctuation/quotes an opener might hide behind, plus optional markdown.
const LEAD = String.raw`^[\s>*_"'\`\-—–]*`;

function escapeRegex(w) {
  return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Does this turn OPEN with an evaluative word? Returns the matched word or null.
function detect(text) {
  if (!text) return null;
  const head = String(text).slice(0, 60);
  for (const w of BANNED_OPENERS) {
    const re = new RegExp(`${LEAD}${escapeRegex(w)}\\b`, 'i');
    if (re.test(head)) return w;
  }
  return null;
}

// Remove the offending opener and any trailing connective punctuation, then
// re-capitalize. Deliberately conservative: it DELETES the verdict rather than
// substituting a neutral one. If stripping would leave nothing meaningful, the
// caller is told to regenerate instead — an empty turn is worse than a leaked
// "Good".
//
// Returns { text, stripped, action }:
//   action 'none'       — clean, unchanged
//   action 'stripped'   — verdict removed, rest of the turn preserved
//   action 'regenerate' — nothing usable left; caller should re-ask the model
function enforce(text) {
  const hit = detect(text);
  if (!hit) return { text, stripped: null, action: 'none' };

  const re = new RegExp(`${LEAD}${escapeRegex(hit)}\\b[\\s,.!—–\\-:;]*`, 'i');
  let out = String(text).replace(re, '');
  // A turn like "Exactly." leaves nothing behind.
  if (out.trim().length < 15) return { text, stripped: hit, action: 'regenerate' };
  out = out.trimStart();
  // Re-capitalize the new first letter unless it starts a code block or list.
  if (/^[a-z]/.test(out)) out = out[0].toUpperCase() + out.slice(1);
  return { text: out, stripped: hit, action: 'stripped' };
}

module.exports = { BANNED_OPENERS, ALLOWED_OPENERS, detect, enforce };
