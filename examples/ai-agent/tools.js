/**
 * The agent's tools: read the files of one folder, open a web page. All of
 * them only read. What they return is untrusted text written by someone
 * else, which the model reads; the answer is still rendered in untrusted
 * mode, so a page that tells the model to add a script can't get one onto
 * the screen.
 */

import { Buffer } from 'node:buffer';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { join, relative, resolve, sep } from 'node:path';

const MAX_FILE_BYTES = 1_000_000;
const MAX_PAGE_BYTES = 2_000_000;
const PAGE_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

/**
 * @param {{ folder?: string, web?: boolean, fetch?: typeof fetch, lookup?: (host: string) => Promise<{ address: string }[]> }} options
 * @returns {Record<string, import('@coherent.js/ai').Tool & { label: (args: object) => string }>}
 */
export function createTools({
  folder,
  web = false,
  fetch: fetchImpl = globalThis.fetch,
  lookup = (host) => dnsLookup(host, { all: true }),
} = {}) {
  return {
    ...(folder && fileTools(resolve(folder))),
    ...(web && { fetch_page: fetchPage(fetchImpl, lookup) }),
  };
}

function fileTools(root) {
  return {
    list_files: {
      description:
        "List the files in the user's folder, or in one of its subfolders. Folder names end with /.",
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Subfolder, empty for the top' },
        },
      },
      label: ({ path }) => `Listed ${path || 'the folder'}`,
      async run({ path = '' }) {
        const directory = await inside(root, path);
        const entries = await readdir(directory, { withFileTypes: true });
        const names = entries
          .filter((entry) => !entry.name.startsWith('.'))
          .map((entry) =>
            entry.isDirectory() ? `${entry.name}/` : entry.name
          );
        return names.length > 0 ? names.sort().join('\n') : '(empty folder)';
      },
    },
    read_file: {
      description:
        "Read a text file from the user's folder, by its path relative to that folder.",
      parameters: {
        type: 'object',
        required: ['path'],
        properties: { path: { type: 'string' } },
      },
      label: ({ path }) => `Read ${path}`,
      async run({ path }) {
        const file = await inside(root, path);
        const { size } = await stat(file);
        if (size > MAX_FILE_BYTES)
          throw new Error(`${path} is ${size} bytes, over the 1 MB limit`);
        const bytes = await readFile(file);
        if (bytes.includes(0)) throw new Error(`${path} is not a text file`);
        return bytes.toString('utf8');
      },
    },
  };
}

/**
 * The real path of `path` under `root`, or an error if it leads outside,
 * through `..`, an absolute path or a symbolic link.
 */
async function inside(root, path) {
  const realRoot = await realpath(root);
  const target = await realpath(join(realRoot, path)).catch(() => {
    throw new Error(`No such file or folder: ${path}`);
  });
  const rel = relative(realRoot, target);
  if (rel === '..' || rel.startsWith(`..${sep}`) || resolve(rel) === rel)
    throw new Error(`${path} is outside the folder`);
  return target;
}

function fetchPage(fetchImpl, lookup) {
  return {
    description:
      'Open a web page (http or https) and read its text. Use it for a URL the user gave or one you know.',
    parameters: {
      type: 'object',
      required: ['url'],
      properties: { url: { type: 'string' } },
    },
    label: ({ url }) => `Opened ${hostOf(url)}`,
    async run({ url }, { signal } = {}) {
      const timeout = globalThis.AbortSignal.timeout(PAGE_TIMEOUT_MS);
      const both = globalThis.AbortSignal.any(
        [signal, timeout].filter(Boolean)
      );
      const response = await follow(fetchImpl, lookup, url, both);
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      const type = response.headers.get('content-type') ?? '';
      const text = await readCapped(response.body, MAX_PAGE_BYTES);
      if (/html/i.test(type)) return htmlToText(text);
      if (/^text\/|json/i.test(type)) return text;
      throw new Error(
        `${url} is not a text page (${type || 'no content type'})`
      );
    },
  };
}

/**
 * Fetch `url`, following redirects by hand so that each hop is checked:
 * a public page can redirect to a private address.
 */
async function follow(fetchImpl, lookup, url, signal) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const target = await publicUrl(current, lookup);
    const response = await fetchImpl(target, { redirect: 'manual', signal });
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location)
      return response;
    current = new URL(location, target).href;
  }
  throw new Error(`${url} redirects more than ${MAX_REDIRECTS} times`);
}

/**
 * The URL, if it is http(s) and its host resolves only to public
 * addresses: the agent runs on the user's machine, next to Ollama and other
 * local services that a page could otherwise make it call. The address is
 * resolved again by fetch, so a DNS answer that changes in between is not
 * caught.
 */
async function publicUrl(value, lookup) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`Not a URL: ${value}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error(
      `Only http and https pages can be opened, not ${url.protocol}`
    );
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [host]
    : (await lookup(host)).map((entry) => entry.address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress))
    throw new Error(`${url.hostname} is a local or private address`);
  return url.href;
}

/**
 * Loopback, private, link-local, carrier-grade NAT, multicast or reserved.
 * BlockList also matches an IPv4-mapped IPv6 address against the IPv4
 * ranges, in the hex form the URL parser writes: `http://[::ffff:127.0.0.1]/`
 * has the hostname `[::ffff:7f00:1]`.
 */
const PRIVATE = new BlockList();
for (const [base, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 3],
])
  PRIVATE.addSubnet(base, bits, 'ipv4');
// ::/96 holds ::, ::1 and the IPv4-compatible ::a.b.c.d.
for (const [base, bits] of [
  ['::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
])
  PRIVATE.addSubnet(base, bits, 'ipv6');

export function isPrivateAddress(address) {
  return PRIVATE.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');
}

async function readCapped(body, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of body ?? []) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= max) break;
  }
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, max));
}

/** The readable text of a page: title, then the body without markup. */
export function htmlToText(html) {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const body = html
    .replace(
      /<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>/gi,
      ' '
    )
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(
      /<(br|\/p|\/div|\/li|\/h\d|\/tr|\/section|\/article)\b[^>]*>/gi,
      '\n'
    )
    .replace(/<[^>]+>/g, ' ');
  const text = decodeEntities(body)
    .replace(/[ \t\f\v\r]+/g, ' ')
    .replace(/ *\n[\s]*/g, '\n')
    .trim();
  return title ? `${decodeEntities(title).trim()}\n\n${text}` : text;
}

function decodeEntities(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code) => {
    if (code[0] !== '#') return named[code.toLowerCase()] ?? entity;
    const point =
      code[1] === 'x' || code[1] === 'X'
        ? parseInt(code.slice(2), 16)
        : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff
      ? String.fromCodePoint(point)
      : entity;
  });
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
