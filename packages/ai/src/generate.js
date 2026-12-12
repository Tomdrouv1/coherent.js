import { render } from '@coherent.js/core';
import { streamBlocks } from './stream-blocks.js';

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
 * yields `{ type: 'failed', error, raw }` instead of `done`.
 *
 * @param {{ model: { stream: Function }, catalog: import('./catalog.js').Catalog, messages: object[], retries?: number, signal?: AbortSignal, system?: string }} options
 * @returns {AsyncGenerator<GenerateEvent>}
 */
export async function* generate({
  model,
  catalog,
  messages,
  retries = 1,
  signal,
  system,
}) {
  const started = Date.now();
  const prompt = [
    { role: 'system', content: systemPrompt(catalog, system) },
    ...messages,
  ];
  const raw = { text: '' };
  const stats = { blocks: 0, invalid: 0, retries: 0 };
  const broken = [];
  let index = 0;
  try {
    const chunks = tee(
      model.stream({ messages: prompt, schema: catalog.schema, signal }),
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
    if (signal?.aborted) return;
    yield { type: 'failed', error: error.message, raw: raw.text };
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
