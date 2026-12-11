/**
 * createApp(): an application is one plain object, and it answers Fetch
 * requests: `app.fetch(request) → Promise<Response>`.
 *
 * Web-standard on purpose (Request, Response, Headers, FormData, WebCrypto):
 * the same app runs on Node through `@coherent.js/app/node`, and on Bun, Deno
 * or a Worker as is, and a test is `await app.fetch(new Request(url))`.
 */

import { render, partial, isPartialRequest } from '@coherent.js/core';
import { validateAgainstSchema } from '@coherent.js/api/validation';
import { compileRoute, matchRoute } from './routes.js';
import { HttpError, isFail } from './responses.js';
import { manifestSchema } from './manifest.js';
import {
  enableDefer,
  waitForDeferred,
  isCrawler,
  markPromisesHandled,
  deferredBody,
  eventStream,
  isPartialNode,
} from './stream.js';

/** ctx's deferred parts and known outcomes (see ctx.defer in stream.js). */
const DEFERRED = Symbol('coherent.deferred');

const APP_KEYS = new Set([
  'routes',
  'layout',
  'middleware',
  'context',
  'error',
  'onError',
  'origin',
  'maxBodySize',
  'isCrawler',
]);

/** id of the element partial re-renders replace: the layout's <body>. */
export const BODY_ID = 'coherent-body';

/** Response headers the partial client acts on. */
export const LOCATION_HEADER = 'coherent-location';
export const REDIRECT_HEADER = 'coherent-redirect';
/** The page title of a partial response, URI-encoded (headers are Latin-1). */
export const TITLE_HEADER = 'coherent-title';

/** Default largest form or JSON body read, in bytes. */
const MAX_BODY = 1024 * 1024;

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const FORM_TYPES = [
  'application/x-www-form-urlencoded',
  'multipart/form-data',
  'text/plain',
];

/**
 * @param {object} definition
 * @param {object[]} definition.routes
 * @param {(ctx) => object} [definition.layout] - wraps every page; gets ctx.children
 * @param {Function[]} [definition.middleware] - (ctx, next) => Promise<Response>
 * @param {(request: Request, platform: object) => object} [definition.context] -
 *   adds to ctx (db, adapters…); gets what app.fetch()'s caller passed as platform
 * @param {(ctx) => object} [definition.error] - view for errors; gets ctx.status, ctx.error
 * @param {(error: unknown, ctx) => void} [definition.onError] - reports 5xx
 *   errors (default: console.error). Its own failures are ignored.
 * @param {string} [definition.origin] - public origin, when behind a proxy
 * @param {number} [definition.maxBodySize] - largest request body read, in
 *   bytes (default 1 MiB); larger bodies are answered with 413
 * @param {(request: Request) => boolean} [definition.isCrawler] - requests
 *   that get deferred parts in place, after waiting for them (default: search
 *   engine, link preview and AI crawler user agents)
 */
