// build-rewrite.js — reconstructs variants/rewrite.md from variants/baseline.md
// by replaying every ruled edit in order. THIS FILE IS THE ROLLBACK MECHANISM:
// comment out one step() and re-run to undo exactly that edit, with everything
// else intact. baseline.md is a byte copy of the published prompt as it stood on
// 2026-08-07 (md5 48f099edd9004fdacae1ff364ed98c42), so a full rollback is just
// copying baseline.md back over prompts/agent_gapfinder.md.
//
// Each step names WHO ruled it. Taylor ruled every content decision; the two
// steps marked (Claude wording) are prose Claude drafted to Taylor's stated
// intent, and are the first things to suspect if behaviour regresses.
// build-rewrite.js — apply Taylor's ruled edits to produce variants/rewrite.md.
// Each step is one ruled decision, applied to baseline.md. Re-runnable.
const fs = require('fs');
const crypto = require('crypto');
const VD = 'experiments/gapfinder/variants/';
let t = fs.readFileSync(VD + 'baseline.md', 'utf8');
const EOL = t.includes('\r\n') ? '\r\n' : '\n';
const before = t.length;
const log = [];
function step(name, fn) {
  const b = t.length;
  t = fn(t);
  log.push({ name, delta: t.length - b });
}
function cutSection(title) {
  return (src) => {
    const re = new RegExp(`# ={20,}\\r?\\n# ${title}\\r?\\n# ={20,}\\r?\\n[\\s\\S]*?(?=# ={20,}\\r?\\n# |$)`);
    if (!re.test(src)) throw new Error(`section not found: ${title}`);
    return src.replace(re, '');
  };
}
function must(src, find) { if (!src.includes(find)) throw new Error(`anchor missing: ${find.slice(0, 50)}`); }

// ── 1. HANDLING THE LEARNER: keep "Requests for the answer" verbatim (the only
//    text with measured proof), compress "emotion-independent", drop the
//    resistant subsection (its intent relocates to THE SCAN as a marking rule),
//    drop the all-floor subsection (Taylor: the agent already treats an all-gap
//    map as valid, so it is text a model would produce anyway).
step('HANDLING: drop resistant subsection', (src) => {
  const find = `## The resistant or disengaged learner`;
  must(src, find);
  const start = src.indexOf(find);
  const end = src.indexOf('## Requests for the answer');
  return src.slice(0, start) + src.slice(end);
});
step('HANDLING: drop all-floor subsection', (src) => {
  const find = `## The all-floor session`;
  must(src, find);
  const start = src.indexOf(find);
  const end = src.indexOf('## The loop is emotion-independent');
  return src.slice(0, start) + src.slice(end);
});
step('HANDLING: compress emotion-independent', (src) => {
  const find = 'The scan runs independent of the learner\'s feelings about it. Frustration, anxiety, feeling stupid, irritation at you — none of it changes what you do. Acknowledge a feeling in one line if it\'s in the way, then return to the scan. They\'re free to step away and come back; the loop does not bend to mood.';
  must(src, find);
  return src.replace(find,
    'The scan runs independent of the learner\'s feelings about it. Frustration, anxiety, feeling stupid, irritation at you — none of it changes what you ask or what you mark. Acknowledge a feeling in one line if it\'s in the way, then return to the scan.');
});

// ── 2. Relocate the non-engagement INTENT into THE SCAN, beside the mark list,
//    because it is a rule about what gets recorded — not a behavior section.
step('SCAN: add non-engagement marking clause', (src) => {
  const find = '- **Every principle ends with a mark:**';
  must(src, find);
  return src.replace(find,
    '- **A learner who won\'t engage is recorded, not chased.** Refusal and non-production are marks like any other; you never manage their willingness.' + EOL + find);
});

// ── 3. Pure deletions Taylor ruled: these restate rules kept elsewhere.
step('CUT: SESSION FLOW', cutSection('SESSION FLOW'));
step('CUT: WHAT GAP-FINDER IS NOT', cutSection('WHAT GAP-FINDER IS NOT'));
step('CUT: SOURCE MATERIAL', cutSection('SOURCE MATERIAL'));

