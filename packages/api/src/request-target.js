/**
 * Request-target parsing for the router.
 *
 * @module @coherent.js/api/request-target
 */

import { parse as parseQueryString } from 'node:querystring';

// The parts of Node's legacy url.parse() that decide `pathname` and `query`,
// ported as they are so the router keeps matching the paths it matched.
const SIMPLE_PATH = /^(\/\/?(?!\/)[^?\s]*)(\?[^\s]*)?$/;
const PROTOCOL = /^[a-z0-9.+-]+:/i;
const USER_AT_HOST = /^\/\/[^@/]+@[^@/]+/;
const PORT = /:[0-9]*$/;
const HOSTLESS_PROTOCOLS = new Set(['javascript', 'javascript:']);
const SLASHED_PROTOCOLS = new Set([
  'http',
  'http:',
  'https',
  'https:',
  'ftp',
  'ftp:',
  'gopher',
  'gopher:',
  'file',
  'file:',
  'ws',
  'ws:',
  'wss',
  'wss:',
]);
// Characters url.parse() percent-encodes in the part after the host.
const AUTO_ESCAPE = /[\t\n\r "'<>\\^`{|}]/g;
const NON_HOST = new Set([...' "%\';<>\\^`{|}']);

const isTrimmed = (code) => code < 33 || code === 0xa0 || code === 0xfeff;

const escapeChar = (c) =>
  `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`;

/**
 * Split a request target (`req.url`) into its pathname and parsed query
 * exactly as `url.parse(target, true)` did, without that deprecated parser
 * (DEP0169).
 *
 * Deliberately not `new URL()`: it resolves dot segments (`/a/../b` becomes
 * `/b`) and reads `//host/x` as a host, so a raw path could reach a route it
 * never named. What `url.parse` did is kept, including its quirks:
 *
 * - the path is neither normalized nor decoded (the router decodes params);
 * - surrounding whitespace is trimmed, and backslashes before the query
 *   become slashes;
 * - an absolute-form target (`http://host/p`), or one with credentials
 *   (`//user@host/p`), contributes only what follows its host;
 * - a target that is not a plain path (it has a host, a `#`, an `@` before
 *   the query, or whitespace) has `' " < > \ ^ \` { | }`, spaces, tabs and
 *   line breaks percent-encoded, so `http://h/a'b` reads as `/a%27b`;
 * - an empty path is `null`;
 * - the query comes from `querystring.parse`, so repeated keys give arrays
 *   and the object has no prototype.
 *
 * @param {string} target - The request target, as in `req.url`
 * @returns {{ pathname: string|null, query: Object }}
 */
export function parseRequestTarget(target) {
  // Trim, and turn backslashes into slashes up to the first `?` or `#`.
  let start = 0;
  let end = target.length;
  while (start < end && isTrimmed(target.charCodeAt(start))) start++;
  while (end > start && isTrimmed(target.charCodeAt(end - 1))) end--;
  let rest = target.slice(start, end);
  const split = rest.search(/[?#]/);
  const head = split === -1 ? rest : rest.slice(0, split);
  rest = head.replace(/\\/g, '/') + (split === -1 ? '' : rest.slice(split));

  // A plain path takes url.parse's fast path: nothing is escaped.
  if (!rest.includes('#') && !head.includes('@')) {
    const simple = SIMPLE_PATH.exec(rest);
    if (simple) {
      return {
        pathname: simple[1],
        query: parseQueryString(simple[2] ? simple[2].slice(1) : ''),
      };
    }
  }

  let protocol = PROTOCOL.exec(rest);
  if (protocol) {
    protocol = protocol[0].toLowerCase();
    rest = rest.slice(protocol.length);
  }

  let hostname;
  let slashes = false;
  if (protocol || USER_AT_HOST.test(rest)) {
    slashes = rest.startsWith('//');
    if (slashes && !HOSTLESS_PROTOCOLS.has(protocol)) rest = rest.slice(2);
  }

  if (
    !HOSTLESS_PROTOCOLS.has(protocol) &&
    (slashes || (protocol && !SLASHED_PROTOCOLS.has(protocol)))
  ) {
    // The host ends at the first `/`, `?` or `#`; the last `@` before that
    // ends any credentials; a character no host may hold starts the path.
    let atSign = -1;
    let nonHost = -1;
    for (let i = 0; i < rest.length; ++i) {
      const c = rest[i];
      if (c === '\t' || c === '\n' || c === '\r') {
        rest = rest.slice(0, i) + rest.slice(i + 1);
        i -= 1;
      } else if (c === '/' || c === '?' || c === '#') {
        if (nonHost === -1) nonHost = i;
        break;
      } else if (c === '@') {
        atSign = i;
        nonHost = -1;
      } else if (NON_HOST.has(c) && nonHost === -1) {
        nonHost = i;
      }
    }
    const hostStart = atSign + 1;
    let host;
    if (nonHost === -1) {
      host = rest.slice(hostStart);
      rest = '';
    } else {
      host = rest.slice(hostStart, nonHost);
      rest = rest.slice(nonHost);
    }

    const port = PORT.exec(host);
    hostname = port ? host.slice(0, host.length - port[0].length) : host;
    const ipv6 = hostname.startsWith('[') && hostname.endsWith(']');
    if (!ipv6) {
      // A `:` left in the host (a bad port) starts the path instead.
      const colon = hostname.indexOf(':');
      if (colon !== -1) {
        rest = `/${hostname.slice(colon)}${rest}`;
        hostname = hostname.slice(0, colon);
      }
    }
    if (hostname.length > 255) hostname = '';
    if (ipv6 && rest[0] !== '/') rest = `/${rest}`;
  }

  if (!HOSTLESS_PROTOCOLS.has(protocol)) {
    rest = rest.replace(AUTO_ESCAPE, escapeChar);
  }

  const hash = rest.indexOf('#');
  const beforeHash = hash === -1 ? rest : rest.slice(0, hash);
  const q = beforeHash.indexOf('?');
  let pathname = q === -1 ? beforeHash : beforeHash.slice(0, q);
  if (!pathname && hostname && SLASHED_PROTOCOLS.has(protocol)) pathname = '/';
  return {
    pathname: pathname || null,
    query: parseQueryString(q === -1 ? '' : beforeHash.slice(q + 1)),
  };
}
