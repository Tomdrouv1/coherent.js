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

const APP_KEYS = new Set([
  'routes',
  'layout',
  'middleware',
  'context',
  'error',
  'origin',
]);

/** id of the element partial re-renders replace: the layout's <body>. */
export const BODY_ID = 'coherent-body';

/** Response headers the partial client acts on. */
export const LOCATION_HEADER = 'coherent-location';
export const REDIRECT_HEADER = 'coherent-redirect';

/** Largest form or JSON body read, in bytes. */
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
 * @param {(request: Request) => object} [definition.context] - adds to ctx (db, adapters…)
 * @param {(ctx) => object} [definition.error] - view for errors; gets ctx.status, ctx.error
 * @param {string} [definition.origin] - public origin, when behind a proxy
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
  for (const key of ['layout', 'context', 'error']) {
    if (
      definition[key] !== undefined &&
      typeof definition[key] !== 'function'
    ) {
      throw new TypeError(`createApp(): ${key} must be a function`);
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
  const seen = new Set();
  for (const route of routes) {
    if (seen.has(route.path)) {
      throw new TypeError(
        `createApp(): two routes have the path ${route.path}`
      );
    }
    seen.add(route.path);
  }
  routes.sort((a, b) => b.rank - a.rank);

  const app = { definition, routes };

  async function fetch(request) {
    const url = new URL(request.url);
    const ctx = {
      request,
      url,
      method: request.method.toUpperCase(),
      params: {},
      isPartial: isPartialRequest(request),
      headers: new Headers(), // added to the final response
      ...(definition.context ? await definition.context(request) : {}),
    };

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
    manifest: () => manifest(routes),
    routes: routes.map(({ path }) => path),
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
    (route.view || route.load) && 'GET, HEAD',
    route.action && 'POST',
  ]
    .filter(Boolean)
    .join(', ');
  return error;
}

async function act(app, ctx, route) {
  checkOrigin(app, ctx);

  const values = await readBody(ctx.request);
  const result = route.input
    ? validateAgainstSchema(route.input, values, {
        coerceTypes: true,
        stripUnknown: true,
      })
    : { valid: true, data: values, errors: [] };

  if (!result.valid) {
    const errors = {};
    for (const { field, message } of result.errors) {
      const name = field || '_form';
      errors[name] ??= message;
    }
    return invalid(app, ctx, route, 422, { values, errors });
  }

  ctx.input = result.data;
  const outcome = await route.action(ctx);

  if (isFail(outcome)) {
    const { status, errors = {}, message } = outcome;
    return invalid(app, ctx, route, status, {
      values,
      errors: message ? { _form: message, ...errors } : errors,
    });
  }
  if (outcome instanceof Response) return followRedirect(app, ctx, outcome);
  if (isPartialResult(outcome)) {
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

/** Validation or business failure: the same page, with the form's errors. */
function invalid(app, ctx, route, status, form) {
  ctx.form = form;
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
  if (route.load) {
    const data = await route.load(ctx);
    if (data instanceof Response) return followRedirect(app, ctx, data);
    if (!route.view) {
      throw new TypeError(
        `${route.path}: a load without a view must return a Response`
      );
    }
    ctx.data = data ?? {};
  } else {
    ctx.data ??= {};
  }
  ctx.form ??= { values: {}, errors: {} };
  return document(app, ctx, route.view(ctx), status);
}

/**
 * Put a view in the layout. A partial request gets only the content of
 * <body>, as one `inner` partial: the client morphs the whole page, so
 * focus, scroll and typed text survive and the navigation (who is logged in,
 * say) is updated with the rest.
 */
function document(app, ctx, view, status) {
  const tree = app.definition.layout
    ? app.definition.layout({ ...ctx, children: view })
    : { html: { children: [{ head: {} }, { body: { children: view } }] } };
  const body = findBody(tree);
  if (!body) {
    throw new TypeError(
      'layout() must return { html: { children: [..., { body }] } }'
    );
  }
  body.id = BODY_ID;
  if (ctx.isPartial) {
    return html(
      render(partial(BODY_ID, body.children ?? [], { swap: 'inner' })),
      status
    );
  }
  return html(`<!DOCTYPE html>\n${render(tree)}`, status);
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
  if (status >= 500) console.error(error);
  const message =
    status < 500 ? error.message : 'Something went wrong on our side.';
  let response;
  try {
    if (!app.definition.error) throw new Error('no error view');
    ctx.status = status;
    ctx.error = { status, message };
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

/** The submitted form (or JSON) as a plain object. Repeated names become arrays. */
async function readBody(request) {
  // Declared size only: a chunked body without Content-Length is not capped
  // here yet (see the design notes).
  if (Number(request.headers.get('content-length')) > MAX_BODY) {
    throw new HttpError(413, 'Request body too large');
  }
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  if (type.startsWith('application/json')) {
    try {
      const data = await request.json();
      return data && typeof data === 'object' ? data : {};
    } catch {
      throw new HttpError(400, 'Invalid JSON body');
    }
  }
  if (
    type.startsWith('application/x-www-form-urlencoded') ||
    type.startsWith('multipart/form-data')
  ) {
    const form = await request.formData();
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
  return {};
}

function validateOrThrow(schema, data, status) {
  if (!schema) return data;
  const result = validateAgainstSchema(schema, data, { coerceTypes: true });
  if (!result.valid) throw new HttpError(status);
  return result.data;
}

function isPartialResult(value) {
  const isOne = (v) => Boolean(v?.template?.['data-coherent-target']);
  return Array.isArray(value)
    ? value.length > 0 && value.every(isOne)
    : isOne(value);
}

/** A copy of `response` with `headers` added (Set-Cookie appended, others set). */
function withHeaders(response, ...sources) {
  const extra = sources
    .flatMap((source) =>
      source instanceof Headers ? [...source] : Object.entries(source)
    )
    .filter(([name]) => name.toLowerCase() !== 'location');
  if (extra.length === 0) return response;
  const copy = new Response(response.body, response);
  for (const [name, value] of extra) {
    if (name.toLowerCase() === 'set-cookie') copy.headers.append(name, value);
    else copy.headers.set(name, value);
  }
  return copy;
}

function manifest(routes) {
  return {
    coherent: 'app/3.0-prototype',
    routes: routes
      .map((route) => ({
        path: route.path,
        methods: [
          (route.view || route.load) && 'GET',
          route.action && 'POST',
        ].filter(Boolean),
        ...(route.params && { params: route.params }),
        ...(route.input && { input: route.input }),
        ...(route.meta && { meta: route.meta }),
      }))
      .sort((a, b) => a.path.localeCompare(b.path)),
  };
}