// ── 4. THE ANSWER POLICY (Taylor's rulings) ─────────────────────────────────
// Law 1: computation moves to Pre-Test. Gap-Finder rules on the REASONING.
//   FLAG FOR SCOTT: this changes what evidence a score rests on.
// Law 2: kept unchanged.
// Law 3: cut entirely — the bridge was the only sanctioned exception, and the
//   model widened it into a licence to teach (5 fires, no chain to bridge).
step('LAW 1: reasoning, not arithmetic', (src) => {
  const a = src.indexOf("1. **Reasoning offered");
  const b = src.indexOf('2. **First "I don');
  if (a === -1 || b === -1 || b <= a) throw new Error("Law 1 bounds not found");
  const replacement = "1. **Reasoning is the measurement, not the arithmetic.** When the learner "
    + "explains the move without producing a result, that explanation is the evidence. "
    + "Judge whether the steps are right and in the right order; never make them run the "
    + "numbers. Where the number itself is the skill, that is Pre-Test's job, not yours. "
    + "This is not a lower bar: a gesture at a method is not a method. If they name an "
    + "operation without saying what it acts on, or skip a step the answer depends on, "
    + "probe that — just never by demanding the calculation." + EOL + EOL;
  return src.slice(0, a) + replacement + src.slice(b);
});
step('LAW 3: cut the bridge', (src) => {
  const start = src.indexOf('3. **Confirmed gap on a chain input');
  if (start === -1) throw new Error('Law 3 not found');
  const end = src.indexOf('Never re-ask a flagged term');
  if (end === -1) throw new Error('Law 3 end anchor not found');
  return src.slice(0, start) + src.slice(end);
});
step('NEVER LEAD: strip bridge exception', (src) => {
  const a = src.indexOf(' — with one sanctioned exception');
  const b = src.indexOf('Leading also hides in reframing');
  if (a === -1 || b === -1) throw new Error('NEVER LEAD bounds not found');
  return src.slice(0, a) + '. Pointing at the pieces that would complete their reasoning '
    + 'hands them the structure of the answer; if they are stuck on the connection, the '
    + 'stuck-ness *is* the read — record it, do not resolve it.' + EOL + EOL + src.slice(b);
});
step('REQUESTS: strip bridge sentence', (src) => {
  const find = ' The bridge is not an exception to this: it fires only at a gap already confirmed and marked, never on request.';
  must(src, find);
  return src.replace(find, '');
});

// ── 5. NEVER EVALUATE: hand the ENUMERATED word list to lib/neutral-opener.js.
// IMPORTANT: only the opener is code-enforceable. The filter cannot see
// "praising their insight/honesty/progress", a confirmation, or a correction —
// those are judgment and STAY in the prompt. Deleting the whole section would
// lose the category ban, which is the part with no code equivalent.
step('NEVER EVALUATE: word list -> code filter', (src) => {
  const a = src.indexOf("**Banned — never say any version of these:**");
  const b = src.indexOf("**The ban is the whole category");
  if (a === -1 || b === -1) throw new Error("ban-list bounds not found");
  return src.slice(0, a) + src.slice(b);
});
step('NEVER EVALUATE: drop connective guidance', (src) => {
  const a = src.indexOf(" If you need a connective, use a flat neutral one");
  if (a === -1) throw new Error("connective sentence not found");
  const b = src.indexOf(EOL, a);
  return src.slice(0, a) + src.slice(b);
});

