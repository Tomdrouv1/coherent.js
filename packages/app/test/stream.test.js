/**
 * Responses that keep going: ctx.defer() streams slow parts of a page after
 * it, and a route's `events` generator streams server-sent events.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import {
  createApp,
  channel,
  partial,
  requireUser,
  validateManifest,
  DEFER_SCRIPT_HASH,
  isCrawler,
  TITLE_HEADER,
} from '@coherent.js/app';
import { toNodeHandler } from '@coherent.js/app/node';
import { DEFER_SCRIPT, formatEvent } from '../src/stream.js';

const get = (app, path, headers = {}) =>
  app.fetch(new Request(`http://localhost${path}`, { headers }));

/** Read a streamed body chunk by chunk, as text. */
async function chunks(response) {
  const out = [];
  const decoder = new TextDecoder();
  for await (const chunk of response.body) out.push(decoder.decode(chunk));
  return out;
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ctx.defer()', () => {
  function productApp(slow, fast, options = {}) {
    return createApp({
      onError: options.onError ?? (() => {}),
      ...(options.isCrawler && { isCrawler: options.isCrawler }),
      routes: [
        {
          path: '/',
          meta: { title: 'Product' },
          load: () => ({ slow: slow.promise, fast: fast.promise }),
          view: (ctx) => ({
            main: {
              children: [
                { h1: { text: 'Product' } },
                ctx.defer(ctx.data.slow, (v) => ({ p: { text: v } }), {
                  fallback: { p: { text: 'Loading slow…' } },
                  error: { p: { text: 'Slow failed' } },
                }),
                ctx.defer(ctx.data.fast, (v) => ({ p: { text: v } }), {
                  fallback: 'Loading fast…',
                  tag: 'section',
                }),
              ],
            },
          }),
        },
      ],
    });
  }

  it('sends the page with fallbacks at once, then each part as it settles', async () => {
    const slow = deferred();
    const fast = deferred();
    const response = await get(productApp(slow, fast), '/');
    expect(response.status).toBe(200);
    expect(response.headers.get('x-accel-buffering')).toBe('no');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const read = async () => decoder.decode((await reader.read()).value);

    const head = await read();
    expect(head).toContain('<h1>Product</h1>');
    expect(head).toContain(
      '<div id="coherent-defer-1"><?start name="coherent-defer-1"><p>Loading slow…</p><?end></div>'
    );
    expect(head).toContain(
      '<section id="coherent-defer-2"><?start name="coherent-defer-2">Loading fast…<?end></section>'
    );
    expect(head).not.toContain('</body>');

    fast.resolve('Fast ready');
    const first = await read();
    expect(first).toBe(
      '<template for="coherent-defer-2"><p>Fast ready</p></template>' +
        `<script>${DEFER_SCRIPT}</script>`
    );

    slow.resolve('Slow ready');
    expect(await read()).toContain('<p>Slow ready</p>');
    expect(await read()).toBe('</body></html>');
    expect((await reader.read()).done).toBe(true);
  });

  it('reports a failed part and renders its error option, without breaking the page', async () => {
    const onError = vi.fn();
    const slow = deferred();
    const fast = deferred();
    slow.reject(new Error('reviews service down'));
    fast.resolve('ok');
    const html = (
      await chunks(await get(productApp(slow, fast, { onError }), '/'))
    ).join('');
    expect(html).toContain('<p>Slow failed</p>');
    expect(html).toContain('<p>ok</p>');
    expect(html.endsWith('</body></html>')).toBe(true);
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0][0].message).toBe('reviews service down');
  });

  it('keeps a promise that load() returned and that rejects before the view runs handled', async () => {
    // Vitest fails the run on an unhandled rejection.
    const app = createApp({
      onError: () => {},
      routes: [
        {
          path: '/',
          load: async () => {
            const broken = Promise.reject(new Error('early'));
            return { broken };
          },
          view: (ctx) =>
            ctx.defer(ctx.data.broken, () => 'never', { error: 'gone' }),
        },
      ],
    });
    const response = await get(app, '/');
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('gone');
  });

  it('sends partials without the inline script on a partial navigation', async () => {
    const slow = deferred();
    const fast = deferred();
    slow.resolve('S');
    fast.resolve('F');
    const response = await get(productApp(slow, fast), '/', {
      'coherent-partial': '1',
    });
    expect(response.headers.get(TITLE_HEADER)).toBe('Product');
    const html = (await chunks(response)).join('');
    expect(
      html.startsWith('<template data-coherent-target="coherent-body"')
    ).toBe(true);
    expect(html).toContain('data-coherent-target="coherent-defer-1"');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('</body>');
  });

  it('streams parts that a deferred view defers in turn', async () => {
    const app = createApp({
      routes: [
        {
          path: '/',
          view: (ctx) =>
            ctx.defer(Promise.resolve('outer'), (v) => ({
              div: {
                children: [
                  { p: { text: v } },
                  ctx.defer(Promise.resolve('inner'), (w) => ({
                    p: { text: w },
                  })),
                ],
              },
            })),
        },
      ],
    });
    const html = (await chunks(await get(app, '/'))).join('');
    expect(html).toContain('id="coherent-defer-2"');
    expect(html).toContain(
      '<template for="coherent-defer-2"><p>inner</p></template>'
    );
  });

  it('renders deferred parts in place for crawlers, nested ones too', async () => {
    const slow = deferred();
    const fast = deferred();
    setTimeout(() => slow.resolve('Slow ready'), 20);
    fast.resolve('Fast ready');
    const nested = createApp({
      routes: [
        {
          path: '/',
          load: () => ({ outer: Promise.resolve('outer') }),
          view: (ctx) =>
            ctx.defer(ctx.data.outer, (v) => ({
              div: {
                children: [
                  { p: { text: v } },
                  ctx.defer(
                    ctx.data.outer.then(() => 'inner'),
                    (w) => ({
                      p: { text: w },
                    })
                  ),
                ],
              },
            })),
        },
      ],
    });
    const bot = {
      'user-agent':
        'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    };

    const response = await get(productApp(slow, fast), '/', bot);
    expect(response.headers.get('x-accel-buffering')).toBeNull();
    const html = await response.text();
    expect(html).toContain('<p>Slow ready</p>');
    expect(html).toContain('<p>Fast ready</p>');
    expect(html).not.toContain('Loading');
    expect(html).not.toContain('<template');
    expect(html).not.toContain('<script>');

    // The inner promise is a new one on every run of the view: after the
    // passes run out it is streamed as usual, not lost.
    const tree = (await chunks(await get(nested, '/', bot))).join('');
    expect(tree).toContain('<p>outer</p>');
    expect(tree).toContain('<p>inner</p>');
  });

  it('isCrawler() knows crawlers by user agent', () => {
    const ua = (agent) =>
      isCrawler(
        new Request('https://x/', { headers: { 'user-agent': agent } })
      );
    for (const agent of [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (compatible; bingbot/2.0)',
      'Slackbot-LinkExpanding 1.0',
      'facebookexternalhit/1.1',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)',
      'Mozilla/5.0 (Linux; Android 11) Chrome-Lighthouse',
    ]) {
      expect(ua(agent), agent).toBe(true);
    }
    for (const agent of [
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0 Safari/537.36',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1',
      '',
    ]) {
      expect(ua(agent), agent).toBe(false);
    }
  });

  it('lets createApp({ isCrawler }) decide who waits', async () => {
    const slow = deferred();
    const fast = deferred();
    slow.resolve('S');
    fast.resolve('F');
    const app = productApp(slow, fast, {
      isCrawler: (request) => request.headers.get('x-prerender') === '1',
    });
    expect(
      await (await get(app, '/', { 'x-prerender': '1' })).text()
    ).not.toContain('<template');
    const browser = await get(app, '/', {
      'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)',
    });
    expect((await chunks(browser)).join('')).toContain('<template for=');
    expect(() =>
      createApp({ routes: [{ path: '/', view: () => 'x' }], isCrawler: 1 })
    ).toThrow(/isCrawler must be a function/);
  });

  it('is a plain string response when nothing is deferred', async () => {
    const app = createApp({
      routes: [{ path: '/', view: () => ({ p: { text: 'x' } }) }],
    });
    const response = await get(app, '/');
    expect(response.headers.get('x-accel-buffering')).toBeNull();
    expect(await response.text()).toContain('<p>x</p>');
  });

  it('checks its arguments', async () => {
    const app = (view) =>
      createApp({ onError: () => {}, routes: [{ path: '/', view }] });
    expect(
      (
        await get(
          app((ctx) => ctx.defer(Promise.resolve(1))),
          '/'
        )
      ).status
    ).toBe(500);
    expect(
      (
        await get(
          app((ctx) =>
            ctx.defer(Promise.resolve(1), () => 'x', { tag: 'div onload=x' })
          ),
          '/'
        )
      ).status
    ).toBe(500);
  });

  it('publishes the hash of its inline script for a Content-Security-Policy', () => {
    const hash = createHash('sha256').update(DEFER_SCRIPT).digest('base64');
    expect(DEFER_SCRIPT_HASH).toBe(`'sha256-${hash}'`);
  });
});

