import type { IncomingMessage, Server, ServerResponse } from 'node:http';

interface FetchApp {
  fetch(request: Request, platform?: { ip?: string; [key: string]: unknown }): Promise<Response>;
}

/** Run an app on node:http. */
export function serve(
  app: FetchApp,
  options?: { port?: number; host?: string; origin?: string; trustProxy?: boolean }
): Server;

/**
 * Mount an app in an existing Node server. With a `next` callback (Express),
 * paths no route matches go to next() unless `fallthrough` is false.
 * ctx.platform gets { ip, req, res }.
 */
export function toNodeHandler(
  app: FetchApp & { match?(pathname: string): boolean },
  options?: {
    /** A fixed public origin; wins over trustProxy. */
    origin?: string;
    fallthrough?: boolean;
    /**
     * Behind one reverse proxy: take the origin from X-Forwarded-Proto and
     * X-Forwarded-Host (or Host), and the client ip from the last
     * X-Forwarded-For entry. Leave off when clients reach Node directly.
     */
    trustProxy?: boolean;
  }
): (req: IncomingMessage, res: ServerResponse, next?: (error?: unknown) => void) => Promise<void>;

/**
 * A Web `Request` from a Node request. Pass `res` so that the request's signal
 * also aborts when the client closes the connection before the response ends
 * (an event stream needs it).
 */
export function toRequest(req: IncomingMessage, origin?: string, res?: ServerResponse): Request;
export function send(res: ServerResponse, response: Response, head?: boolean): Promise<void>;
