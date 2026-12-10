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

## Testing

```js
import { createAppClient } from '@coherent.js/tooling/testing/app';

const browser = createAppClient(app);
await browser.post('/register', { email: 'ada@example.com', password: 'correct horse' });
const { status, text } = await browser.get('/todos');
```

The client keeps cookies and sends `Origin` on posts like a browser.

## Demo

`demo/` is a todo app with accounts: sign up, log in, create, toggle and
delete todos with partial updates, and the same flows without JavaScript.
Run it with `pnpm build && pnpm --filter @coherent.js/app demo`; its tests
are in `test/demo.test.js`.

## Limits

- One action per route: several forms on a page post to several routes.
- No streaming, Server-Sent Events or WebSockets in `{ load, view }`; a route
  can still return any Response.
- Uploads are read in memory, up to `maxBodySize`.
- `meta`, `params` and `input` must be plain JSON, since the manifest
  publishes them: write regular expressions as strings.
