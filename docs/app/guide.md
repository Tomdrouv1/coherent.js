# App Guide

`@coherent.js/app` is the application layer of Coherent.js. An app is one object, a route is an object, and everything else is a function. The app answers Web-standard `fetch` requests, so it runs on Node, Bun, Deno or a Worker, and a test is `await app.fetch(new Request(url))`.

This guide walks through the main pieces. The [package README](https://github.com/Tomdrouv1/coherent.js/blob/main/packages/app/README.md) is the full reference.

```bash
npm install @coherent.js/core @coherent.js/app
```

## Routes

A route is `{ path, params, middleware, load, view, input, action, meta, events }`. Only `path` is required, plus at least one of `view`/`load` (answers GET), `action` (answers POST) or `events` (server-sent events).

```javascript
import { createApp, redirect, fail, notFound } from '@coherent.js/app';

const app = createApp({
  context: () => ({ db }), // whatever every route needs, such as your data layer
  layout: ({ title, children }) => Page({ title, children }),
  error: ({ status, error }) => ({ h1: { text: status === 404 ? 'Not found' : 'Something went wrong' } }),
  routes: [
    {
      path: '/posts/:id',
      params: { type: 'object', properties: { id: { type: 'integer' } } },
      load: async ({ db, params }) => {
        const post = await db.posts.find(params.id);
        if (!post) throw notFound();
        return { post };
      },
      view: ({ data }) => PostPage(data.post),
    },
  ],
});
```

Every function receives `ctx`: `request`, `url`, `params` (validated and coerced against `params`), `data` (what `load` returned), `form`, `input` (in an action), `title`, `headers` (added to the response; `Set-Cookie` is appended and `Vary` merged with the framework's `Vary: Coherent-Partial`, every other header replaces its value) and whatever `context()` returns.

`createApp()` checks every route when it starts and throws a `TypeError` naming the route and the problem: unknown keys, parameters missing from the path, schemas that are not plain JSON, or two routes matching the same URLs.

## Forms and actions

A POST checks `Origin` against the app's origin (cross-site posts get a 403), reads the body (form, multipart or JSON, capped by `maxBodySize`, 1 MiB by default) and validates it against the route's `input` JSON Schema. Types are coerced and unknown fields are stripped.

- An invalid form renders the view again with status 422 and `ctx.form = { values, errors, issues, status }`. `errors` holds an English message per field; `issues` holds what failed as data, `{ code, params }` keyed by the same field path (`email`, `address.city`, `items[0]`), so a translated site writes its own message: `{ code: 'maxLength', params: { maxLength: 120 } }`. `code` is the JSON Schema keyword (`required`, `type`, `format`, `minLength`, `maxLength`, `pattern`, `enum`, ...).
- Otherwise the action runs. It returns `redirect('/x')` (303), `fail(400, { errors, message, data })` (the view again with those errors; `message` goes in `errors._form`, `data` in `ctx.form.data`), partials, a `Response`, or data (the view again with `ctx.result`).
- `ctx.form.status` is the status the page is sent with (422, or the one given to `fail()`), so a view can tell "too many requests" from "invalid input". It is unset on a GET.

Whenever the view is shown again (an invalid form, `fail()`, or data), `load` runs first, so the view gets fresh `ctx.data`: the list next to the "add" form, say. In that run `ctx.method` is `'POST'` and `ctx.form` or `ctx.result` is already set. A `load` that returns a `Response` there replaces the page and its errors, so a `load` that only redirects GET requests checks the method:

```javascript
load: (ctx) => (ctx.method === 'POST' ? {} : redirect('/en/contact', 302)),
```

```javascript
{
  path: '/signup',
  view: ({ form }) => SignupForm(form),
  input: {
    type: 'object',
    required: ['email', 'password'],
    properties: {
      email: { type: 'string', format: 'email', trim: true },
      password: { type: 'string', minLength: 12 },
    },
  },
  action: async ({ db, input, login }) => {
    if (await db.users.exists(input.email)) {
      return fail(400, { errors: { email: 'This email is already registered' } });
    }
    await login(await db.users.create(input));
    return redirect('/');
  },
}
```

## Sessions and login

```javascript
import { session, auth, requireUser } from '@coherent.js/app';

createApp({
  middleware: [
    session({ secret: process.env.SESSION_SECRET }),
    auth({ findUser: (id, { db }) => db.users.find(id) }),
  ],
  routes: [{ path: '/account', middleware: [requireUser()], view: ({ user }) => Account(user) }],
});
```

- `session()` keeps a random id in a signed, HttpOnly, SameSite cookie, and the data in a store: in memory by default (lost on restart), or any object with async `get`, `set` and `delete` (Redis, SQL).
- `auth()` adds `ctx.user`, `ctx.login(user)` (which issues a new session id) and `ctx.logout()`. Checking the password is your code's job.
- `requireUser()` sends anonymous visitors to `/login?next=<path>`.

## Cookies

`ctx.session` covers most state. For a cookie of your own (a locale, a consent flag), `getCookie(request, name)`, `setCookie(ctx, name, value, options)` and `deleteCookie(ctx, name)` from `@coherent.js/app` read and write it. `setCookie` URI-encodes the value and defaults to `Path=/`, `HttpOnly`, `SameSite=Lax`, and `Secure` when the request came over https. Options: `maxAge` (seconds), `path`, `domain`, `httpOnly`, `secure`, `sameSite` (`'Lax'`, `'Strict'`, or `'None'`, which needs `secure`).

```javascript
context: (request) => ({ locale: getCookie(request, 'locale') ?? 'en' }),
// in an action
setCookie(ctx, 'locale', 'fr', { maxAge: 60 * 60 * 24 * 365, httpOnly: false });
```

## Page updates without reloads

Add `@coherent.js/client/partial` to the page and call `enablePartials()`. Links and forms marked for it are fetched with the `Coherent-Partial` header, and the app answers with the page body as one partial that the client morphs in place, so focus, scroll position and typed text survive. Redirects and page titles follow. Without JavaScript the same routes serve full pages. See [Partial updates](../client/partial-updates.md).

## Slow parts of a page: `ctx.defer()`

Start the slow work in `load` without awaiting it, and defer it in the view:

```javascript
{
  path: '/products/:id',
  load: async ({ params }) => ({
    product: await getProduct(params.id),
    reviews: getReviews(params.id), // not awaited
  }),
  view: (ctx) => ({
    main: {
      children: [
        ProductCard(ctx.data.product),
        ctx.defer(ctx.data.reviews, Reviews, {
          fallback: { p: { text: 'Loading reviews…' } },
          error: { p: { text: 'Reviews are unavailable.' } },
        }),
      ],
    },
  }),
}
```

The page is sent at once with the fallback. Each deferred part follows in the same response when it settles. Browsers with declarative partial updates (Chromium 150+) put it in place without JavaScript, and the others run a small constant inline script, which a Content-Security-Policy can allow by hash (`DEFER_SCRIPT_HASH`). A part that fails renders its `error` option, so one slow service never breaks the page. Search engines, link previews and AI crawlers get the page with every part already in place.

## Live updates: `events`

A route's `events` async generator answers `EventSource` requests with server-sent events. `channel()` is the publish/subscribe that connects actions to open streams:

```javascript
import { channel, partial, redirect } from '@coherent.js/app';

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

With several server instances, give the channel an adapter: `@coherent.js/app/redis` (Redis pub/sub) and `@coherent.js/app/postgres` (`LISTEN`/`NOTIFY`) ship with the package and take the client you already have.

## Running the app

- `serve(app, { port })` from `@coherent.js/app/node` runs it on `node:http`. Behind a reverse proxy the request reaches Node over plain http, so the CSRF check needs the public origin: pass `origin: 'https://example.com'`, or `trustProxy: true` to build it from the last `X-Forwarded-Proto` and `X-Forwarded-Host` (else `Host`) values. Turn `trustProxy` on only when a proxy you run sets those headers: without one, any client can send them.
- `toNodeHandler(app, { origin, trustProxy })` mounts it in an existing Express, Koa or Fastify server, so you can move an app over route by route. Paths the app has no route for go to `next()`.
- `ctx.platform` is what the server passed as the second argument of `app.fetch(request, platform)`; the context function gets it too, as `context(request, platform)`. The Node adapters pass `{ ip, req, res }`: `ip` is the socket address, or the last `X-Forwarded-For` entry with `trustProxy`. On other runtimes pass your own: `Bun.serve({ fetch: (request, server) => app.fetch(request, { ip: server.requestIP(request)?.address }) })`.
- Anywhere else, `app.fetch` is the handler: `Bun.serve({ fetch: app.fetch })`, or `export default { fetch: app.fetch }` in a Worker.

## Testing

```javascript
import { createAppClient } from '@coherent.js/app/testing';

const browser = createAppClient(app);
await browser.post('/signup', { email: 'ada@example.com', password: 'correct horse battery' });
const { status, text } = await browser.get('/account');
```

The client keeps cookies and sends `Origin` on posts like a browser, so sessions and the CSRF check behave as in production. Requests get `{ ip: '127.0.0.1' }` as their platform; `createAppClient(app, { platform })` or a request's own `platform` option changes it.

## For tools and AI agents

- `app.manifest()` returns the routes as JSON (paths, methods, `params` and `input` schemas, `meta`), and `validateManifest()` checks a manifest written by hand or proposed by an LLM before its code exists.
- `coherent-mcp ./src/app.js` serves an app to an AI coding agent over the Model Context Protocol, with tools to read the manifest, validate routes, render a proposed view safely and fetch pages of the running app.

## Demo

`packages/app/demo/` is a todo app with accounts, partial updates, the same flows without JavaScript, and lists kept in sync across tabs with server-sent events. From a clone of the repository: `pnpm install && pnpm build && pnpm --filter @coherent.js/app demo`.
