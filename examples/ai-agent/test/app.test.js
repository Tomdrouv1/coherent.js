import { describe, it, expect } from 'vitest';
import { createAppClient } from '@coherent.js/app/testing';
import { mockModel } from '@coherent.js/ai';
import { createAgentApp } from '../app.js';
import { replayRecording } from '../recording.js';

const answer = (...blocks) => JSON.stringify({ blocks });

function setup({ answers, settings = { model: 'mock' }, fetch, tools } = {}) {
  const model = { ...mockModel({ answers, chunkSize: 5 }), name: 'mock' };
  const created = [];
  const app = createAgentApp({
    settings,
    tools,
    fetch:
      fetch ??
      (async () =>
        Response.json({ models: [{ name: 'qwen3:8b' }, { name: 'mock' }] })),
    createModel: (current) => {
      created.push({ ...current });
      return model;
    },
  });
  return { app, browser: createAppClient(app), model, created };
}

/** Read a whole event stream (the turn's stream ends with the answer). */
async function readEvents(browser, path) {
  const { response, status, headers } = await browser.get(path, {
    headers: { accept: 'text/event-stream' },
    stream: true,
  });
  const text = await new Response(response.body).text();
  const events = text
    .split('\n\n')
    .filter((chunk) => chunk.startsWith('event:'))
    .map((chunk) => ({
      event: /^event: (.*)$/m.exec(chunk)[1],
      data: chunk
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => line.slice(6))
        .join('\n'),
    }));
  return { status, headers, events };
}

