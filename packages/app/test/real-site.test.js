// What moving a real site (collektivs.com) to the app layer needed: the
// origin and client address behind a proxy, the status of a refused form,
// schema errors a view can translate, and cookies outside session().
import { describe, it, expect, afterEach } from 'vitest';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import {
  createApp,
  fail,
  redirect,
  getCookie,
  setCookie,
  deleteCookie,
} from '@coherent.js/app';
import { serve } from '@coherent.js/app/node';
import { createAppClient } from '@coherent.js/app/testing';

let server;
afterEach(() => server?.close());

async function start(app, options = {}) {
  server = serve(app, { port: 0, host: '127.0.0.1', ...options });
  await once(server, 'listening');
  return server.address().port;
}

/** A raw request, so Host and the forwarded headers are whatever we say. */
function post(port, path, headers, body = 'name=Ada') {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'content-length': Buffer.byteLength(body),
          ...headers,
        },
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            text,
            location: res.headers.location,
          })
        );
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}

const contactApp = () =>
  createApp({
    routes: [
      {
        path: '/contact',
        view: (ctx) => ({ p: { text: `ip=${ctx.platform.ip}` } }),
        action: (ctx) => redirect(`/contact?ip=${ctx.platform.ip}`),
      },
    ],
  });

describe('toNodeHandler({ trustProxy })', () => {
  const proxied = {
    host: 'example.com',
    origin: 'https://example.com',
    'x-forwarded-proto': 'https',
    'x-forwarded-for': '198.51.100.7',
  };

  it('refuses an https form behind a TLS proxy without it', async () => {
    const port = await start(contactApp());
    const response = await post(port, '/contact', proxied);
    expect(response.status).toBe(403);
  });

  it('takes the origin the proxy reports, and accepts the form', async () => {
    const port = await start(contactApp(), { trustProxy: true });
    const response = await post(port, '/contact', proxied);
    expect(response.status).toBe(303);
    expect(response.location).toBe('/contact?ip=198.51.100.7');
  });

  it('prefers X-Forwarded-Host over Host', async () => {
    const port = await start(contactApp(), { trustProxy: true });
    const response = await post(port, '/contact', {
      ...proxied,
      host: '127.0.0.1:4400',
      'x-forwarded-host': 'example.com',
    });
    expect(response.status).toBe(303);
  });

  it('still refuses another site', async () => {
    const port = await start(contactApp(), { trustProxy: true });
    const response = await post(port, '/contact', {
      ...proxied,
      origin: 'https://evil.example',
    });
    expect(response.status).toBe(403);
  });

  it('reads the hop the proxy added, not what the client claimed', async () => {
    const app = createApp({
      routes: [
        { path: '/', view: (ctx) => ({ p: { text: ctx.platform.ip } }) },
      ],
    });
    const port = await start(app, { trustProxy: true });
    const response = await new Promise((resolve) => {
      httpRequest(
        {
          host: '127.0.0.1',
          port,
          path: '/',
          headers: { 'x-forwarded-for': '203.0.113.1, 198.51.100.7' },
        },
        (res) => {
          let text = '';
          res.on('data', (chunk) => (text += chunk));
          res.on('end', () => resolve(text));
        }
      ).end();
    });
    expect(response).toContain('198.51.100.7');
    expect(response).not.toContain('203.0.113.1');
  });

  it('ignores forwarded headers when off, and gives the socket address', async () => {
    const port = await start(contactApp());
    const response = await post(port, '/contact', {
      origin: `http://127.0.0.1:${port}`,
      'x-forwarded-for': '203.0.113.1',
    });
    expect(response.status).toBe(303);
    expect(response.location).toBe('/contact?ip=127.0.0.1');
  });

  it('lets a fixed origin win over the forwarded headers', async () => {
    const port = await start(contactApp(), {
      trustProxy: true,
      origin: 'https://www.example.com',
    });
    const response = await post(port, '/contact', proxied);
    expect(response.status).toBe(403);
  });

  it('falls back to Host when the forwarded host is not a host', async () => {
    const port = await start(contactApp(), { trustProxy: true });
    const response = await post(port, '/contact', {
      ...proxied,
      'x-forwarded-host': 'evil.example/path?x',
    });
    expect(response.status).toBe(403);
  });
});

describe('app.fetch(request, platform)', () => {
  it('puts platform on ctx and passes it to context()', async () => {
    const app = createApp({
      context: (_request, platform) => ({ seenBy: `context:${platform.ip}` }),
      routes: [
        {
          path: '/',
          view: (ctx) => ({ p: { text: `${ctx.platform.ip} ${ctx.seenBy}` } }),
        },
      ],
    });
    const response = await app.fetch(new Request('http://localhost/'), {
      ip: '192.0.2.4',
    });
    expect(await response.text()).toContain('192.0.2.4 context:192.0.2.4');
  });

  it('defaults platform to an empty object', async () => {
    const app = createApp({
      routes: [
        {
          path: '/',
          view: (ctx) => ({ p: { text: JSON.stringify(ctx.platform) } }),
        },
      ],
    });
    const response = await app.fetch(new Request('http://localhost/'));
    expect(await response.text()).toContain('{}');
  });

  it('gives tests a platform through createAppClient', async () => {
    const app = createApp({
      routes: [
        { path: '/', view: (ctx) => ({ p: { text: ctx.platform.ip } }) },
      ],
    });
    const client = createAppClient(app);
    expect((await client.get('/')).text).toContain('127.0.0.1');
    expect(
      (await client.get('/', { platform: { ip: '192.0.2.9' } })).text
    ).toContain('192.0.2.9');
  });
});

