# @coherent.js/app

The Coherent.js application layer. An app is an object, a route is an
object, and everything else is a function. The app answers Web-standard
Fetch requests, so it runs on Node, Bun, Deno or a Worker, and a test is
`await app.fetch(new Request(url))`.

```bash
pnpm add @coherent.js/core @coherent.js/app
```

```js
import { createApp, session, auth, requireUser, redirect, fail } from '@coherent.js/app';
import { serve } from '@coherent.js/app/node';

const app = createApp({
  context: () => ({ db }), // your data layer, see docs/data/bring-your-own-database.md
  middleware: [
    session({ secret: process.env.SESSION_SECRET }),
    auth({ findUser: (id, { db }) => db.users.findById(id) }),
  ],
  layout: ({ title, user, children }) => ({
    html: {
      children: [
        { head: { children: [{ title: { text: title ?? 'Todos' } }] } },
        { body: { children: [Nav({ user }), children] } },
      ],
    },
  }),
  error: ({ error }) => ({ h1: { text: error.message } }),
  routes: [
    {
      path: '/todos',
      meta: { title: 'My todos' },
      middleware: [requireUser()],
      load: async ({ db, user }) => ({ todos: await db.todos.list(user.id) }),
      view: ({ data, form }) => TodosPage(data.todos, form),
      input: {
        type: 'object',
        required: ['title'],
        properties: { title: { type: 'string', trim: true, minLength: 1, maxLength: 200 } },
      },
      action: async ({ db, user, input }) => {
        if (await db.todos.isFull(user.id)) return fail(400, { message: 'List is full' });
        await db.todos.create(user.id, input.title);
        return redirect('/todos');
      },
    },
  ],
});

serve(app, { port: 3000 });
```

## The model

**A route** is `{ path, params, middleware, load, view, input, action, meta }`.
Only `path` is required, plus a `view` or `load` (answers GET) and/or an
`action` (answers POST). `createApp()` checks every route and throws a
`TypeError` naming the route and the problem: unknown keys, `:name`
parameters, schemas that are not plain JSON, `params` that describe a
parameter the path lacks, two routes that match the same URLs.

**ctx** is what every function receives: `request`, `url`, `params`
(validated and coerced against `params`), `data` (what `load` returned),
`form` (`{ values, errors }`), `input` (in an action), `title`, `headers`
(added to the response) and whatever `context()` returns.

**GET** runs the route's middleware, then `load`, then `view`, inside the
`layout`. `load` may return a Response instead (a redirect, `json()`), and may
set `ctx.title`, which defaults to `meta.title`.

**POST** checks `Origin` against the app's origin (cross-site form posts are
refused with 403), reads the body (form, multipart or JSON; at most
`maxBodySize` bytes, default 1 MiB, counted while reading so a chunked upload
is capped too) and validates it against `input` (types coerced, unknown fields
stripped). An invalid form renders the view again with
`ctx.form = { values, errors }` and status 422. Otherwise the action runs and
returns:

| Return | Result |
| --- | --- |
| `redirect('/x')` | 303 (rendered in place for partial requests, see below) |
| `fail(400, { errors, message })` | the view again with those errors |
| partials (`partial('id', tree)`) | applied by the client; without JavaScript, a redirect back |
| a Response | sent as is |
| data or nothing | the view again with `ctx.result` |

**Errors.** Throw `httpError(404)`, `notFound()` or any error from a
middleware, `load` or `action`: the `error` view renders with `ctx.status` and
`ctx.error`. Messages of 5xx errors are never shown; the error goes to
`onError(error, ctx)` (default `console.error`).

## Partial updates

With `@coherent.js/client/partial` on the page (`enablePartials()`), links and
forms marked for it are fetched with the `Coherent-Partial` header. The app
answers with the page `<body>` as one partial that the client morphs, so
focus, scroll and typed text survive. Three headers complete it:

- `Coherent-Title`: the new page title (`ctx.title`), URI-encoded.
- `Coherent-Location`: an action redirected; the app rendered the target in
  place and the client updates the address bar.
- `Coherent-Redirect`: a redirect to another site; the client navigates.

Without JavaScript the same routes serve full pages and real redirects.

## Slow parts of a page: `ctx.defer()`

```js
{
  path: '/products/:id',
  // Not awaited: the page does not wait for the reviews.
  load: async ({ params }) => ({
    product: await getProduct(params.id),
    reviews: getReviews(params.id),
  }),
  view: (ctx) => ({ main: { children: [
    ProductCard(ctx.data.product),
    ctx.defer(ctx.data.reviews, Reviews, {
      fallback: { p: { text: 'Loading reviews…' } },
      error: { p: { text: 'Reviews are unavailable.' } },
    }),
  ] } }),
}
```

