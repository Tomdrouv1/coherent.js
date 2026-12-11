import { describe, it, expect, vi } from 'vitest';
import {
  createApp,
  redirect,
  json,
  fail,
  httpError,
  session,
  memoryStore,
} from '@coherent.js/app';

const get = (app, path, headers = {}) =>
  app.fetch(new Request(`http://localhost${path}`, { headers }));
const post = (app, path, body, headers = {}) =>
  app.fetch(
    new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: {
        origin: 'http://localhost',
        'content-type': 'application/x-www-form-urlencoded',
        ...headers,
      },
      body: new URLSearchParams(body).toString(),
    })
  );

describe('createApp() checks the definition', () => {
  const cases = [
    [{}, /routes must be a non-empty array/],
    [{ routes: [], extra: 1 }, /unknown key "extra"/],
    [
      { routes: [{ path: 'x', view: () => null }] },
      /path must be a string starting with/,
    ],
    [{ routes: [{ path: '/' }] }, /needs a view, a load, an action or events/],
    [{ routes: [{ path: '/', view: 'nope' }] }, /view must be a function/],
    [
      { routes: [{ path: '/', view: () => null, input: {} }] },
      /input without an action/,
    ],
    [
      { routes: [{ path: '/', view: () => null, lod: () => null }] },
      /unknown key "lod"/,
    ],
    [{ routes: [{ path: '/:a/:a', view: () => null }] }, /appears twice/],
    [
      {
        routes: [
          { path: '/', view: () => null },
          { path: '/', action: () => null },
        ],
      },
      /matches the same URLs as \//,
    ],
  ];
  it.each(cases)('%j', (definition, message) => {
    expect(() => createApp(definition)).toThrow(message);
  });
});

describe('routing', () => {
  const app = createApp({
    routes: [
      {
        path: '/items/:id',
        view: ({ params }) => ({ p: { text: `item ${params.id}` } }),
      },
      { path: '/items/new', view: () => ({ p: { text: 'new item form' } }) },
      { path: '/only-post', action: () => redirect('/') },
      { path: '/api/ping', load: () => json({ pong: true }) },
    ],
  });

  it('prefers static segments over parameters', async () => {
    expect(await (await get(app, '/items/new')).text()).toContain(
      'new item form'
    );
    expect(await (await get(app, '/items/42')).text()).toContain('item 42');
  });

  it('answers 404 and 405 with Allow', async () => {
    expect((await get(app, '/nope')).status).toBe(404);
    const res = await get(app, '/only-post');
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
  });

  it('lets a load without a view answer with any Response', async () => {
    const res = await get(app, '/api/ping');
    expect(await res.json()).toEqual({ pong: true });
  });

  it('coerces and validates params', async () => {
    const typed = createApp({
      routes: [
        {
          path: '/n/:n',
          params: { type: 'object', properties: { n: { type: 'integer' } } },
          view: ({ params }) => ({ p: { text: typeof params.n } }),
        },
      ],
    });
    expect(await (await get(typed, '/n/3')).text()).toContain('<p>number</p>');
    expect((await get(typed, '/n/x')).status).toBe(404);
  });
});

