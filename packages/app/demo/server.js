/**
 * Run the demo: pnpm build && node packages/app/demo/server.js
 *
 * The app is a fetch function, so serving one static file next to it is a
 * plain wrapper, not a framework feature.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { serve } from '@coherent.js/app/node';
import { createTodoApp } from './app.js';
import { createMemoryDb } from './db.js';

const port = Number(process.env.PORT ?? 3000);
const app = createTodoApp({
  db: createMemoryDb(),
  secret: process.env.SESSION_SECRET ?? randomBytes(32).toString('hex'),
});

const clientPath = fileURLToPath(
  import.meta.resolve('@coherent.js/client/partial')
);
const client = await readFile(clientPath, 'utf8');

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
  { port }
);
console.log(`Coherent todos on http://localhost:${port}`);