The page is sent at once with the fallback in a placeholder. Each deferred
part follows in the same response as soon as it settles, in the order they
settle, as a `<template for>`: the browser puts it in place by itself, with
no JavaScript, using declarative partial updates (HTML standard, Chromium
150+; WebKit and Mozilla support the proposal). Other browsers run a small
constant inline script sent after each part, and on partial navigations
`@coherent.js/client` applies the parts. A part that fails is reported to
`onError` and renders its `error` option, or nothing: one slow service never
breaks the page.

- Crawlers wait: search engines, link previews and AI crawlers (`isCrawler`,
  by user agent; pass `createApp({ isCrawler })` to decide yourself) get the
  page with every deferred part in place, so what they index is the content
  and never a fallback. The view runs again with the settled values, which
  is why `ctx.defer()` takes promises created in `load`: a promise created in
  the view is a new one on every run, and after three runs it is streamed
  as usual.
- Without JavaScript in a browser that lacks `<template for>` (Firefox and
  Safari today), the fallback stays: defer secondary content, not the
  content the page is for.
- The inline script is constant, so a Content-Security-Policy can allow it by
  hash: `script-src 'self' ${DEFER_SCRIPT_HASH}`.
- A promise created in `load` and left alone while `load` awaits something
  else can reject unhandled before the view takes it, as in any JavaScript:
  create the slow promises last.

## Live updates: `events`

A route's `events` is an async generator. A GET that accepts
`text/event-stream` (EventSource sends it) gets what it yields as server-sent
events; when the route has no view, every GET does.

```js
const changes = channel();

{
  path: '/todos',
  view: TodosPage, // its root has data-coherent-events="/todos"
  async action({ db, user, input }) {
    await db.todos.create(user.id, input.title);
    changes.publish(user.id);
    return redirect('/todos');
  },
  async *events({ db, user, signal }) {
    for await (const userId of changes.subscribe(signal)) {
      if (userId === user.id) yield partial('todos', TodoList(await db.todos.list(user.id)));
    }
  },
}
```

- Yield `partial()` nodes (sent as `partial` events, which
  `data-coherent-events` in `@coherent.js/client/partial` applies), strings,
  or `{ event, data, id, retry }` objects (non-string data is sent as JSON).
- Middleware runs first, so `requireUser()` protects a stream like a page.
- `ctx.signal` aborts when the client disconnects: pass it to whatever the
  generator waits on. A comment is sent every 15 seconds so proxies keep the
  connection open. On reconnection, `Last-Event-ID` is in
  `ctx.request.headers`.
- `channel()` is publish/subscribe inside one process by default. With
  several instances, give it an adapter (below).

### Several instances: channel adapters

An adapter carries a channel's messages between processes. Two ship with
the package, without dependencies: they take the client you already made.

```js
import { channel } from '@coherent.js/app';

// Redis pub/sub, with the `redis` package (node-redis 4+)
import { createClient } from 'redis';
import { redisAdapter } from '@coherent.js/app/redis';
const publisher = await createClient({ url }).connect();
const subscriber = await publisher.duplicate().connect(); // its own connection
const changes = channel({ adapter: redisAdapter({ publisher, subscriber, name: 'todos' }) });

// Postgres LISTEN/NOTIFY, with the `pg` package
import pg from 'pg';
import { postgresAdapter } from '@coherent.js/app/postgres';
const changes = channel({ adapter: postgresAdapter({ pool: new pg.Pool(), name: 'todos' }) });
```

- The channel subscribes upstream when the first local stream opens and
  unsubscribes when the last one closes; the Postgres adapter holds one
  pooled client for `LISTEN` only meanwhile.
- Messages travel as JSON (`partial()` nodes do). Postgres caps a
  notification at 8000 bytes: publish ids and let `events` read the rest.
- `publish()` resolves once the adapter took the message and never rejects:
  failures go to `channel({ onError })` (default `console.error`), so an
  action never fails because Redis blinked.
- Any `{ publish(message), subscribe(onMessage) → unsubscribe }` object is
  an adapter, as long as it delivers every message, the publisher's own
  included. For ioredis, wrap `sub.subscribe(name)` and
  `sub.on('message', (channel, text) => ...)` that way.

### Why no WebSockets

The Fetch API has no standard way for a server to accept a WebSocket: Deno
has `Deno.upgradeWebSocket(request)`, Bun has `server.upgrade(request)`, and
Node has no WebSocket server at all (it needs the `ws` package). A `socket`
key would make the app runtime-specific and add a dependency. Server-sent
events plus form posts cover live pages, notifications and progress; for a
real two-way channel (a game, collaborative editing), attach `ws` to the
same `node:http` server next to `toNodeHandler(app)`.

