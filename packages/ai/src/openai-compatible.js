/**
 * A model adapter for any server that speaks OpenAI's Chat Completions API:
 * OpenAI itself, and local or hosted servers that copy it (llama.cpp's
 * llama-server, vLLM, LM Studio, Ollama's `/v1`, and others).
 *
 * `stream()` posts `/chat/completions` with `stream: true` and the answer's
 * JSON Schema as `response_format` (`json_schema`), and yields the text of
 * each chunk. With `tools`, they are sent with `tool_choice: "none"`, so the
 * model writes the answer instead of calling one. `chat()` posts the tools
 * without a schema and resolves with the whole reply and the tools it calls;
 * with `stopAtText`, it stops as soon as the reply starts with text rather
 * than a tool call.
 *
 * `strict` is passed through as `json_schema.strict`. OpenAI only accepts it
 * when every property of every object is listed in `required`, so it is off
 * by default; servers that build a grammar from the schema (llama.cpp, vLLM)
 * hold the answer to it either way.
 *
 * The last chunk's counters are kept in `lastStats`, when the server sends
 * them (`stream_options.include_usage`, set unless `usage` is false), with
 * `reasoningChars`: the length of the reasoning a thinking model streamed
 * (`delta.reasoning` or `delta.reasoning_content`) and that the answer
 * leaves out. Ollama's `/v1` lets gemma4 think by default, which doubled
 * its output tokens; `body: { reasoning_effort: 'none' }` turned it off.
 *
 * @param {{ baseUrl?: string, model: string, apiKey?: string, headers?: Record<string, string>, body?: object, strict?: boolean, usage?: boolean, fetch?: typeof fetch }} settings
 * @returns {{ name: string, stream: (request: { messages: object[], schema?: object, tools?: object[], signal?: AbortSignal }) => AsyncGenerator<string>, chat: (request: { messages: object[], tools: object[], signal?: AbortSignal, stopAtText?: boolean }) => Promise<{ message: object, toolCalls: { id?: string, name: string, arguments: unknown }[] }>, lastStats: object | null }}
 */
export function openaiCompatible({
  baseUrl = 'https://api.openai.com/v1',
  model,
  apiKey,
  headers,
  body: extra,
  strict = false,
  usage = true,
  fetch: fetchImpl = globalThis.fetch,
}) {
  if (!model) throw new TypeError('openaiCompatible: `model` is required');
  const endpoint = `${trimTrailingSlashes(baseUrl)}/chat/completions`;

  async function* chunks({ messages, schema, tools, toolChoice, signal }) {
    const started = Date.now();
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
        ...(apiKey && { authorization: `Bearer ${apiKey}` }),
        ...headers,
      },
      body: JSON.stringify({
        ...extra,
        model,
        messages: toWire(messages),
        stream: true,
        ...(usage && { stream_options: { include_usage: true } }),
        ...(schema && {
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'answer', schema, strict },
          },
        }),
        ...(tools?.length && {
          tools: tools.map(asTool),
          ...(toolChoice && { tool_choice: toolChoice }),
        }),
      }),
      signal,
    });
    if (!response.ok) {
      throw new Error(
        `${endpoint} answered ${response.status}: ${await response.text()}`
      );
    }
    let finish;
    let reasoningChars = 0;
    for await (const data of serverSentData(response.body)) {
      if (data === '[DONE]') break;
      const chunk = JSON.parse(data);
      if (chunk.error)
        throw new Error(`Model server: ${chunk.error.message ?? data}`);
      const choice = chunk.choices?.[0];
      if (choice?.finish_reason) finish = choice.finish_reason;
      reasoningChars += (
        choice?.delta?.reasoning ??
        choice?.delta?.reasoning_content ??
        ''
      ).length;
      if (choice?.delta?.refusal)
        throw new Error(`The model refused: ${choice.delta.refusal}`);
      adapter.lastStats = {
        doneReason: finish,
        promptTokens: chunk.usage?.prompt_tokens,
        outputTokens: chunk.usage?.completion_tokens,
        totalMs: Date.now() - started,
        reasoningChars,
      };
      if (choice?.delta) yield choice.delta;
    }
  }

  const adapter = {
    name: `openai-compatible:${model}`,
    lastStats: null,
    async *stream({ messages, schema, tools, signal }) {
      const request = { messages, schema, tools, toolChoice: 'none', signal };
      for await (const delta of chunks(request)) {
        if (delta.content) yield delta.content;
      }
    },
    async chat({ messages, tools, signal, stopAtText = false }) {
      const stop = new globalThis.AbortController();
      const both = globalThis.AbortSignal.any(
        [signal, stop.signal].filter(Boolean)
      );
      let content = '';
      const calls = [];
      for await (const delta of chunks({ messages, tools, signal: both })) {
        content += delta.content ?? '';
        for (const part of delta.tool_calls ?? []) addCallPart(calls, part);
        if (stopAtText && calls.length === 0 && content.trim()) break;
      }
      // After the loop, not inside it: aborting errors the body, and leaving
      // the loop cancels that body, which then rejects with the abort.
      stop.abort();
      const toolCalls = calls.filter(Boolean).map((call, index) => ({
        id: call.id || `call_${index}`,
        name: call.name,
        arguments: parseArguments(call.arguments),
      }));
      return {
        message: {
          role: 'assistant',
          content,
          ...(toolCalls.length > 0 && {
            tool_calls: toolCalls.map(({ id, name, arguments: args }) => ({
              id,
              type: 'function',
              function: { name, arguments: args },
            })),
          }),
        },
        toolCalls,
      };
    },
  };
  return adapter;
}

