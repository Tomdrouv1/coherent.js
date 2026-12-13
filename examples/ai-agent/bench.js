/**
 * Measure a model on the agent's prompts, in both answer modes: how many
 * blocks pass validation first time, after a repair, or not at all, and how
 * long the first block and the whole answer take.
 *
 *   pnpm build && OLLAMA_MODEL=qwen3:8b node examples/ai-agent/bench.js
 *
 * Writes one JSON line per run to stdout (with the validation errors of
 * invalid blocks and the model's raw answer, to compare content) and a summary per mode to stderr. OLLAMA_NUM_CTX and
 * OLLAMA_NUM_PREDICT override the context and output limits (see
 * model-options.js); an answer that takes over two minutes counts as failed.
 */

import { freeTree, generate, ollama } from '@coherent.js/ai';
import { catalog } from './catalog.js';
import { modelOptions } from './model-options.js';

const PROMPTS = [
  'Help me plan moving to a new flat in three weeks.',
  'Compare three ways to back up a laptop.',
  'A checklist to prepare a job interview.',
  'How much should I budget per month for a cat? Show the main costs.',
  'Explain what HTTP caching headers do, with the important ones.',
];

const model = ollama({
  url: process.env.OLLAMA_URL,
  model: process.env.OLLAMA_MODEL,
  options: modelOptions({ temperature: 0 }),
  ...(process.env.OLLAMA_THINK && { think: process.env.OLLAMA_THINK === '1' }),
});

/** One prompt in one mode, as a result row. */
async function runOnce(mode, prompt) {
  const started = Date.now();
  const row = {
    mode,
    prompt,
    firstBlockMs: null,
    firstTry: 0,
    repaired: 0,
    invalid: 0,
    errors: [],
    failed: null,
  };
  const messages = [{ role: 'user', content: prompt }];
  const answerCatalog = mode === 'catalog' ? catalog : freeTree();
  for await (const event of generate({
    model,
    catalog: answerCatalog,
    messages,
    retries: 1,
  })) {
    if (event.type === 'block' && row.firstBlockMs === null)
      row.firstBlockMs = Date.now() - started;
    if (event.type === 'block')
      row[event.attempts === 1 ? 'firstTry' : 'repaired'] += 1;
    if (event.type === 'invalid') {
      row.invalid += 1;
      row.errors.push(...event.errors);
    }
    if (event.type === 'failed') row.failed = event.error;
    if (event.type === 'done') {
      row.totalMs = event.stats.ms;
      row.answer = event.stats.raw;
    }
  }
  row.totalMs ??= Date.now() - started;
  row.outputTokens = model.lastStats?.outputTokens ?? null;
  return row;
}

const rows = [];
for (const mode of ['catalog', 'free-tree']) {
  for (const prompt of PROMPTS) {
    const row = await runOnce(mode, prompt);
    rows.push(row);
    console.log(JSON.stringify(row));
  }
}

const average = (values) =>
  values.length === 0
    ? 'n/a'
    : `${Math.round(values.reduce((a, b) => a + b, 0) / values.length)} ms`;

for (const mode of ['catalog', 'free-tree']) {
  const mine = rows.filter((row) => row.mode === mode);
  const sum = (key) => mine.reduce((total, row) => total + row[key], 0);
  const blocks = sum('firstTry') + sum('repaired') + sum('invalid');
  const firstBlocks = mine
    .map((row) => row.firstBlockMs)
    .filter((ms) => ms !== null);
  console.error(
    `${mode}: ${blocks} blocks, ${sum('firstTry')} valid first try, ${sum('repaired')} repaired, ` +
      `${sum('invalid')} invalid, ${mine.filter((row) => row.failed).length}/${mine.length} answers failed, ` +
      `first block ${average(firstBlocks)} avg over the ${firstBlocks.length} answers that had one, ` +
      `answer ${average(mine.map((row) => row.totalMs))} avg`
  );
}
