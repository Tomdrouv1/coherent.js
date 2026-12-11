/**
 * What turned the prototype into a package: stricter definition checks, a
 * request body cap that holds without Content-Length, page titles on partial
 * navigation, error reporting, and the manifest as validated data.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import {
  createApp,
  session,
  memoryStore,
  validateManifest,
  manifestSchema,
  httpError,
  TITLE_HEADER,
} from '@coherent.js/app';
import { toNodeHandler } from '@coherent.js/app/node';
import { createTodoApp } from '../demo/app.js';
import { createMemoryDb } from '../demo/db.js';

const view = () => ({ p: { text: 'ok' } });
const post = (app, path, init) =>
  app.fetch(
    new Request(`http://localhost${path}`, {
      method: 'POST',
      ...init,
      headers: { origin: 'http://localhost', ...init.headers },
    })
  );

describe('definition checks', () => {
  const cases = [
    [
      { routes: [{ path: '/', view, meta: { at: new Date() } }] },
      /meta must be a plain JSON object/,
    ],
    [
      { routes: [{ path: '/', view, meta: { title: 3 } }] },
      /meta.title must be a string/,
    ],
    [
      {
        routes: [
          {
            path: '/todos/:id',
            view,
            params: { type: 'object', properties: { idd: { type: 'number' } } },
          },
        ],
      },
      /params describes "idd", which the path does not have/,
    ],
    [
      {
        routes: [
          {
            path: '/',
            action: () => null,
            input: { type: 'object', properties: { a: { pattern: /x/ } } },
          },
        ],
      },
      /input must be plain JSON/,
    ],
    [
      {
        routes: [
          { path: '/todos/:id', view },
          { path: '/todos/:slug', view },
        ],
      },
      /\/todos\/:slug matches the same URLs as \/todos\/:id/,
    ],
    [
      { origin: 'https://example.com/', routes: [{ path: '/', view }] },
      /origin must be an origin/,
    ],
    [{ maxBodySize: -1, routes: [{ path: '/', view }] }, /maxBodySize/],
    [
      { onError: 'log', routes: [{ path: '/', view }] },
      /onError must be a function/,
    ],
  ];
  it.each(cases)('%#: %s', (definition, message) => {
    expect(() => createApp(definition)).toThrow(message);
  });

  it('app.match() tells which paths the app answers', () => {
    const app = createApp({ routes: [{ path: '/todos/:id', view }] });
    expect(app.match('/todos/3')).toBe(true);
    expect(app.match('/elsewhere')).toBe(false);
  });
});

describe('request body cap', () => {
  const app = createApp({
    maxBodySize: 64,
    routes: [
      {
        path: '/',
        view: ({ result }) => ({ p: { text: JSON.stringify(result ?? null) } }),
        action: ({ input }) => input,
      },
    ],
  });

  // A stream body has no Content-Length: the cap must hold anyway.
  const streamed = (text) =>
    new ReadableStream({
      start(controller) {
        for (const chunk of text.match(/.{1,16}/gs)) {
          controller.enqueue(new TextEncoder().encode(chunk));
        }
        controller.close();
      },
    });

  it('refuses a chunked body over the limit with 413', async () => {
    const response = await post(app, '/', {
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: streamed(`name=${'a'.repeat(100)}`),
      duplex: 'half',
    });
    expect(response.status).toBe(413);
  });

  it('refuses a declared Content-Length over the limit before reading', async () => {
    const response = await post(app, '/', {
      headers: {
        'content-type': 'application/json',
        'content-length': '1000',
      },
      body: '{}',
    });
    expect(response.status).toBe(413);
  });

  it('reads a chunked body under the limit', async () => {
    const response = await post(app, '/', {
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: streamed('name=ada&tag=a&tag=b'),
      duplex: 'half',
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain(
      JSON.stringify({ name: 'ada', tag: ['a', 'b'] }).replace(/"/g, '&quot;')
    );
  });

  it('treats a JSON array or scalar as an empty object', async () => {
    const response = await post(app, '/', {
      headers: { 'content-type': 'application/json' },
      body: '[1,2]',
    });
    expect(await response.text()).toContain('{}');
  });

  it('answers 400 to a malformed multipart body', async () => {
    const response = await post(app, '/', {
      headers: { 'content-type': 'multipart/form-data; boundary=x' },
      body: 'not multipart',
    });
    expect(response.status).toBe(400);
  });
});

describe('page titles', () => {
  const app = createApp({
    routes: [
      { path: '/', meta: { title: 'Home' }, view },
      {
        path: '/items/:name',
        meta: { title: 'Item' },
        load: (ctx) => {
          ctx.title = `Item ${ctx.params.name} – Café`;
          return {};
        },
        view,
      },
      {
        path: '/broken',
        meta: { title: 'Broken' },
        load: () => {
          throw httpError(404, 'No such page');
        },
        view,
      },
    ],
    error: ({ error }) => ({ p: { text: error.message } }),
  });

  it('puts meta.title in the default <head>', async () => {
    const html = await (
      await app.fetch(new Request('http://localhost/'))
    ).text();
    expect(html).toContain('<title>Home</title>');
  });

  it('lets load() set ctx.title, and sends it URI-encoded on partial requests', async () => {
    const response = await app.fetch(
      new Request('http://localhost/items/7', {
        headers: { 'coherent-partial': '1' },
      })
    );
    expect(decodeURIComponent(response.headers.get(TITLE_HEADER))).toBe(
      'Item 7 – Café'
    );
  });

  it('does not keep the failed page title on the error page', async () => {
    const response = await app.fetch(
      new Request('http://localhost/broken', {
        headers: { 'coherent-partial': '1' },
      })
    );
    expect(response.status).toBe(404);
    expect(response.headers.has(TITLE_HEADER)).toBe(false);
  });
});

describe('onError', () => {
  it('receives 5xx errors with the ctx, not 4xx, and its own failure is ignored', async () => {
    const onError = vi.fn(() => {
      throw new Error('reporter down');
    });
    const app = createApp({
      onError,
      routes: [
        {
          path: '/boom',
          load: () => {
            throw new Error('database down');
          },
          view,
        },
      ],
    });
    const boom = await app.fetch(new Request('http://localhost/boom'));
    expect(boom.status).toBe(500);
    expect(await boom.text()).not.toContain('database down');
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toBe('database down');
    expect(onError.mock.calls[0][1].url.pathname).toBe('/boom');

    const missing = await app.fetch(new Request('http://localhost/nope'));
    expect(missing.status).toBe(404);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

describe('manifest', () => {
  it("the demo's manifest is valid against the published schema", () => {
    const app = createTodoApp({ db: createMemoryDb(), secret: 's'.repeat(32) });
    const manifest = app.manifest();
    expect(manifest.coherent).toBe(manifestSchema.properties.coherent.const);
    expect(validateManifest(manifest)).toEqual({ valid: true, errors: [] });
  });

  it('ships the same schema as a JSON file', () => {
    const file = JSON.parse(
      readFileSync(
        new URL('../schema/app-manifest.schema.json', import.meta.url),
        'utf8'
      )
    );
    expect(file).toEqual(manifestSchema);
  });

  it('includes the configured origin', () => {
    const app = createApp({
      origin: 'https://todo.example',
      routes: [{ path: '/', view }],
    });
    expect(app.manifest().origin).toBe('https://todo.example');
  });

  it('reports what createApp() would refuse, with where it is', () => {
    const { valid, errors } = validateManifest({
      coherent: 'app/3.0',
      routes: [
        { path: '/todos/:id', methods: ['GET'] },
        {
          path: '/todos/:slug',
          methods: ['GET', 'GET'],
          params: { type: 'object', properties: { id: {} } },
          input: { type: 'object' },
        },
        { path: '/x/:a/:a', methods: ['POST'] },
      ],
    });
    expect(valid).toBe(false);
    expect(errors).toEqual([
      { path: 'routes[1].path', message: 'matches the same URLs as routes[0]' },
      {
        path: 'routes[1].params',
        message: 'describes "id", which the path does not have',
      },
      { path: 'routes[1].methods', message: 'lists a method twice' },
      {
        path: 'routes[1].input',
        message: 'input needs POST (a route with an action)',
      },
      { path: 'routes[2].path', message: 'parameter "a" appears twice' },
    ]);
  });

  it('reports schema errors first', () => {
    const { valid, errors } = validateManifest({
      coherent: 'app/2',
      routes: [{ path: 'todos', methods: ['PUT'] }],
    });
    expect(valid).toBe(false);
    expect(errors.map((e) => e.path)).toEqual([
      'coherent',
      'routes[0].path',
      'routes[0].methods[0]',
    ]);
  });
});

describe('session() options', () => {
  it('refuses a broken configuration', () => {
    const secret = 'x'.repeat(32);
    expect(() => session({ secret, store: {} })).toThrow(/store must have/);
    expect(() => session({ secret, cookie: 'a b' })).toThrow(/cookie name/);
    expect(() => session({ secret, maxAge: 0 })).toThrow(/maxAge/);
    expect(() => session({ secret, sameSite: 'None' })).toThrow(/sameSite/);
  });

  it('honours sameSite and a forced secure flag on http', async () => {
    const app = createApp({
      middleware: [
        session({
          secret: 'x'.repeat(32),
          store: memoryStore(),
          sameSite: 'Strict',
          secure: true,
        }),
      ],
      routes: [
        {
          path: '/',
          view: ({ session: s }) => {
            s.set('a', 1);
            return view();
          },
        },
      ],
    });
    const response = await app.fetch(new Request('http://localhost/'));
    const attributes = response.headers.get('set-cookie').split('; ');
    expect(attributes).toContain('SameSite=Strict');
    expect(attributes).toContain('Secure');
    expect(attributes.some((a) => a.startsWith('Max-Age='))).toBe(true);
  });
});

describe('toNodeHandler()', () => {
  let server;
  afterEach(() => server?.close());

  const listen = async (handler) => {
    server = createServer(handler);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return `http://127.0.0.1:${server.address().port}`;
  };

  it('answers its routes and hands other paths to next(), like Express', async () => {
    const app = createApp({
      routes: [
        { path: '/new', view: () => ({ p: { text: 'from coherent' } }) },
        {
          path: '/fail',
          load: () => {
            throw new Error('x');
          },
          view,
        },
      ],
      onError: () => {},
    });
    const handler = toNodeHandler(app);
    const base = await listen((req, res) =>
      handler(req, res, (error) => {
        res.writeHead(error ? 599 : 200);
        res.end(error ? 'next(error)' : 'from the old server');
      })
    );

    expect(await (await fetch(`${base}/new`)).text()).toContain(
      'from coherent'
    );
    expect(await (await fetch(`${base}/old`)).text()).toBe(
      'from the old server'
    );
    // The app's own error page, not next(error): the app handled it.
    expect((await fetch(`${base}/fail`)).status).toBe(500);
  });

  it('answers unmatched paths itself (404) with fallthrough: false', async () => {
    const app = createApp({ routes: [{ path: '/', view }] });
    const handler = toNodeHandler(app, { fallthrough: false });
    const base = await listen((req, res) =>
      handler(req, res, () => res.end('next'))
    );
    expect((await fetch(`${base}/other`)).status).toBe(404);
  });
});