describe('the agent app', () => {
  it('sends you to the settings until a model is chosen', async () => {
    const { browser } = setup({ answers: [], settings: {} });
    const page = await browser.get('/');
    expect(page.text).toContain('no model chosen');
    const sent = await browser.post('/', { message: 'hi' });
    expect(sent.status).toBe(303);
    expect(sent.headers.get('location')).toBe('/settings');
  });

  it('appends the question with a live stream, then streams the blocks and closes', async () => {
    const { browser, model } = setup({
      answers: [
        answer(
          { type: 'stat', label: 'Days left', value: '12' },
          { type: 'callout', tone: 'tip', text: 'Pack early.' }
        ),
      ],
    });
    const sent = await browser.post(
      '/',
      { message: 'Plan my move' },
      { partial: true }
    );
    expect(sent.status).toBe(200);
    expect(sent.text).toContain('data-coherent-swap="append"');
    expect(sent.text).toContain('Plan my move');
    expect(sent.text).toContain('data-coherent-events="/turns/1"');

    const { status, events } = await readEvents(browser, '/turns/1');
    expect(status).toBe(200);
    expect(events.every(({ event }) => event === 'partial')).toBe(true);
    const last = events.at(-1).data;
    expect(last).toContain('id="turn-1"');
    expect(last).not.toContain('data-coherent-events');
    expect(last).toContain('<span class="value">12</span>');
    expect(last).toContain(
      '<aside class="ui-callout tip" role="note">Pack early.</aside>'
    );
    expect(last).toContain('Inspector: 2 blocks, 0 invalid, 0 retries');
    expect(model.calls[0].messages.at(-1)).toEqual({
      role: 'user',
      content: 'Plan my move',
    });
  });

  it('replays a finished turn to a late listener, and 404s an unknown one', async () => {
    const { browser } = setup({
      answers: [answer({ type: 'card', title: 'A', body: 'B' })],
    });
    await browser.post('/', { message: 'x' }, { partial: true });
    await readEvents(browser, '/turns/1');
    const again = await readEvents(browser, '/turns/1');
    expect(again.events.at(-1).data).toContain('<h3>A</h3>');
    const missing = await browser.get('/turns/9', {
      headers: { accept: 'text/event-stream' },
      stream: true,
    });
    expect(missing.status).toBe(404);
  });

  it('works without JavaScript: the post redirects back and the page waits for the answer', async () => {
    const { browser } = setup({
      answers: [
        answer({ type: 'list', title: 'Steps', items: ['one', 'two'] }),
      ],
    });
    const sent = await browser.post(
      '/',
      { message: 'steps?' },
      { referer: '/' }
    );
    expect(sent.status).toBe(303);
    const page = await browser.get('/');
    expect(page.text).toContain('<li>one</li><li>two</li>');
  });

  it('escapes what the model writes and never renders a javascript: link', async () => {
    const { browser } = setup({
      settings: { model: 'mock', mode: 'free-tree', retries: 0 },
      answers: [
        answer(
          { p: { text: '<img src=x onerror=alert(1)>' } },
          { a: { href: 'javascript:alert(1)', text: 'click' } },
          { div: { onclick: 'alert(1)', text: 'x' } }
        ),
      ],
    });
    await browser.post('/', { message: 'x' }, { partial: true });
    const { events } = await readEvents(browser, '/turns/1');
    const last = events.at(-1).data;
    expect(last).toContain('<p>&lt;img src=x onerror=alert(1)&gt;</p>');
    expect(last).not.toContain('href="javascript');
    expect(last).not.toContain('onclick=');
    expect(last.match(/block invalid/g)).toHaveLength(2);
  });

  it('shows a block it had to repair once fixed, and tells the model what was wrong', async () => {
    const { browser, model } = setup({
      answers: [
        answer({ type: 'card', title: 'No body' }),
        answer({ type: 'card', title: 'Fixed', body: 'now' }),
      ],
    });
    await browser.post('/', { message: 'x' }, { partial: true });
    const { events } = await readEvents(browser, '/turns/1');
    expect(
      events.some(({ data }) => data.includes('Fixing an invalid block'))
    ).toBe(true);
    expect(events.at(-1).data).toContain('<h3>Fixed</h3>');
    expect(model.calls[1].messages.at(-1).content).toMatch(/body/);
  });

  it('gives the model the earlier turns, with its own raw answers', async () => {
    const first = answer({ type: 'card', title: 'One', body: '1' });
    const { browser, model } = setup({
      answers: [first, answer({ type: 'card', title: 'Two', body: '2' })],
    });
    await browser.post('/', { message: 'first' }, { partial: true });
    await readEvents(browser, '/turns/1');
    await browser.post('/', { message: 'second' }, { partial: true });
    await readEvents(browser, '/turns/2');
    expect(model.calls[1].messages.slice(1)).toEqual([
      { role: 'user', content: 'first' },
      { role: 'assistant', content: first },
      { role: 'user', content: 'second' },
    ]);
  });

  it('lists the installed models and switches mode', async () => {
    const { browser, created, model } = setup({
      answers: [answer({ div: 'free' })],
    });
    const page = await browser.get('/settings');
    expect(page.text).toContain('<option value="qwen3:8b">qwen3:8b</option>');
    const saved = await browser.post('/settings', {
      url: 'http://localhost:11434',
      model: 'qwen3:8b',
      mode: 'free-tree',
      temperature: '0',
      retries: '0',
    });
    expect(saved.status).toBe(303);
    await browser.post('/', { message: 'x' }, { partial: true });
    await readEvents(browser, '/turns/1');
    expect(created.at(-1)).toMatchObject({
      model: 'qwen3:8b',
      mode: 'free-tree',
      temperature: 0,
      retries: 0,
    });
    expect(JSON.stringify(model.calls[0].schema)).toContain('CoherentElement');
  });

  it('says so when Ollama is not reachable', async () => {
    const { browser } = setup({
      answers: [],
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });
    const page = await browser.get('/settings');
    expect(page.text).toContain(
      'Could not list the installed models: fetch failed'
    );
  });

  it('clears the conversation', async () => {
    const { browser } = setup({
      answers: [answer({ type: 'card', title: 'Gone', body: 'x' })],
    });
    await browser.post('/', { message: 'x' }, { partial: true });
    await readEvents(browser, '/turns/1');
    await browser.post('/reset', {});
    expect((await browser.get('/')).text).not.toContain('Gone');
  });

  it('shows the tools the model called above its answer, with their results', async () => {
    const tools = {
      read_file: {
        description: 'Read a file',
        parameters: {
          type: 'object',
          required: ['path'],
          properties: { path: { type: 'string' } },
        },
        label: ({ path }) => `Read ${path}`,
        run: () => 'Buy milk. <b>Call Anna</b> on Friday.',
      },
    };
    const { browser, model } = setup({
      tools,
      answers: [
        {
          toolCalls: [{ name: 'read_file', arguments: { path: 'notes.txt' } }],
        },
        'ready',
        answer({ type: 'callout', tone: 'tip', text: 'Call Anna on Friday.' }),
      ],
    });
    const settingsPage = await browser.get('/settings');
    expect(settingsPage.text).toContain('<code>read_file</code>: Read a file');

    await browser.post(
      '/',
      { message: "What's in notes.txt?" },
      { partial: true }
    );
    const { events } = await readEvents(browser, '/turns/1');
    const last = events.at(-1).data;

    expect(last).toContain('<summary>Read notes.txt</summary>');
    expect(last).toContain('Buy milk. &lt;b&gt;Call Anna&lt;/b&gt; on Friday.');
    expect(last).toContain('Call Anna on Friday.');
    expect(last).toContain('1 tool call, 1 blocks');
    expect(model.calls[0].tools[0].name).toBe('read_file');
    expect((await browser.get('/')).text).toContain('tools: read_file');
  });

  it('says so when a tool fails, and still answers', async () => {
    const tools = {
      read_file: {
        description: 'Read a file',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string' } },
        },
        label: ({ path }) => `Read ${path}`,
        run: () => {
          throw new Error('No such file or folder: nope.txt');
        },
      },
    };
    const { browser } = setup({
      tools,
      answers: [
        { toolCalls: [{ name: 'read_file', arguments: { path: 'nope.txt' } }] },
        'ready',
        answer({ type: 'callout', tone: 'warning', text: 'No such file.' }),
      ],
    });
    await browser.post('/', { message: 'Read nope.txt' }, { partial: true });
    const { events } = await readEvents(browser, '/turns/1');
    const last = events.at(-1).data;

    expect(last).toContain('<summary>Read nope.txt: failed</summary>');
    expect(last).toContain('Error: No such file or folder: nope.txt');
  });
});

