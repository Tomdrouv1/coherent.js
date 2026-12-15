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
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { cpus, tmpdir, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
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

const output = process.argv[2];
if (!output) {
  console.error('Usage: node examples/ai-agent/record.js <output.json>');
  process.exit(1);
}
const url = process.env.OLLAMA_URL ?? 'http://localhost:11434';
const modelName = process.env.OLLAMA_MODEL;
if (!modelName) {
  console.error('Set OLLAMA_MODEL, for example gemma4:26b.');
  process.exit(1);
}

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
    model: modelName,
    recordedAt: new Date().toISOString(),
    ollama: await ollamaVersion(),
    machine: `${cpus()[0]?.model ?? 'unknown CPU'}, ${Math.round(totalmem() / 2 ** 30)} GB`,
    settings: { ...SETTINGS, ...thinkOption() },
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

async function ollamaVersion() {
  try {
    const response = await fetch(`${url}/api/version`);
    return (await response.json()).version ?? null;
  } catch {
    return null;
  }
}
