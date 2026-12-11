import {
  createApp,
  redirect,
  fail,
  session,
  auth,
  requireUser,
  memoryStore,
  validateManifest,
} from '@coherent.js/app';
import { serve, toNodeHandler } from '@coherent.js/app/node';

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

// @ts-expect-error unknown route keys are refused
createApp({ routes: [{ path: '/', lod: () => null }] });
