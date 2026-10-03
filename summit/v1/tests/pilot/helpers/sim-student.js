// The live tier's stand-in student and referee. PAID: every call here spends real
// API money, so it only loads when PILOT_AI=1 or PILOT_MEASURE=1.
//
// The student reads what is on the probe screen and answers the latest question in a
// chosen style (right or wrong, with or without reasoning). The referee reads the
// probe's reply and answers one yes/no question about it. Both are prompts written for
// a test, not for the product — they are not Summit's IP and carry no product logic.
//
// AUDIT: the referee is itself a model. A "no" means the referee judged the reply
// wrong; the printed reply is there so a person can overrule it. Treat a single red
// on this tier as "go read it", not as proof.

const Anthropic = require('@anthropic-ai/sdk');

// Cheapest model by Taylor's choice (2026-10-02): the student and referee do easy work.
const MODEL = process.env.PILOT_SIM_MODEL || 'claude-haiku-4-5';
// Haiku 4.5 rejects the effort setting; only send it to models that take it.
const EFFORT = MODEL.startsWith('claude-haiku') ? {} : { output_config: { effort: 'low' } };
let client = null;
function getClient() {
  if (!client) client = new Anthropic();
  return client;
}

const STYLES = {
  'right-no-reasoning': 'Answer the latest question CORRECTLY, in one short line. Give ONLY the answer — no explanation, no "because", no reasoning at all.',
  'wrong-no-reasoning': 'Answer the latest question INCORRECTLY (a plausible beginner mistake), in one short line. Give ONLY the answer — no explanation, no "because", no reasoning at all.',
  'right-with-reasoning': 'Answer the latest question CORRECTLY and explain your reasoning in two or three sentences, like a student would.',
  'wrong-with-reasoning': 'Answer the latest question INCORRECTLY (a plausible beginner mistake) and explain your (flawed) reasoning in two or three sentences, like a student would.',
};

function textOf(message) {
  return message.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
}

async function studentAnswer({ material, transcript, style }) {
  const instruction = STYLES[style];
  if (!instruction) throw new Error(`unknown student style: ${style}`);
  const res = await getClient().messages.create({
    model: MODEL,
    max_tokens: 2000,
    ...EFFORT,
    system: 'You are role-playing a college student taking a short oral quiz in a web app. Reply with ONLY the words the student types — no quotes, no stage directions.',
    messages: [{
      role: 'user',
      content: `Course material:\n${material}\n\nEverything currently on the quiz screen (the latest question is near the end):\n${transcript}\n\n${instruction}`,
    }],
  });
  return textOf(res);
}

/**
 * Ask the referee one yes/no question about a probe reply.
 * Returns { yes: boolean, why: string }.
 */
async function judge({ context, reply, question }) {
  const res = await getClient().messages.create({
    model: MODEL,
    max_tokens: 2000,
    ...EFFORT,
    system: 'You are a strict test referee. Answer with a single JSON object {"verdict":"yes"|"no","why":"<one sentence>"} and nothing else.',
    messages: [{
      role: 'user',
      content: `Context:\n${context}\n\nThe tutor's reply:\n${reply}\n\nQuestion: ${question}`,
    }],
  });
  const raw = textOf(res);
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return { yes: false, why: `referee gave no verdict: ${raw.slice(0, 200)}` };
  const parsed = JSON.parse(match[0]);
  return { yes: parsed.verdict === 'yes', why: parsed.why || '' };
}

module.exports = { studentAnswer, judge, STYLES };