describe('the agent app as a recorded demo', () => {
  const recording = {
    model: 'gemma4:26b',
    tools: {},
    sessions: [
      {
        question: 'Plan my move',
        calls: [
          {
            kind: 'stream',
            chunks: [
              [0, answer({ type: 'stat', label: 'Days left', value: '21' })],
            ],
          },
        ],
        runs: [],
      },
    ],
  };

  function demo() {
    const replay = replayRecording(recording, {
      fallback: answer({
        type: 'callout',
        tone: 'info',
        text: 'Only recorded questions have answers.',
      }),
      speed: 1000,
    });
    const app = createAgentApp({
      base: '/demo/agent',
      notice: ['A recording of ', { strong: 'gemma4:26b' }],
      suggestions: replay.questions,
      fixedSettings: true,
      settings: { model: 'gemma4:26b' },
      tools: replay.tools,
      createModel: replay.createModel,
    });
    return createAppClient(app);
  }

  it('lives under its base path, with the notice and the questions to ask', async () => {
    const browser = demo();
    const page = await browser.get('/demo/agent/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('A recording of <strong>gemma4:26b</strong>');
    expect(page.text).toContain("from '/demo/agent/coherent-partial.js'");
    expect(page.text).toContain('href="/demo/agent/settings"');
    expect(page.text).toContain(
      '<button name="message" value="Plan my move">Plan my move</button>'
    );
    expect((await browser.get('/')).status).toBe(404);
  });

  it('answers a suggested question from the recording, and others with the fallback', async () => {
    const browser = demo();
    const sent = await browser.post(
      '/demo/agent/',
      { message: 'Plan my move' },
      { partial: true }
    );
    expect(sent.text).toContain('data-coherent-events="/demo/agent/turns/1"');
    const first = await readEvents(browser, '/demo/agent/turns/1');
    expect(first.events.at(-1).data).toContain('Days left');

    await browser.post('/demo/agent/', { message: 'Hi' }, { partial: true });
    const second = await readEvents(browser, '/demo/agent/turns/2');
    expect(second.events.at(-1).data).toContain(
      'Only recorded questions have answers.'
    );

    await browser.post('/demo/agent/reset', {});
    expect((await browser.get('/demo/agent/')).text).not.toContain('Days left');
  });

  it('shows the settings without a form to change them', async () => {
    const browser = demo();
    const page = await browser.get('/demo/agent/settings');
    expect(page.text).toContain('These settings can&#39;t be changed here.');
    expect(page.text).toContain('<dt>Model</dt><dd>gemma4:26b</dd>');
    expect(page.text).not.toContain('<form');
    const sent = await browser.post('/demo/agent/settings', {
      url: 'http://example.com',
      model: 'other',
      mode: 'catalog',
    });
    expect(sent.status).toBe(405);
  });
});
