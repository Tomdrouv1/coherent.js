/**
 * The conversation, kept in memory: one local user, one thread. A turn runs
 * its generation once, whoever watches it; its events are kept so a page
 * opened (or reloaded) mid-answer replays them and then follows live.
 */

import { generate } from '@coherent.js/ai';

/**
 * @param {{ settings: () => { model: object, catalog: object, retries?: number, tools?: Record<string, object> } }} options
 */
export function createConversation({ settings }) {
  const turns = [];

  return {
    turns: () => turns,
    get: (id) => turns.find((turn) => turn.id === id),
    clear() {
      for (const turn of turns) turn.controller.abort();
      turns.length = 0;
    },
    /** Start answering `text`; resolves nothing, the turn runs on its own. */
    ask(text) {
      const { model, catalog, retries = 1, tools = {} } = settings();
      const turn = createTurn(turns.length + 1, text, catalog.mode, model.name);
      const messages = history(turns, text);
      turns.push(turn);
      run(
        turn,
        labelled(
          generate({
            model,
            catalog,
            messages,
            tools,
            retries,
            signal: turn.controller.signal,
          }),
          tools
        )
      );
      return turn;
    },
  };
}

function createTurn(id, question, mode, modelName) {
  let finish;
  return {
    id,
    question,
    mode,
    modelName,
    events: [],
    listeners: new Set(),
    controller: new AbortController(),
    finished: false,
    done: new Promise((resolve) => (finish = resolve)),
    finish: () => finish(),
  };
}

async function run(turn, events) {
  try {
    for await (const event of events) {
      turn.events.push(event);
      for (const listener of turn.listeners) listener();
    }
  } catch (error) {
    turn.events.push({ type: 'failed', error: error.message, raw: '' });
  }
  turn.finished = true;
  turn.finish();
  for (const listener of turn.listeners) listener();
}

/** Each tool call with the words the page shows for it ("Read notes.txt"). */
async function* labelled(events, tools) {
  for await (const event of events) {
    const label = event.type === 'tool-call' && tools[event.name]?.label;
    yield label ? { ...event, label: label(event.arguments ?? {}) } : event;
  }
}

/**
 * Earlier questions and the model's raw answers, so it can refer back.
 * Failed turns are left out: their raw text would teach it broken JSON.
 */
function history(turns, text) {
  const messages = [];
  for (const turn of turns) {
    const done = turn.events.find((event) => event.type === 'done');
    if (!done) continue;
    messages.push(
      { role: 'user', content: turn.question },
      { role: 'assistant', content: done.stats.raw }
    );
  }
  return [...messages, { role: 'user', content: text }];
}

/**
 * The turn's events: those already there, then each new one, until the turn
 * is finished or `signal` aborts.
 *
 * @returns {AsyncGenerator<object>}
 */
export async function* follow(turn, signal) {
  let seen = 0;
  while (!signal?.aborted) {
    while (seen < turn.events.length) yield turn.events[seen++];
    if (turn.finished) return;
    await new Promise((resolve) => {
      const wake = () => {
        turn.listeners.delete(wake);
        signal?.removeEventListener('abort', wake);
        resolve();
      };
      turn.listeners.add(wake);
      signal?.addEventListener('abort', wake, { once: true });
    });
  }
}
