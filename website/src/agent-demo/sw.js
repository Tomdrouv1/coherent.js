/* global self */
/**
 * The website's agent demo: examples/ai-agent running in a service worker
 * on answers recorded from a real model (examples/ai-agent/record.js). This
 * site has no server and no model, so the model's output and the tools'
 * results are played back at the speed they were recorded; the rest runs
 * here for real: @coherent.js/ai reads the stream, checks each block against
 * the catalog and renders it in untrusted mode, and the app streams it to
 * the page through the same `app.fetch(request)` it uses on a server.
 */

import { createAgentApp } from '../../../examples/ai-agent/app.js';
import { replayRecording } from '../../../examples/ai-agent/recording.js';
import recording from '../../../examples/ai-agent/recordings/gemma4-26b.json' with { type: 'json' };
import { toAppRequest } from '../demo/app-request.js';

const BASE = '/demo/agent';
const PASS_THROUGH = new Set([
  `${BASE}/coherent-partial.js`,
  `${BASE}/index.html`,
]);
const SOURCE =
  'https://github.com/Tomdrouv1/coherent.js/tree/main/examples/ai-agent';

const day = new Date(recording.recordedAt).toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const notice = [
  { strong: 'A recording. ' },
  `These answers were written by ${recording.model}, running in Ollama ${recording.ollama} on ${recording.machine}, on ${day}, and are played back at the speed they came. No model runs here: parsing, validation, untrusted rendering and streaming run in your browser. Only the questions below have answers. `,
  { a: { href: SOURCE, text: 'Run it with your own model' } },
  '.',
];

const fallback = JSON.stringify({
  blocks: [
    {
      type: 'callout',
      tone: 'info',
      text: 'This demo plays back recorded answers, so it can only answer the questions offered below. To ask your own, run the agent on your machine with Ollama (examples/ai-agent in the Coherent.js repository).',
    },
  ],
});

const replay = replayRecording(recording, { fallback });
const app = createAgentApp({
  base: BASE,
  notice,
  suggestions: replay.questions,
  fixedSettings: true,
  settings: { model: recording.model, ...recording.settings },
  tools: replay.tools,
  createModel: replay.createModel,
});

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) =>
  event.waitUntil(self.clients.claim())
);
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname !== BASE && !url.pathname.startsWith(`${BASE}/`)) return;
  if (PASS_THROUGH.has(url.pathname)) return;
  event.respondWith(
    toAppRequest(event.request).then((request) => app.fetch(request))
  );
});
