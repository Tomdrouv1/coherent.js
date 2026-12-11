/**
 * The whole demo application: one object. Routes are data plus functions;
 * the database and the user lookup are adapters passed in.
 *
 *   const app = createTodoApp({ db: createMemoryDb(), secret });
 *   await app.fetch(new Request('http://localhost/login'));
 */

import {
  createApp,
  session,
  auth,
  requireUser,
  redirect,
  fail,
  notFound,
  partial,
  channel,
} from '@coherent.js/app';
import {
  Layout,
  CredentialsPage,
  TodosPage,
  TodoItem,
  TodoCount,
  ErrorPage,
} from './views.js';

const credentials = {
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string', format: 'email', maxLength: 254, trim: true },
    password: { type: 'string', minLength: 8, maxLength: 200 },
  },
};

const todoId = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1 } },
};

/** Only same-site paths in ?next=, never //evil.example or https://… */
const safeNext = (url, fallback) => {
  const next = url.searchParams.get('next');
  return next && next.startsWith('/') && !next.startsWith('//')
    ? next
    : fallback;
};

/**
 * @param {object} options
 * @param {string} [options.base] - path prefix the app is mounted under
 *   ('/demo' on the website, where it runs in a service worker); '' at the root
 * @param {object} [options.store] - session store (default: in memory)
 * @param {Function[]} [options.middleware] - run before the session; the
 *   website's service worker keeps the session cookie with one
 */
export function createTodoApp({
  db,
  secret,
  base = '',
  store,
  middleware = [],
}) {
  const to = (path) => base + path;
  const signedIn = requireUser({ loginPath: to('/login') });
  // Every change to a user's list, so their other tabs follow it live.
  const changes = channel();
  const changed = (user) => changes.publish(user.id);
  const listPartials = (todos) => [
    partial(
      'todos',
      todos.map((todo) => TodoItem(todo, base)),
      {
        swap: 'inner',
      }
    ),
    partial('todo-count', TodoCount(todos)),
  ];

  return createApp({
    context: () => ({ db, base }),
    middleware: [
      ...middleware,
      session({ secret, store }),
      auth({ findUser: (id) => db.users.findById(id) }),
    ],
    layout: Layout,
    error: ErrorPage,
    routes: [
      {
        path: to('/'),
        load: ({ user }) => redirect(to(user ? '/todos' : '/login')),
      },
      {
        path: to('/register'),
        meta: { title: 'Sign up' },
        view: ({ form }) =>
          CredentialsPage({
            form,
            title: 'Sign up',
            action: to('/register'),
            submit: 'Create account',
          }),
        input: credentials,
        async action({ input, db, login }) {
          const user = await db.users.create(input);
          if (!user)
            return fail(422, {
              errors: { email: 'This email is already registered' },
            });
          login(user);
          return redirect(to('/todos'));
        },
      },
      {
        path: to('/login'),
        meta: { title: 'Log in' },
        view: ({ form, url }) =>
          CredentialsPage({
            form,
            title: 'Log in',
            action: to('/login'),
            submit: 'Log in',
            next: url.searchParams.get('next'),
          }),
        input: credentials,
        async action({ input, db, login, url }) {
          const user = await db.users.verify(input);
          if (!user) return fail(400, { message: 'Wrong email or password' });
          login(user);
          return redirect(safeNext(url, to('/todos')));
        },
      },
      {
        path: to('/logout'),
        action({ logout }) {
          logout();
          return redirect(to('/login'));
        },
      },
      {
        path: to('/todos'),
        meta: { title: 'My todos' },
        middleware: [signedIn],
        load: async ({ db, user }) => ({ todos: await db.todos.list(user.id) }),
        view: TodosPage,
        input: {
          type: 'object',
          required: ['title'],
          properties: {
            title: { type: 'string', trim: true, minLength: 1, maxLength: 200 },
          },
        },
        // Server-sent events on the same URL: the page listens with
        // data-coherent-events and morphs the list when another tab changes it.
        async *events({ db, user, signal }) {
          for await (const userId of changes.subscribe(signal)) {
            if (userId === user.id)
              yield listPartials(await db.todos.list(user.id));
          }
        },
        async action({ db, user, input }) {
          await db.todos.create(user.id, input.title);
          changed(user);
          // Post/Redirect/Get. With JavaScript, the app renders /todos right
          // away and the client morphs the page: no second request.
          return redirect(to('/todos'));
        },
      },
      {
        path: to('/todos/:id/toggle'),
        params: todoId,
        middleware: [signedIn],
        async action({ db, user, params }) {
          const todo = (await db.todos.get(user.id, params.id)) ?? notFound();
          await db.todos.update(todo, { done: !todo.done });
          changed(user);
          // Targeted partials: only what changed. Without JavaScript the app
          // turns this into a redirect back to the page.
          return [
            partial(`todo-${todo.id}`, TodoItem(todo, base)),
            partial('todo-count', TodoCount(await db.todos.list(user.id))),
          ];
        },
      },
      {
        path: to('/todos/:id/delete'),
        params: todoId,
        middleware: [signedIn],
        async action({ db, user, params }) {
          const todo = (await db.todos.get(user.id, params.id)) ?? notFound();
          await db.todos.remove(todo);
          changed(user);
          return [
            partial(`todo-${todo.id}`, null, { swap: 'remove' }),
            partial('todo-count', TodoCount(await db.todos.list(user.id))),
          ];
        },
      },
    ],
  });
}
