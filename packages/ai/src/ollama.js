/**
 * A model adapter for a local Ollama server: `stream()` posts to
 * `/api/chat` with `stream: true` and the answer's JSON Schema as `format`,
 * and yields the text of each chunk. The last chunk's counters (tokens,
 * durations in nanoseconds) are kept in `lastStats`.
 *
 * @param {{ url?: string, model: string, options?: object, think?: boolean, fetch?: typeof fetch }} settings
 * @returns {{ name: string, stream: (request: { messages: object[], schema?: object, signal?: AbortSignal }) => AsyncGenerator<string>, lastStats: object | null }}
 */
export function ollama({
  url = 'http://localhost:11434',
  model,
  options,
  think,
  fetch: fetchImpl = globalThis.fetch,
}) {
  if (!model)
    throw new TypeError('ollama: `model` is required (see `ollama list`)');
  const adapter = {
    name: `ollama:${model}`,
    lastStats: null,
    async *stream({ messages, schema, signal }) {
      const response = await fetchImpl(new URL('/api/chat', url), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          ...(schema && { format: schema }),
          ...(options && { options }),
          ...(think !== undefined && { think }),
        }),
        signal,
      });
      if (!response.ok) {
        throw new Error(
          `Ollama answered ${response.status}: ${await response.text()}`
        );
      }
      for await (const event of ndjson(response.body)) {
        if (event.error) throw new Error(`Ollama: ${event.error}`);
        if (event.message?.content) yield event.message.content;
        if (event.done) adapter.lastStats = stats(event);
      }
    },
  };
  return adapter;
}

function stats(event) {
  return {
    doneReason: event.done_reason,
    promptTokens: event.prompt_eval_count,
    outputTokens: event.eval_count,
    totalMs: event.total_duration / 1e6,
  };
}

/**
 * @param {ReadableStream<Uint8Array>} body
 * @returns {AsyncGenerator<Record<string, any>>}
 */
async function* ndjson(body) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const bytes of body) {
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) if (line.trim()) yield JSON.parse(line);
  }
  if (buffer.trim()) yield JSON.parse(buffer);
}

/**
 * Names of the models installed on an Ollama server (`GET /api/tags`).
 *
 * @param {{ url?: string, fetch?: typeof fetch, signal?: AbortSignal }} [options]
 * @returns {Promise<string[]>}
 */
export async function listOllamaModels({
  url = 'http://localhost:11434',
  fetch: fetchImpl = globalThis.fetch,
  signal,
} = {}) {
  const response = await fetchImpl(new URL('/api/tags', url), { signal });
  if (!response.ok) throw new Error(`Ollama answered ${response.status}`);
  const { models = [] } = await response.json();
  return models.map((entry) => entry.name);
}
