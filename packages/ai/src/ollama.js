/**
 * A model adapter for a local Ollama server. `stream()` posts to
 * `/api/chat` with `stream: true` and the answer's JSON Schema as `format`,
 * and yields the text of each chunk. `chat()` posts the tools instead, with
 * no `format` (Ollama returns no tool call when both are set), and resolves
 * with the whole reply and the tools it calls; with `stopAtText`, it stops
 * as soon as the reply starts with text rather than a tool call, since only
 * the calls are wanted. The last chunk's counters
 * (tokens, durations in nanoseconds) are kept in `lastStats`.
 *
 * @param {{ url?: string, model: string, options?: object, think?: boolean, fetch?: typeof fetch }} settings
 * @returns {{ name: string, stream: (request: { messages: object[], schema?: object, tools?: object[], signal?: AbortSignal }) => AsyncGenerator<string>, chat: (request: { messages: object[], tools: object[], signal?: AbortSignal, stopAtText?: boolean }) => Promise<{ message: object, toolCalls: { id?: string, name: string, arguments: object }[] }>, lastStats: object | null }}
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
  async function* events({ messages, schema, tools, signal }) {
    const response = await fetchImpl(new URL('/api/chat', url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        ...(schema && { format: schema }),
        ...(tools?.length && { tools: tools.map(asOllamaTool) }),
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
      if (event.done) adapter.lastStats = stats(event);
      yield event;
    }
  }
  const adapter = {
    name: `ollama:${model}`,
    lastStats: null,
    async *stream(request) {
      for await (const event of events(request)) {
        if (event.message?.content) yield event.message.content;
      }
    },
    async chat({ messages, tools, signal, stopAtText = false }) {
      const stop = new globalThis.AbortController();
      const both = globalThis.AbortSignal.any(
        [signal, stop.signal].filter(Boolean)
      );
      let content = '';
      const calls = [];
      for await (const event of events({ messages, tools, signal: both })) {
        content += event.message?.content ?? '';
        calls.push(...(event.message?.tool_calls ?? []));
        if (stopAtText && calls.length === 0 && content.trim()) break;
      }
      // After the loop, not inside it: aborting errors the body, and leaving
      // the loop cancels that body, which then rejects with the abort.
      stop.abort();
      return {
        message: {
          role: 'assistant',
          content,
          ...(calls.length > 0 && { tool_calls: calls }),
        },
        toolCalls: calls.map((call) => ({
          id: call.id,
          name: call.function?.name,
          arguments: call.function?.arguments ?? {},
        })),
      };
    },
  };
  return adapter;
}

function asOllamaTool({ name, description, parameters }) {
  return { type: 'function', function: { name, description, parameters } };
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
