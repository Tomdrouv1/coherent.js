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
 * BENCH_TOOLS=1 adds a mode with the file tools (see TOOL_PROMPTS).
 */

import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freeTree, generate, ollama } from '@coherent.js/ai';
import { catalog } from './catalog.js';
import { modelOptions, thinkOption } from './model-options.js';
import { createTools } from './tools.js';

const PROMPTS = [
  'Help me plan moving to a new flat in three weeks.',
  'Compare three ways to back up a laptop.',
  'A checklist to prepare a job interview.',
  'How much should I budget per month for a cat? Show the main costs.',
  'Explain what HTTP caching headers do, with the important ones.',
];

// With BENCH_TOOLS=1, a third mode: catalog answers with the file tools on
// a folder of known notes. `expects` is the tool the prompt needs (null for
// none), which must succeed, and `mentions` a word from the file that the
// answer should carry.
const TOOL_PROMPTS = [
  {
    prompt: "What's in notes.txt? Turn it into a checklist.",
    expects: 'read_file',
    mentions: 'Anna',
  },
  {
    prompt: 'Which of my files are about trips?',
    expects: 'list_files',
    mentions: 'lisbon',
  },
  {
    prompt: 'Summarise my Rome trip notes as a card.',
    expects: 'read_file',
    mentions: 'Trastevere',
  },
  { prompt: 'Give me three tips to sleep better.', expects: null },
  { prompt: 'Compare three ways to back up a laptop.', expects: null },
];

async function notesFolder() {
  const folder = await mkdtemp(join(tmpdir(), 'agent-bench-'));
  await mkdir(join(folder, 'trips'));
  await writeFile(
    join(folder, 'notes.txt'),
    'Buy milk.\nCall Anna about the flat on Friday.\nBook the van for the 2nd.\n'
  );
  await writeFile(
    join(folder, 'trips', 'rome.md'),
    '# Rome, May\nStay in Trastevere. Colosseum tickets booked for the 12th. Dinner at a place near Campo de Fiori.\n'
  );
  await writeFile(join(folder, 'trips', 'lisbon.md'), '# Lisbon\nTram 28.\n');
  return folder;
}

const model = ollama({
  url: process.env.OLLAMA_URL,
  model: process.env.OLLAMA_MODEL,
  options: modelOptions({ temperature: 0 }),
  ...thinkOption(),
});

/** One prompt in one mode, as a result row. */
async function runOnce(mode, prompt, tools = {}) {
  const started = Date.now();
  const row = {
    mode,
    prompt,
    firstBlockMs: null,
    firstTry: 0,
    repaired: 0,
    invalid: 0,
    errors: [],
    toolCalls: [],
    failed: null,
  };
  const messages = [{ role: 'user', content: prompt }];
  const answerCatalog = mode === 'free-tree' ? freeTree() : catalog;
  for await (const event of generate({
    model,
    catalog: answerCatalog,
    messages,
    tools,
    retries: 1,
  })) {
    if (event.type === 'tool-call')
      row.toolCalls.push({ name: event.name, arguments: event.arguments });
    if (event.type === 'tool-result') row.toolCalls.at(-1).ok = event.ok;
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

if (process.env.BENCH_TOOLS === '1') {
  const tools = createTools({ folder: await notesFolder() });
  for (const { prompt, expects, mentions } of TOOL_PROMPTS) {
    const row = await runOnce('tools', prompt, tools);
    const read = row.toolCalls.some((call) => call.name === expects && call.ok);
    row.toolsAsExpected = expects ? read : row.toolCalls.length === 0;
    // Only counts when the tool worked: a model that never read the file can
    // still guess a likely word.
    row.mentions = mentions
      ? read && (row.answer ?? '').includes(mentions)
      : null;
    rows.push(row);
    console.log(JSON.stringify(row));
  }
}

const average = (values) =>
  values.length === 0
    ? 'n/a'
    : `${Math.round(values.reduce((a, b) => a + b, 0) / values.length)} ms`;

for (const mode of new Set(rows.map((row) => row.mode))) {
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

const toolRows = rows.filter((row) => row.mode === 'tools');
if (toolRows.length > 0) {
  const quoting = toolRows.filter((row) => row.mentions !== null);
  console.error(
    `tools: ${toolRows.filter((row) => row.toolsAsExpected).length}/${toolRows.length} called the expected tools (or none), ` +
      `${quoting.filter((row) => row.mentions).length}/${quoting.length} answers quote the file, ` +
      `${toolRows.reduce((total, row) => total + row.toolCalls.length, 0)} tool calls in all`
  );
}
