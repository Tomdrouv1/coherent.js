/* global self */
/**
 * The website's live demo: packages/app/demo, the todo app, running in a
 * service worker. GitHub Pages only serves files, so the app answers the
 * requests of /demo/* right here in the browser, through the same
 * `app.fetch(request)` it uses on a server. Only the database adapter
 * changes (browser-db.js).
 *
 * Two things a server gets for free are done by hand: a service worker cannot
 * set cookies or read them, so this file keeps the session cookie itself, and
 * same-origin fetch() requests reach it without an Origin header, which the
 * app's CSRF check needs, so it adds the page's origin to those.
 */

import { createTodoApp } from '../../../packages/app/demo/app.js';
import {
  openState,
  createBrowserDb,
  createSessionStore,
} from './browser-db.js';

const BASE = '/demo';
const PASS_THROUGH = new Set([
  `${BASE}/coherent-partial.js`,
  `${BASE}/index.html`,
]);

/** The cookies the app set, as name → value (one browser, one jar). */
function cookieJar(state, save) {
  const { cookies } = state;
  return {
    header() {
      const now = Date.now();
      return [...cookies]
        .filter(([, c]) => c.expires === null || c.expires > now)
        .map(([name, c]) => `${name}=${c.value}`)
        .join('; ');
    },
    async store(setCookie) {
      const [pair, ...attributes] = setCookie.split(';').map((s) => s.trim());
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const maxAge = attributes
        .map((a) => /^max-age=(-?\d+)$/i.exec(a))
        .find(Boolean);
      const seconds = maxAge ? Number(maxAge[1]) : null;
      if (seconds !== null && seconds <= 0) cookies.delete(name);
      else
        cookies.set(name, {
          value,
          expires: seconds === null ? null : Date.now() + seconds * 1000,
        });
      await save();
    },
  };
}

/** A Request whose headers can carry Cookie and Origin, which `new Request()` drops. */
class DemoRequest extends Request {
  #headers;
  constructor(url, init, headers) {
    super(url, init);
    this.#headers = headers;
  }
  get headers() {
    return this.#headers;
  }
}

let appPromise;
function getApp() {
  appPromise ??= openState().then(({ state, save }) => {
    const jar = cookieJar(state, save);
    const keepCookies = async (ctx, next) => {
      const response = await next();
      for (const cookie of ctx.headers.getSetCookie()) await jar.store(cookie);
      return response;
    };
    const app = createTodoApp({
      db: createBrowserDb({ state, save }),
      store: createSessionStore({ state, save }),
      secret: state.secret,
      base: BASE,
      middleware: [keepCookies],
    });
    return { app, jar };
  });
  return appPromise;
}

async function answer(request) {
  const { app, jar } = await getApp();
  const headers = new Headers(request.headers);
  const cookie = jar.header();
  if (cookie) headers.set('cookie', cookie);
  // Only this site's own pages are controlled by this worker, so a request
  // without Origin that is not a navigation comes from one of them. A form
  // posted from another site is a navigation and carries its own Origin.
  if (!headers.has('origin') && request.mode !== 'navigate') {
    headers.set('origin', self.location.origin);
  }
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const demoRequest = new DemoRequest(
    request.url,
    {
      method: request.method,
      body: hasBody ? await request.arrayBuffer() : undefined,
      signal: request.signal,
    },
    headers
  );
  return app.fetch(demoRequest);
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) =>
  event.waitUntil(self.clients.claim())
);
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname !== BASE && !url.pathname.startsWith(`${BASE}/`)) return;
  if (PASS_THROUGH.has(url.pathname)) return;
  event.respondWith(answer(event.request));
});
