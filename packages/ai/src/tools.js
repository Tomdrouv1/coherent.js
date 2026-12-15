import { schemaErrors } from './catalog.js';

const TOOL_PROMPT =
  'Before the answer is written, you may call the tools below to look things up. ' +
  'Call a tool whenever the question depends on something you have not seen, such as ' +
  'the content of a file or a web page: never guess it. When you have what you need, ' +
  'or if no tool helps, reply with the single word "ready". The answer itself is written in a later step.';

/**
 * Let the model call tools until it stops asking, and yield what happens.
 *
 * Ollama (0.40.22, checked on gemma4, qwen3.8 and mistral-nemo) never returns
 * a tool call when the request also has a `format` schema: the model writes
 * its call, or a made-up answer, as JSON text instead. So tools run in calls
 * of their own, without `format`, and the answer is asked for afterwards.
 * On those models a tool call came whole in the first streamed chunk, with
 * no text before it, so a reply that starts with text is a reply without
 * tools: it is cut there (`stopAtText`) rather than written out in full.
 *
 * Yields `{ type: 'tool-call', id, name, arguments }` and
 * `{ type: 'tool-result', id, name, ok, content }`, and returns the messages
 * to append to the conversation: the model's calls and the tools' results.
 * A tool that throws, an unknown tool and arguments that don't match the
 * tool's schema give `ok: false` with the reason as content, which the model
 * reads like any other result.
 *
 * @param {{ model: { chat: Function }, tools: Record<string, Tool>, messages: object[], system?: string, signal?: AbortSignal, maxRounds?: number, maxResultChars?: number }} options
 * @returns {AsyncGenerator<ToolEvent, object[]>}
 */
export async function* callTools({
  model,
  tools,
  messages,
  system,
  signal,
  maxRounds = 4,
  maxResultChars = 8000,
}) {
  const specs = toolSpecs(tools);
  const prompt = [
    {
      role: 'system',
      content: [system, TOOL_PROMPT].filter(Boolean).join('\n\n'),
    },
    ...messages,
  ];
  const added = [];
  for (let round = 0; round < maxRounds; round += 1) {
    const reply = await model.chat({
      messages: [...prompt, ...added],
      tools: specs,
      signal,
      stopAtText: true,
    });
    if (reply.toolCalls.length === 0) break;
    added.push(reply.message);
    for (const call of reply.toolCalls) {
      yield { type: 'tool-call', ...call };
      const result = await runTool(tools, call, { signal, maxResultChars });
      yield { type: 'tool-result', id: call.id, name: call.name, ...result };
      added.push({
        role: 'tool',
        tool_name: call.name,
        ...(call.id && { tool_call_id: call.id }),
        content: result.content,
      });
    }
  }
  return added;
}

/**
 * @typedef {{ description: string, parameters: object, run: (args: object, context: { signal?: AbortSignal }) => unknown }} Tool
 * @typedef {{ type: 'tool-call', id?: string, name: string, arguments: object }
 *   | { type: 'tool-result', id?: string, name: string, ok: boolean, content: string }} ToolEvent
 */

/** The tools as a model sees them: name, description and argument schema. */
export function toolSpecs(tools) {
  return Object.entries(tools).map(([name, { description, parameters }]) => ({
    name,
    description,
    parameters,
  }));
}

async function runTool(tools, call, { signal, maxResultChars }) {
  const tool = Object.hasOwn(tools, call.name) ? tools[call.name] : undefined;
  if (!tool) {
    return failure(
      `Unknown tool "${call.name}". Tools: ${Object.keys(tools).join(', ')}`
    );
  }
  const errors = schemaErrors(tool.parameters, call.arguments ?? {});
  if (errors.length > 0)
    return failure(`Invalid arguments: ${errors.join('; ')}`);
  try {
    const value = await tool.run(call.arguments ?? {}, { signal });
    return { ok: true, content: clip(asText(value), maxResultChars) };
  } catch (error) {
    if (signal?.aborted) throw error;
    return failure(`Error: ${error.message}`);
  }
}

function failure(content) {
  return { ok: false, content };
}

function asText(value) {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function clip(text, max) {
  return text.length <= max
    ? text
    : `${text.slice(0, max)}\n[cut: ${text.length - max} more characters]`;
}
