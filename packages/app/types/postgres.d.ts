import type { ChannelAdapter } from './index.js';

/** The parts of a `pg` client the adapter uses. */
export interface PostgresClient {
  query(text: string, values?: unknown[]): Promise<unknown>;
  on(event: 'notification', listener: (n: { channel: string; payload?: string }) => void): unknown;
  off(event: 'notification', listener: (n: { channel: string; payload?: string }) => void): unknown;
  release(error?: unknown): void;
}
/** The parts of a `pg` Pool the adapter uses. */
export interface PostgresPool {
  query(text: string, values?: unknown[]): Promise<unknown>;
  connect(): Promise<PostgresClient>;
}

/** Postgres refuses a NOTIFY payload of 8000 bytes or more. */
export const MAX_PAYLOAD: number;

/**
 * A channel() adapter over Postgres LISTEN/NOTIFY. Keeps one pooled client
 * for LISTEN while the channel has subscribers. Messages travel as JSON,
 * at most MAX_PAYLOAD bytes each.
 */
export function postgresAdapter<T = unknown>(options: {
  pool: PostgresPool;
  name: string;
}): ChannelAdapter<T>;