export function createApp(definition) {
  if (!definition || typeof definition !== 'object') {
    throw new TypeError('createApp(): expected an object');
  }
  for (const key of Object.keys(definition)) {
    if (!APP_KEYS.has(key)) {
      throw new TypeError(
        `createApp(): unknown key "${key}". An app accepts ${[...APP_KEYS].join(', ')}`
      );
    }
  }
  if (!Array.isArray(definition.routes) || definition.routes.length === 0) {
    throw new TypeError('createApp(): routes must be a non-empty array');
  }
  for (const key of ['layout', 'context', 'error', 'onError', 'isCrawler']) {
    if (
      definition[key] !== undefined &&
      typeof definition[key] !== 'function'
    ) {
      throw new TypeError(`createApp(): ${key} must be a function`);
    }
  }
  const maxBodySize = definition.maxBodySize ?? MAX_BODY;
  if (!Number.isSafeInteger(maxBodySize) || maxBodySize < 0) {
    throw new TypeError(
      'createApp(): maxBodySize must be a non-negative integer'
    );
  }
  if (definition.origin !== undefined) {
    let parsed;
    try {
      parsed = new URL(definition.origin);
    } catch {
      // reported below
    }
    if (parsed?.origin !== definition.origin) {
      throw new TypeError(
        'createApp(): origin must be an origin such as https://example.com (no path or trailing slash)'
      );
    }
  }
  const appMiddleware = definition.middleware ?? [];
  if (
    !Array.isArray(appMiddleware) ||
    appMiddleware.some((fn) => typeof fn !== 'function')
  ) {
    throw new TypeError(
      'createApp(): middleware must be an array of functions'
    );
  }

  const routes = definition.routes.map(compileRoute);
  const seen = new Map();
  for (const route of routes) {
    // /todos/:id and /todos/:slug answer the same URLs.
    const shape = route.path.replace(/:[^/]+/g, ':');
    if (seen.has(shape)) {
      throw new TypeError(
        `createApp(): ${route.path} matches the same URLs as ${seen.get(shape)}`
      );
    }
    seen.set(shape, route.path);
  }
  routes.sort((a, b) => b.rank - a.rank);

  const app = {
    definition,
    routes,
    maxBodySize,
    isCrawler: definition.isCrawler ?? isCrawler,
  };

  async function fetch(request, platform = {}) {
    const url = new URL(request.url);
    const ctx = {
      request,
      url,
      method: request.method.toUpperCase(),
      params: {},
      isPartial: isPartialRequest(request),
      signal: request.signal, // aborted when the client goes away
      headers: new Headers(), // added to the final response
      platform, // what the server knows beyond the Request: the client ip...
      ...(definition.context
        ? await definition.context(request, platform)
        : {}),
    };
    Object.defineProperty(ctx, DEFERRED, {
      value: enableDefer(ctx, { report: (error) => report(app, ctx, error) }),
    });

    let response;
    try {
      response = await compose(appMiddleware, () => dispatch(app, ctx))(ctx);
      if (!(response instanceof Response)) {
        throw new TypeError(
          'a middleware did not return the Response of next()'
        );
      }
      // A middleware's redirect (requireUser on an expired session) too.
      response = await followRedirect(app, ctx, response);
    } catch (error) {
      response = renderError(app, ctx, error);
    }
    return withHeaders(response, ctx.headers);
  }

  return Object.freeze({
    fetch,
    /** JSON description of the app: what tooling, docs and LLMs can read. */
    manifest: () => manifest(routes, definition),
    routes: routes.map(({ path }) => path),
    /** True when a route of the app matches this URL path. */
    match: (pathname) => matchRoute(routes, pathname) !== null,
  });
}

// ---------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------

async function dispatch(app, ctx) {
  const found = matchRoute(app.routes, ctx.url.pathname);
  if (!found) throw new HttpError(404);
  const { route } = found;

  ctx.route = route;
  ctx.params = validateOrThrow(route.params, found.params, 404);

  const handler = () => {
    if (ctx.method === 'GET' || ctx.method === 'HEAD') {
      if (
        route.events &&
        (wantsEvents(ctx.request) || (!route.view && !route.load))
      ) {
        return events(app, ctx, route);
      }
      if (!route.view && !route.load) throw methodNotAllowed(route);
      return page(app, ctx, route, 200);
    }
    if (ctx.method === 'POST') {
      if (!route.action) throw methodNotAllowed(route);
      return act(app, ctx, route);
    }
    throw methodNotAllowed(route);
  };
  return compose(route.middleware, handler)(ctx);
}

function methodNotAllowed(route) {
  const error = new HttpError(405);
  error.allow = [
    (route.view || route.load || route.events) && 'GET, HEAD',
    route.action && 'POST',
  ]
    .filter(Boolean)
    .join(', ');
  return error;
}

function wantsEvents(request) {
  return (request.headers.get('accept') ?? '').includes('text/event-stream');
}

/**
 * A route's `events(ctx)`: an async iterable (an async generator) whose
 * values are sent as server-sent events. Middleware has run, so
 * requireUser() protects a stream like a page. `ctx.signal` aborts when the
 * client disconnects; `Last-Event-ID` is in ctx.request.headers on reconnect.
 */
async function events(app, ctx, route) {
  const headers = {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache',
    'x-accel-buffering': 'no', // nginx: do not buffer the stream
  };
  if (ctx.method === 'HEAD') return new Response(null, { headers });
  const controller = new globalThis.AbortController();
  ctx.signal = globalThis.AbortSignal.any([
    ctx.request.signal,
    controller.signal,
  ]);
  const source = await route.events(ctx);
  if (!source || typeof source[Symbol.asyncIterator] !== 'function') {
    throw new TypeError(
      `${route.path}: events must return an async iterable (write it as an async function*)`
    );
  }
  const body = eventStream(source, {
    abort: () => controller.abort(),
    report: (error) => report(app, ctx, error),
  });
  return new Response(body, { status: 200, headers });
}

