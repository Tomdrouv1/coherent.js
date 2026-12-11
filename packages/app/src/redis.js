/**
 * A channel() adapter over Redis pub/sub, for an app that runs on several
 * instances:
 *
 *   import { createClient } from 'redis';
 *   import { channel } from '@coherent.js/app';
 *   import { redisAdapter } from '@coherent.js/app/redis';
 *
 *   const publisher = await createClient({ url }).connect();
 *   const subscriber = await publisher.duplicate().connect();
 *   const todos = channel({ adapter: redisAdapter({ publisher, subscriber, name: 'todos' }) });
 *
 * No dependency: it takes the clients you made, with the API of the `redis`
 * package (node-redis 4 and later): `publish(name, text)`,
 * `subscribe(name, listener)` and `unsubscribe(name, listener)`. Redis needs
 * a connection of its own for subscribing, hence two clients. Messages travel
 * as JSON, so they must survive JSON.stringify (partial() nodes do).
 */

/**
 * @param {{ publisher: object, subscriber: object, name: string }} options
 */
export function redisAdapter({ publisher, subscriber, name } = {}) {
  if (typeof publisher?.publish !== 'function') {
    throw new TypeError('redisAdapter(): publisher must be a Redis client');
  }
  if (
    typeof subscriber?.subscribe !== 'function' ||
    typeof subscriber?.unsubscribe !== 'function'
  ) {
    throw new TypeError('redisAdapter(): subscriber must be a Redis client');
  }
  if (publisher === subscriber) {
    throw new TypeError(
      'redisAdapter(): a subscribed Redis connection cannot publish: pass publisher.duplicate() as subscriber'
    );
  }
  if (typeof name !== 'string' || name === '') {
    throw new TypeError('redisAdapter(): name must be a non-empty string');
  }

  return {
    async publish(message) {
      await publisher.publish(name, JSON.stringify(message));
    },
    async subscribe(onMessage) {
      const listener = (text) => onMessage(JSON.parse(text));
      await subscriber.subscribe(name, listener);
      return () => subscriber.unsubscribe(name, listener);
    },
  };
}