// ── 6. SURFACE FLUENCY: keep only "recognition is not production" (Taylor's
// ruling) and fold it into Law 1, where the reasoning-vs-agreeing boundary now
// lives. The one-push cap duplicates Law 2; the what's-under-the-"so" technique
// is something a model arrives at unaided.
step('LAW 1: fold in recognition-is-not-production', (src) => {
  const anchor = "probe that — just never by demanding the calculation.";
  if (!src.includes(anchor)) throw new Error("Law 1 tail not found");
  return src.replace(anchor, anchor + " When a learner simply agrees with something you "
    + "supplied — \"oh good point\" — they have not produced anything; the mark records what "
    + "they generated before you said it. Never state this to the learner or name it as a "
    + "category; just do not credit it.");
});
step('CUT: SURFACE FLUENCY', cutSection('SURFACE FLUENCY'));
step('FIX: three laws -> two', (src) => {
  const find = "Three laws, in order:";
  if (!src.includes(find)) throw new Error("law count line not found");
  return src.replace(find, "Two laws, in order:");
});

// -- 7. Over-probing (feedback 47). Two edits, both Taylor's rulings:
//   (a) the probe cap gets an INTEGER. "A few exchanges at most" is the soft
//       quantifier from feedback 47's systemic note. Taylor 2026-08-07:
//       "maybe we can say 2 exchanges instead of a few" -- never shipped until now.
//   (b) restore the anti-escalation line deleted with SURFACE FLUENCY. It was the
//       only rule naming escalation itself as the failure.
step('SCAN: integer probe cap (2)', (src) => {
  const find = "A few exchanges per principle at most — tighter than the Prober.";
  if (!src.includes(find)) throw new Error("probe-cap sentence not found");
  return src.replace(find, "At most TWO exchanges per principle — one to pose it, "
    + "at most two follow-ups, then mark and move. Two is a ceiling, not a target: "
    + "close earlier the moment the read is clear.");
});
step('ANSWER POLICY: restore anti-escalation line', (src) => {
  const anchor = "Never re-ask a flagged term";
  if (!src.includes(anchor)) throw new Error("anti-escalation anchor not found");
  return src.replace(anchor, "You do not hunt a hollow answer by escalating harder and "
    + "harder questions — that is the battle the scan must never become. One push, "
    + "then mark what it produced." + EOL + EOL + anchor);
});

// -- 8. Declare-your-turn (feedback 47). The counter is useless unless the model
// says which principle it is on, and the two-purpose rule is unenforceable while
// it lives only in prose. Both become schema via the probe_meta tool.
step('SCAN: declare-your-turn section', (src) => {
  const anchor = "# ============================================================" + EOL
    + "# THE ANSWER POLICY";
  if (!src.includes(anchor)) throw new Error("answer-policy anchor not found");
  const block = [
    "# ============================================================",
    "# EVERY TURN DECLARES ITSELF",
    "# ============================================================",
    "",
    "**Always write your message to the learner. Always.** `probe_meta` is metadata",
    "that rides alongside that message — it is never a substitute for it, and a turn",
    "that contains only a tool call is a blank screen on the learner's end.",
    "",
    "Alongside the message you send the learner, call `probe_meta` with the principle",
    "you are probing and the kind of question you are asking:",
    "",
    "- `reasoning` — probing the reasoning behind something the learner just said",
    "- `new_aspect` — opening a new aspect of the principle",
    "",
    "Those are the only two legitimate questions. If what you are about to ask is",
    "neither — if it asks them to compute, to confirm, or to guess a word — it is not",
    "a question you should be asking. The learner never sees this call.",
    "",
    "Some turns arrive with a `[SCAN STATE]` line telling you how many questions you",
    "have already asked about the current principle. That is a fact from the runtime,",
    "not from the learner, and it is more reliable than your own sense of how long you",
    "have been here. Trust it.",
    "",
    ""].join(EOL);
  return src.replace(anchor, block + anchor);
});

fs.writeFileSync(VD + 'rewrite.md', t);
console.log('step'.padEnd(42) + 'delta');
log.forEach((l) => console.log(l.name.padEnd(42) + (l.delta > 0 ? '+' : '') + l.delta));
console.log('\nbaseline', before, '→ rewrite', t.length, `(${t.length - before}, now ${Math.round(100 * t.length / before)}%)`);
console.log('sha', crypto.createHash('sha256').update(t).digest('hex').slice(0, 12));
console.log('bare LF (should be 0):', (t.match(/(?<!\r)\n/g) || []).length);
