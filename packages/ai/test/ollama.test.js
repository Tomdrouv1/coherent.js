import { describe, it, expect } from 'vitest';
import { ollama } from '../src/ollama.js';

function ndjsonResponse(events, split = 5) {
  const text = `${events.map((event) => JSON.stringify(event)).join('\n')}\n`;
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let index = 0; index < bytes.length; index += split)
          controller.enqueue(bytes.slice(index, index + split));
        controller.close();
      },
    }),
    { headers: { 'content-type': 'application/x-ndjson' } }
  );
}

describe('ollama', () => {
  it('posts a streaming chat with the schema as format and yields the content', async () => {
    const requests = [];
    const model = ollama({
      url: 'http://ollama.test:11434',
      model: 'qwen3:8b',
      options: { temperature: 0 },
      think: false,
      fetch: async (url, init) => {
        requests.push({ url: String(url), body: JSON.parse(init.body) });
        return ndjsonResponse([
          { message: { role: 'assistant', content: '{"blocks"' }, done: false },
          { message: { role: 'assistant', content: ':[]}' }, done: false },
          {
            message: { role: 'assistant', content: '' },
            done: true,
            done_reason: 'stop',
            eval_count: 9,
            prompt_eval_count: 40,
            total_duration: 2_500_000_000,
          },
        ]);
      },
    });
    const chunks = [];
    for await (const chunk of model.stream({
      messages: [{ role: 'user', content: 'hi' }],
      schema: { type: 'object' },
    }))
      chunks.push(chunk);
    expect(chunks.join('')).toBe('{"blocks":[]}');
    expect(requests[0]).toEqual({
      url: 'http://ollama.test:11434/api/chat',
      body: {
        model: 'qwen3:8b',
        messages: [{ role: 'user', content: 'hi' }],
        stream: true,
        format: { type: 'object' },
        options: { temperature: 0 },
        think: false,
      },
    });
    expect(model.lastStats).toEqual({
      doneReason: 'stop',
      promptTokens: 40,
      outputTokens: 9,
      totalMs: 2500,
    });
  });

  it('turns an HTTP error or an error event into an exception', async () => {
    const failing = ollama({
      model: 'missing',
      fetch: async () =>
        new Response('model "missing" not found', { status: 404 }),
    });
    await expect(failing.stream({ messages: [] }).next()).rejects.toThrow(
      /404: model "missing" not found/
    );
    const broken = ollama({
      model: 'm',
      fetch: async () => ndjsonResponse([{ error: 'out of memory' }]),
    });
    await expect(broken.stream({ messages: [] }).next()).rejects.toThrow(
      /out of memory/
    );
  });
});

describe('listOllamaModels', () => {
  it('returns the installed model names', async () => {
    const { listOllamaModels } = await import('../src/ollama.js');
    const names = await listOllamaModels({
      url: 'http://ollama.test',
      fetch: async (url) => {
        expect(String(url)).toBe('http://ollama.test/api/tags');
        return Response.json({
          models: [
            { name: 'qwen3:8b', model: 'qwen3:8b' },
            { name: 'gemma3:4b' },
          ],
        });
      },
    });
    expect(names).toEqual(['qwen3:8b', 'gemma3:4b']);
  });
});