/**
 * A streamed tool call comes in parts: the first with its `id` and name,
 * the next ones with more characters of its arguments, all under the same
 * `index`.
 */
function addCallPart(calls, { index = 0, id, function: fn = {} }) {
  const call = (calls[index] ??= { id: '', name: '', arguments: '' });
  if (id) call.id = id;
  if (fn.name) call.name += fn.name;
  if (fn.arguments) call.arguments += fn.arguments;
}

/**
 * The arguments as an object; text that isn't JSON is kept as is, so the
 * tool's schema check reports it to the model instead of it being lost.
 */
function parseArguments(text) {
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * The conversation in Chat Completions form: tool call arguments as JSON
 * text, and each tool result tied to its call by `tool_call_id`. A result
 * without one takes the ids of the calls before it, in order.
 */
function toWire(messages) {
  let pending = [];
  return messages.map((message) => {
    if (message.role === 'assistant' && message.tool_calls) {
      const toolCalls = message.tool_calls.map((call, index) => ({
        id: call.id || `call_${index}`,
        type: 'function',
        function: {
          name: call.function?.name,
          arguments: asText(call.function?.arguments ?? {}),
        },
      }));
      pending = toolCalls.map((call) => call.id);
      return {
        role: 'assistant',
        content: message.content || null,
        tool_calls: toolCalls,
      };
    }
    if (message.role === 'tool') {
      const id = message.tool_call_id ?? pending.shift();
      pending = pending.filter((pendingId) => pendingId !== id);
      return { role: 'tool', tool_call_id: id, content: message.content };
    }
    return message;
  });
}

function trimTrailingSlashes(url) {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') end -= 1;
  return url.slice(0, end);
}

function asText(value) {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function asTool({ name, description, parameters }) {
  return { type: 'function', function: { name, description, parameters } };
}

/**
 * The `data` of each server-sent event; the lines of one event are joined
 * with newlines, and other fields (`event`, `id`, comments) are dropped.
 *
 * @param {ReadableStream<Uint8Array>} body
 * @returns {AsyncGenerator<string>}
 */
async function* serverSentData(body) {
  const decoder = new TextDecoder();
  let buffer = '';
  let data = [];
  for await (const bytes of body) {
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split(/\r\n|\r|\n/);
    buffer = lines.pop();
    for (const line of lines) {
      if (line === '') {
        if (data.length > 0) yield data.join('\n');
        data = [];
      } else if (line.startsWith('data:')) {
        data.push(line.slice(line.startsWith('data: ') ? 6 : 5));
      }
    }
  }
  if (buffer.startsWith('data:'))
    data.push(buffer.slice(buffer.startsWith('data: ') ? 6 : 5));
  if (data.length > 0) yield data.join('\n');
}
