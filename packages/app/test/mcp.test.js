/**
 * The MCP server of an app: both protocol eras, the five tools, stdio and
 * the coherent-mcp binary.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { createApp } from '@coherent.js/app';
import { createMcpServer, serveMcp } from '@coherent.js/app/mcp';
import { checkTree } from '../src/mcp.js';
import { createTodoApp } from '../demo/app.js';
import { createMemoryDb } from '../demo/db.js';
import { SOURCE_HOOKS_IMPORT } from '../../../scripts/test/coherent-sources.mjs';

const SECRET = 'a-test-secret-that-is-long-enough-123456';
const META = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' };

let app;
let server;
let nextId;
beforeEach(() => {
  app = createTodoApp({ db: createMemoryDb(), secret: SECRET });
  server = createMcpServer(app, { name: 'todos', version: '1.0.0' });
  nextId = 1;
});

const call = (method, params) =>
  server.handle({ jsonrpc: '2.0', id: nextId++, method, params });
const tool = async (name, args, srv = server) =>
  (
    await srv.handle({
      jsonrpc: '2.0',
      id: nextId++,
      method: 'tools/call',
      params: { name, arguments: args },
    })
  ).result;

describe('protocol', () => {
  it('answers the 2025 initialize handshake with the version the client asked for', async () => {
    const response = await call('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    expect(response.result).toMatchObject({
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'todos', version: '1.0.0' },
    });
    expect(response.result.instructions).toMatch(/get_manifest/);
    expect(server.legacyVersion).toBe('2025-06-18');
    expect(
      await server.handle({
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      })
    ).toBeNull();
    expect((await call('ping')).result).toEqual({});
  });

  it('offers its newest legacy revision to a client that asks for an unknown one', async () => {
    const response = await call('initialize', {
      protocolVersion: '2024-01-01',
    });
    expect(response.result.protocolVersion).toBe('2025-11-25');
  });

  it('serves 2026-07-28 requests statelessly, with server/discover', async () => {
    const discover = await call('server/discover', { _meta: META });
    expect(discover.result).toMatchObject({
      resultType: 'complete',
      supportedVersions: expect.arrayContaining(['2026-07-28', '2025-11-25']),
      capabilities: { tools: {} },
      _meta: {
        'io.modelcontextprotocol/serverInfo': {
          name: 'todos',
          version: '1.0.0',
        },
      },
    });
    const list = await call('tools/list', { _meta: META });
    expect(list.result.resultType).toBe('complete');
    expect(list.result.tools.map((t) => t.name)).toEqual([
      'get_manifest',
      'get_schemas',
      'validate_manifest',
      'render_view',
      'fetch_page',
    ]);
    for (const t of list.result.tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t).not.toHaveProperty('run');
    }
  });

  it('refuses an unsupported protocol version with the versions it has', async () => {
    const response = await call('tools/list', {
      _meta: { 'io.modelcontextprotocol/protocolVersion': '1900-01-01' },
    });
    expect(response.error).toEqual({
      code: -32022,
      message: 'Unsupported protocol version',
      data: {
        supported: [
          '2026-07-28',
          '2025-11-25',
          '2025-06-18',
          '2025-03-26',
          '2024-11-05',
        ],
        requested: '1900-01-01',
      },
    });
  });

  it('reports unknown methods, unknown tools and malformed requests', async () => {
    expect((await call('resources/list')).error.code).toBe(-32601);
    expect(
      (await call('tools/call', { name: 'nope', arguments: {} })).error
    ).toEqual({ code: -32602, message: 'Unknown tool: nope' });
    expect((await server.handle({ id: 1, method: 'ping' })).error.code).toBe(
      -32600
    );
    expect((await server.handle([1, 2])).error.code).toBe(-32600);
  });

  it('needs an app', () => {
    expect(() => createMcpServer({})).toThrow(/expected an app/);
  });
});

describe('tools', () => {
  it('get_manifest returns app.manifest()', async () => {
    const result = await tool('get_manifest', {});
    expect(result.isError).toBe(false);
    expect(result.structuredContent).toEqual(app.manifest());
    expect(JSON.parse(result.content[0].text)).toEqual(app.manifest());
    expect(
      result.structuredContent.routes.find((r) => r.path === '/todos')
    ).toMatchObject({ methods: ['GET', 'POST'], events: true });
  });

  it('get_schemas returns the manifest and node schemas', async () => {
    const { structuredContent } = await tool('get_schemas', {});
    expect(structuredContent.manifest.$id).toMatch(/app-manifest/);
    expect(structuredContent.node.$defs.CoherentNode).toBeDefined();
  });

  it('validate_manifest checks a proposed manifest', async () => {
    const ok = await tool('validate_manifest', { manifest: app.manifest() });
    expect(ok.structuredContent).toEqual({ valid: true, errors: [] });

    const bad = await tool('validate_manifest', {
      manifest: {
        coherent: 'app/3.0',
        routes: [
          { path: '/a/:id', methods: ['GET'] },
          { path: '/a/:slug', methods: ['GET'], input: {} },
        ],
      },
    });
    expect(bad.isError).toBe(true);
    expect(bad.structuredContent.errors).toEqual([
      { path: 'routes[1].path', message: 'matches the same URLs as routes[0]' },
      {
        path: 'routes[1].input',
        message: 'input needs POST (a route with an action)',
      },
    ]);
  });

  it('render_view renders a tree in untrusted mode', async () => {
    const ok = await tool('render_view', {
      tree: { ul: { className: 'todos', children: [{ li: { text: '<b>' } }] } },
    });
    expect(ok.structuredContent).toEqual({
      valid: true,
      errors: [],
      html: '<ul class="todos"><li>&lt;b&gt;</li></ul>',
    });

    const script = await tool('render_view', {
      tree: { a: { href: 'javascript:alert(1)', text: 'x' } },
    });
    expect(script.isError).toBe(true);
    expect(script.structuredContent.errors[0].message).toMatch(/javascript:/);

    const twoKeys = await tool('render_view', {
      tree: { div: { children: [{ h1: { text: 'a' }, p: { text: 'b' } }] } },
    });
    expect(twoKeys.structuredContent.errors).toEqual([
      {
        path: '(tree).div.children[0]',
        message:
          'an element has exactly one tag name key, found 2: put siblings in an array',
      },
    ]);
  });

  it('render_view checks the whole node schema', async () => {
    const bad = await tool('render_view', {
      tree: [
        { p: 'ok' },
        { div: { disabled: 'yes', 'a"b': 'x', data: { a: 1 } } },
      ],
    });
    expect(bad.isError).toBe(true);
    expect(bad.structuredContent.errors.map((e) => e.path).sort()).toEqual([
      '(tree)[1].div.a"b',
      '(tree)[1].div.data',
      '(tree)[1].div.disabled',
    ]);

    const classes = await tool('render_view', {
      tree: { p: { className: ['a', { b: true, c: false }], text: 'x' } },
    });
    expect(classes.structuredContent.html).toBe('<p class="a b">x</p>');
  });

  it('checkTree accepts scalars and text props, and names bad tags', () => {
    expect(checkTree(['a', 1, null, { p: 'text' }])).toEqual([]);
    expect(checkTree({ 'not a tag': {} })[0].message).toMatch(/not a tag name/);
    expect(checkTree({ ul: [{ li: 'x' }] })[0].message).toMatch(/children/);
  });

  it('fetch_page renders a page of the running app', async () => {
    const page = await tool('fetch_page', { path: '/login' });
    expect(page.structuredContent.status).toBe(200);
    expect(page.structuredContent.headers['content-type']).toMatch(
      /text\/html/
    );
    expect(page.structuredContent.html).toContain('<h1>Log in</h1>');

    const partial = await tool('fetch_page', { path: '/login', partial: true });
    expect(partial.structuredContent.headers['coherent-title']).toBe(
      'Log%20in'
    );
    expect(partial.structuredContent.html).toMatch(/^<template/);

    const anonymous = await tool('fetch_page', { path: '/todos' });
    expect(anonymous.structuredContent).toMatchObject({
      status: 303,
      headers: { location: '/login?next=%2Ftodos' },
    });
  });

  it('fetch_page refuses POST unless actions are allowed', async () => {
    const refused = await tool('fetch_page', {
      path: '/register',
      method: 'POST',
      form: { email: 'a@example.com', password: 'password123' },
    });
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toMatch(/Invalid arguments/);

    const open = createMcpServer(app, { allowActions: true });
    const registered = await tool(
      'fetch_page',
      {
        path: '/register',
        method: 'POST',
        form: { email: 'a@example.com', password: 'password123' },
      },
      open
    );
    expect(registered.structuredContent.status).toBe(303);
    expect(registered.structuredContent.headers.location).toBe('/todos');
  });

  it('fetch_page does not wait on an event stream', async () => {
    const live = createApp({
      routes: [
        {
          path: '/feed',
          events: async function* (ctx) {
            yield 'hi';
            await new Promise((resolve) =>
              ctx.signal.addEventListener('abort', resolve)
            );
          },
        },
      ],
    });
    const result = await tool(
      'fetch_page',
      { path: '/feed' },
      createMcpServer(live)
    );
    expect(result.structuredContent.html).toBe('(an event stream: not read)');
  });
});

describe('stdio', () => {
  it('reads one JSON-RPC message per line and writes one per line', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const done = serveMcp(app, { input, output });
    const lines = createInterface({ input: output });
    const received = [];
    lines.on('line', (line) => received.push(JSON.parse(line)));

    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })}\n`
    );
    input.write('not json\n\n');
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`
    );
    input.end(
      `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`
    );
    await done;
    await new Promise((resolve) => setImmediate(resolve));

    expect(received).toHaveLength(3);
    const byId = Object.fromEntries(received.map((m) => [m.id, m]));
    expect(byId[1].result.protocolVersion).toBe('2025-11-25');
    expect(byId.null.error.code).toBe(-32700);
    expect(byId[2].result.tools).toHaveLength(5);
  });
});

describe('coherent-mcp binary', () => {
  it('serves the app a module exports', async () => {
    const bin = fileURLToPath(
      new URL('../bin/coherent-mcp.js', import.meta.url)
    );
    const fixture = fileURLToPath(
      new URL('./fixtures/mcp-app.js', import.meta.url)
    );
    const child = spawn(process.execPath, [SOURCE_HOOKS_IMPORT, bin, fixture], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const lines = createInterface({ input: child.stdout });
    const first = once(lines, 'line');
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: META, name: 'get_manifest', arguments: {} } })}\n`
    );
    const [line] = await first;
    child.stdin.end();
    await once(child, 'exit');
    const response = JSON.parse(line);
    expect(response.result.structuredContent.routes).toEqual([
      { path: '/', methods: ['GET'], meta: { title: 'Home' } },
    ]);
  });

  it('explains a module without an app', async () => {
    const bin = fileURLToPath(
      new URL('../bin/coherent-mcp.js', import.meta.url)
    );
    const child = spawn(
      process.execPath,
      [SOURCE_HOOKS_IMPORT, bin, bin.replace('coherent-mcp.js', 'missing.js')],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    const [code] = await once(child, 'exit');
    expect(code).not.toBe(0);
  });
});