const sse = { accept: 'text/event-stream' };

describe('events', () => {
  it('streams what the generator yields as server-sent events', async () => {
    const app = createApp({
      routes: [
        {
          path: '/clock',
          events: async function* () {
            yield 'hello';
            yield { event: 'tick', id: 7, data: { n: 1 } };
            yield partial('count', { span: { text: '2' } });
          },
        },
      ],
    });
    const response = await get(app, '/clock');
    expect(response.headers.get('content-type')).toBe(
      'text/event-stream; charset=utf-8'
    );
    expect(response.headers.get('cache-control')).toBe('no-cache');
    expect((await chunks(response)).join('')).toBe(
      ': connected\n\n' +
        'data: hello\n\n' +
        'event: tick\nid: 7\ndata: {"n":1}\n\n' +
        'event: partial\ndata: <template data-coherent-target="count" data-coherent-swap="morph"><span>2</span></template>\n\n'
    );
  });

  it('splits multi-line data and refuses line breaks in names and ids', () => {
    expect(formatEvent('a\nb')).toBe('data: a\ndata: b\n\n');
    expect(formatEvent({ data: 'x', retry: 3000 })).toBe(
      'retry: 3000\ndata: x\n\n'
    );
    expect(() => formatEvent({ event: 'a\nb', data: 1 })).toThrow(/line break/);
    expect(() => formatEvent(42)).toThrow(/must yield/);
  });

  it('serves the page and its events from the same URL, by Accept', async () => {
    const app = createApp({
      routes: [
        {
          path: '/todos',
          view: () => ({ ul: { id: 'todos' } }),
          events: async function* () {
            yield 'update';
          },
        },
      ],
    });
    expect(await (await get(app, '/todos')).text()).toContain(
      '<ul id="todos"></ul>'
    );
    expect((await chunks(await get(app, '/todos', sse))).join('')).toContain(
      'data: update'
    );
    const head = await app.fetch(
      new Request('http://localhost/todos', { method: 'HEAD', headers: sse })
    );
    expect(head.headers.get('content-type')).toContain('text/event-stream');
    expect(head.body).toBeNull();
  });

  it('runs middleware first, so requireUser() protects a stream', async () => {
    const app = createApp({
      routes: [
        {
          path: '/private',
          middleware: [requireUser()],
          events: async function* () {
            yield 'secret';
          },
        },
      ],
    });
    const response = await get(app, '/private', sse);
    expect(response.status).toBe(303);
  });

  it('aborts ctx.signal and ends the subscription when the client goes away', async () => {
    const todos = channel();
    let signal;
    const app = createApp({
      routes: [
        {
          path: '/todos',
          events: async function* (ctx) {
            signal = ctx.signal;
            for await (const todo of todos.subscribe(ctx.signal)) {
              yield { data: todo };
            }
          },
        },
      ],
    });
    const response = await get(app, '/todos', sse);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    expect(decoder.decode((await reader.read()).value)).toBe(': connected\n\n');
    await vi.waitFor(() => expect(todos.size).toBe(1));

    todos.publish('milk');
    expect(decoder.decode((await reader.read()).value)).toBe('data: milk\n\n');

    await reader.cancel();
    expect(signal.aborted).toBe(true);
    expect(todos.size).toBe(0);
  });

  it('reports an error thrown by the generator and closes the stream', async () => {
    const onError = vi.fn();
    const app = createApp({
      onError,
      routes: [
        {
          path: '/boom',
          events: async function* () {
            yield 'first';
            throw new Error('feed broke');
          },
        },
      ],
    });
    const text = (await chunks(await get(app, '/boom'))).join('');
    expect(text).toContain('data: first');
    expect(onError).toHaveBeenCalledOnce();
  });

  it('answers 500 when events does not return an async iterable', async () => {
    const app = createApp({
      onError: () => {},
      routes: [{ path: '/bad', events: () => ['not', 'async'] }],
    });
    expect((await get(app, '/bad')).status).toBe(500);
  });

  it('is listed in the manifest, which the schema accepts', () => {
    const app = createApp({
      routes: [
        { path: '/feed', events: async function* () {} },
        { path: '/', view: () => 'home' },
      ],
    });
    const manifest = app.manifest();
    expect(manifest.routes[1]).toEqual({
      path: '/feed',
      methods: ['GET'],
      events: true,
    });
    expect(validateManifest(manifest).valid).toBe(true);
    expect(
      validateManifest({
        coherent: 'app/3.0',
        routes: [{ path: '/feed', methods: ['POST'], events: true }],
      }).errors
    ).toEqual([{ path: 'routes[0].events', message: 'events needs GET' }]);
  });
});

