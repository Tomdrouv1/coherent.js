import { render } from '@coherent.js/core';
import { streamBlocks } from './stream-blocks.js';
import { callTools, toolSpecs } from './tools.js';

/**
 * Ask a model for an answer made of blocks, and yield each block as HTML as
 * soon as the model has finished writing it.
 *
 * Every block is checked against the catalog, turned into a tree and
 * rendered with `untrusted: true`, so a block can't carry script, event
 * handlers, raw HTML or javascript: URLs whatever the model wrote. A block
 * that fails gets `retries` more attempts, each with the errors fed back;
 * after that it is yielded as `invalid`.
 *
 * Yields `{ type: 'block', index, block, html, attempts }` for each valid
 * block as it arrives, and `{ type: 'retrying', index, block, errors }` for
 * each invalid one. Once the answer is complete, each invalid block is
 * settled with `{ type: 'block', ... }` or `{ type: 'invalid', index, block,
 * errors, attempts }` (straight away when `retries` is 0), then
 * `{ type: 'done', stats }` ends it. A model whose output is not a blocks object
 * yields `{ type: 'failed', error, raw }` instead of `done`, and so does one
 * that hasn't finished, repairs included, within `timeoutMs` (default two
 * minutes, `0` for none): a local model can loop on whitespace or repeat
 * itself until it fills its context, and the answer would never end.
 *
 * With `tools`, the model may first call them (see `callTools`, which needs
 * `model.chat`): their `tool-call` and `tool-result` events come before the
 * blocks, and the answer is written with their results in view.
 *
 * @param {{ model: { stream: Function, chat?: Function }, catalog: import('./catalog.js').Catalog, messages: object[], tools?: Record<string, import('./tools.js').Tool>, maxToolRounds?: number, retries?: number, signal?: AbortSignal, timeoutMs?: number, system?: string }} options
 * @returns {AsyncGenerator<GenerateEvent>}
 */
export async function* generate({
  model,
  catalog,
  messages,
  tools = {},
  maxToolRounds = 4,
  retries = 1,
  signal: outer,
  timeoutMs = 120_000,
  system,
}) {
  const started = Date.now();
  const timeout =
    timeoutMs > 0 ? globalThis.AbortSignal.timeout(timeoutMs) : undefined;
  const signal = globalThis.AbortSignal.any([outer, timeout].filter(Boolean));
  const withTools = Object.keys(tools).length > 0;
  const prompt = [
    { role: 'system', content: systemPrompt(catalog, system) },
    ...messages,
  ];
  const raw = { text: '' };
  const stats = { blocks: 0, invalid: 0, retries: 0, toolCalls: 0 };
  const broken = [];
  let index = 0;
  try {
    if (withTools) {
      const calls = callTools({
        model,
        tools,
        messages,
        system,
        signal,
        maxRounds: maxToolRounds,
      });
      let step = await calls.next();
      while (!step.done) {
        if (step.value.type === 'tool-call') stats.toolCalls += 1;
        yield step.value;
        step = await calls.next();
      }
      prompt.push(...step.value);
    }
    const chunks = tee(
      model.stream({
        messages: prompt,
        schema: catalog.schema,
        ...(withTools && { tools: toolSpecs(tools) }),
        signal,
      }),
      raw
    );
    for await (const block of streamBlocks(chunks)) {
      const result = toHtml(catalog, block);
      if (result.html !== undefined) {
        stats.blocks += 1;
        yield { type: 'block', index, block, html: result.html, attempts: 1 };
      } else {
        broken.push({ index, block, errors: result.errors });
        if (retries > 0)
          yield { type: 'retrying', index, block, errors: result.errors };
      }
      index += 1;
    }
    // Repairs wait for the first answer to end: a local server often runs one
    // request at a time, and the first one is paused while nobody reads it.
    for (const entry of broken) {
      const event = await settle({
        model,
        catalog,
        prompt,
        raw,
        retries,
        signal,
        stats,
        ...entry,
      });
      stats[event.type === 'block' ? 'blocks' : 'invalid'] += 1;
      yield event;
    }
  } catch (error) {
    if (outer?.aborted) return;
    const message = timeout?.aborted
      ? `The model did not finish within ${timeoutMs / 1000} s`
      : error.message;
    yield { type: 'failed', error: message, raw: raw.text };
    return;
  }
  yield {
    type: 'done',
    stats: { ...stats, ms: Date.now() - started, raw: raw.text },
  };
}

/**
 * @typedef {{ type: 'block', index: number, block: object, html: string, attempts: number }
 *   | { type: 'retrying', index: number, block: object, errors: string[] }
 *   | { type: 'invalid', index: number, block: object, errors: string[], attempts: number }
 *   | import('./tools.js').ToolEvent
 *   | { type: 'done', stats: object }
 *   | { type: 'failed', error: string, raw: string }} GenerateEvent
 */

async function settle({
  model,
  catalog,
  prompt,
  raw,
  block,
  errors,
  index,
  retries,
  signal,
  stats,
}) {
  let current = { block, errors };
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    stats.retries += 1;
    const fixed = await repair({
      model,
      catalog,
      prompt,
      raw,
      signal,
      ...current,
    });
    const result = toHtml(catalog, fixed);
    if (result.html !== undefined) {
      return {
        type: 'block',
        index,
        block: fixed,
        html: result.html,
        attempts: attempt + 1,
      };
    }
    current = { block: fixed, errors: result.errors };
  }
  return { type: 'invalid', index, ...current, attempts: retries + 1 };
}

/** The block as untrusted HTML, or why it can't be one. */
export function toHtml(catalog, block) {
  const { tree, errors } = catalog.toTree(block);
  if (errors) return { errors };
  try {
    return { html: render(tree, { untrusted: true }) };
  } catch (error) {
    return { errors: [error.message] };
  }
}

async function repair({ model, catalog, prompt, raw, block, errors, signal }) {
  const messages = [
    ...prompt,
    { role: 'assistant', content: raw.text },
    {
      role: 'user',
      content:
        `This block is invalid:\n${JSON.stringify(block)}\nErrors:\n- ${errors.join('\n- ')}\n` +
        'Answer with {"blocks":[ the corrected block ]} only.',
    },
  ];
  for await (const fixed of streamBlocks(
    model.stream({ messages, schema: catalog.schema, signal })
  )) {
    return fixed;
  }
  return block;
}

async function* tee(chunks, raw) {
  for await (const chunk of chunks) {
    raw.text += chunk;
    yield chunk;
  }
}

function systemPrompt(catalog, system = '') {
  return [
    system,
    'You answer with user interface, not prose. Your whole answer is one JSON object {"blocks":[...]}: ' +
      'an array of blocks shown top to bottom. Use several small blocks rather than one big one.',
    catalog.mode === 'catalog'
      ? `Each block is one of these components, with "type" set to its name:\n${catalog.describe()}`
      : catalog.describe(),
    `JSON Schema of the answer: ${JSON.stringify(catalog.schema)}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
