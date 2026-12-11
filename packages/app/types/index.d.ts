/**
 * @coherent.js/app: an app is an object, a route is an object, and the app
 * answers Web-standard Fetch requests.
 */

import type { RuntimeCoherentNode, PartialNode } from '@coherent.js/core';

export { partial } from '@coherent.js/core';

/** A Coherent tree, as a view or a layout returns it. */
export type View = RuntimeCoherentNode;

/** A JSON Schema object (params, input). Patterns are strings: it is published in the manifest. */
export type JsonSchema = { [keyword: string]: unknown };

/** What failed for one field of the input schema, for a view to word itself. */
export interface FormIssue {
  /** The JSON Schema keyword that failed: 'required', 'maxLength', 'email'... */
  code: string;
  /** The schema's value for that keyword, e.g. { maxLength: 120 }. */
  params?: Record<string, unknown>;
}

/** The form a view gets back after a failed action. */
export interface FormState {
  /** What was submitted (empty on a plain GET). */
  values: Record<string, unknown>;
  /** One message per field; `_form` for the whole form. */
  errors: Record<string, string>;
  /** Per field, the keyword that failed the input schema (empty after fail()). */
  issues: Record<string, FormIssue>;
  /** The response status: 422 for the input schema, fail()'s status otherwise. Unset on GET. */
  status?: number;
  /** What fail() passed as data. */
  data?: unknown;
}

/**
 * What the server knows beyond the Request. toNodeHandler() and serve()
 * pass the client address and the Node objects; other callers of
 * app.fetch(request, platform) pass what they have.
 */
export interface Platform {
  /** The client address (the last X-Forwarded-For entry with trustProxy). */
  ip?: string;
  [key: string]: unknown;
}

export interface Session {
  get<T = unknown>(key: string): T | undefined;
  set(key: string, value: unknown): void;
  delete(key: string): void;
  /** New id, same data: call it on login (session fixation). */
  regenerate(): void;
  destroy(): void;
}

/**
 * What every middleware, load, view and action receives. `Extra` is what the
 * app's `context()` returns (db, adapters...).
 */
export type Context<Extra extends object = Record<string, unknown>> = Extra & {
  request: Request;
  url: URL;
  method: string;
  params: Record<string, unknown>;
  /** True when the request came from the partial client. */
  isPartial: boolean;
  /** Added to the final response: Set-Cookie is appended, Vary merged, others set. */
  headers: Headers;
  /** The second argument of app.fetch(): the client ip under Node. */
  platform: Platform;
  /** Aborted when the client goes away: pass it to what an events generator awaits. */
  signal: AbortSignal;
  /**
   * Render a slow part of the page later: returns a placeholder (the
   * fallback), and streams `view(value)` into it as a `<template for>` once
   * `promise` settles. Crawlers (createApp({ isCrawler })) get it in place.
   * Without JavaScript, a browser lacking `<template for>` keeps the fallback.
   */
  defer<T>(
    promise: T | Promise<T>,
    view: (value: Awaited<T>) => View | string,
    options?: {
      fallback?: View | string;
      /** Element of the placeholder, default 'div'. */
      tag?: string;
      /** Rendered when the promise rejects or view throws (default: nothing). */
      error?: View | string | ((error: unknown) => View | string);
    }
  ): View;
  /** What load() returned. */
  data: Record<string, any>;
  form: FormState;
  /** The validated input of an action. */
  input?: Record<string, any>;
  /** What the action returned, when the page is rendered again. */
  result?: unknown;
  /** Page title: defaults to the route's meta.title; load() may set it. */
  title?: string;
  /** Set by session(). */
  session?: Session;
  /** Set by auth(). */
  user?: any;
  login?(user: { id: unknown }): void;
  logout?(): void;
  /** On the error view. */
  status?: number;
  error?: { status: number; message: string };
};

export type Middleware<Extra extends object = any> = (
  ctx: Context<Extra>,
  next: () => Promise<Response>
) => Response | Promise<Response>;

/** A partial, or several, as partial() returns them. */
export type PartialResult = View;

