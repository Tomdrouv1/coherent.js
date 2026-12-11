/**
 * channel(): publish/subscribe, the usual source of an `events` generator.
 *
 *   const todos = channel();
 *   // in an action:  await todos.publish(todo);
 *   // in events:     for await (const todo of todos.subscribe(ctx.signal)) yield …
 *
 * By default it lives in one process. With several instances behind a load
 * balancer, give it an adapter that carries messages between them:
 * `@coherent.js/app/redis` (Redis pub/sub) or `@coherent.js/app/postgres`
 * (LISTEN/NOTIFY), or any object with the same two methods:
 *
 *   {
 *     publish(message): void | Promise<void>,
 *     subscribe(onMessage): (() => void | Promise<void>) | Promise<…>,
 *   }
 *
 * The adapter delivers every message, the process's own included, to
 * `onMessage`; the channel fans it out to its local subscribers. It
 * subscribes to the adapter when the first local subscriber arrives and
 * unsubscribes when the last one leaves, so an instance with no open stream
 * holds no subscription.
 */

/**
 * The default adapter: messages go straight to this process's subscribers.
 */
export function memoryAdapter() {
  const listeners = new Set();
  return {
    publish(message) {
      for (const listener of listeners) listener(message);
    },
    subscribe(onMessage) {
      listeners.add(onMessage);
      return () => listeners.delete(onMessage);
    },
  };
}

/**
 * @param {{
 *   buffer?: number,
 *   adapter?: { publish: Function, subscribe: Function },
 *   onError?: (error: unknown) => void,
 * }} [options]
 *   buffer: messages kept per slow subscriber (default 100); older ones are
 *   dropped. onError: adapter failures (default console.error); publish()
 *   never rejects, so an action that publishes doesn't fail with it.
 */
export function channel({
  buffer = 100,
  adapter = memoryAdapter(),
  onError = (error) => console.error('[coherent.js/app] channel:', error),
} = {}) {
  if (!Number.isSafeInteger(buffer) || buffer < 1) {
    throw new TypeError('channel(): buffer must be a positive integer');
  }
  if (
    !adapter ||
    typeof adapter.publish !== 'function' ||
    typeof adapter.subscribe !== 'function'
  ) {
    throw new TypeError(
      'channel(): adapter must have publish(message) and subscribe(onMessage)'
    );
  }
  if (typeof onError !== 'function') {
    throw new TypeError('channel(): onError must be a function');
  }

  const subscribers = new Set();
  const deliver = (message) => {
    for (const subscriber of subscribers) subscriber.push(message);
  };

  // The adapter subscription: a promise of its unsubscribe function, while
  // there are local subscribers.
  let upstream = null;
  function connect() {
    if (!upstream) {
      // Called at once, so a memory adapter delivers what is published right
      // after subscribe(); a remote one resolves when it is subscribed.
      let result;
      try {
        result = adapter.subscribe(deliver);
      } catch (error) {
        onError(error);
        return Promise.resolve(null);
      }
      const current = Promise.resolve(result).catch((error) => {
        onError(error);
        if (upstream === current) upstream = null;
        return null;
      });
      upstream = current;
    }
    return upstream;
  }
  function disconnect() {
    const current = upstream;
    upstream = null;
    current
      ?.then((unsubscribe) => unsubscribe?.())
      .catch((error) => onError(error));
  }

  return Object.freeze({
    /**
     * Send a message to every subscriber, on every instance the adapter
     * reaches. Resolves once the adapter took it; never rejects.
     */
    async publish(message) {
      try {
        await adapter.publish(message);
      } catch (error) {
        onError(error);
      }
    },
    /** Number of subscribers in this process. */
    get size() {
      return subscribers.size;
    },
    /**
     * Messages published from now on, until `signal` aborts or the loop
     * breaks. With a remote adapter, "from now on" starts once the adapter
     * subscription is up: await `ready` to know when.
     *
     * @param {AbortSignal} [signal]
     * @returns {AsyncIterable<unknown> & { ready: Promise<void> }}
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
        if (done && !subscribers.has(subscriber)) return;
        done = true;
        subscribers.delete(subscriber);
        if (subscribers.size === 0) disconnect();
        wake?.();
      };
      let ready = Promise.resolve();
      if (!done) {
        subscribers.add(subscriber);
        signal?.addEventListener('abort', end, { once: true });
        ready = connect().then(() => {});
      }

      return {
        ready,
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
