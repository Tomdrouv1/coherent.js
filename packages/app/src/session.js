/**
 * Sessions and authentication as middleware functions.
 *
 * Coherent owns the parts that are easy to get wrong (signed cookies,
 * session fixation, CSRF), and nothing else: where sessions are stored and
 * how a user is found are adapters, plain objects the app passes in.
 */

import { redirect } from './responses.js';

const encoder = new TextEncoder();

/**
 * A session store: three async functions. This one keeps sessions in memory,
 * for development and tests; a Redis or SQL store has the same shape.
 *
 * @returns {{ get(id): Promise<object|undefined>, set(id, data, maxAge): Promise<void>, delete(id): Promise<void> }}
 */
export function memoryStore() {
  const sessions = new Map();
  return {
    async get(id) {
      const entry = sessions.get(id);
      if (!entry) return undefined;
      if (entry.expires < Date.now()) {
        sessions.delete(id);
        return undefined;
      }
      return globalThis.structuredClone(entry.data);
    },
    async set(id, data, maxAge) {
      sessions.set(id, {
        data: globalThis.structuredClone(data),
        expires: Date.now() + maxAge * 1000,
      });
    },
    async delete(id) {
      sessions.delete(id);
    },
  };
}

/**
 * Session middleware. Adds `ctx.session`:
 * `get(key)`, `set(key, value)`, `delete(key)`, `regenerate()`, `destroy()`.
 *
 * The cookie holds only a random id and its HMAC; the data stays in the
 * store. The cookie is HttpOnly, SameSite=Lax, and Secure on https.
 * A session lasts `maxAge` seconds from its last change.
 *
 * @param {object} options
 * @param {string} options.secret - at least 32 characters
 * @param {ReturnType<typeof memoryStore>} [options.store] - default
 *   memoryStore(), which loses sessions on restart: pass a shared store in
 *   production
 * @param {string} [options.cookie='coherent_session']
 * @param {number} [options.maxAge=604800] - seconds (7 days)
 * @param {'Lax' | 'Strict'} [options.sameSite='Lax']
 * @param {boolean} [options.secure] - default: true on https URLs. Set it to
 *   true behind a TLS-terminating proxy that forwards plain http.
 */
export function session({
  secret,
  store = memoryStore(),
  cookie = 'coherent_session',
  maxAge = 60 * 60 * 24 * 7,
  sameSite = 'Lax',
  secure,
} = {}) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new TypeError('session(): secret must be a string of 32+ characters');
  }
  if (
    !store ||
    ['get', 'set', 'delete'].some((name) => typeof store[name] !== 'function')
  ) {
    throw new TypeError(
      'session(): store must have get(id), set(id, data, maxAge) and delete(id)'
    );
  }
  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(cookie)) {
    throw new TypeError(`session(): invalid cookie name "${cookie}"`);
  }
  if (!Number.isSafeInteger(maxAge) || maxAge <= 0) {
    throw new TypeError(
      'session(): maxAge must be a positive number of seconds'
    );
  }
  if (sameSite !== 'Lax' && sameSite !== 'Strict') {
    throw new TypeError(
      "session(): sameSite must be 'Lax' or 'Strict' (None would let other sites send the cookie)"
    );
  }
  const keyPromise = globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );

  const sign = async (id) => {
    const mac = await globalThis.crypto.subtle.sign(
      'HMAC',
      await keyPromise,
      encoder.encode(id)
    );
    return `${id}.${toBase64Url(new Uint8Array(mac))}`;
  };
  const unsign = async (value) => {
    const dot = value?.lastIndexOf('.') ?? -1;
    if (dot <= 0) return null;
    const id = value.slice(0, dot);
    let mac;
    try {
      mac = fromBase64Url(value.slice(dot + 1));
    } catch {
      return null;
    }
    const ok = await globalThis.crypto.subtle.verify(
      'HMAC',
      await keyPromise,
      mac,
      encoder.encode(id)
    );
    return ok ? id : null;
  };

  return async function sessionMiddleware(ctx, next) {
    const incoming = await unsign(readCookie(ctx.request, cookie));
    const stored = incoming ? await store.get(incoming) : undefined;

    let id = stored ? incoming : null;
    let data = stored ?? {};
    let dirty = false;
    let destroyed = false;
    const previous = new Set();

    ctx.session = {
      get: (key) => data[key],
      set(key, value) {
        data[key] = value;
        dirty = true;
      },
      delete(key) {
        delete data[key];
        dirty = true;
      },
      /** New id, same data: call it on login (session fixation). */
      regenerate() {
        if (id) previous.add(id);
        id = null;
        dirty = true;
      },
      destroy() {
        if (id) previous.add(id);
        id = null;
        data = {};
        destroyed = true;
        dirty = false;
      },
    };

    const response = await next();

    for (const old of previous) await store.delete(old);
    const isSecure = secure ?? ctx.url.protocol === 'https:';
    const attributes = `; Path=/; HttpOnly; SameSite=${sameSite}${isSecure ? '; Secure' : ''}`;
    if (dirty) {
      id ??= randomId();
      await store.set(id, data, maxAge);
      ctx.headers.append(
        'set-cookie',
        `${cookie}=${await sign(id)}${attributes}; Max-Age=${maxAge}`
      );
    } else if (destroyed) {
      ctx.headers.append('set-cookie', `${cookie}=${attributes}; Max-Age=0`);
    }
    return response;
  };
}

/**
 * Authentication middleware, on top of `session()`. The adapter says how to
 * find a user from the id kept in the session; checking a password or an
 * OAuth callback is the app's job (it then calls `ctx.login(user)`).
 *
 * Adds `ctx.user` (or null), `ctx.login(user)` and `ctx.logout()`.
 *
 * @param {{ findUser(id, ctx): Promise<object|null|undefined> }} adapter
 */
export function auth(adapter) {
  if (!adapter || typeof adapter.findUser !== 'function') {
    throw new TypeError(
      'auth(): the adapter needs a findUser(id, ctx) function'
    );
  }
  return async function authMiddleware(ctx, next) {
    if (!ctx.session) {
      throw new Error('auth() needs session() before it in the middleware');
    }
    const id = ctx.session.get('userId');
    ctx.user =
      id === undefined ? null : ((await adapter.findUser(id, ctx)) ?? null);
    ctx.login = (user) => {
      ctx.session.regenerate();
      ctx.session.set('userId', user.id);
      ctx.user = user;
    };
    ctx.logout = () => {
      ctx.session.destroy();
      ctx.user = null;
    };
    return next();
  };
}

/**
 * Route middleware: let only logged-in users through, send the others to
 * `loginPath` with the page they wanted in `?next=`.
 */
export function requireUser({ loginPath = '/login' } = {}) {
  return function requireUserMiddleware(ctx, next) {
    if (ctx.user) return next();
    const wanted = ctx.url.pathname + ctx.url.search;
    return redirect(`${loginPath}?next=${encodeURIComponent(wanted)}`);
  };
}

function readCookie(request, name) {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

function randomId() {
  return toBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(32)));
}

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis
    .btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(text) {
  const binary = globalThis.atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
