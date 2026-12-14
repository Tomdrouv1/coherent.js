/**
 * The agent app: one object. The model adapter is passed in, so tests run it
 * on a scripted model and server.js on Ollama.
 *
 *   const app = createAgentApp({ createModel: (settings) => ollama(settings) });
 */

import { createApp, redirect, partial, notFound } from '@coherent.js/app';
import { freeTree, listOllamaModels } from '@coherent.js/ai';
import { catalog } from './catalog.js';
import { createConversation, follow } from './conversation.js';
import {
  Layout,
  ChatPage,
  Turn,
  Blocks,
  SettingsPage,
  ErrorPage,
  isFinished,
} from './views.js';

const catalogs = { catalog, 'free-tree': freeTree() };

const settingsInput = {
  type: 'object',
  required: ['url', 'model', 'mode'],
  properties: {
    url: { type: 'string', trim: true, pattern: '^https?://', maxLength: 200 },
    model: { type: 'string', trim: true, minLength: 1, maxLength: 200 },
    mode: { type: 'string', enum: Object.keys(catalogs) },
    temperature: { type: 'number', minimum: 0, maximum: 2 },
    retries: { type: 'integer', minimum: 0, maximum: 3 },
  },
};

/**
 * @param {object} options
 * @param {(settings: object) => { name: string, stream: Function }} options.createModel
 * @param {object} [options.settings] - initial settings
 * @param {typeof fetch} [options.fetch] - used to list Ollama's models
 * @param {Record<string, object>} [options.tools] - tools the model may call (see tools.js)
 */
export function createAgentApp({
  createModel,
  settings: initial = {},
  fetch: fetchImpl = fetch,
  tools = {},
}) {
  const settings = {
    url: 'http://localhost:11434',
    model: '',
    mode: 'catalog',
    temperature: 0.2,
    retries: 1,
    ...initial,
  };
  const conversation = createConversation({
    settings: () => ({
      model: createModel(settings),
      catalog: catalogs[settings.mode],
      retries: settings.retries,
      tools,
    }),
  });

  return createApp({
    layout: Layout,
    error: ErrorPage,
    routes: [
      {
        path: '/',
        meta: { title: 'Chat' },
        load: () => {
          const turns = conversation.turns();
          const pending = new Map(
            turns
              .filter((turn) => !isFinished(turn))
              .map((turn) => [turn.id, turn.done])
          );
          return { turns, pending };
        },
        view: ({ data, defer }) =>
          ChatPage({ ...data, settings, tools, defer }),
        input: {
          type: 'object',
          required: ['message'],
          properties: {
            message: {
              type: 'string',
              trim: true,
              minLength: 1,
              maxLength: 4000,
            },
          },
        },
        action: ({ input }) => {
          if (!settings.model) return redirect('/settings');
          const turn = conversation.ask(input.message);
          // Without JavaScript the app turns partials into a redirect back,
          // and the page waits for the answer with ctx.defer.
          return [partial('log', Turn(turn), { swap: 'append' })];
        },
      },
      {
        path: '/turns/:id',
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'integer', minimum: 1 } },
        },
        // A plain async function returning the generator, not an async
        // function*: a generator's body only runs once the 200 is sent, so an
        // unknown turn could not be a 404 (and EventSource would retry forever).
        async events({ params, signal }) {
          const turn = conversation.get(params.id) ?? notFound();
          return turnUpdates(turn, signal);
        },
      },
      {
        path: '/reset',
        action: () => {
          conversation.clear();
          return redirect('/');
        },
      },
      {
        path: '/settings',
        meta: { title: 'Settings' },
        load: async () => {
          try {
            return {
              models: await listOllamaModels({
                url: settings.url,
                fetch: fetchImpl,
                signal: AbortSignal.timeout(2000),
              }),
            };
          } catch (error) {
            return { models: [], modelsError: error.message };
          }
        },
        view: ({ data, form }) =>
          SettingsPage({ settings, tools, form, ...data }),
        input: settingsInput,
        action: ({ input }) => {
          Object.assign(settings, input);
          return redirect('/');
        },
      },
    ],
  });
}

/**
 * A turn's updates as partials: the whole block list on each event, which
 * is idempotent, so a reconnection that replays from the start changes
 * nothing; the finished turn last, without its stream attribute, so the
 * client closes the connection instead of reconnecting.
 */
async function* turnUpdates(turn, signal) {
  for await (const event of follow(turn, signal)) {
    const last = event.type === 'done' || event.type === 'failed';
    yield last
      ? partial(`turn-${turn.id}`, Turn(turn))
      : partial(`turn-${turn.id}-blocks`, Blocks(turn));
  }
}
