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
  'meta',
]);
const FUNCTION_KEYS = ['load', 'view', 'action'];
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
  }
  if (!route.view && !route.load && !route.action) {
    throw new TypeError(`${where}: a route needs a view, a load or an action`);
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
