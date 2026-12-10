/**
 * Responses that keep going after the first byte: deferred parts of a page,
 * and server-sent events. Both stay inside the route object:
 *
 *   {
 *     path: '/products/:id',
 *     load: (ctx) => ({ product: getProduct(ctx.params.id), reviews: getReviews(ctx.params.id) }),
 *     view: (ctx) => ({ main: { children: [
 *       ProductCard(ctx.data.product),
 *       ctx.defer(ctx.data.reviews, Reviews, { fallback: 'Loading reviews…' }),
 *     ] } }),
 *     events: async function* (ctx) {
 *       for await (const review of reviewsChannel.subscribe(ctx.signal)) {
 *         yield partial('reviews', Reviews([review]), { swap: 'append' });
 *       }
 *     },
 *   }
 */

import { render, partial } from '@coherent.js/core';

/** Prefix of the ids of the placeholders ctx.defer() renders. */
export const DEFER_PREFIX = 'coherent-defer-';

/**
 * Runs once after each deferred <template> of a full page load: moves the
 * template's content into its placeholder, so deferred content shows without
 * @coherent.js/client. Constant text, so a Content-Security-Policy can allow
 * it by hash (DEFER_SCRIPT_HASH) instead of 'unsafe-inline'.
 */
export const DEFER_SCRIPT =
  '{const s=document.currentScript,t=s.previousElementSibling,e=document.getElementById(t.dataset.coherentTarget);if(e)e.replaceChildren(t.content);t.remove();s.remove()}';

/** CSP source for DEFER_SCRIPT: `script-src 'self' ${DEFER_SCRIPT_HASH}`. */
export const DEFER_SCRIPT_HASH =
  "'sha256-RT7xivl0312+sBEiG2aTtOMWUsp3E+0FnGUmbQkhtAs='";

/** How often an idle event stream sends a comment, so proxies keep it open. */
export const HEARTBEAT_MS = 15_000;

const encoder = new TextEncoder();

// ---------------------------------------------------------------------------
// ctx.defer()
// ---------------------------------------------------------------------------

/**
 * Give `ctx` its defer() method. Deferred parts are collected while the view
 * runs and streamed after the page by deferredBody().
 */
export function enableDefer(ctx) {
  const deferred = [];
  ctx.defer = function defer(promise, view, options = {}) {
    if (typeof view !== 'function') {
      throw new TypeError('ctx.defer(promise, view): view must be a function');
    }
    const { fallback = [], tag = 'div', error } = options;
    if (typeof tag !== 'string' || !/^[a-z][a-z0-9-]*$/.test(tag)) {
      throw new TypeError('ctx.defer(): tag must be an element name');
    }
    const id = `${DEFER_PREFIX}${deferred.length + 1}`;
    const settled = Promise.resolve(promise).then(
      (value) => ({ ok: true, value }),
      (reason) => ({ ok: false, reason })
    );
    deferred.push({ id, settled, view, error });
    return { [tag]: { id, 'aria-busy': 'true', children: fallback } };
  };
  return deferred;
}

/**
 * A rejected promise that load() returned in its data is handled only when
 * the view defers it, after an await: mark it handled now, so Node does not
 * treat it as an unhandled rejection in between. Top-level values only.
 */
export function markPromisesHandled(data) {
  if (!data || typeof data !== 'object') return;
  for (const value of Object.values(data)) {
    if (value && typeof value.then === 'function' && value.catch) {
      value.catch(() => {});
    }
  }
}

/**
 * The page with its deferred parts streamed after it, in the order they
 * settle. `head` is everything sent at once, `tail` closes the document.
 * A deferred part that fails is reported and rendered with its `error`
 * option (nothing by default), so one slow service never breaks the page.
 *
 * @param {{ head: string, tail: string, deferred: object[], inline: boolean, report: (error: unknown) => void }} parts
 *   inline: add the script that applies each part (full page loads); the
 *   partial client applies them itself.
 */
export function deferredBody({ head, tail, deferred, inline, report }) {
  async function* chunks() {
    yield head;
    const pending = new Map();
    let next = 0;
    for (;;) {
      // A deferred view may defer again: pick up parts added meanwhile.
      while (next < deferred.length) {
        const entry = deferred[next];
        const index = next++;
        pending.set(
          index,
          entry.settled.then((outcome) => ({ index, entry, outcome }))
        );
      }
      if (pending.size === 0) break;
      const { index, entry, outcome } = await Promise.race(pending.values());
      pending.delete(index);
      yield (
        renderDeferred(entry, outcome, report) +
        (inline ? `<script>${DEFER_SCRIPT}</script>` : '')
      );
    }
    yield tail;
  }
  return toByteStream(chunks());
}

function renderDeferred(entry, outcome, report) {
  let content;
  try {
    if (!outcome.ok) throw outcome.reason;
    content = entry.view(outcome.value);
  } catch (error) {
    report(error);
    try {
      content =
        typeof entry.error === 'function'
          ? entry.error(error)
          : (entry.error ?? []);
    } catch (again) {
      report(again);
      content = [];
    }
  }
  return render(partial(entry.id, content, { swap: 'inner' }));
}

// ---------------------------------------------------------------------------
// Server-sent events
// ---------------------------------------------------------------------------

