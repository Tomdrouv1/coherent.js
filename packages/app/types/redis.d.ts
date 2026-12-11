import type { ChannelAdapter } from './index.js';

/** The parts of a node-redis (`redis` package, v4+) client the adapter uses. */
export interface RedisPublisher {
  publish(channel: string, message: string): unknown;
}
export interface RedisSubscriber {
  subscribe(channel: string, listener: (message: string) => void): unknown;
  unsubscribe(channel: string, listener: (message: string) => void): unknown;
}

/**
 * A channel() adapter over Redis pub/sub. `subscriber` must be its own
 * connection (publisher.duplicate()). Messages travel as JSON.
 */
export function redisAdapter<T = unknown>(options: {
  publisher: RedisPublisher;
  subscriber: RedisSubscriber;
  name: string;
}): ChannelAdapter<T>;
