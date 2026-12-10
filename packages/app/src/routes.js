/**
 * Route definitions: checking them when the app is created, and matching a
 * URL path against them.
 *
 * A route is a plain object. Only `path` is required, plus at least one of
 * `view` or `load` (answer GET) and `action` (answers POST). A `load`
 * without a view must return a Response (a redirect, JSON…):
 *
 *   {
 *     path: '/todos/:id',          // `:name` segments become ctx.params
 *     params: { ... },             // JSON Schema of the params (coerced)
 *     middleware: [fn],            // (ctx, next) => Response
 *     load: async (ctx) => data,   // GET and re-renders
 *     view: (ctx) => tree,         // ctx.data, ctx.form
 *     input: { ... },              // JSON Schema of the submitted form
 *     action: async (ctx) => ...,  // ctx.input, validated
 *     events: async function* (ctx) { yield partial(...) },
 *                                  // server-sent events on GET
 *     meta: { ... },               // free JSON, kept in the manifest
 *   }
 */

const ROUTE_KEYS = new Set([
  'path',
  'params',
  'middleware',
  'load',
  'view',
  'input',
  'action',
  'events',
  'meta',
]);
const FUNCTION_KEYS = ['load', 'view', 'action', 'events'];
const SCHEMA_KEYS = ['params', 'input'];

/**
 * Check one route and compile its path. Throws a TypeError naming the route
 * and the problem: an app with a broken route should not start.
 *
 * @param {object} route
 * @param {number} index
 */
export function compileRoute(route, index) {
  const where = `routes[${index}]${route && typeof route.path === 'string' ? ` (${route.path})` : ''}`;
  if (!route || typeof route !== 'object' || Array.isArray(route)) {
    throw new TypeError(`${where}: a route must be an object`);
  }
  for (const key of Object.keys(route)) {
    if (!ROUTE_KEYS.has(key)) {
      throw new TypeError(
        `${where}: unknown key "${key}". A route accepts ${[...ROUTE_KEYS].join(', ')}`
      );
    }
  }
  if (typeof route.path !== 'string' || !route.path.startsWith('/')) {
    throw new TypeError(`${where}: path must be a string starting with "/"`);
  }
  for (const key of FUNCTION_KEYS) {
    if (route[key] !== undefined && typeof route[key] !== 'function') {
      throw new TypeError(`${where}: ${key} must be a function`);
    }
  }
  for (const key of SCHEMA_KEYS) {
    const schema = route[key];
    if (
      schema !== undefined &&
      (schema === null || typeof schema !== 'object' || Array.isArray(schema))
    ) {
      throw new TypeError(`${where}: ${key} must be a JSON Schema object`);
    }
    if (schema !== undefined && !isJsonValue(schema)) {
      throw new TypeError(
        `${where}: ${key} must be plain JSON (write patterns as strings): it is published in the manifest`
      );
    }
  }
  if (route.meta !== undefined) {
    if (!isPlainObject(route.meta) || !isJsonValue(route.meta)) {
      throw new TypeError(
        `${where}: meta must be a plain JSON object (it is published in the manifest)`
      );
    }
    if (
      route.meta.title !== undefined &&
      typeof route.meta.title !== 'string'
    ) {
      throw new TypeError(`${where}: meta.title must be a string`);
    }
  }
  if (!route.view && !route.load && !route.action && !route.events) {
    throw new TypeError(
      `${where}: a route needs a view, a load, an action or events`
    );
  }
  if (route.input && !route.action) {
    throw new TypeError(`${where}: input without an action is never used`);
  }
  const middleware = route.middleware ?? [];
  if (
    !Array.isArray(middleware) ||
    middleware.some((fn) => typeof fn !== 'function')
  ) {
    throw new TypeError(`${where}: middleware must be an array of functions`);
  }

  const names = [];
  const source = route.path
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':')) {
        const name = segment.slice(1);
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
          throw new TypeError(`${where}: invalid parameter "${segment}"`);
        }
        if (names.includes(name)) {
          throw new TypeError(`${where}: parameter "${name}" appears twice`);
        }
        names.push(name);
        return '([^/]+)';
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');

  const declared = route.params?.properties
    ? Object.keys(route.params.properties)
    : [];
  const unknown = declared.filter((name) => !names.includes(name));
  if (unknown.length > 0) {
    throw new TypeError(
      `${where}: params describes ${unknown.map((n) => `"${n}"`).join(', ')}, which the path does not have`
    );
  }

  return {
    ...route,
    middleware,
    names,
    // Static segments outrank parameters when two routes could match.
    rank: route.path.split('/').filter((s) => s && !s.startsWith(':')).length,
    regex: new RegExp(`^${source}/?$`),
  };
}

/**
 * Find the route for a path. Returns `{ route, params }` or null.
 *
 * @param {Array<ReturnType<typeof compileRoute>>} routes - sorted by rank
 * @param {string} pathname
 */
export function matchRoute(routes, pathname) {
  for (const route of routes) {
    const match = route.regex.exec(pathname);
    if (!match) continue;
    const params = {};
    route.names.forEach((name, i) => {
      try {
        params[name] = decodeURIComponent(match[i + 1]);
      } catch {
        params[name] = match[i + 1];
      }
    });
    return { route, params };
  }
  return null;
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** True for what JSON.stringify keeps as is: no functions, dates, NaN... */
export function isJsonValue(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean')
    return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  const ok = Array.isArray(value)
    ? value.every((item) => isJsonValue(item, seen))
    : isPlainObject(value) &&
      Object.values(value).every((item) => isJsonValue(item, seen));
  seen.delete(value);
  return ok;
}
