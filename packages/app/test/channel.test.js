/**
 * channel() with adapters: the default one stays in the process; the Redis
 * and Postgres ones carry messages between instances. The clients here are
 * fakes with the API of the `redis` and `pg` packages, sharing one in-memory
 * "server", so two channels stand for two instances of an app.
 */

import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { channel, memoryAdapter, partial } from '@coherent.js/app';
import { redisAdapter } from '@coherent.js/app/redis';
import { postgresAdapter, MAX_PAYLOAD } from '@coherent.js/app/postgres';

/** Collect `count` messages from a subscription. */
async function take(subscription, count) {
  const out = [];
  for await (const message of subscription) {
    out.push(message);
    if (out.length === count) break;
  }
  return out;
}

function fakeRedis() {
  const listeners = new Map(); // name -> Set of listeners
  const client = () => ({
    async publish(name, text) {
      for (const listener of listeners.get(name) ?? []) listener(text);
      return listeners.get(name)?.size ?? 0;
    },
    async subscribe(name, listener) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(listener);
    },
    async unsubscribe(name, listener) {
      listeners.get(name)?.delete(listener);
    },
  });
  return { client, listeners };
}

function fakePostgres() {
  const server = new EventEmitter();
  const connected = new Set();
  const queries = [];
  const pool = () => ({
    async query(text, values) {
      queries.push(text);
      if (text === 'SELECT pg_notify($1, $2)') {
        server.emit('notify', { channel: values[0], payload: values[1] });
      }
    },
    async connect() {
      const client = new EventEmitter();
      const channels = new Set();
      const forward = (n) =>
        channels.has(n.channel) && client.emit('notification', n);
      server.on('notify', forward);
      connected.add(client);
      client.query = async (text) => {
        queries.push(text);
        const match = /^(UN)?LISTEN "(.*)"$/.exec(text);
        if (match?.[1]) channels.delete(match[2].replace(/""/g, '"'));
        else if (match) channels.add(match[2].replace(/""/g, '"'));
      };
      client.release = vi.fn(() => {
        server.off('notify', forward);
        connected.delete(client);
      });
      return client;
    },
  });
  return { pool, connected, queries };
}

describe('channel() adapters', () => {
  it('memoryAdapter is the default and delivers at once', async () => {
    const todos = channel({ adapter: memoryAdapter() });
    const subscription = todos.subscribe();
    const got = take(subscription, 2);
    todos.publish('a'); // not awaited: the memory adapter is synchronous
    await todos.publish('b');
    expect(await got).toEqual(['a', 'b']);
    expect(todos.size).toBe(0);
  });

  it('subscribes upstream on the first subscriber and leaves with the last', async () => {
    const unsubscribe = vi.fn();
    const adapter = {
      publish: vi.fn(),
      subscribe: vi.fn(async () => unsubscribe),
    };
    const todos = channel({ adapter });
    const a = new globalThis.AbortController();
    const b = new globalThis.AbortController();
    const one = todos.subscribe(a.signal);
    const two = todos.subscribe(b.signal);
    await Promise.all([one.ready, two.ready]);
    expect(adapter.subscribe).toHaveBeenCalledOnce();
    a.abort();
    await Promise.resolve();
    expect(unsubscribe).not.toHaveBeenCalled();
    b.abort();
    await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalledOnce());
    expect(todos.size).toBe(0);
  });

  it('reports adapter failures and never rejects publish()', async () => {
    const onError = vi.fn();
    const todos = channel({
      onError,
      adapter: {
        publish: async () => {
          throw new Error('redis down');
        },
        subscribe: async () => {
          throw new Error('cannot subscribe');
        },
      },
    });
    await expect(todos.publish('x')).resolves.toBeUndefined();
    await todos.subscribe().ready;
    expect(onError.mock.calls.map(([e]) => e.message)).toEqual([
      'redis down',
      'cannot subscribe',
    ]);
  });

  it('checks its options', () => {
    expect(() => channel({ adapter: {} })).toThrow(/adapter must have/);
    expect(() => channel({ onError: 1 })).toThrow(/onError/);
    expect(() => channel({ buffer: 0 })).toThrow(/buffer/);
  });
});

describe('redisAdapter()', () => {
  it('carries messages between two instances, as JSON', async () => {
    const redis = fakeRedis();
    const instance = () =>
      channel({
        adapter: redisAdapter({
          publisher: redis.client(),
          subscriber: redis.client(),
          name: 'todos',
        }),
      });
    const a = instance();
    const b = instance();
    const ac = new globalThis.AbortController();
    const onA = a.subscribe(ac.signal);
    const onB = b.subscribe(ac.signal);
    await Promise.all([onA.ready, onB.ready]);

    const node = partial('todo-count', { span: { text: '2' } });
    await a.publish(node);
    await b.publish({ id: 7 });
    expect(await take(onA, 2)).toEqual([node, { id: 7 }]);
    expect(await take(onB, 2)).toEqual([node, { id: 7 }]);

    ac.abort();
    await vi.waitFor(() => expect(redis.listeners.get('todos').size).toBe(0));
  });

  it('checks its options', () => {
    const { client } = fakeRedis();
    const one = client();
    expect(() => redisAdapter({ subscriber: one, name: 'x' })).toThrow(
      /publisher/
    );
    expect(() =>
      redisAdapter({ publisher: one, subscriber: one, name: 'x' })
    ).toThrow(/duplicate/);
    expect(() =>
      redisAdapter({ publisher: client(), subscriber: client(), name: '' })
    ).toThrow(/name/);
  });
});

describe('postgresAdapter()', () => {
  it('carries messages between two instances with LISTEN/NOTIFY', async () => {
    const pg = fakePostgres();
    const name = 'to"dos';
    const a = channel({ adapter: postgresAdapter({ pool: pg.pool(), name }) });
    const b = channel({ adapter: postgresAdapter({ pool: pg.pool(), name }) });
    const ac = new globalThis.AbortController();
    const onA = a.subscribe(ac.signal);
    const onB = b.subscribe(ac.signal);
    await Promise.all([onA.ready, onB.ready]);
    expect(pg.queries).toContain('LISTEN "to""dos"');

    await a.publish({ id: 1 });
    expect(await take(onA, 1)).toEqual([{ id: 1 }]);
    expect(await take(onB, 1)).toEqual([{ id: 1 }]);

    ac.abort();
    await vi.waitFor(() => expect(pg.connected.size).toBe(0));
    expect(pg.queries).toContain('UNLISTEN "to""dos"');
  });

  it('refuses a message over the NOTIFY limit, through onError', async () => {
    const onError = vi.fn();
    const pg = fakePostgres();
    const todos = channel({
      onError,
      adapter: postgresAdapter({ pool: pg.pool(), name: 'todos' }),
    });
    await todos.publish('x'.repeat(MAX_PAYLOAD));
    expect(onError.mock.calls[0][0]).toBeInstanceOf(RangeError);
    expect(pg.queries).not.toContain('SELECT pg_notify($1, $2)');
  });

  it('checks its options', () => {
    expect(() => postgresAdapter({ pool: {}, name: 'x' })).toThrow(/pg Pool/);
    const { pool } = fakePostgres();
    expect(() =>
      postgresAdapter({ pool: pool(), name: 'x'.repeat(64) })
    ).toThrow(/63/);
  });
});