export interface Route<Extra extends object = any> {
  /** Starts with /. `:name` segments become ctx.params. */
  path: string;
  /** JSON Schema of the params (values are coerced from strings). */
  params?: JsonSchema;
  middleware?: Middleware<Extra>[];
  /**
   * Answers GET, and runs again (ctx.method 'POST') before the view is shown
   * again after an action: invalid input, fail() or data. A Response returned
   * then replaces the page and its errors. A load without a view must return
   * a Response.
   */
  load?: (ctx: Context<Extra>) => unknown | Response | Promise<unknown | Response>;
  view?: (ctx: Context<Extra>) => View;
  /** JSON Schema of the submitted form or JSON body. Needs an action. */
  input?: JsonSchema;
  /** Answers POST: return redirect(), fail(), partials, a Response or data. */
  action?: (ctx: Context<Extra>) => unknown | Promise<unknown>;
  /**
   * Server-sent events on GET (for requests that accept text/event-stream
   * when the route also has a view). Yield partial() nodes, strings or
   * events; stop when ctx.signal aborts.
   */
  events?: (
    ctx: Context<Extra>
  ) => AsyncIterable<ServerEvent> | Promise<AsyncIterable<ServerEvent>>;
  /** Free JSON published in the manifest. `title` is the page title. */
  meta?: { title?: string; [key: string]: unknown };
}

/** What an events generator yields. */
export type ServerEvent =
  | PartialNode
  | PartialNode[]
  | string
  | { event?: string; data: unknown; id?: string | number; retry?: number };

export interface AppDefinition<Extra extends object = any> {
  routes: Route<Extra>[];
  /** Wraps every page: return { html: { children: [{ head }, { body }] } }. Gets ctx.children. */
  layout?: (ctx: Context<Extra> & { children: View }) => View;
  middleware?: Middleware<Extra>[];
  /** Adds to ctx on every request: db, services, adapters. */
  context?: (request: Request, platform: Platform) => Extra | Promise<Extra>;
  /** View for errors: ctx.status and ctx.error are set. */
  error?: (ctx: Context<Extra>) => View;
  /** Reports 5xx errors (default console.error). */
  onError?: (error: unknown, ctx: Context<Extra>) => void;
  /** Public origin (https://example.com) when behind a proxy. */
  origin?: string;
  /** Largest request body read, in bytes (default 1 MiB). */
  maxBodySize?: number;
  /**
   * Requests that get ctx.defer() parts in place, after waiting for them
   * (default: isCrawler, by user agent).
   */
  isCrawler?: (request: Request) => boolean;
}

export interface ManifestRoute {
  path: string;
  methods: Array<'GET' | 'POST'>;
  params?: JsonSchema;
  input?: JsonSchema;
  events?: true;
  meta?: { title?: string; [key: string]: unknown };
}

export interface Manifest {
  coherent: 'app/3.0';
  origin?: string;
  routes: ManifestRoute[];
}

export interface App {
  /** `platform` becomes ctx.platform (default {}). */
  fetch(request: Request, platform?: Platform): Promise<Response>;
  /** JSON description of the routes, valid against manifestSchema. */
  manifest(): Manifest;
  /** The route paths. */
  readonly routes: readonly string[];
  /** True when a route matches this URL path. */
  match(pathname: string): boolean;
}

/** Checks the definition and throws a TypeError naming the problem. */
export function createApp<Extra extends object = any>(definition: AppDefinition<Extra>): App;

export const BODY_ID: 'coherent-body';
export const LOCATION_HEADER: 'coherent-location';
export const REDIRECT_HEADER: 'coherent-redirect';
export const TITLE_HEADER: 'coherent-title';

/** The JSON Schema of a manifest (also at @coherent.js/app/manifest.schema.json). */
export const manifestSchema: JsonSchema;

/** Check a manifest written by hand or proposed by an LLM, before writing its code. */
export function validateManifest(manifest: unknown): {
  valid: boolean;
  errors: Array<{ path: string; message: string }>;
};

/** A redirect with mutable headers. Default status 303. */
export function redirect(location: string, status?: 301 | 302 | 303 | 307 | 308): Response;
export function json(data: unknown, init?: ResponseInit): Response;

