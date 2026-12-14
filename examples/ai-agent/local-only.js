/**
 * Answer only requests addressed to this machine by name: `localhost`,
 * `127.0.0.1` or `[::1]` on the server's port.
 *
 * Listening on 127.0.0.1 is not enough. A website can point its own domain
 * at 127.0.0.1 (DNS rebinding); the browser then sends that domain as Host
 * and Origin, the app's Origin check sees a same-origin request, and the
 * site can ask the agent to read the user's files and read the answer.
 * The Host header is the one thing such a page can't make look local.
 *
 * @param {(request: Request) => Response | Promise<Response>} handler
 * @param {{ port: number }} options
 * @returns {(request: Request) => Response | Promise<Response>}
 */
export function localOnly(handler, { port }) {
  const allowed = new Set(
    ['localhost', '127.0.0.1', '[::1]'].map((host) => `${host}:${port}`)
  );
  return (request) => {
    const host = request.headers.get('host')?.toLowerCase();
    if (!allowed.has(host)) {
      return new Response(
        `This agent only answers on http://localhost:${port}`,
        { status: 421, headers: { 'content-type': 'text/plain' } }
      );
    }
    return handler(request);
  };
}