describe('channel()', () => {
  it('drops the oldest messages of a slow subscriber past its buffer', async () => {
    const c = channel({ buffer: 2 });
    const controller = new globalThis.AbortController();
    const iterator = c.subscribe(controller.signal)[Symbol.asyncIterator]();
    c.publish(1);
    c.publish(2);
    c.publish(3);
    expect((await iterator.next()).value).toBe(2);
    expect((await iterator.next()).value).toBe(3);
    controller.abort();
    expect((await iterator.next()).done).toBe(true);
    expect(c.size).toBe(0);
  });

  it('ends at once for an aborted signal and checks its buffer', async () => {
    const iterator = channel()
      .subscribe(globalThis.AbortSignal.abort())
      [Symbol.asyncIterator]();
    expect((await iterator.next()).done).toBe(true);
    expect(() => channel({ buffer: 0 })).toThrow(/positive integer/);
  });
});

describe('event streams on node:http', () => {
  let server;
  afterEach(() => server?.close());

  it('aborts ctx.signal when the browser closes the connection', async () => {
    const aborted = deferred();
    const app = createApp({
      routes: [
        {
          path: '/live',
          events: async function* (ctx) {
            ctx.signal.addEventListener('abort', () => aborted.resolve(true));
            yield 'hi';
            await new Promise(() => {}); // waits forever, like an idle feed
          },
        },
      ],
    });
    server = createServer(toNodeHandler(app));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const controller = new globalThis.AbortController();
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/live`,
      { headers: sse, signal: controller.signal }
    );
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    while (!text.includes('data: hi')) {
      text += decoder.decode((await reader.read()).value);
    }
    controller.abort();
    expect(await aborted.promise).toBe(true);
  });
});