describe('actions', () => {
  const action = vi.fn(({ input }) => ({ saved: input }));
  const app = createApp({
    routes: [
      {
        path: '/form',
        view: ({ form, result }) => ({
          div: {
            children: [
              { p: { id: 'errors', text: JSON.stringify(form.errors) } },
              { p: { id: 'result', text: JSON.stringify(result ?? null) } },
            ],
          },
        }),
        input: {
          type: 'object',
          required: ['age'],
          properties: { age: { type: 'integer', minimum: 18 } },
        },
        action,
      },
      {
        path: '/rule',
        view: ({ form }) => ({ p: { text: form.errors._form ?? 'ok' } }),
        action: () => fail(409, { message: 'Already taken' }),
      },
    ],
  });

  it('coerces form strings, strips unknown fields, and passes data back to the view', async () => {
    const res = await post(app, '/form', { age: '30', isAdmin: 'true' });
    expect(res.status).toBe(200);
    expect(action).toHaveBeenCalledOnce();
    expect(action.mock.calls[0][0].input).toEqual({ age: 30 });
    expect(await res.text()).toContain(
      '{&quot;saved&quot;:{&quot;age&quot;:30}}'
    );
  });

  it('does not call the action when the input is invalid', async () => {
    action.mockClear();
    const res = await post(app, '/form', { age: '12' });
    expect(res.status).toBe(422);
    expect(action).not.toHaveBeenCalled();
    expect(await res.text()).toContain('age');
  });

  it('renders fail() like a validation failure, with its status', async () => {
    const res = await post(app, '/rule', {});
    expect(res.status).toBe(409);
    expect(await res.text()).toContain('Already taken');
  });

  it('refuses form posts without a matching Origin', async () => {
    expect(
      (await post(app, '/form', { age: '30' }, { origin: 'null' })).status
    ).toBe(403);
  });

  it('refuses bodies over 1 MB by their declared length', async () => {
    const res = await post(
      app,
      '/form',
      { age: '30' },
      { 'content-length': String(2 * 1024 * 1024) }
    );
    expect(res.status).toBe(413);
  });

  it('reads JSON bodies too', async () => {
    const res = await app.fetch(
      new Request('http://localhost/form', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ age: 40 }),
      })
    );
    expect(res.status).toBe(200);
  });
});

describe('load() when an action shows the page again', () => {
  // The view of a refused form still needs what load returns (the list next
  // to the "add" form), so load runs again, as SvelteKit and Remix do. A load
  // that only redirects GETs has to tell the two apart by ctx.method.
  const load = vi.fn(({ method, form }) => ({
    todos: ['milk'],
    seen: { method, refused: Object.keys(form?.errors ?? {}).length > 0 },
  }));
  const app = createApp({
    routes: [
      {
        path: '/todos',
        load,
        view: ({ data, form }) => ({
          div: {
            children: [
              {
                ul: { children: data.todos.map((text) => ({ li: { text } })) },
              },
              { p: { id: 'error', text: form.errors._form ?? '' } },
            ],
          },
        }),
        action: () => fail(400, { message: 'List is full' }),
      },
      {
        path: '/contact',
        load: (ctx) =>
          ctx.method === 'POST' ? {} : redirect('/en/contact', 302),
        view: ({ form }) => ({ p: { text: form.errors._form ?? 'sent' } }),
        action: () => fail(400, { message: 'Message is empty' }),
      },
    ],
  });

  it('runs load after fail(), with the refused form already in ctx', async () => {
    load.mockClear();
    const res = await post(app, '/todos', {});
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain('<li>milk</li>');
    expect(text).toContain('List is full');
    expect(load).toHaveBeenCalledOnce();
    expect(load.mock.results[0].value.seen).toEqual({
      method: 'POST',
      refused: true,
    });
  });

  it('keeps the errors of a route whose load redirects only GETs', async () => {
    expect((await get(app, '/contact')).status).toBe(302);
    const res = await post(app, '/contact', {});
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Message is empty');
  });
});

describe('Vary', () => {
  const app = createApp({
    routes: [
      {
        path: '/cookie',
        load: (ctx) => {
          ctx.headers.set('vary', 'Cookie');
          return {};
        },
        view: () => ({ p: { text: 'hi' } }),
      },
      {
        path: '/twice',
        load: (ctx) => {
          ctx.headers.set('vary', 'coherent-partial, Accept-Language');
          return {};
        },
        view: () => null,
      },
      {
        path: '/star',
        load: (ctx) => {
          ctx.headers.set('vary', '*');
          return {};
        },
        view: () => null,
      },
      {
        path: '/away',
        load: (ctx) => {
          ctx.headers.set('vary', 'Cookie');
          return redirect('/cookie', 302);
        },
      },
    ],
  });

  it("adds a route's Vary to the framework's instead of replacing it", async () => {
    const res = await get(app, '/cookie');
    expect(res.headers.get('vary')).toBe('Coherent-Partial, Cookie');
    const partial = await get(app, '/cookie', { 'coherent-partial': '1' });
    expect(partial.headers.get('vary')).toBe('Coherent-Partial, Cookie');
  });

  it('lists a field once whatever its case', async () => {
    expect((await get(app, '/twice')).headers.get('vary')).toBe(
      'Coherent-Partial, Accept-Language'
    );
  });

  it('keeps * alone, since it already covers every field', async () => {
    expect((await get(app, '/star')).headers.get('vary')).toBe('*');
  });

  it("keeps a redirect's own Vary when it is followed for a partial request", async () => {
    const res = await get(app, '/away', { 'coherent-partial': '1' });
    expect(res.headers.get('coherent-location')).toBe('/cookie');
    expect(res.headers.get('vary')).toBe('Coherent-Partial, Cookie');
  });
});

