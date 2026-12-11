/**
 * A tiny browser for testing a `@coherent.js/app` app without a server.
 */

export interface AppLike {
  fetch(request: Request): Promise<Response>;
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
}

export interface AppResponse {
  response: Response;
  status: number;
  headers: Headers;
  /** The body, already read. */
  text: string;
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
export function createAppClient(app: AppLike, options?: { origin?: string }): AppClient;
