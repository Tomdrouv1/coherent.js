/**
 * The demo app, end to end through app.fetch(): no server, no browser.
 * Proves the model holds for a real flow: sign up, CRUD with forms,
 * validation errors, partial updates, authorization, log out.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createAppClient } from '@coherent.js/app/testing';
import { createTodoApp } from '../demo/app.js';
import { createMemoryDb } from '../demo/db.js';

const ORIGIN = 'http://localhost';
const SECRET = 'a-test-secret-that-is-long-enough-123456';

/** A tiny browser: keeps cookies, sends Origin on POST like a real one. */
function client(app) {
  const browser = createAppClient(app, { origin: ORIGIN });
  return { send: browser.request, jar: browser.cookies };
}

describe('demo todo app', () => {
  let app;
  beforeEach(() => {
    app = createTodoApp({ db: createMemoryDb(), secret: SECRET });
  });

  it('sends anonymous visitors to the login page, keeping where they were going', async () => {
    const { send } = client(app);
    const { response } = await send('/todos');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/login?next=%2Ftodos');
  });

  it('renders a full HTML page with the layout', async () => {
    const { send } = client(app);
    const { response, text } = await send('/login');
    expect(response.status).toBe(200);
    expect(response.headers.get('vary')).toBe('Coherent-Partial');
    expect(text).toMatch(/^<!DOCTYPE html>/);
    expect(text).toContain('<body id="coherent-body">');
    expect(text).toContain('<h1>Log in</h1>');
  });

  it('re-renders the form with errors and the typed values when input is invalid', async () => {
    const { send } = client(app);
    const { response, text } = await send('/register', {
      form: { email: 'not-an-email', password: 'short' },
    });
    expect(response.status).toBe(422);
    expect(text).toContain('value="not-an-email"');
    expect(text).toContain('aria-invalid="true"');
    expect(text).toContain('Invalid email format');
    expect(text).toContain('at least 8 characters');
    // The password is never sent back.
    expect(text).not.toContain('value="short"');
  });

  it('signs up, creates, toggles and deletes todos, then logs out', async () => {
    const { send, jar } = client(app);
    let res = await send('/register', {
      form: { email: 'ada@example.com', password: 'correct horse' },
    });
    expect(res.response.status).toBe(303);
    expect(res.response.headers.get('location')).toBe('/todos');
    expect(jar.has('coherent_session')).toBe(true);

    res = await send('/todos', { form: { title: '  Write the v3 design  ' } });
    expect(res.response.status).toBe(303);
    res = await send('/todos', { form: { title: 'Ship the demo' } });

    res = await send('/todos');
    expect(res.text).toContain('ada@example.com');
    expect(res.text).toContain('<span>Write the v3 design</span>'); // trimmed
    expect(res.text).toContain('2 left of 2');

    // Toggle with JavaScript: only the changed pieces come back.
    res = await send('/todos/1/toggle', { form: {}, partial: true });
    expect(res.response.status).toBe(200);
    expect(res.text).toContain('data-coherent-target="todo-1"');
    expect(res.text).toContain('data-coherent-target="todo-count"');
    expect(res.text).toContain('1 left of 2');
    expect(res.text).not.toContain('<html');

    // Toggle without JavaScript: the same action becomes a redirect back.
    res = await send('/todos/1/toggle', { form: {}, referer: '/todos' });
    expect(res.response.status).toBe(303);
    expect(res.response.headers.get('location')).toBe('/todos');

    res = await send('/todos/2/delete', { form: {}, partial: true });
    expect(res.text).toContain('data-coherent-swap="remove"');
    expect(res.text).toContain('1 left of 1');

    res = await send('/logout', { form: {} });
    expect(res.response.headers.get('location')).toBe('/login');
    expect(jar.has('coherent_session')).toBe(false);
    res = await send('/todos');
    expect(res.response.status).toBe(303);
  });

  it('renders the redirect target in place for partial requests', async () => {
    const { send } = client(app);
    await send('/register', {
      form: { email: 'bob@example.com', password: 'longenough' },
    });
    const res = await send('/todos', {
      form: { title: 'Morph me in' },
      partial: true,
    });
    expect(res.response.status).toBe(200);
    expect(res.response.headers.get('coherent-location')).toBe('/todos');
    expect(res.text).toContain('data-coherent-target="coherent-body"');
    expect(res.text).toContain('data-coherent-swap="inner"');
    expect(res.text).toContain('Morph me in');
  });

  it('logs in with a partial request and updates the whole page, navigation included', async () => {
    const first = client(app);
    await first.send('/register', {
      form: { email: 'eve@example.com', password: 'longenough' },
    });

    const { send, jar } = client(app);
    const res = await send('/login?next=%2Ftodos', {
      form: { email: 'EVE@example.com', password: 'longenough' },
      partial: true,
    });
    expect(res.response.status).toBe(200);
    expect(res.response.headers.get('coherent-location')).toBe('/todos');
    expect(res.text).toContain('Log out');
    expect(jar.has('coherent_session')).toBe(true);
  });

  it('answers a wrong password with 400 and the form error', async () => {
    const { send } = client(app);
    await send('/register', {
      form: { email: 'max@example.com', password: 'longenough' },
    });
    const other = client(app);
    const res = await other.send('/login', {
      form: { email: 'max@example.com', password: 'wrongwrong' },
    });
    expect(res.response.status).toBe(400);
    expect(res.text).toContain('Wrong email or password');
  });

  it('refuses a second account with the same email', async () => {
    await client(app).send('/register', {
      form: { email: 'sam@example.com', password: 'longenough' },
    });
    const res = await client(app).send('/register', {
      form: { email: 'sam@example.com', password: 'longenough' },
    });
    expect(res.response.status).toBe(422);
    expect(res.text).toContain('already registered');
  });

  it("never lets a user touch another user's todo", async () => {
    const alice = client(app);
    await alice.send('/register', {
      form: { email: 'alice@example.com', password: 'longenough' },
    });
    await alice.send('/todos', { form: { title: 'Private' } });

    const mallory = client(app);
    await mallory.send('/register', {
      form: { email: 'mallory@example.com', password: 'longenough' },
    });
    const res = await mallory.send('/todos/1/delete', {
      form: {},
      partial: true,
    });
    expect(res.response.status).toBe(404);
    expect((await alice.send('/todos')).text).toContain('Private');
  });

  it('refuses cross-site form posts', async () => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/login`, {
        method: 'POST',
        headers: {
          origin: 'https://evil.example',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'email=a%40b.co&password=12345678',
      })
    );
    expect(response.status).toBe(403);
  });

  it('ignores an open redirect in ?next=', async () => {
    await client(app).send('/register', {
      form: { email: 'oli@example.com', password: 'longenough' },
    });
    const res = await client(app).send('/login?next=%2F%2Fevil.example', {
      form: { email: 'oli@example.com', password: 'longenough' },
    });
    expect(res.response.headers.get('location')).toBe('/todos');
  });

  it('rejects a malformed id in the path with 404', async () => {
    const { send } = client(app);
    await send('/register', {
      form: { email: 'id@example.com', password: 'longenough' },
    });
    expect(
      (await send('/todos/abc/toggle', { form: {} })).response.status
    ).toBe(404);
  });

  it('describes itself as JSON', () => {
    const manifest = app.manifest();
    expect(JSON.parse(JSON.stringify(manifest))).toEqual(manifest);
    expect(manifest.routes.find((r) => r.path === '/todos')).toMatchObject({
      methods: ['GET', 'POST'],
      input: { required: ['title'] },
      meta: { title: 'My todos' },
    });
  });

  it("pushes list changes to the user's other tabs over server-sent events", async () => {
    const browser = createAppClient(app, { origin: ORIGIN });
    await browser.post('/register', {
      email: 'live@example.com',
      password: 'password123',
    });
    const other = createAppClient(app, { origin: ORIGIN });
    await other.post('/register', {
      email: 'other@example.com',
      password: 'password123',
    });

    const { response, headers } = await browser.get('/todos', {
      headers: { accept: 'text/event-stream' },
      stream: true,
    });
    expect(headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    expect(decoder.decode((await reader.read()).value)).toBe(': connected\n\n');

    // Someone else's change is not sent; this user's change, from another
    // tab, is.
    await other.post('/todos', { title: 'Not mine' });
    await browser.post('/todos', { title: 'Buy milk' });
    const event = decoder.decode((await reader.read()).value);
    expect(event).toMatch(/^event: partial\n/);
    expect(event).toContain('Buy milk');
    expect(event).not.toContain('Not mine');
    expect(event).toContain('data-coherent-target="todo-count"');
    await reader.cancel();
  });

  it('runs under a path prefix, as on the website', async () => {
    const mounted = createTodoApp({
      db: createMemoryDb(),
      secret: SECRET,
      base: '/demo',
    });
    const { send } = client(mounted);
    let res = await send('/demo/todos');
    expect(res.response.headers.get('location')).toBe(
      '/demo/login?next=%2Fdemo%2Ftodos'
    );
    res = await send('/demo/login');
    expect(res.text).toContain('href="/demo/register"');
    expect(res.text).toContain("from '/demo/coherent-partial.js'");
    res = await send('/demo/register', {
      form: { email: 'ada@example.com', password: 'correct horse' },
    });
    expect(res.response.headers.get('location')).toBe('/demo/todos');
    await send('/demo/todos', { form: { title: 'Mounted' } });
    res = await send('/demo/todos');
    expect(res.text).toContain('data-coherent-events="/demo/todos"');
    expect(res.text).toContain('data-coherent-post="/demo/todos/1/toggle"');
    expect((await send('/todos')).response.status).toBe(404);
  });
});