describe('ctx.form after a refused submission', () => {
  const formApp = (action) =>
    createApp({
      routes: [
        {
          path: '/',
          view: (ctx) => ({
            pre: {
              text: JSON.stringify({
                status: ctx.form.status,
                data: ctx.form.data,
                issues: ctx.form.issues,
                errors: ctx.form.errors,
              }),
            },
          }),
          input: {
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string', maxLength: 3 },
              email: { type: 'string', format: 'email' },
              address: {
                type: 'object',
                properties: { city: { type: 'string', minLength: 2 } },
              },
            },
          },
          action,
        },
      ],
    });

  const read = async ({ text }) =>
    JSON.parse(
      text
        .match(/<pre>(.*)<\/pre>/s)[1]
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
    );

  it('names the keyword and limit that failed, for the view to word', async () => {
    const client = createAppClient(formApp(() => ({})));
    const result = await client.post('/', { name: 'Grace' });
    const { response } = result;
    const form = await read(result);

    expect(response.status).toBe(422);
    expect(form.status).toBe(422);
    expect(form.issues.name).toEqual({
      code: 'maxLength',
      params: { maxLength: 3 },
    });
  });

  it('reports a missing field as required', async () => {
    const client = createAppClient(formApp(() => ({})));
    expect((await read(await client.post('/', {}))).issues.name.code).toBe(
      'required'
    );
  });

  it('finds the limit of a nested field', async () => {
    const client = createAppClient(formApp(() => ({})));
    const result = await client.request('/', {
      json: { name: 'Al', address: { city: 'X' } },
    });
    expect((await read(result)).issues['address.city']).toEqual({
      code: 'minLength',
      params: { minLength: 2 },
    });
  });

  it('carries the status and data of fail() to the view', async () => {
    const client = createAppClient(
      formApp(() =>
        fail(429, { message: 'Slow down', data: { retryAfter: 30 } })
      )
    );
    const result = await client.post('/', { name: 'Al' });
    const form = await read(result);

    expect(result.response.status).toBe(429);
    expect(form).toMatchObject({
      status: 429,
      data: { retryAfter: 30 },
      issues: {},
      errors: { _form: 'Slow down' },
    });
  });

  it('leaves status unset on a plain GET', async () => {
    const client = createAppClient(formApp(() => ({})));
    const form = await read(await client.get('/'));
    expect(form.status).toBeUndefined();
    expect(form.issues).toEqual({});
  });
});

describe('getCookie / setCookie / deleteCookie', () => {
  const cookieApp = createApp({
    routes: [
      {
        path: '/',
        view: (ctx) => ({
          p: { text: `lang=${getCookie(ctx.request, 'lang') ?? 'none'}` },
        }),
      },
      {
        path: '/set',
        load: (ctx) => {
          setCookie(ctx, 'lang', 'fr; été', { maxAge: 60 });
          return redirect('/', 302);
        },
      },
      {
        path: '/clear',
        load: (ctx) => {
          deleteCookie(ctx, 'lang');
          return redirect('/', 302);
        },
      },
    ],
  });

  it('writes safe defaults and round-trips any value', async () => {
    const client = createAppClient(cookieApp, {
      origin: 'https://example.com',
    });
    const { response } = await client.get('/set');
    const attributes = response.headers.get('set-cookie').split('; ');

    expect(attributes).toEqual(
      expect.arrayContaining([
        'Path=/',
        'Max-Age=60',
        'HttpOnly',
        'Secure',
        'SameSite=Lax',
      ])
    );
    expect((await client.get('/')).text).toContain('lang=fr; été');
  });

  it('is not Secure over http unless asked', async () => {
    const client = createAppClient(cookieApp);
    const { response } = await client.get('/set');
    expect(response.headers.get('set-cookie')).not.toContain('Secure');
  });

  it('expires the cookie', async () => {
    const client = createAppClient(cookieApp);
    await client.get('/set');
    const { response } = await client.get('/clear');
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect((await client.get('/')).text).toContain('lang=none');
  });

  it('refuses what a browser would drop or misread', () => {
    const ctx = { url: new URL('http://localhost/'), headers: new Headers() };
    expect(() => setCookie(ctx, 'bad name', 'x')).toThrow(TypeError);
    expect(() => setCookie(ctx, 'a', 'x', { sameSite: 'None' })).toThrow(
      /secure/
    );
    expect(() => setCookie(ctx, 'a', 'x', { path: '/; Domain=evil' })).toThrow(
      TypeError
    );
    expect(() => setCookie(ctx, 'a', 'x', { maxAge: 1.5 })).toThrow(TypeError);
  });
});
