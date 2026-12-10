# @coherent.js/app (prototype, not published)

Prototype of the Coherent.js 3.0 application layer: an app is an object, a
route is an object, everything else is a function.

```js
import { createApp, session, auth, requireUser, redirect } from '@coherent.js/app';

const app = createApp({
  context: () => ({ db }),
  middleware: [session({ secret }), auth({ findUser: (id) => db.users.findById(id) })],
  layout: Layout,
  routes: [
    {
      path: '/todos',
      middleware: [requireUser()],
      load: async ({ db, user }) => ({ todos: await db.todos.list(user.id) }),
      view: ({ data, form }) => TodosPage(data.todos, form),
      input: { type: 'object', required: ['title'], properties: { title: { type: 'string', minLength: 1 } } },
      action: async ({ db, user, input }) => {
        await db.todos.create(user.id, input.title);
        return redirect('/todos');
      },
    },
  ],
});

await app.fetch(new Request('http://localhost/todos')); // Web-standard
```

- `app.fetch(request)` answers Fetch requests; `serve(app)` from
  `@coherent.js/app/node` runs it on Node.
- A POST is checked (`Origin`), its form validated against `input`
  (JSON Schema, coerced, unknown fields stripped); an invalid form re-renders
  the view with `ctx.form = { values, errors }` and status 422.
- An action returns `redirect()`, partials, `fail()` or data. Partial
  requests get the page `<body>` as one morphed partial; without JavaScript
  everything degrades to full pages and redirects.
- `app.manifest()` describes the routes as JSON.

Demo: `packages/app/demo/` (sign up, log in, CRUD todos, partial updates).
Run it with `pnpm build && node packages/app/demo/server.js`; its tests are
in `test/demo.test.js`.

Private on purpose: `exports` point at `src/`, the package has no build, and
it exists to test the v3 model before anything is decided.