async function act(app, ctx, route) {
  checkOrigin(app, ctx);

  const values = await readBody(ctx.request, app.maxBodySize);
  const result = route.input
    ? validateAgainstSchema(route.input, values, {
        coerceTypes: true,
        stripUnknown: true,
      })
    : { valid: true, data: values, errors: [] };

  if (!result.valid) {
    const errors = {};
    const issues = {};
    for (const { field, message, rule } of result.errors) {
      const name = field || '_form';
      if (name in errors) continue;
      errors[name] = message;
      issues[name] = issueOf(route.input, field, rule);
    }
    return invalid(app, ctx, route, 422, { values, errors, issues });
  }

  ctx.input = result.data;
  const outcome = await route.action(ctx);

  if (isFail(outcome)) {
    const { status, errors = {}, message, data } = outcome;
    return invalid(app, ctx, route, status, {
      values,
      errors: message ? { _form: message, ...errors } : errors,
      issues: {},
      ...(data !== undefined && { data }),
    });
  }
  if (outcome instanceof Response) return followRedirect(app, ctx, outcome);
  if (isPartialNode(outcome)) {
    if (ctx.isPartial) return html(render(outcome), 200);
    // No JavaScript: the browser posted a real form. Send it back to the
    // page it came from, which renders the new state in full.
    return redirectBack(ctx);
  }
  // Nothing or data: render the route's page again, with the action's result.
  if (!route.view) return redirectBack(ctx);
  ctx.result = outcome;
  return page(app, ctx, route, 200);
}

/**
 * What a view needs to word a schema error itself, in any language: the
 * keyword that failed and the limit the schema set for it, e.g.
 * `{ code: 'maxLength', params: { maxLength: 120 } }`.
 *
 * @param {object} schema - the route's input schema
 * @param {string} field - as the validator names it: `a.b`, `list[0]`
 * @param {string} rule - the failed keyword
 */
function issueOf(schema, field, rule) {
  let node = schema;
  for (const key of field ? field.split(/\.|\[(\d+)\]/).filter(Boolean) : []) {
    node = /^\d+$/.test(key) ? node?.items : node?.properties?.[key];
  }
  const limit = node?.[rule];
  return limit !== undefined && isJsonScalar(limit, rule)
    ? { code: rule, params: { [rule]: limit } }
    : { code: rule };
}

/** A schema value worth passing to a message: not a sub-schema. */
function isJsonScalar(value, rule) {
  if (rule === 'enum') return Array.isArray(value);
  return ['string', 'number', 'boolean'].includes(typeof value);
}

/** Validation or business failure: the same page, with the form's errors. */
function invalid(app, ctx, route, status, form) {
  ctx.form = { ...form, status };
  if (!route.view) throw new HttpError(status, Object.values(form.errors)[0]);
  return page(app, ctx, route, status);
}

/**
 * A partial request that the action answers with a redirect. fetch() would
 * follow it and the client could only give up, so when the target is a page
 * of this app it is rendered here, with the same ctx (the session the action
 * just changed included), and the client updates the address bar from
 * `Coherent-Location`. Any other target becomes `Coherent-Redirect`: a full
 * navigation.
 */
async function followRedirect(app, ctx, response) {
  const location = response.headers.get('location');
  if (
    !ctx.isPartial ||
    !location ||
    response.status < 300 ||
    response.status > 399
  ) {
    return response;
  }
  const target = new URL(location, ctx.url);
  const found =
    target.origin === ctx.url.origin && matchRoute(app.routes, target.pathname);
  ctx.redirects = (ctx.redirects ?? 0) + 1;
  if (!found || (!found.route.view && !found.route.load) || ctx.redirects > 5) {
    return withHeaders(
      new Response(null, { status: 200 }),
      {
        [REDIRECT_HEADER]: target.href,
      },
      response.headers
    );
  }

  ctx.url = target;
  ctx.method = 'GET';
  ctx.route = found.route;
  ctx.params = validateOrThrow(found.route.params, found.params, 404);
  delete ctx.data;
  delete ctx.form;
  delete ctx.result;
  const rendered = await compose(found.route.middleware, () =>
    page(app, ctx, found.route, 200)
  )(ctx);
  return withHeaders(
    rendered,
    { [LOCATION_HEADER]: target.pathname + target.search },
    response.headers
  );
}

