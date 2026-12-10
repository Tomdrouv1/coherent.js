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
 * @param {{ fetch(request: Request): Promise<Response> }} app
 * @param {{ port?: number, host?: string, origin?: string }} [options]
 *   origin: the public origin (https://example.com) when behind a proxy;
 *   by default it is taken from the Host header, over http.
 * @returns {import('node:http').Server}
 */
export function serve(app, { port = 3000, host, origin } = {}) {
  const server = createServer(toNodeHandler(app, { origin }));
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
 * @param {{ fetch(request: Request): Promise<Response> }} app
 * @param {{ origin?: string, fallthrough?: boolean }} [options]
 *   fallthrough (default true): hand unmatched paths to `next` when given.
 * @returns {(req, res, next?: (error?: unknown) => void) => Promise<void>}
 */
export function toNodeHandler(app, { origin, fallthrough = true } = {}) {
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
      const response = await app.fetch(toRequest(req, origin, res));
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
