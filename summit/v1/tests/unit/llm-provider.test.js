// Contract tests for the Ollama provider shim (lib/llm-provider.js).
//
// The load-bearing invariant is NOT "Ollama works" — it is "production is
// untouched unless LLM_PROVIDER=ollama is explicitly set." That guarantee is
// what makes the local free-tier path safe to have in the main repo at all, and
// a silent regression on it would route real learner traffic at a local model
// (or, worse, look fine locally and break on Render). Everything else here pins
// the request translation whose failures are silent 400s.

const { test } = require('node:test');
const assert = require('node:assert');

const provider = require('../../lib/llm-provider.js');

function withEnv(value, fn) {
  const prev = process.env.LLM_PROVIDER;
  if (value === undefined) delete process.env.LLM_PROVIDER;
  else process.env.LLM_PROVIDER = value;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.LLM_PROVIDER;
    else process.env.LLM_PROVIDER = prev;
  }
}

// ---- The isolation guarantee ----
// Counter-example: this fails if someone defaults LLM_PROVIDER to 'ollama', or
// flips the isOllama() check to a truthy-string test that treats any value
// (including 'anthropic') as local.
test('isOllama: false when the flag is unset — production default', () => {
  withEnv(undefined, () => assert.strictEqual(provider.isOllama(), false));
});

test('isOllama: false for any value other than exactly "ollama"', () => {
  withEnv('anthropic', () => assert.strictEqual(provider.isOllama(), false));
  withEnv('Ollama', () => assert.strictEqual(provider.isOllama(), false));
  withEnv('', () => assert.strictEqual(provider.isOllama(), false));
});

test('isOllama: true only on the exact opt-in', () => {
  withEnv('ollama', () => assert.strictEqual(provider.isOllama(), true));
});

// providerTag is what db.js writes into messages.provider. NULL must mean
// Anthropic so no backfill is needed for existing rows (migration 077).
// Counter-example: fails if someone "helpfully" returns 'anthropic' instead of
// null, which would make every pre-migration row read as untagged-unknown.
test('providerTag: null on Anthropic, "ollama" locally', () => {
  withEnv(undefined, () => assert.strictEqual(provider.providerTag(), null));
  withEnv('ollama', () => assert.strictEqual(provider.providerTag(), 'ollama'));
});

// ---- Request translation ----
const ANTHROPIC_BODY = {
  model: 'claude-opus-4-6',
  max_tokens: 1234,
  stream: true,
  cache_control: { type: 'ephemeral' },
  system: [{ type: 'text', text: 'SYS ONE', cache_control: { type: 'ephemeral' } }],
  messages: [{ role: 'user', content: 'hello' }],
  thinking: { type: 'adaptive' },
  output_config: { effort: 'low' },
  tools: [{ name: 'end_intake', description: 'd', input_schema: { type: 'object' } }],
  tool_choice: { type: 'any' },
};

// Counter-example: fails if a future edit forwards the request wholesale (e.g.
// `{...body, model}`) — Ollama rejects these Anthropic-only keys, and the error
// surfaces as an opaque 400 mid-session rather than at review time.
test('toOllamaRequest: drops Anthropic-only keys that would 400 Ollama', () => {
  const out = provider.toOllamaRequest(ANTHROPIC_BODY);
  for (const key of ['cache_control', 'thinking', 'output_config', 'tool_choice', 'system', 'max_tokens']) {
    assert.ok(!(key in out), `${key} must not be forwarded to Ollama`);
  }
});

// Counter-example: fails if the system blocks are dropped instead of folded in.
// Silent + expensive: Summit would run with NO system prompt and simply behave
// like a generic chatbot, which reads as "the local model is bad."
test('toOllamaRequest: system blocks become a leading system message', () => {
  const out = provider.toOllamaRequest({
    ...ANTHROPIC_BODY,
    system: [{ type: 'text', text: 'A' }, { type: 'text', text: 'B' }],
  });
  assert.strictEqual(out.messages[0].role, 'system');
  assert.strictEqual(out.messages[0].content, 'A\n\nB');
  assert.strictEqual(out.messages[1].role, 'user');
});

// Counter-example: fails if num_ctx stops being set explicitly. Ollama's default
// window silently truncates a long Summit transcript from the front — the model
// forgets the gameplan and there is no error anywhere to find.
test('toOllamaRequest: sets num_ctx explicitly and mirrors max_tokens', () => {
  const out = provider.toOllamaRequest(ANTHROPIC_BODY);
  assert.ok(out.options.num_ctx >= 32768, 'num_ctx must be set high, not defaulted');
  assert.strictEqual(out.options.num_predict, 1234);
});

// Counter-example: fails if tools are passed through in Anthropic shape —
// Ollama would see no tools at all, so end_intake never fires and the session
// hangs in intake forever with no error.
test('toOllamaRequest: tools are rewrapped into Ollama function shape', () => {
  const out = provider.toOllamaRequest(ANTHROPIC_BODY);
  assert.deepStrictEqual(out.tools, [{
    type: 'function',
    function: { name: 'end_intake', description: 'd', parameters: { type: 'object' } },
  }]);
});

// Anthropic message content may be an array of blocks; Ollama needs a string.
test('toOllamaRequest: array content is flattened to text', () => {
  const out = provider.toOllamaRequest({
    ...ANTHROPIC_BODY,
    messages: [{ role: 'assistant', content: [{ type: 'text', text: 'x' }, { type: 'text', text: 'y' }] }],
  });
  assert.strictEqual(out.messages[1].content, 'x\ny');
});
