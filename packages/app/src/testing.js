/**
 * A tiny browser for testing a `@coherent.js/app` app without a server:
 * requests go straight to `app.fetch()`, cookies are kept between requests,
 * and form posts carry `Origin` and the form encoding like a real browser,
 * so the app's CSRF check and sessions behave as in production.
 *
 *   const browser = createAppClient(app);
 *   await browser.post('/login', { email, password });
 *   const { status, text } = await browser.get('/todos');
 *
 * It only needs an object with `fetch(request) → Promise<Response>`.
 */

/**
 * @param {{ fetch(request: Request, platform?: object): Promise<Response> }} app
 * @param {{ origin?: string, platform?: object }} [options] - origin default
 *   http://localhost; platform becomes ctx.platform (default { ip: '127.0.0.1' }),
 *   and a request's own `platform` option replaces it
 */
export function createAppClient(
  app,
  {
    origin = 'http://localhost',
    platform: defaultPlatform = { ip: '127.0.0.1' },
  } = {}
) {
  if (!app || typeof app.fetch !== 'function') {
    throw new TypeError('createAppClient(): expected an app with fetch()');
  }
  const base = new URL(origin).origin;
  const cookies = new Map();

  async function request(path, options = {}) {
    const {
      method,
      form,
      json,
      partial = false,
      referer,
      headers: extra,
      stream = false,
      platform = defaultPlatform,
    } = options;
    const headers = new Headers(extra);
    if (cookies.size > 0) {
      headers.set(
        'cookie',
        [...cookies].map(([name, value]) => `${name}=${value}`).join('; ')
      );
    }
    if (partial) headers.set('coherent-partial', '1');
    if (referer) headers.set('referer', new URL(referer, base).href);

    let body;
    if (form !== undefined) {
      body =
        form instanceof FormData ? form : new URLSearchParams(form).toString();
      if (!(form instanceof FormData)) {
        headers.set('content-type', 'application/x-www-form-urlencoded');
      }
    } else if (json !== undefined) {
      body = JSON.stringify(json);
      headers.set('content-type', 'application/json');
    }
    const verb = (
      method ?? (body === undefined ? 'GET' : 'POST')
    ).toUpperCase();
    // Browsers send Origin on every POST; tests that need a forged one pass
    // it in headers.
    if (verb !== 'GET' && verb !== 'HEAD' && !headers.has('origin')) {
      headers.set('origin', base);
    }

    const response = await app.fetch(
      new Request(new URL(path, base), { method: verb, headers, body }),
      platform
    );
    for (const cookie of response.headers.getSetCookie()) {
      const [pair, ...attributes] = cookie.split(';');
      const index = pair.indexOf('=');
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      const expired = attributes.some((attribute) =>
        /^\s*max-age\s*=\s*(0|-\d+)\s*$/i.test(attribute)
      );
      if (expired || value === '') cookies.delete(name);
      else cookies.set(name, value);
    }
    return {
      response,
      status: response.status,
      headers: response.headers,
      // An event stream never ends: with `stream`, read response.body yourself.
      text: stream ? undefined : await response.text(),
    };
  }

  return {
    request,
    /** GET a path. Options: partial, referer, headers, stream. */
    get: (path, options) => request(path, { ...options, method: 'GET' }),
    /** POST a form (an object or FormData) as a browser would. */
    post: (path, form = {}, options) => request(path, { ...options, form }),
    /** The cookies the app has set, by name. */
    cookies,
  };
}
