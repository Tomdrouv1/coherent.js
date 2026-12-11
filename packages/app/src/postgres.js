/**
 * A channel() adapter over Postgres LISTEN/NOTIFY, for an app that runs on
 * several instances and already has Postgres:
 *
 *   import pg from 'pg';
 *   import { channel } from '@coherent.js/app';
 *   import { postgresAdapter } from '@coherent.js/app/postgres';
 *
 *   const pool = new pg.Pool({ connectionString });
 *   const todos = channel({ adapter: postgresAdapter({ pool, name: 'todos' }) });
 *
 * No dependency: it takes the pool you made, with the API of the `pg`
 * package: `pool.query(text, values)` to notify, and `pool.connect()` for
 * the one client it keeps for LISTEN while the channel has subscribers
 * (released when the last one leaves). Messages travel as JSON; Postgres
 * limits a notification to 8000 bytes, so publish ids or small objects and
 * let the events generator read the rest.
 */

/** Postgres refuses a NOTIFY payload of 8000 bytes or more. */
export const MAX_PAYLOAD = 7999;

const encoder = new TextEncoder();

/**
 * @param {{ pool: object, name: string }} options
 */
export function postgresAdapter({ pool, name } = {}) {
  if (
    typeof pool?.query !== 'function' ||
    typeof pool?.connect !== 'function'
  ) {
    throw new TypeError(
      'postgresAdapter(): pool must be a pg Pool (query and connect)'
    );
  }
  if (typeof name !== 'string' || name === '' || name.length > 63) {
    throw new TypeError(
      'postgresAdapter(): name must be a channel name of 1 to 63 characters'
    );
  }
  // LISTEN takes an identifier, not a parameter: quote it.
  const identifier = `"${name.replace(/"/g, '""')}"`;

  return {
    async publish(message) {
      const payload = JSON.stringify(message);
      const bytes = encoder.encode(payload).length;
      if (bytes > MAX_PAYLOAD) {
        throw new RangeError(
          `postgresAdapter(): a notification is limited to ${MAX_PAYLOAD} bytes, this message is ${bytes}`
        );
      }
      await pool.query('SELECT pg_notify($1, $2)', [name, payload]);
    },
    async subscribe(onMessage) {
      const client = await pool.connect();
      const listener = (notification) => {
        if (notification.channel === name) {
          onMessage(JSON.parse(notification.payload ?? 'null'));
        }
      };
      client.on('notification', listener);
      try {
        await client.query(`LISTEN ${identifier}`);
      } catch (error) {
        client.off('notification', listener);
        client.release(error);
        throw error;
      }
      return async () => {
        client.off('notification', listener);
        try {
          await client.query(`UNLISTEN ${identifier}`);
          client.release();
        } catch (error) {
          client.release(error);
          throw error;
        }
      };
    },
  };
}
