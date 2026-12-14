/* global self */
/**
 * The request an app answering in a service worker gets, with what a server
 * would have seen. Same-origin fetch() requests reach the worker without an
 * Origin header, which the app's CSRF check needs: only this site's own
 * pages are controlled by the worker, so a request without Origin that is
 * not a navigation comes from one of them. A form posted from another site
 * is a navigation and carries its own Origin.
 */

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

/**
 * @param {Request} request - the request the worker's fetch event got
 * @param {{ cookie?: string }} [options] - the Cookie header to send
 * @returns {Promise<Request>}
 */
export async function toAppRequest(request, { cookie } = {}) {
  const headers = new Headers(request.headers);
  if (cookie) headers.set('cookie', cookie);
  if (!headers.has('origin') && request.mode !== 'navigate') {
    headers.set('origin', self.location.origin);
  }
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  return new DemoRequest(
    request.url,
    {
      method: request.method,
      body: hasBody ? await request.arrayBuffer() : undefined,
      signal: request.signal,
    },
    headers
  );
}
