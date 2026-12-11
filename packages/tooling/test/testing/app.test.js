import { describe, it, expect } from 'vitest';
import { createAppClient } from '../../src/testing/app.js';

/** A minimal app: echoes what it received and manages one cookie. */
const app = {
  async fetch(request) {
    const url = new URL(request.url);
    const headers = new Headers({ 'content-type': 'application/json' });
    if (url.pathname === '/login') {
      headers.append('set-cookie', 'sid=abc; Path=/; HttpOnly');
      headers.append('set-cookie', 'theme=dark; Path=/');
    }
    if (url.pathname === '/logout') {
      headers.append('set-cookie', 'sid=; Path=/; Max-Age=0');
    }
    return new Response(
      JSON.stringify({
        method: request.method,
        url: request.url,
        cookie: request.headers.get('cookie'),
        origin: request.headers.get('origin'),
        type: request.headers.get('content-type'),
        partial: request.headers.get('coherent-partial'),
        referer: request.headers.get('referer'),
        body: request.body ? await request.text() : null,
      }),
      { status: url.pathname === '/missing' ? 404 : 200, headers }
    );
  },
};

describe('createAppClient()', () => {
  it('keeps cookies between requests and drops expired ones', async () => {
    const browser = createAppClient(app);
    await browser.post('/login');
    expect(JSON.parse((await browser.get('/')).text).cookie).toBe(
      'sid=abc; theme=dark'
    );
    await browser.post('/logout');
    expect([...browser.cookies.keys()]).toEqual(['theme']);
  });

  it('posts forms with Origin and the form encoding, like a browser', async () => {
    const browser = createAppClient(app, { origin: 'https://todo.example' });
    const sent = JSON.parse(
      (await browser.post('/todos', { title: 'milk & eggs' })).text
    );
    expect(sent).toMatchObject({
      method: 'POST',
      url: 'https://todo.example/todos',
      origin: 'https://todo.example',
      type: 'application/x-www-form-urlencoded',
      body: 'title=milk+%26+eggs',
    });
  });

  it('sends JSON, partial and referer headers, and keeps a forged Origin', async () => {
    const browser = createAppClient(app);
    const sent = JSON.parse(
      (
        await browser.request('/api', {
          method: 'PUT',
          json: { a: 1 },
          partial: true,
          referer: '/from',
          headers: { origin: 'https://evil.example' },
        })
      ).text
    );
    expect(sent).toMatchObject({
      method: 'PUT',
      type: 'application/json',
      body: '{"a":1}',
      partial: '1',
      referer: 'http://localhost/from',
      origin: 'https://evil.example',
    });
  });

  it('returns the status and does not send Origin on GET', async () => {
    const browser = createAppClient(app);
    const { status, text } = await browser.get('/missing');
    expect(status).toBe(404);
    expect(JSON.parse(text).origin).toBeNull();
  });

  it('needs an app with fetch()', () => {
    expect(() => createAppClient({})).toThrow(/expected an app/);
  });

  it('leaves an endless body unread with stream', async () => {
    const app = {
      fetch: async () =>
        new Response(new ReadableStream({ start() {} }), {
          headers: { 'content-type': 'text/event-stream' },
        }),
    };
    const { text, response } = await createAppClient(app).get('/live', {
      stream: true,
    });
    expect(text).toBeUndefined();
    await response.body.cancel();
  });
});
