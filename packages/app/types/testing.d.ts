/**
 * A tiny browser for testing a `@coherent.js/app` app without a server.
 */

export interface AppLike {
  fetch(request: Request, platform?: { ip?: string; [key: string]: unknown }): Promise<Response>;
}

export interface AppRequestOptions {
  method?: string;
  /** Sent as application/x-www-form-urlencoded, or multipart for FormData. */
  form?: Record<string, string> | URLSearchParams | FormData;
  /** Sent as application/json. */
  json?: unknown;
  /** Adds the Coherent-Partial header, as the partial client does. */
  partial?: boolean;
  /** Path or URL sent as Referer. */
  referer?: string;
  headers?: HeadersInit;
  /** Leave the body unread (an event stream never ends): read response.body. */
  stream?: boolean;
  /** ctx.platform for this request, instead of the client's. */
  platform?: { ip?: string; [key: string]: unknown };
}

export interface AppResponse {
  response: Response;
  status: number;
  headers: Headers;
  /** The body, already read; undefined with `stream`. */
  text: string | undefined;
}

export interface AppClient {
  request(path: string, options?: AppRequestOptions): Promise<AppResponse>;
  get(path: string, options?: Omit<AppRequestOptions, 'method' | 'form' | 'json'>): Promise<AppResponse>;
  post(
    path: string,
    form?: AppRequestOptions['form'],
    options?: Omit<AppRequestOptions, 'form'>
  ): Promise<AppResponse>;
  /** Cookies the app has set, by name. */
  cookies: Map<string, string>;
}

/**
 * Requests go to `app.fetch()`; cookies are kept, and non-GET requests carry
 * `Origin` like a browser's.
 */
export function createAppClient(
  app: AppLike,
  options?: {
    origin?: string;
    /** ctx.platform of every request (default { ip: '127.0.0.1' }). */
    platform?: { ip?: string; [key: string]: unknown };
  }
): AppClient;
