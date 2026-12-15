/**
 * Run the agent against a local Ollama:
 *
 *   pnpm build && OLLAMA_MODEL=qwen3:8b node examples/ai-agent/server.js
 *
 * OLLAMA_URL defaults to http://localhost:11434. Without OLLAMA_MODEL, pick a
 * model on /settings.
 *
 * Or against any server with an OpenAI-compatible Chat Completions API
 * (llama-server, vLLM, LM Studio, OpenAI...), with the model fixed:
 *
 *   OPENAI_BASE_URL=http://localhost:8080/v1 OPENAI_MODEL=gemma node examples/ai-agent/server.js
 *
 * OPENAI_API_KEY is sent as a bearer token when set. OPENAI_REASONING_EFFORT
 * is sent as `reasoning_effort` (`none` turns gemma4's thinking off on Ollama).
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { serve } from '@coherent.js/app/node';
import { ollama, openaiCompatible } from '@coherent.js/ai';
import { createAgentApp } from './app.js';
import { modelOptions, thinkOption } from './model-options.js';
import { createTools } from './tools.js';
import { localOnly } from './local-only.js';

const port = Number(process.env.PORT ?? 3100);
const openaiUrl = process.env.OPENAI_BASE_URL;
if (openaiUrl && !process.env.OPENAI_MODEL)
  throw new Error('OPENAI_BASE_URL needs OPENAI_MODEL');
const tools = createTools({
  folder: process.env.AGENT_FOLDER,
  web: process.env.AGENT_WEB === '1',
});
const app = openaiUrl
  ? createAgentApp({
      tools,
      fixedSettings: true,
      settings: { url: openaiUrl, model: process.env.OPENAI_MODEL },
      createModel: ({ url, model, temperature }) =>
        openaiCompatible({
          baseUrl: url,
          model,
          apiKey: process.env.OPENAI_API_KEY,
          body: {
            temperature,
            ...(process.env.OPENAI_REASONING_EFFORT && {
              reasoning_effort: process.env.OPENAI_REASONING_EFFORT,
            }),
          },
        }),
    })
  : createAgentApp({
      tools,
      settings: {
        ...(process.env.OLLAMA_URL && { url: process.env.OLLAMA_URL }),
        ...(process.env.OLLAMA_MODEL && { model: process.env.OLLAMA_MODEL }),
      },
      createModel: ({ url, model, temperature }) =>
        ollama({
          url,
          model,
          options: modelOptions({ temperature }),
          ...thinkOption(),
        }),
    });

const client = await readFile(
  fileURLToPath(import.meta.resolve('@coherent.js/client/partial')),
  'utf8'
);

serve(
  {
    fetch: localOnly(
      (request) => {
        if (new URL(request.url).pathname === '/coherent-partial.js') {
          return new Response(client, {
            headers: { 'content-type': 'text/javascript; charset=utf-8' },
          });
        }
        return app.fetch(request);
      },
      { port }
    ),
  },
  { port, host: '127.0.0.1' }
);
console.log(`Coherent agent on http://localhost:${port}`);