/**
 * Turn what a route's `events(ctx)` yields into a text/event-stream body:
 *
 * - a partial() node, or an array of them: a `partial` event, which
 *   `data-coherent-events` in @coherent.js/client/partial applies to the page;
 * - a string: a message with that data;
 * - `{ event?, data, id?, retry? }`: that event; non-string data is sent as
 *   JSON.
 *
 * The stream ends when the iterator does, or when the client goes away:
 * `ctx.signal` is then aborted, so the generator can stop waiting.
 *
 * @param {AsyncIterable<unknown>} events
 * @param {{ abort: () => void, report: (error: unknown) => void }} hooks
 */
export function eventStream(events, { abort, report }) {
  const iterator = events[Symbol.asyncIterator]();
  let timer;
  let closed = false;
  const stop = () => {
    closed = true;
    clearInterval(timer);
    abort();
  };

  return new ReadableStream({
    start(controller) {
      const send = (text) => {
        if (!closed) controller.enqueue(encoder.encode(text));
      };
      // Sent at once so the browser's EventSource fires `open`.
      send(': connected\n\n');
      timer = setInterval(() => send(': ping\n\n'), HEARTBEAT_MS);
      timer.unref?.();
      (async () => {
        try {
          for (;;) {
            const { done, value } = await iterator.next();
            if (done || closed) break;
            send(formatEvent(value));
          }
        } catch (error) {
          if (!closed) report(error);
        } finally {
          if (!closed) {
            stop();
            controller.close();
          }
        }
      })();
    },
    cancel() {
      stop();
      // Settles once the generator reaches its next yield or return; a
      // generator waiting on ctx.signal gets there right away.
      Promise.resolve(iterator.return?.()).catch(() => {});
    },
  });
}

/** One server-sent event, from what an `events` generator yielded. */
export function formatEvent(value) {
  if (typeof value === 'string') return `${field('data', value)}\n`;
  if (isPartialNode(value)) {
    return `event: partial\n${field('data', render(value))}\n`;
  }
  if (value && typeof value === 'object' && 'data' in value) {
    let out = '';
    if (value.event !== undefined) out += `event: ${oneLine(value.event)}\n`;
    if (value.id !== undefined) out += `id: ${oneLine(value.id)}\n`;
    if (value.retry !== undefined) {
      if (!Number.isSafeInteger(value.retry) || value.retry < 0) {
        throw new TypeError('an event retry must be a number of milliseconds');
      }
      out += `retry: ${value.retry}\n`;
    }
    const data =
      typeof value.data === 'string' ? value.data : JSON.stringify(value.data);
    return `${out}${field('data', data ?? '')}\n`;
  }
  throw new TypeError(
    'events() must yield partial() nodes, strings or { event, data, id } objects'
  );
}

function field(name, text) {
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => `${name}: ${line}\n`)
    .join('');
}

function oneLine(value) {
  const text = String(value);
  if (/[\r\n]/.test(text)) {
    throw new TypeError('an event name or id cannot contain a line break');
  }
  return text;
}

/** True for a partial() node or a non-empty array of them. */
export function isPartialNode(value) {
  const isOne = (v) => Boolean(v?.template?.['data-coherent-target']);
  return Array.isArray(value)
    ? value.length > 0 && value.every(isOne)
    : isOne(value);
}

// ---------------------------------------------------------------------------
// channel()
// ---------------------------------------------------------------------------

/**
 * In-process publish/subscribe, the usual source of an `events` generator:
 *
 *   const todos = channel();
 *   // in an action:  todos.publish(todo);
 *   // in events:     for await (const todo of todos.subscribe(ctx.signal)) yield …
 *
 * It lives in one process: with several instances behind a load balancer,
 * replace it with anything that has the same two methods over Redis,
 * Postgres LISTEN/NOTIFY and so on.
 *
 * @param {{ buffer?: number }} [options] - messages kept per slow subscriber
 *   (default 100); older ones are dropped
 */
export function channel({ buffer = 100 } = {}) {
  if (!Number.isSafeInteger(buffer) || buffer < 1) {
    throw new TypeError('channel(): buffer must be a positive integer');
  }
  const subscribers = new Set();

  return Object.freeze({
    /** Send a message to every current subscriber. */
    publish(message) {
      for (const subscriber of subscribers) subscriber.push(message);
    },
    /** Number of current subscribers. */
    get size() {
      return subscribers.size;
    },
    /**
     * Messages published from now on, until `signal` aborts or the loop
     * breaks.
     *
     * @param {AbortSignal} [signal]
     * @returns {AsyncIterable<unknown>}
     */
    subscribe(signal) {
      const queue = [];
      let wake = null;
      let done = Boolean(signal?.aborted);
      const subscriber = {
        push(message) {
          queue.push(message);
          if (queue.length > buffer) queue.shift();
          wake?.();
        },
      };
      const end = () => {
        done = true;
        subscribers.delete(subscriber);
        wake?.();
      };
      if (!done) {
        subscribers.add(subscriber);
        signal?.addEventListener('abort', end, { once: true });
      }

      return {
        [Symbol.asyncIterator]() {
          return {
            async next() {
              while (queue.length === 0 && !done) {
                await new Promise((resolve) => (wake = resolve));
                wake = null;
              }
              if (done) return { done: true, value: undefined };
              return { done: false, value: queue.shift() };
            },
            async return() {
              signal?.removeEventListener('abort', end);
              end();
              return { done: true, value: undefined };
            },
          };
        },
      };
    },
  });
}

// ---------------------------------------------------------------------------

function toByteStream(strings) {
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await strings.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
    cancel() {
      return strings.return();
    },
  });
}
