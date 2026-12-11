import type { IncomingMessage, Server, ServerResponse } from 'node:http';

interface FetchApp {
  fetch(request: Request): Promise<Response>;
}

/** Run an app on node:http. */
export function serve(
  app: FetchApp,
  options?: { port?: number; host?: string; origin?: string }
): Server;

/**
 * Mount an app in an existing Node server. With a `next` callback (Express),
 * paths no route matches go to next() unless `fallthrough` is false.
 */
export function toNodeHandler(
  app: FetchApp & { match?(pathname: string): boolean },
  options?: { origin?: string; fallthrough?: boolean }
): (req: IncomingMessage, res: ServerResponse, next?: (error?: unknown) => void) => Promise<void>;

export function toRequest(req: IncomingMessage, origin?: string): Request;
export function send(res: ServerResponse, response: Response, head?: boolean): Promise<void>;
