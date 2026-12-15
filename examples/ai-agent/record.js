/**
 * Record a model's answers to the demo questions, for the agent demo on
 * coherentjs.dev/demo/agent, which plays them back in the browser
 * (recording.js, website/src/agent-demo).
 *
 *   pnpm build && OLLAMA_MODEL=gemma4:26b OLLAMA_THINK=0 \
 *     node examples/ai-agent/record.js examples/ai-agent/recordings/gemma4-26b.json
 *
 * Each question runs once, with the app's default settings (catalog mode,
 * temperature 0.2, one repair per invalid block), the file tools on a
 * folder of made-up notes and the web tool. Progress goes to stderr.
 *
 * `--only 2,5` records those questions again (numbered from 1) and keeps the
 * other answers of the existing recording, which must come from the same
 * model, Ollama version, machine and settings.
 */

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { cpus, tmpdir, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { generate, ollama } from '@coherent.js/ai';
import { catalog } from './catalog.js';
import { modelOptions, thinkOption } from './model-options.js';
import { createTools } from './tools.js';
import { recordModel, recordTools } from './recording.js';

const QUESTIONS = [
  'Help me plan moving to a new flat in three weeks.',
  'Compare three ways to back up a laptop.',
  'How much should I budget per month for a cat? Show the main costs.',
  "What's in notes.txt? Turn it into a checklist.",
  'Summarise my Rome trip notes as a card.',
  'Open https://coherentjs.dev and tell me what Coherent.js is.',
];

// Made up for the recording: the file tools read these.
const NOTES = {
  'notes.txt':
    'Buy milk.\nCall Anna about the flat on Friday.\nBook the van for the 2nd.\nCancel the gym membership before the move.\n',
  'trips/rome.md':
    '# Rome, May\nStay in Trastevere. Colosseum tickets booked for the 12th, 9:30.\nDinner at a place near Campo de Fiori.\nDay trip to Ostia Antica if the weather is good.\n',
  'trips/lisbon.md': '# Lisbon\nTram 28. Pasteis in Belem.\n',
};

const SETTINGS = { mode: 'catalog', temperature: 0.2, retries: 1 };

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { only: { type: 'string' } },
});
const output = positionals[0];
if (!output) {
  fail('Usage: node examples/ai-agent/record.js <output.json> [--only 2,5]');
}
const only = values.only?.split(',').map(Number) ?? null;
if (only?.some((n) => !Number.isInteger(n) || n < 1 || n > QUESTIONS.length)) {
  fail(`--only takes question numbers from 1 to ${QUESTIONS.length}.`);
}
const url = process.env.OLLAMA_URL ?? 'http://localhost:11434';
const modelName = process.env.OLLAMA_MODEL;
if (!modelName) fail('Set OLLAMA_MODEL, for example gemma4:26b.');

const header = {
  model: modelName,
  ollama: await ollamaVersion(),
  machine: `${cpus()[0]?.model ?? 'unknown CPU'}, ${Math.round(totalmem() / 2 ** 30)} GB`,
  settings: { ...SETTINGS, ...thinkOption() },
};
const kept = only ? await keptSessions() : new Map();

const folder = await mkdtemp(join(tmpdir(), 'agent-record-'));
try {
  for (const [path, text] of Object.entries(NOTES)) {
    await mkdir(join(folder, path, '..'), { recursive: true });
    await writeFile(join(folder, path), text);
  }
  const tools = createTools({ folder, web: true });
  const model = ollama({
    url,
    model: modelName,
    options: modelOptions({ temperature: SETTINGS.temperature }),
    ...thinkOption(),
  });

  const sessions = [];
  for (const question of QUESTIONS) {
    if (kept.has(question)) {
      console.error(`${question}\n  kept`);
      sessions.push(kept.get(question));
      continue;
    }
    const recordedModel = recordModel(model);
    const recordedTools = recordTools(tools);
    let summary = 'no answer';
    for await (const event of generate({
      model: recordedModel,
      catalog,
      messages: [{ role: 'user', content: question }],
      tools: recordedTools.tools,
      retries: SETTINGS.retries,
    })) {
      if (event.type === 'done') {
        const { blocks, invalid, retries, toolCalls, ms } = event.stats;
        summary = `${toolCalls} tool calls, ${blocks} blocks, ${invalid} invalid, ${retries} retries, ${(ms / 1000).toFixed(1)} s`;
      }
      if (event.type === 'failed') summary = `failed: ${event.error}`;
    }
    console.error(`${question}\n  ${summary}`);
    sessions.push({
      question,
      calls: recordedModel.calls,
      runs: recordedTools.runs,
    });
  }

  const recording = {
    model: header.model,
    recordedAt: new Date().toISOString(),
    ollama: header.ollama,
    machine: header.machine,
    settings: header.settings,
    tools: Object.fromEntries(
      Object.entries(tools).map(([name, { description, parameters }]) => [
        name,
        { description, parameters },
      ])
    ),
    sessions,
  };
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(recording, null, 1)}\n`);
  console.error(`Wrote ${output}`);
} finally {
  await rm(folder, { recursive: true, force: true });
}

/** The existing recording's answers to the questions not named in --only. */
async function keptSessions() {
  const text = await readFile(output, 'utf8').catch(() =>
    fail(`--only needs an existing recording at ${output}.`)
  );
  const previous = JSON.parse(text);
  for (const key of ['model', 'ollama', 'machine', 'settings']) {
    if (!isDeepStrictEqual(previous[key], header[key])) {
      fail(
        `${output} has ${key} ${JSON.stringify(previous[key])}, this run ${JSON.stringify(header[key])}: record every question instead of using --only.`
      );
    }
  }
  const kept = new Map();
  QUESTIONS.forEach((question, index) => {
    if (only.includes(index + 1)) return;
    const session = previous.sessions.find((s) => s.question === question);
    if (!session) fail(`${output} has no answer to "${question}".`);
    kept.set(question, session);
  });
  return kept;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function ollamaVersion() {
  try {
    const response = await fetch(`${url}/api/version`);
    return (await response.json()).version ?? null;
  } catch {
    return null;
  }
}
