/**
 * Run the agent against a local Ollama:
 *
 *   pnpm build && OLLAMA_MODEL=qwen3:8b node examples/ai-agent/server.js
 *
 * OLLAMA_URL defaults to http://localhost:11434. Without OLLAMA_MODEL, pick a
 * model on /settings.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { serve } from '@coherent.js/app/node';
import { ollama } from '@coherent.js/ai';
import { createAgentApp } from './app.js';
import { modelOptions } from './model-options.js';

const port = Number(process.env.PORT ?? 3100);
const app = createAgentApp({
  settings: {
    ...(process.env.OLLAMA_URL && { url: process.env.OLLAMA_URL }),
    ...(process.env.OLLAMA_MODEL && { model: process.env.OLLAMA_MODEL }),
  },
  createModel: ({ url, model, temperature }) =>
    ollama({
      url,
      model,
      options: modelOptions({ temperature }),
      think: process.env.OLLAMA_THINK === '1' ? true : undefined,
    }),
});

const client = await readFile(
  fileURLToPath(import.meta.resolve('@coherent.js/client/partial')),
  'utf8'
);

serve(
  {
    fetch(request) {
      if (new URL(request.url).pathname === '/coherent-partial.js') {
        return new Response(client, {
          headers: { 'content-type': 'text/javascript; charset=utf-8' },
        });
      }
      return app.fetch(request);
    },
  },
  { port, host: '127.0.0.1' }
);
console.log(`Coherent agent on http://localhost:${port}`);
