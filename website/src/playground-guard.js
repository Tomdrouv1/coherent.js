/**
 * Guards for the website's `POST /__playground/run` endpoint.
 *
 * That endpoint runs the submitted code in a child `node` process. The
 * module blocklist below is not a sandbox: Node offers many ways to reach
 * `child_process`, `fs` and friends that no pattern match can catch (the
 * `node:` prefix was one, reported as GHSA-pc5q-fv2r-vp48). Whoever can
 * reach the endpoint can run commands as the server's user. So it is a
 * local development tool only:
 *
 * - it is off when NODE_ENV is `production`;
 * - otherwise it answers only requests made directly from this machine.
 *
 * The public site is a static build and never had the endpoint.
 */

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// Headers a reverse proxy adds. A request carrying one came through a proxy,
// so its loopback socket address says nothing about the real client.
const FORWARDING_HEADERS = ['forwarded', 'x-forwarded-for', 'x-real-ip', 'x-forwarded-host'];

const BLOCKED_MODULES = new Set([
  'fs', 'child_process', 'net', 'http', 'http2', 'https', 'os', 'path', 'cluster',
  'worker_threads', 'dgram', 'tls', 'dns', 'readline', 'vm', 'crypto', 'module',
  'process', 'inspector', 'repl', 'v8', 'wasi',
]);
const BLOCKED_GLOBALS = ['process.exit', 'process.kill', 'process.env', 'process.chdir'];
// Module specifiers: `from '…'`, `import '…'`, `import('…')`, `require('…')`.
const SPECIFIER_PATTERN = /(?:\bfrom|\bimport\s*\(?|\brequire\s*\()\s*(['"`])([^'"`]+)\1/g;
// Any string literal naming a `node:` built-in, wherever it appears.
const NODE_LITERAL_PATTERN = /(['"`])(node:[^'"`]*)\1/;

/** Whether the playground may run code at all in this environment. */
export function playgroundEnabled(env = process.env) {
  return env.NODE_ENV !== 'production';
}

/**
 * Whether a request came straight from this machine: a loopback socket
 * address and no proxy forwarding headers. Uses the socket address, not
 * `req.ip`, which `trust proxy` lets the client set.
 */
export function isDirectLocalRequest(req) {
  const address = req.socket?.remoteAddress;
  if (!address || !LOOPBACK.has(address)) return false;
  const headers = req.headers ?? {};
  return !FORWARDING_HEADERS.some((name) => headers[name] !== undefined);
}

/**
 * Returns an error message when the code imports a blocked module or uses a
 * blocked global, else null. A courtesy check for local use, not a security
 * boundary (see above).
 */
export function findBlockedUsage(code) {
  const nodeLiteral = code.match(NODE_LITERAL_PATTERN);
  if (nodeLiteral) return `Import of '${nodeLiteral[2]}' is not allowed.`;
  for (const match of code.matchAll(SPECIFIER_PATTERN)) {
    const mod = match[2].split('/')[0];
    if (BLOCKED_MODULES.has(mod)) return `Import of '${match[2]}' is not allowed.`;
  }
  for (const blocked of BLOCKED_GLOBALS) {
    if (code.includes(blocked)) return `Use of '${blocked}' is not allowed.`;
  }
  return null;
}
