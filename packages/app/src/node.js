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
  const server = createServer(async (req, res) => {
    try {
      const response = await app.fetch(toRequest(req, origin));
      await send(res, response, req.method === 'HEAD');
    } catch (error) {
      console.error(error);
      if (!res.headersSent)
        res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('Internal server error');
    }
  });
  server.listen(port, host);
  return server;
}

/** @param {import('node:http').IncomingMessage} req */
export function toRequest(req, origin) {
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
  for await (const chunk of response.body) res.write(chunk);
  res.end();
}
