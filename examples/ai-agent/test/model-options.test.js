import { afterEach, describe, it, expect, vi } from 'vitest';
import { ollama } from '@coherent.js/ai';
import { modelOptions, thinkOption } from '../model-options.js';

/** The JSON body the agent's Ollama model posts for one answer. */
async function postedBody() {
  let body;
  const model = ollama({
    model: 'gemma4:26b',
    options: modelOptions(),
    ...thinkOption(),
    fetch: async (url, init) => {
      body = JSON.parse(init.body);
      return new Response(
        `${JSON.stringify({ message: { content: '{"blocks":[]}' }, done: true })}\n`
      );
    },
  });
  for await (const chunk of model.stream({ messages: [], schema: {} }))
    void chunk;
  return body;
}

describe('model options', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('sends think: false when OLLAMA_THINK=0, so a model that thinks by default answers at once', async () => {
    vi.stubEnv('OLLAMA_THINK', '0');
    expect((await postedBody()).think).toBe(false);
  });

  it('sends think: true when OLLAMA_THINK=1', async () => {
    vi.stubEnv('OLLAMA_THINK', '1');
    expect((await postedBody()).think).toBe(true);
  });

  it('leaves think out when OLLAMA_THINK is unset, for models without thinking', async () => {
    vi.stubEnv('OLLAMA_THINK', undefined);
    expect(await postedBody()).not.toHaveProperty('think');
  });

  it('refuses any other OLLAMA_THINK value instead of ignoring it', () => {
    vi.stubEnv('OLLAMA_THINK', 'false');
    expect(() => thinkOption()).toThrow(
      'OLLAMA_THINK must be 0 or 1, got "false"'
    );
  });

  it('caps the context and the output unless the environment overrides them', () => {
    vi.stubEnv('OLLAMA_NUM_CTX', undefined);
    vi.stubEnv('OLLAMA_NUM_PREDICT', '2048');
    expect(modelOptions({ temperature: 0.2 })).toEqual({
      num_ctx: 16384,
      num_predict: 2048,
      temperature: 0.2,
    });
  });
});
