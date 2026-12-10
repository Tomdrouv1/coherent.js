/**
 * @name Server-driven partial updates
 * @category Features
 * @description Interactivity without shipping components: the server answers with partials, the client morphs them in.
 *
 * Every interaction below is rendered on the server. The browser loads one
 * small module, @coherent.js/client/partial, and no component code:
 *
 * - the like button POSTs and gets back the new count;
 * - the form adds a todo (appended) and updates the counter in one
 *   response, then clears itself (data-coherent-reset);
 * - the "recommendations" section is a server island: its fallback shows
 *   until the server streams it, and the fast "stock" partial arrives before
 *   the slow one in the same response;
 * - without JavaScript the form still works (a normal POST and redirect).
 *
 *   pnpm build && node examples/partial-updates.js
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  render,
  partial,
  isPartialRequest,
  renderPartialStream,
} from '@coherent.js/core';

const PORT = process.env.PORT ?? 3000;
const CLIENT_DIST = dirname(
  fileURLToPath(import.meta.resolve('@coherent.js/client/partial'))
);

// In-memory state, per process.
let likes = 0;
const todos = [{ id: 1, title: 'Render on the server' }];
let nextId = 2;

// --- Components: plain objects, used for the full page and for partials ---

const Likes = () => ({ span: { id: 'likes', text: String(likes) } });

const TodoItem = (todo) => ({
  li: { id: `todo-${todo.id}`, text: todo.title },
});

const TodoCount = () => ({
  p: {
    id: 'todo-count',
    text: `${todos.length} todo${todos.length === 1 ? '' : 's'}`,
  },
});

const TodoInput = () => ({
  input: {
    id: 'todo-title',
    name: 'title',
    placeholder: 'New todo',
    required: true,
  },
});

const Stock = () => ({
  p: { id: 'stock', text: `In stock: ${40 + Math.floor(Math.random() * 10)}` },
});

const Recommendations = () => ({
  section: {
    id: 'recs',
    children: [
      { h2: { text: 'Recommended for you' } },
      {
        ul: {
          children: ['Streaming', 'Morphing', 'Islands'].map((name) => ({
            li: { text: name },
          })),
        },
      },
    ],
  },
});

const Page = () => ({
  html: {
    lang: 'en',
    children: [
      {
        head: {
          children: [
            { meta: { charset: 'utf-8' } },
            { title: { text: 'Coherent.js partial updates' } },
            {
              style: {
                text: 'body{font:16px system-ui;max-width:40rem;margin:2rem auto}[aria-busy=true]{opacity:.5}',
              },
            },
          ],
        },
      },
      {
        body: {
          children: [
            { h1: { text: 'Partial updates' } },
            {
              button: {
                id: 'like',
                'data-coherent-post': '/like',
                children: ['♥ ', Likes()],
              },
            },
            {
              form: {
                id: 'todo-form',
                action: '/todos',
                method: 'post',
                'data-coherent-partial': true,
                'data-coherent-reset': true,
                children: [TodoInput(), { button: { text: 'Add' } }],
              },
            },
            TodoCount(),
            { ul: { id: 'todo-list', children: todos.map(TodoItem) } },
            { p: { id: 'stock', text: 'In stock: …' } },
            {
              section: {
                id: 'recs',
                'data-coherent-get': '/recs',
                'data-coherent-trigger': 'load',
                text: 'Loading recommendations…',
              },
            },
            {
              script: {
                type: 'module',
                html: "import { enablePartials } from '/client/partial.js'; enablePartials();",
              },
            },
          ],
        },
      },
    ],
  },
});

// --- Routes ---

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readForm(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  // Fetch's Response parses both urlencoded and multipart bodies.
  return new Response(Buffer.concat(chunks), {
    headers: { 'content-type': req.headers['content-type'] ?? '' },
  }).formData();
}

function sendHTML(res, html, status = 200) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    vary: 'Coherent-Partial',
  });
  res.end(html);
}

async function handle(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && pathname === '/') {
    return sendHTML(res, `<!DOCTYPE html>${render(Page())}`);
  }

  if (req.method === 'POST' && pathname === '/like') {
    likes++;
    return sendHTML(res, render(partial('likes', Likes())));
  }

  if (req.method === 'POST' && pathname === '/todos') {
    const title = String((await readForm(req)).get('title') ?? '').trim();
    if (title) todos.push({ id: nextId++, title });

    // No JavaScript: a plain form post, answered with a redirect.
    if (!isPartialRequest(req)) {
      res.writeHead(303, { location: '/' });
      return res.end();
    }
    const updates = [partial('todo-count', TodoCount())];
    if (title)
      updates.push(
        partial('todo-list', TodoItem(todos.at(-1)), { swap: 'append' })
      );
    return sendHTML(res, render(updates));
  }

  if (req.method === 'GET' && pathname === '/recs') {
    // Two partials in one streamed response, written as each one is ready.
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    for await (const html of renderPartialStream([
      sleep(600).then(() => partial('recs', Recommendations())),
      sleep(100).then(() => partial('stock', Stock())),
    ])) {
      res.write(html);
    }
    return res.end();
  }

  if (req.method === 'GET' && pathname.startsWith('/client/')) {
    const file = normalize(
      join(CLIENT_DIST, pathname.slice('/client/'.length))
    );
    if (file.startsWith(CLIENT_DIST + sep) && file.endsWith('.js')) {
      try {
        const body = await readFile(file);
        res.writeHead(200, {
          'content-type': 'text/javascript; charset=utf-8',
        });
        return res.end(body);
      } catch {
        // fall through to 404
      }
    }
  }

  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
}

const server = createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});

server.listen(PORT, () => {
  console.log(
    `Partial updates demo: http://localhost:${server.address().port}`
  );
});