export class HttpError extends Error {
  constructor(status: number, message?: string);
  status: number;
}
export function httpError(status: number, message?: string): never;
export function notFound(message?: string): never;

/**
 * A business failure: the view is rendered again with these errors, and
 * ctx.form.status and ctx.form.data set. Return it.
 */
export function fail(
  status: number,
  details?: { errors?: Record<string, string>; message?: string; data?: unknown }
): { status: number; errors?: Record<string, string>; message?: string; data?: unknown };

export interface CookieOptions {
  /** Seconds; omitted, the cookie ends with the browser session. */
  maxAge?: number;
  /** Default '/'. */
  path?: string;
  domain?: string;
  /** Default true. */
  httpOnly?: boolean;
  /** Default: true on https URLs. */
  secure?: boolean;
  /** Default 'Lax'. 'None' needs secure. */
  sameSite?: 'Lax' | 'Strict' | 'None';
}

/** A cookie of the request, URI-decoded, or null. */
export function getCookie(request: Request, name: string): string | null;
/** Adds Set-Cookie to the response; the value is URI-encoded. */
export function setCookie(
  ctx: { url: URL; headers: Headers },
  name: string,
  value: string,
  options?: CookieOptions
): void;
/** Expires a cookie set with the same path and domain. */
export function deleteCookie(
  ctx: { url: URL; headers: Headers },
  name: string,
  options?: { path?: string; domain?: string }
): void;

export interface SessionStore {
  get(id: string): Promise<Record<string, unknown> | undefined>;
  set(id: string, data: Record<string, unknown>, maxAge: number): Promise<void>;
  delete(id: string): Promise<void>;
}

/** In-memory store, for development and tests. */
export function memoryStore(): SessionStore;

export function session(options: {
  /** At least 32 characters. */
  secret: string;
  store?: SessionStore;
  cookie?: string;
  /** Seconds, default 7 days. */
  maxAge?: number;
  sameSite?: 'Lax' | 'Strict';
  /** Default: true on https URLs. */
  secure?: boolean;
}): Middleware;

/** Adds ctx.user, ctx.login(user) and ctx.logout(). Needs session() first. */
export function auth(adapter: {
  findUser(id: any, ctx: Context): unknown | Promise<unknown>;
}): Middleware;

export interface Channel<T = unknown> {
  /** Sends to every subscriber the adapter reaches. Never rejects: failures go to onError. */
  publish(message: T): Promise<void>;
  /**
   * Messages published from now on, until signal aborts or the loop breaks.
   * `ready` resolves once the adapter subscription is up.
   */
  subscribe(signal?: AbortSignal): AsyncIterable<T> & { ready: Promise<void> };
  /** Subscribers in this process. */
  readonly size: number;
}

/**
 * Carries a channel's messages, between processes for a remote one. It must
 * deliver every message, the publisher's own included, to onMessage.
 */
export interface ChannelAdapter<T = unknown> {
  publish(message: T): void | Promise<void>;
  /** Returns (or resolves to) the function that unsubscribes. */
  subscribe(
    onMessage: (message: T) => void
  ): (() => unknown) | Promise<() => unknown>;
}

/**
 * Publish/subscribe for events generators. In one process by default; pass
 * an adapter (@coherent.js/app/redis, @coherent.js/app/postgres) when the app
 * runs on several instances.
 */
export function channel<T = unknown>(options?: {
  /** Messages kept per slow subscriber (default 100). */
  buffer?: number;
  adapter?: ChannelAdapter<T>;
  /** Adapter failures (default console.error). */
  onError?: (error: unknown) => void;
}): Channel<T>;

/** The default adapter: this process only. */
export function memoryAdapter<T = unknown>(): ChannelAdapter<T>;

/** CSP source that allows the inline script of ctx.defer(): script-src 'self' <hash>. */
export const DEFER_SCRIPT_HASH: string;

/** Whether a request comes from a search engine, link preview or AI crawler, by user agent. */
export function isCrawler(request: Request): boolean;

/** Redirects anonymous visitors to loginPath?next=<path>. */
export function requireUser(options?: { loginPath?: string }): Middleware;