## Sessions and login

`session({ secret, store, cookie, maxAge, sameSite, secure })` keeps a random
id in an HMAC-signed, HttpOnly, SameSite cookie (Secure on https) and the data
in a store: `memoryStore()` by default, which loses sessions on restart, or
any object with async `get(id)`, `set(id, data, maxAge)` and `delete(id)`
(Redis, SQL). `ctx.session` has `get`, `set`, `delete`, `regenerate` and
`destroy`.

`auth({ findUser })` adds `ctx.user`, `ctx.login(user)` (which regenerates the
session id) and `ctx.logout()`. Checking a password is the app's job.
`requireUser({ loginPath })` sends anonymous visitors to
`/login?next=<path>`.

## Running it

- `serve(app, { port, host, origin })` from `@coherent.js/app/node` runs it on
  node:http. Pass `origin` (`https://example.com`) behind a proxy, so the
  CSRF check compares the public origin.
- `toNodeHandler(app)` mounts it in an existing server, to move an app route
  by route: `expressApp.use(toNodeHandler(app))`. Paths the app has no route
  for go to `next()`. Mount it before any body parser.
- Anywhere else, `app.fetch` is the handler (`Bun.serve({ fetch: app.fetch })`,
  `export default { fetch: app.fetch }` in a Worker).

## The manifest

`app.manifest()` returns the routes as JSON: path, methods, `params` and
`input` schemas, `meta`. No code. Tools and LLMs can read an app's structure
from it, generate API docs or contract tests, or notice that a change broke a
form.

`manifestSchema` (also published as `@coherent.js/app/manifest.schema.json`)
describes that JSON, and `validateManifest(manifest)` checks a manifest that
did not come from `app.manifest()` (written by hand, or proposed by an LLM)
against the schema and the rules `createApp()` enforces, returning
`{ valid, errors: [{ path, message }] }`.

## For AI agents: the MCP server

`@coherent.js/app/mcp` exposes an app to an AI coding agent over the Model
Context Protocol, so the agent works from the app's structure instead of
guessing it from files:

| Tool                | What it does                                                                      |
| ------------------- | --------------------------------------------------------------------------------- |
| `get_manifest`      | the routes as JSON (`app.manifest()`)                                             |
| `get_schemas`       | the JSON Schemas of a manifest and of a view tree                                 |
| `validate_manifest` | checks proposed routes before any code is written                                 |
| `render_view`       | renders a proposed view in untrusted mode (no raw HTML, handlers or `javascript:`) |
| `fetch_page`        | requests a page of the running app and returns its status and HTML                 |

Export the app from a module and point the client at it:

```json
{ "mcpServers": { "my-app": { "command": "npx", "args": ["coherent-mcp", "./src/app.js"] } } }
```

`coherent-mcp <module>` uses the module's default export (or `--export
name`). `fetch_page` only sends GET requests unless `--allow-actions` is set,
since a POST runs an action and changes data: give it a development database.
In code, `serveMcp(app, options)` serves stdio and `createMcpServer(app)`
answers single messages.

The server has no dependency. It speaks the stateless 2026-07-28 protocol
(`server/discover`, per-request `_meta`) and the `initialize` handshake of
2024-11-05 to 2025-11-25, which most clients still use; it was checked with
the official TypeScript SDK client. `render_view` checks a tree against the
whole node schema (`get_schemas().node`) and then renders it in untrusted
mode, so a tree it accepts is one a schema-constrained model could have
produced and one that renders safely.

## Testing

```js
import { createAppClient } from '@coherent.js/app/testing';

const browser = createAppClient(app);
await browser.post('/register', { email: 'ada@example.com', password: 'correct horse' });
const { status, text } = await browser.get('/todos');
```

The client keeps cookies and sends `Origin` on posts like a browser. Pass
`stream: true` to read an event stream from `response.body` yourself.

## Demo

`demo/` is a todo app with accounts: sign up, log in, create, toggle and
delete todos with partial updates, the same flows without JavaScript, and
the list kept in sync across a user's tabs with server-sent events.
Run it with `pnpm build && pnpm --filter @coherent.js/app demo`; its tests
are in `test/demo.test.js`.

The same app runs live on [coherentjs.dev/demo](https://coherentjs.dev/demo/),
which is a static site: there `app.fetch()` answers in a service worker, with
a browser database adapter (`website/src/demo/`). Only the adapter changes.

## Limits

- One action per route: several forms on a page post to several routes.
- No WebSockets (see above); a route can still return any Response.
- Uploads are read in memory, up to `maxBodySize`.
- `meta`, `params` and `input` must be plain JSON, since the manifest
  publishes them: write regular expressions as strings.
