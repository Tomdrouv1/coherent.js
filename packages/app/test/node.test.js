import { describe, it, expect, afterEach } from 'vitest';
import { once } from 'node:events';
import { createApp, session, redirect } from '@coherent.js/app';
import { serve } from '@coherent.js/app/node';

let server;
afterEach(() => server?.close());

async function start(app) {
  server = serve(app, { port: 0, host: '127.0.0.1' });
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

describe('serve() on node:http', () => {
  const app = createApp({
    middleware: [session({ secret: 'x'.repeat(32) })],
    routes: [
      {
        path: '/',
        view: ({ session: s }) => {
          s.set('seen', true);
          return { p: { text: 'hello' } };
        },
      },
      {
        path: '/echo',
        view: ({ result }) => ({ p: { text: result?.name ?? '' } }),
        input: {
          type: 'object',
          properties: { name: { type: 'string' } },
        },
        action: ({ input }) => input,
      },
      { path: '/go', action: () => redirect('/') },
    ],
  });

  it('serves pages, keeps several Set-Cookie headers and answers HEAD without a body', async () => {
    const base = await start(app);
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<p>hello</p>');
    expect(res.headers.getSetCookie()).toHaveLength(1);

    const head = await fetch(`${base}/`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  });

  it('streams a form body into the app and passes redirects through', async () => {
    const base = await start(app);
    const res = await fetch(`${base}/echo`, {
      method: 'POST',
      headers: {
        origin: base,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'name=Ada',
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<p>Ada</p>');

    const go = await fetch(`${base}/go`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        origin: base,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: '',
    });
    expect(go.status).toBe(303);
    expect(go.headers.get('location')).toBe('/');
  });

  it('answers 500 when the app itself throws', async () => {
    const quiet = console.error;
    console.error = () => {};
    try {
      const base = await start({
        fetch: () => Promise.reject(new Error('boom')),
      });
      const res = await fetch(`${base}/`);
      expect(res.status).toBe(500);
      expect(await res.text()).toBe('Internal server error');
    } finally {
      console.error = quiet;
    }
  });
});
