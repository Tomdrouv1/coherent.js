import {
  createApp,
  redirect,
  fail,
  session,
  auth,
  requireUser,
  memoryStore,
  validateManifest,
  channel,
  partial,
  DEFER_SCRIPT_HASH,
  isCrawler,
} from '@coherent.js/app';
import { serve, toNodeHandler, toRequest } from '@coherent.js/app/node';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createMcpServer, serveMcp } from '@coherent.js/app/mcp';

interface Db {
  todos: {
    list(userId: number): Promise<Array<{ id: number; title: string }>>;
  };
  users: { findById(id: number): Promise<{ id: number } | null> };
}
declare const db: Db;

const app = createApp<{ db: Db }>({
  context: () => ({ db }),
  middleware: [
    session({
      secret: 'x'.repeat(32),
      store: memoryStore(),
      sameSite: 'Strict',
    }),
    auth({ findUser: (id: number) => db.users.findById(id) }),
  ],
  onError: (error, ctx) => console.error(ctx.url.pathname, error),
  routes: [
    {
      path: '/todos',
      meta: { title: 'My todos' },
      middleware: [requireUser()],
      load: async ({ db: database, user }) => ({
        todos: await database.todos.list(user.id),
      }),
      view: ({ data, form }) => ({
        ul: {
          children: data.todos.map((t: { title: string }) => ({
            li: { text: t.title },
          })),
        },
        'data-errors': Object.keys(form.errors).length,
      }),
      input: {
        type: 'object',
        required: ['title'],
        properties: { title: { type: 'string' } },
      },
      action: async ({ input }) =>
        input?.title ? redirect('/todos') : fail(400, { message: 'no' }),
    },
  ],
});

const response: Promise<Response> = app.fetch(new Request('http://localhost/'));
void response;
const ok: boolean = validateManifest(app.manifest()).valid;
void ok;
serve(app, { port: 3000 });
const handler = toNodeHandler(app, { fallthrough: true });
void handler;
// An adapter of its own passes `res`, so that a closed connection aborts.
export const adapt = (req: IncomingMessage, res: ServerResponse): Request =>
  toRequest(req, 'https://example.com', res);

// @ts-expect-error unknown route keys are refused
createApp({ routes: [{ path: '/', lod: () => null }] });

// Deferred parts and server-sent events.
const updates = channel<number>();
createApp<{ db: Db }>({
  routes: [
    {
      path: '/live',
      load: () => ({ slow: Promise.resolve(42) }),
      view: (ctx) =>
        ctx.defer(
          ctx.data.slow as Promise<number>,
          (n) => ({ p: { text: String(n.toFixed(0)) } }),
          { fallback: 'Loading…', error: (e: unknown) => String(e) }
        ),
      async *events(ctx) {
        yield 'hello';
        yield { event: 'tick', data: { n: 1 }, id: 1 };
        for await (const n of updates.subscribe(ctx.signal)) {
          yield partial('count', { span: { text: String(n) } });
        }
      },
    },
  ],
});
updates.publish(1);
const csp: string = `script-src 'self' ${DEFER_SCRIPT_HASH}`;
const crawled: boolean = isCrawler(new Request('https://example.com/'));
void crawled;
createApp({
  routes: [{ path: '/', view: () => ({ p: { text: 'x' } }) }],
  isCrawler: (request) => request.headers.has('x-prerender'),
});
void csp;

// MCP server.
const mcp = createMcpServer(app, { name: 'todos', allowActions: false });
void mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
void serveMcp(app);

// Channel adapters.
import { memoryAdapter, type ChannelAdapter } from '@coherent.js/app';
import { redisAdapter } from '@coherent.js/app/redis';
import { postgresAdapter, MAX_PAYLOAD } from '@coherent.js/app/postgres';

declare const redisClient: {
  publish(channel: string, message: string): Promise<number>;
  subscribe(
    channel: string,
    listener: (message: string) => void
  ): Promise<void>;
  unsubscribe(
    channel: string,
    listener: (message: string) => void
  ): Promise<void>;
};
declare const pgPool: import('@coherent.js/app/postgres').PostgresPool;

const viaRedis = channel<{ id: number }>({
  adapter: redisAdapter({
    publisher: redisClient,
    subscriber: redisClient,
    name: 'todos',
  }),
  onError: (error) => console.error(error),
});
const viaPostgres = channel({
  adapter: postgresAdapter({ pool: pgPool, name: 'todos' }),
});
const custom: ChannelAdapter<string> = memoryAdapter<string>();
const published: Promise<void> = viaRedis.publish({ id: 1 });
const ready: Promise<void> = viaPostgres.subscribe().ready;
void [custom, published, ready, MAX_PAYLOAD];

import { getCookie, setCookie, deleteCookie } from '@coherent.js/app';
import type { FormIssue, Platform } from '@coherent.js/app';

const platformApp = createApp({
  context: (request: Request, platform: Platform) => ({
    ip: platform.ip,
    locale: getCookie(request, 'locale') ?? 'en',
  }),
  routes: [
    {
      path: '/contact',
      input: { type: 'object', properties: { name: { type: 'string' } } },
      view: (ctx) => {
        const issue: FormIssue | undefined = ctx.form.issues.name;
        const status: number | undefined = ctx.form.status;
        const ip: string | undefined = ctx.platform.ip;
        return { p: { text: `${issue?.code ?? ''} ${status ?? 200} ${ip}` } };
      },
      action: (ctx) => {
        setCookie(ctx, 'locale', 'fr', { maxAge: 3600, sameSite: 'Strict' });
        deleteCookie(ctx, 'old');
        return fail(429, { message: 'Slow down', data: { retryAfter: 60 } });
      },
    },
  ],
});
const viaPlatform: Promise<Response> = platformApp.fetch(
  new Request('http://localhost/contact'),
  { ip: '203.0.113.7' }
);
toNodeHandler(platformApp, { trustProxy: true });
serve(platformApp, { port: 3000, trustProxy: true });
void viaPlatform;