describe('errors, layout and middleware', () => {
  it('renders the error view in the layout and hides 500 details', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createApp({
      layout: ({ children }) => ({
        html: { children: [{ head: {} }, { body: { children } }] },
      }),
      error: ({ error }) => ({
        h1: { text: `${error.status}: ${error.message}` },
      }),
      routes: [
        {
          path: '/boom',
          view: () => {
            throw new Error('database password is hunter2');
          },
        },
        { path: '/gone', load: () => httpError(410, 'This page is gone') },
      ],
    });
    const boom = await (await get(app, '/boom')).text();
    expect(boom).toContain('500: Something went wrong');
    expect(boom).not.toContain('hunter2');
    expect(spy).toHaveBeenCalled();
    const gone = await get(app, '/gone');
    expect(gone.status).toBe(410);
    expect(await gone.text()).toContain('This page is gone');
  });

  it('runs app then route middleware around the handler, onion-style', async () => {
    const order = [];
    const mw = (name) => async (ctx, next) => {
      order.push(`${name} in`);
      const res = await next();
      order.push(`${name} out`);
      return res;
    };
    const app = createApp({
      middleware: [mw('app')],
      routes: [
        {
          path: '/',
          middleware: [mw('route')],
          view: () => {
            order.push('view');
            return null;
          },
        },
      ],
    });
    await get(app, '/');
    expect(order).toEqual([
      'app in',
      'route in',
      'view',
      'route out',
      'app out',
    ]);
  });

  it('sends only the body content as one partial to partial requests', async () => {
    const app = createApp({
      routes: [{ path: '/', view: () => ({ p: { text: 'hi' } }) }],
    });
    const text = await (
      await get(app, '/', { 'coherent-partial': '1' })
    ).text();
    expect(text).toBe(
      '<template data-coherent-target="coherent-body" data-coherent-swap="inner"><p>hi</p></template>'
    );
  });
});

describe('session()', () => {
  const secret = 'x'.repeat(32);
  const counter = createApp({
    middleware: [session({ secret, store: memoryStore() })],
    routes: [
      {
        path: '/',
        view: ({ session }) => {
          const n = (session.get('n') ?? 0) + 1;
          session.set('n', n);
          return { p: { text: String(n) } };
        },
      },
    ],
  });

  it('keeps data across requests through a signed cookie', async () => {
    const first = await get(counter, '/');
    const cookie = first.headers.get('set-cookie');
    expect(cookie).toMatch(/HttpOnly; SameSite=Lax/);
    const pair = cookie.split(';')[0];
    expect(await (await get(counter, '/', { cookie: pair })).text()).toContain(
      '<p>2</p>'
    );
  });

  it('starts over when the cookie is tampered with', async () => {
    const pair = (await get(counter, '/')).headers
      .get('set-cookie')
      .split(';')[0];
    const forged = pair.slice(0, -2) + (pair.endsWith('AA') ? 'BB' : 'AA');
    expect(
      await (await get(counter, '/', { cookie: forged })).text()
    ).toContain('<p>1</p>');
  });

  it('refuses a short secret', () => {
    expect(() => session({ secret: 'short' })).toThrow(/32\+ characters/);
  });
});
