/**
 * Run a Coherent app on Node's http server.
 *
 *   import { serve } from '@coherent.js/app/node';
 *   serve(app, { port: 3000 });
 *
 * Converts each IncomingMessage to a Fetch Request and writes the Response
 * back, streaming the body. Everything else in the app is Web-standard.
 */

import { createServer } from 'node:http';
import { Readable } from 'node:stream';

/**
 * @param {{ fetch(request: Request, platform?: object): Promise<Response> }} app
 * @param {{ port?: number, host?: string, origin?: string, trustProxy?: boolean }} [options]
 *   origin: the public origin (https://example.com); by default it is taken
 *   from the Host header, over http. trustProxy: see toNodeHandler().
 * @returns {import('node:http').Server}
 */
export function serve(app, { port = 3000, host, origin, trustProxy } = {}) {
  const server = createServer(toNodeHandler(app, { origin, trustProxy }));
  server.listen(port, host);
  return server;
}

/**
 * Mount a Coherent app in an existing Node server (Express, Koa through
 * `app.use((ctx) => handler(ctx.req, ctx.res))`, Fastify through a catch-all
 * route, or http.createServer), so an app can move to Coherent route by
 * route.
 *
 *   expressApp.use(toNodeHandler(app));
 *
 * When the server passes a `next` callback (Express, Connect) and no route of
 * the app matches the path, `next()` is called so the server's own routes
 * still answer. Mount it before any body parser: the app reads the request
 * body itself.
 *
 * The app's `ctx.platform` gets `{ ip, req, res }`: the client address and
 * the Node objects, for what a Fetch Request cannot carry.
 *
 * Behind one reverse proxy (nginx, a load balancer) that terminates TLS, set
 * `trustProxy`: the public origin is then read from the X-Forwarded-Proto and
 * X-Forwarded-Host (or Host) headers the proxy sets, and the client address
 * from the last X-Forwarded-For entry, the one the proxy added. Without it a
 * form posted over https is refused, since the app sees http. Leave it off
 * when clients reach Node directly: they could then send those headers
 * themselves.
 *
 * @param {{ fetch(request: Request, platform?: object): Promise<Response> }} app
 * @param {{ origin?: string, fallthrough?: boolean, trustProxy?: boolean }} [options]
 *   origin: a fixed public origin, which wins over trustProxy.
 *   fallthrough (default true): hand unmatched paths to `next` when given.
 * @returns {(req, res, next?: (error?: unknown) => void) => Promise<void>}
 */
export function toNodeHandler(
  app,
  { origin, fallthrough = true, trustProxy = false } = {}
) {
  return async function coherentHandler(req, res, next) {
    try {
      if (
        fallthrough &&
        typeof next === 'function' &&
        typeof app.match === 'function' &&
        !app.match(new URL(req.url ?? '/', 'http://localhost').pathname)
      ) {
        next();
        return;
      }
      const request = toRequest(
        req,
        origin ?? (trustProxy ? forwardedOrigin(req) : undefined),
        res
      );
      const response = await app.fetch(request, {
        ip: clientIp(req, trustProxy),
        req,
        res,
      });
      await send(res, response, req.method === 'HEAD');
    } catch (error) {
      if (typeof next === 'function') {
        next(error);
        return;
      }
      console.error(error);
      if (!res.headersSent)
        res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('Internal server error');
    }
  };
}

/**
 * The origin the browser used, as the proxy in front reports it. Only the
 * value closest to us counts: a proxy appends to these headers, it does not
 * replace what the client sent.
 *
 * @param {import('node:http').IncomingMessage} req
 * @returns {string | undefined} undefined when the headers say nothing usable
 */
function forwardedOrigin(req) {
  const proto = lastValue(req.headers['x-forwarded-proto'])?.toLowerCase();
  const host =
    lastValue(req.headers['x-forwarded-host']) ?? req.headers.host ?? '';
  const scheme = proto === 'https' || proto === 'http' ? proto : 'http';
  if (!/^[A-Za-z0-9.:[\]-]+$/.test(host)) return undefined;
  try {
    return new URL(`${scheme}://${host}`).origin;
  } catch {
    return undefined;
  }
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {boolean} trustProxy
 * @returns {string | undefined}
 */
function clientIp(req, trustProxy) {
  const forwarded = trustProxy
    ? lastValue(req.headers['x-forwarded-for'])
    : undefined;
  return forwarded ?? req.socket?.remoteAddress;
}

/** The last entry of a comma-separated header, possibly sent several times. */
function lastValue(header) {
  const joined = [].concat(header ?? []).join(',');
  const last = joined.split(',').pop()?.trim();
  return last || undefined;
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {string} [origin]
 * @param {import('node:http').ServerResponse} [res] - when given, the
 *   request's signal also aborts when the client closes the connection before
 *   the response ends (a GET's request is complete at once, so the request
 *   alone cannot tell: an event stream needs this).
 */
export function toRequest(req, origin, res) {
  const base = origin ?? `http://${req.headers.host ?? 'localhost'}`;
  const url = new URL(req.url ?? '/', base);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    for (const one of [].concat(value)) headers.append(name, one);
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const controller = new globalThis.AbortController();
  req.on('close', () => {
    if (!req.complete) controller.abort();
  });
  res?.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  return new Request(url, {
    method: req.method,
    headers,
    signal: controller.signal,
    ...(hasBody && { body: Readable.toWeb(req), duplex: 'half' }),
  });
}

/** @param {import('node:http').ServerResponse} res */
export async function send(res, response, head = false) {
  const headers = {};
  for (const [name, value] of response.headers) {
    if (name === 'set-cookie') continue;
    headers[name] = value;
  }
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) headers['set-cookie'] = cookies;
  res.writeHead(response.status, headers);
  if (head || !response.body) {
    res.end();
    return;
  }
  // Stop reading when the client is gone (an endless event stream would
  // otherwise run forever), and wait for 'drain' when the socket is full.
  const reader = response.body.getReader();
  let gone = false;
  const closed = new Promise((resolve) =>
    res.once('close', () => {
      gone = true;
      resolve({ done: true });
    })
  );
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), closed]);
      if (done || gone) break;
      if (!res.write(value)) {
        await Promise.race([
          new Promise((resolve) => res.once('drain', resolve)),
          closed,
        ]);
      }
    }
  } finally {
    if (gone) {
      reader.cancel().catch(() => {});
    } else {
      res.end();
    }
  }
}
