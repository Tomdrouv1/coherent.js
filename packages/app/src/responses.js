/**
 * What load and action functions return or throw, besides plain data.
 *
 * Every helper returns a standard `Response` (or throws an `HttpError`), so an
 * app never depends on a Coherent-specific response type: anything that
 * speaks Fetch can test it.
 */

/** Statuses `redirect()` accepts. 303 is the one to use after a POST. */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Redirect to `location`. Defaults to 303 See Other, which turns the POST of a
 * form into a GET of the next page (Post/Redirect/Get).
 *
 * Built by hand rather than with `Response.redirect()`, whose headers are
 * immutable: the session middleware has to add its cookie to it.
 *
 * @param {string} location - absolute path or URL
 * @param {number} [status=303]
 * @returns {Response}
 */
export function redirect(location, status = 303) {
  if (!REDIRECT_STATUSES.has(status)) {
    throw new TypeError(`redirect(): ${status} is not a redirect status`);
  }
  return new Response(null, { status, headers: { location } });
}

/**
 * Answer with JSON, for the routes of an app that also serve an API.
 *
 * @param {*} data
 * @param {ResponseInit} [init]
 * @returns {Response}
 */
export function json(data, init = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has('content-type')) {
    headers.set('content-type', 'application/json; charset=utf-8');
  }
  return new Response(JSON.stringify(data), { ...init, headers });
}

/**
 * An error with an HTTP status. Throw it from `load`, `action` or a
 * middleware; the app renders its `error` view with that status. The message
 * is shown to the user only for statuses below 500.
 */
export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} [message]
   */
  constructor(status, message) {
    super(message ?? defaultMessage(status));
    this.name = 'HttpError';
    this.status = status;
  }
}

/**
 * Shorthand for `throw new HttpError(status, message)`, usable in expressions:
 * `const todo = (await db.todos.get(id)) ?? notFound()`.
 *
 * @param {number} status
 * @param {string} [message]
 * @returns {never}
 */
export function httpError(status, message) {
  throw new HttpError(status, message);
}

/** @returns {never} */
export function notFound(message = 'Not found') {
  throw new HttpError(404, message);
}

/**
 * A business-rule failure of an action ("wrong password", "email taken"):
 * the route's view is rendered again with the submitted values and these
 * errors, exactly like a schema validation failure. Return it, don't throw.
 *
 * @param {number} status - usually 400 or 422
 * @param {{ errors?: Record<string, string>, message?: string }} [details]
 */
export function fail(status, details = {}) {
  return { [FAIL]: true, status, ...details };
}

export const FAIL = Symbol.for('coherent.app.fail');

/** @param {*} value */
export function isFail(value) {
  return Boolean(value && typeof value === 'object' && value[FAIL]);
}

function defaultMessage(status) {
  return (
    {
      400: 'Bad request',
      401: 'Unauthorized',
      403: 'Forbidden',
      404: 'Not found',
      405: 'Method not allowed',
      422: 'Invalid input',
    }[status] ?? 'Internal server error'
  );
}