function redirectBack(ctx) {
  const referer = ctx.request.headers.get('referer');
  let location = '/';
  if (referer) {
    try {
      const back = new URL(referer);
      if (back.origin === ctx.url.origin)
        location = back.pathname + back.search;
    } catch {
      // keep '/'
    }
  }
  return new Response(null, { status: 303, headers: { location } });
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

async function page(app, ctx, route, status) {
  ctx[DEFERRED].deferred.length = 0;
  if (route.load) {
    const data = await route.load(ctx);
    if (data instanceof Response) return followRedirect(app, ctx, data);
    markPromisesHandled(data);
    if (!route.view) {
      throw new TypeError(
        `${route.path}: a load without a view must return a Response`
      );
    }
    ctx.data = data ?? {};
  } else {
    ctx.data ??= {};
  }
  ctx.form ??= { values: {}, errors: {}, issues: {} };
  // load() may set ctx.title from data (a product name); meta.title is the
  // static fallback.
  ctx.title ??= route.meta?.title;
  const view =
    !ctx.isPartial && app.isCrawler(ctx.request)
      ? await waitForDeferred(() => route.view(ctx), ctx[DEFERRED])
      : route.view(ctx);
  return document(app, ctx, view, status);
}

/**
 * Put a view in the layout. A partial request gets only the content of
 * <body>, as one `inner` partial: the client morphs the whole page, so
 * focus, scroll and typed text survive and the navigation (who is logged in,
 * say) is updated with the rest.
 */
function document(app, ctx, view, status) {
  const title = typeof ctx.title === 'string' ? ctx.title : undefined;
  const tree = app.definition.layout
    ? app.definition.layout({ ...ctx, children: view })
    : {
        html: {
          children: [
            { head: { children: title ? [{ title: { text: title } }] : [] } },
            { body: { children: view } },
          ],
        },
      };
  const body = findBody(tree);
  if (!body) {
    throw new TypeError(
      'layout() must return { html: { children: [..., { body }] } }'
    );
  }
  body.id = BODY_ID;
  let page;
  if (ctx.isPartial) {
    page = render(partial(BODY_ID, body.children ?? [], { swap: 'inner' }));
  } else {
    page = `<!DOCTYPE html>\n${render(tree)}`;
  }
  const response = html(streamDeferred(app, ctx, page), status);
  // A partial navigation keeps <head>: the client sets document.title.
  if (ctx.isPartial && title) {
    response.headers.set(TITLE_HEADER, encodeURIComponent(title));
  }
  if (ctx[DEFERRED].deferred.length > 0)
    response.headers.set('x-accel-buffering', 'no');
  return response;
}

/**
 * The page as is, or, when the view deferred parts, a stream: the page up to
 * </body> at once, then each part as it settles, then the end.
 */
function streamDeferred(app, ctx, page) {
  const { deferred } = ctx[DEFERRED];
  if (deferred.length === 0) return page;
  const end = ctx.isPartial ? -1 : page.lastIndexOf('</body>');
  return deferredBody({
    head: end === -1 ? page : page.slice(0, end),
    tail: end === -1 ? '' : page.slice(end),
    deferred,
    inline: !ctx.isPartial,
    report: (error) => report(app, ctx, error),
  });
}

function findBody(tree) {
  const children = tree?.html?.children;
  if (!Array.isArray(children)) return null;
  for (const child of children) {
    if (child && typeof child === 'object' && child.body) {
      return typeof child.body === 'object' ? child.body : (child.body = {});
    }
  }
  return null;
}

function renderError(app, ctx, error) {
  const status = error instanceof HttpError ? error.status : 500;
  if (status >= 500) report(app, ctx, error);
  const message =
    status < 500 ? error.message : 'Something went wrong on our side.';
  let response;
  try {
    if (!app.definition.error) throw new Error('no error view');
    ctx.status = status;
    ctx.error = { status, message };
    ctx.title = undefined;
    ctx[DEFERRED].deferred.length = 0;
    response = document(app, ctx, app.definition.error(ctx), status);
  } catch {
    response = new Response(message, {
      status,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
  if (error.allow) response.headers.set('allow', error.allow);
  return response;
}

function report(app, ctx, error) {
  try {
    if (app.definition.onError) app.definition.onError(error, ctx);
    else console.error(error);
  } catch {
    // A broken reporter must not turn the error page into another error.
  }
}

function html(body, status) {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // One URL answers both the page and its partial version.
      vary: 'Coherent-Partial',
    },
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Koa-style composition: each middleware gets (ctx, next) and returns the
 * Response, so it can act before and after the rest of the chain.
 */
function compose(middleware, last) {
  return function run(ctx) {
    let index = -1;
    const step = async (i) => {
      if (i <= index) throw new Error('next() called twice in a middleware');
      index = i;
      if (i === middleware.length) return last(ctx);
      return middleware[i](ctx, () => step(i + 1));
    };
    return step(0);
  };
}

/**
 * Cross-site request forgery: a form POST from another site carries the
 * user's cookies. Browsers send `Origin` on every POST, so a mismatch is
 * refused, as SvelteKit's checkOrigin does. SameSite=Lax cookies are the
 * second layer.
 */
function checkOrigin(app, ctx) {
  if (!MUTATING.has(ctx.method)) return;
  const type = (ctx.request.headers.get('content-type') ?? '').toLowerCase();
  if (!FORM_TYPES.some((form) => type.startsWith(form))) return;
  const expected = app.definition.origin ?? ctx.url.origin;
  if (ctx.request.headers.get('origin') !== expected) {
    throw new HttpError(403, 'Cross-site form submissions are refused');
  }
}

/**
 * The submitted form (or JSON) as a plain object. Repeated names become
 * arrays. The body is read through a byte counter, so a chunked upload
 * without Content-Length is capped like a declared one.
 */
async function readBody(request, limit) {
  const declared = request.headers.get('content-length');
  if (declared !== null && Number(declared) > limit) {
    throw new HttpError(413, 'Request body too large');
  }
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  const isJson = type.startsWith('application/json');
  const isForm =
    type.startsWith('application/x-www-form-urlencoded') ||
    type.startsWith('multipart/form-data');
  if (!isJson && !isForm) return {};

  const bytes = await readLimited(request, limit);
  if (isJson) {
    try {
      const data = JSON.parse(new TextDecoder().decode(bytes));
      return data && typeof data === 'object' && !Array.isArray(data)
        ? data
        : {};
    } catch {
      throw new HttpError(400, 'Invalid JSON body');
    }
  }
  let form;
  try {
    form = await new Response(bytes, {
      headers: { 'content-type': request.headers.get('content-type') },
    }).formData();
  } catch {
    throw new HttpError(400, 'Invalid form body');
  }
  const values = Object.create(null);
  for (const [name, value] of form) {
    if (name in values) {
      values[name] = [].concat(values[name], value);
    } else {
      values[name] = value;
    }
  }
  return { ...values };
}

async function readLimited(request, limit) {
  if (!request.body) return new Uint8Array(0);
  const chunks = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      throw new HttpError(413, 'Request body too large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function validateOrThrow(schema, data, status) {
  if (!schema) return data;
  const result = validateAgainstSchema(schema, data, { coerceTypes: true });
  if (!result.valid) throw new HttpError(status);
  return result.data;
}

/**
 * A copy of `response` with `headers` added: Set-Cookie appended, Vary merged,
 * others set.
 */
function withHeaders(response, ...sources) {
  const extra = sources
    .flatMap((source) =>
      source instanceof Headers ? [...source] : Object.entries(source)
    )
    .filter(([name]) => name.toLowerCase() !== 'location');
  if (extra.length === 0) return response;
  const copy = new Response(response.body, response);
  for (const [name, value] of extra) {
    const lower = name.toLowerCase();
    if (lower === 'set-cookie') copy.headers.append(name, value);
    else if (lower === 'vary')
      copy.headers.set(name, mergeVary(copy.headers.get(name), value));
    else copy.headers.set(name, value);
  }
  return copy;
}

/**
 * The union of two Vary values. Replacing it would drop `Coherent-Partial`,
 * and a shared cache could then serve a page's partial fragment to a full
 * navigation. `*` absorbs every other field (RFC 9110, 12.5.5).
 */
function mergeVary(current, added) {
  const fields = new Map();
  for (const field of `${current ?? ''},${added}`.split(',')) {
    const name = field.trim();
    if (name && !fields.has(name.toLowerCase()))
      fields.set(name.toLowerCase(), name);
  }
  if (fields.has('*')) return '*';
  return [...fields.values()].join(', ');
}

/** Version of the manifest format: see schema/app-manifest.schema.json. */
const MANIFEST_VERSION = manifestSchema.properties.coherent.const;

function manifest(routes, definition) {
  return {
    coherent: MANIFEST_VERSION,
    ...(definition.origin && { origin: definition.origin }),
    routes: routes
      .map((route) => ({
        path: route.path,
        methods: [
          (route.view || route.load || route.events) && 'GET',
          route.action && 'POST',
        ].filter(Boolean),
        ...(route.events && { events: true }),
        ...(route.params && { params: route.params }),
        ...(route.input && { input: route.input }),
        ...(route.meta && { meta: route.meta }),
      }))
      .sort((a, b) => a.path.localeCompare(b.path)),
  };
}
