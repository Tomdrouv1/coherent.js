/**
 * An MCP server for a Coherent app: what an AI coding agent needs to work on
 * the app as data.
 *
 *   import { serveMcp } from '@coherent.js/app/mcp';
 *   serveMcp(app);                       // stdio
 *
 *   npx coherent-mcp ./src/app.js        // the same, for a module exporting the app
 *
 * Tools:
 * - get_manifest: the app's routes as JSON (app.manifest()).
 * - get_schemas: the JSON Schemas of a manifest and of a view tree, to
 *   generate either one with a schema-constrained model.
 * - validate_manifest: check a proposed manifest before writing its code.
 * - render_view: render a proposed view tree in untrusted mode (no raw HTML,
 *   no event handler attributes, no javascript: URLs) and return the HTML.
 * - fetch_page: request a page of the running app, as a browser would, and
 *   return its status and HTML. GET only, unless `allowActions` is set.
 *
 * The server speaks both MCP eras on stdio: the stateless 2026-07-28
 * revision (per-request `_meta`, `server/discover`) and the `initialize`
 * handshake of 2025-11-25 and earlier, which most clients still use.
 * No dependency: it is newline-delimited JSON-RPC.
 */

import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { render } from '@coherent.js/core';
import { validateAgainstSchema } from '@coherent.js/api/validation';
import { validateManifest, manifestSchema } from './manifest.js';

/** Protocol revisions with per-request metadata. */
export const MODERN_VERSIONS = Object.freeze(['2026-07-28']);
/** Revisions that open with `initialize`, newest first. */
export const LEGACY_VERSIONS = Object.freeze([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);
const SUPPORTED = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];

const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';
const SERVER_INFO_KEY = 'io.modelcontextprotocol/serverInfo';

/** JSON-RPC error codes. */
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const UNSUPPORTED_VERSION = -32022;

/** Largest page body returned by fetch_page, in characters. */
const MAX_PAGE = 100_000;
/** How long fetch_page waits for a streamed page to end. */
const PAGE_TIMEOUT_MS = 10_000;

const INSTRUCTIONS = `This server describes a Coherent.js app. An app is one object; a route is an object { path, params, middleware, load, view, input, action, events, meta }; views return plain JavaScript objects ({ tagName: { className, text, children } }).
Before changing routes, read get_manifest. To propose new routes, write a manifest valid against get_schemas().manifest and check it with validate_manifest. To propose a view, write a tree valid against get_schemas().node and preview it with render_view. Use fetch_page to see what a page of the running app renders.`;

const require = createRequire(import.meta.url);

function nodeSchema() {
  return require('@coherent.js/core/schema.json');
}

/** Errors of `tree` against the node schema, with checkTree's paths. */
function schemaErrors(tree) {
  const { errors } = validateAgainstSchema(nodeSchema(), tree);
  return errors.map(({ field, message }) => ({
    path: !field
      ? '(tree)'
      : field.startsWith('[')
        ? `(tree)${field}`
        : `(tree).${field}`,
    message,
  }));
}

const NO_ARGUMENTS = { type: 'object', additionalProperties: false };

/**
 * @param {{ fetch(request: Request): Promise<Response>, manifest(): object }} app
 * @param {{ name?: string, version?: string, origin?: string, allowActions?: boolean }} [options]
 *   origin: the origin fetch_page requests use (default http://localhost);
 *   allowActions: let fetch_page send POST requests, which run actions and
 *   change data (default false).
 */
export function createMcpServer(app, options = {}) {
  if (
    !app ||
    typeof app.fetch !== 'function' ||
    typeof app.manifest !== 'function'
  ) {
    throw new TypeError('createMcpServer(): expected an app from createApp()');
  }
  const {
    name = 'coherent-app',
    version = '0.0.0',
    origin = 'http://localhost',
    allowActions = false,
  } = options;
  const base = new URL(origin).origin;
  const serverInfo = { name, version };

  const tools = [
    {
      name: 'get_manifest',
      title: 'App manifest',
      description:
        "The app's routes as JSON: path, methods, params and input JSON Schemas, whether it streams events, meta. Code is not included.",
      inputSchema: NO_ARGUMENTS,
      annotations: { readOnlyHint: true },
      run: () => structured(app.manifest()),
    },
    {
      name: 'get_schemas',
      title: 'Manifest and view schemas',
      description:
        'JSON Schemas of an app manifest (manifest) and of a view tree (node). Use them to generate valid routes or views.',
      inputSchema: NO_ARGUMENTS,
      annotations: { readOnlyHint: true },
      run: () => structured({ manifest: manifestSchema, node: nodeSchema() }),
    },
    {
      name: 'validate_manifest',
      title: 'Validate a manifest',
      description:
        'Check a proposed manifest against the schema and the rules createApp() enforces (unique URLs, path parameters, input needs POST, events needs GET). Returns { valid, errors: [{ path, message }] }.',
      inputSchema: {
        type: 'object',
        required: ['manifest'],
        properties: {
          manifest: { type: 'object', description: 'The proposed manifest.' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      run: ({ manifest }) => {
        const result = validateManifest(manifest);
        return structured(result, !result.valid);
      },
    },
    {
      name: 'render_view',
      title: 'Render a view tree',
      description:
        'Check a proposed view tree against get_schemas().node, then render it to HTML in untrusted mode: raw html, event handler attributes and javascript: URLs are refused. Each element must be an object with one tag name key. Returns { valid, errors: [{ path, message }], html }.',
      inputSchema: {
        type: 'object',
        required: ['tree'],
        properties: {
          tree: {
            description:
              'A Coherent tree: { tagName: { text, className, children: [...] } }, a string, or an array of them.',
          },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      run: ({ tree }) => {
        const errors = checkTree(tree);
        if (errors.length === 0) errors.push(...schemaErrors(tree));
        if (errors.length > 0)
          return structured({ valid: false, errors, html: null }, true);
        try {
          const html = render(tree, { untrusted: true });
          return structured({ valid: true, errors: [], html });
        } catch (error) {
          return structured(
            {
              valid: false,
              errors: [{ path: '(tree)', message: error.message }],
              html: null,
            },
            true
          );
        }
      },
    },
    {
      name: 'fetch_page',
      title: 'Fetch a page of the app',
      description: `Request a path of the running app as a browser would and return { status, headers, html }. partial: true asks for the partial response the client gets on navigation. ${
        allowActions
          ? 'POST runs the route action with form fields: it changes data.'
          : 'GET only: actions are disabled on this server.'
      }`,
      inputSchema: {
        type: 'object',
        required: ['path'],
        properties: {
          path: {
            type: 'string',
            pattern: '^/',
            description: 'Path and query, such as /todos?page=2.',
          },
          partial: { type: 'boolean' },
          ...(allowActions && {
            method: { enum: ['GET', 'POST'] },
            form: {
              type: 'object',
              additionalProperties: { type: 'string' },
              description: 'Form fields for a POST.',
            },
          }),
        },
        additionalProperties: false,
      },
      annotations: allowActions
        ? { readOnlyHint: false, destructiveHint: true }
        : { readOnlyHint: true },
      run: (args) => fetchPage(app, base, args),
    },
  ];
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  const listed = tools.map(({ run: _run, ...tool }) => tool);

  let legacyVersion = null;

  /**
   * Answer one JSON-RPC message (already parsed). Returns the response, or
   * null for a notification.
   */
  async function handle(message) {
    if (Array.isArray(message) || !message || typeof message !== 'object') {
      return failure(null, INVALID_REQUEST, 'Expected a JSON-RPC object');
    }
    const { id, method, params = {} } = message;
    const isNotification = id === undefined;
    if (message.jsonrpc !== '2.0' || typeof method !== 'string') {
      return isNotification
        ? null
        : failure(id, INVALID_REQUEST, 'Invalid JSON-RPC request');
    }
    if (isNotification) return null; // notifications/initialized, cancelled…

    const requested = params?._meta?.[VERSION_KEY];
    const modern = requested !== undefined;
    if (modern && !MODERN_VERSIONS.includes(requested)) {
      return failure(id, UNSUPPORTED_VERSION, 'Unsupported protocol version', {
        supported: SUPPORTED,
        requested,
      });
    }

    try {
      const result = await dispatch(method, params);
      if (result === undefined) {
        return failure(id, METHOD_NOT_FOUND, `Method not found: ${method}`);
      }
      return {
        jsonrpc: '2.0',
        id,
        result: modern ? { resultType: 'complete', ...result } : result,
      };
    } catch (error) {
      if (error instanceof RpcError) {
        return failure(id, error.code, error.message);
      }
      return failure(id, INTERNAL_ERROR, error?.message ?? String(error));
    }
  }

  async function dispatch(method, params) {
    switch (method) {
      case 'initialize': {
        const asked = params?.protocolVersion;
        legacyVersion = LEGACY_VERSIONS.includes(asked)
          ? asked
          : LEGACY_VERSIONS[0];
        return {
          protocolVersion: legacyVersion,
          capabilities: { tools: {} },
          serverInfo,
          instructions: INSTRUCTIONS,
        };
      }
      case 'server/discover':
        return {
          supportedVersions: SUPPORTED,
          capabilities: { tools: {} },
          _meta: { [SERVER_INFO_KEY]: serverInfo },
          instructions: INSTRUCTIONS,
        };
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: listed };
      case 'tools/call': {
        const tool = byName.get(params?.name);
        if (!tool) {
          throw new RpcError(INVALID_PARAMS, `Unknown tool: ${params?.name}`);
        }
        const args = params.arguments ?? {};
        const check = validateAgainstSchema(tool.inputSchema, args);
        if (!check.valid) {
          return text(
            `Invalid arguments: ${check.errors
              .map((e) => `${e.field || '(arguments)'} ${e.message}`)
              .join('; ')}`,
            true
          );
        }
        try {
          return await tool.run(args);
        } catch (error) {
          return text(error?.message ?? String(error), true);
        }
      }
      default:
        return undefined;
    }
  }

  return {
    handle,
    /** The tools as tools/list returns them. */
    tools: listed,
    /** Protocol revision an `initialize` settled on, if any. */
    get legacyVersion() {
      return legacyVersion;
    },
  };
}

/**
 * Serve an app's MCP server over stdio (one JSON-RPC message per line).
 * Logs go to stderr: stdout carries only protocol messages.
 *
 * @param {object} app
 * @param {object} [options] - createMcpServer() options, plus input/output streams
 * @returns {Promise<void>} settles when the input ends
 */
export async function serveMcp(app, options = {}) {
  const {
    input = process.stdin,
    output = process.stdout,
    ...serverOptions
  } = options;
  const server = createMcpServer(app, serverOptions);
  const lines = createInterface({ input, crlfDelay: Infinity });
  const pending = new Set();
  for await (const line of lines) {
    if (line.trim() === '') continue;
    const work = (async () => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        write(output, failure(null, PARSE_ERROR, 'Parse error'));
        return;
      }
      const response = await server.handle(message);
      if (response) write(output, response);
    })();
    pending.add(work);
    work.finally(() => pending.delete(work));
  }
  await Promise.all(pending);
}

// ---------------------------------------------------------------------------

async function fetchPage(app, base, { path, partial, method = 'GET', form }) {
  const url = new URL(path, base);
  if (url.origin !== base) return text('path must stay on the app', true);
  const headers = new Headers({ accept: 'text/html' });
  if (partial) headers.set('coherent-partial', '1');
  let body;
  if (method === 'POST') {
    headers.set('origin', base);
    headers.set('content-type', 'application/x-www-form-urlencoded');
    body = new URLSearchParams(form ?? {}).toString();
  }
  const controller = new globalThis.AbortController();
  const timer = setTimeout(() => controller.abort(), PAGE_TIMEOUT_MS);
  timer.unref?.();
  try {
    const response = await app.fetch(
      new Request(url, { method, headers, body, signal: controller.signal })
    );
    const type = response.headers.get('content-type') ?? '';
    const shown = {};
    for (const name of [
      'content-type',
      'location',
      'coherent-location',
      'coherent-redirect',
      'coherent-title',
    ]) {
      const value = response.headers.get(name);
      if (value !== null) shown[name] = value;
    }
    let html = null;
    if (type.startsWith('text/event-stream')) {
      await response.body?.cancel();
      html = '(an event stream: not read)';
    } else {
      html = await readText(response, controller.signal);
    }
    return structured({ status: response.status, headers: shown, html });
  } finally {
    clearTimeout(timer);
  }
}

async function readText(response, signal) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let out = '';
  const aborted = new Promise((resolve) =>
    signal.addEventListener('abort', () => resolve({ done: true }), {
      once: true,
    })
  );
  for (;;) {
    const { done, value } = await Promise.race([reader.read(), aborted]);
    if (done) break;
    out += decoder.decode(value, { stream: true });
    if (out.length > MAX_PAGE) {
      out = `${out.slice(0, MAX_PAGE)}\n<!-- truncated -->`;
      break;
    }
  }
  reader.cancel().catch(() => {});
  return out;
}

/**
 * The one structural rule a plain JSON check can't see: an element is an
 * object with a single tag name key (siblings go in arrays). Paths name the
 * offending node.
 */
export function checkTree(tree, path = '(tree)', errors = [], depth = 0) {
  if (depth > 100) {
    errors.push({ path, message: 'nested more than 100 levels' });
    return errors;
  }
  if (tree === null || ['string', 'number', 'boolean'].includes(typeof tree)) {
    return errors;
  }
  if (Array.isArray(tree)) {
    tree.forEach((item, i) => checkTree(item, `${path}[${i}]`, errors, depth));
    return errors;
  }
  if (typeof tree !== 'object') {
    errors.push({ path, message: `a ${typeof tree} is not JSON` });
    return errors;
  }
  const keys = Object.keys(tree);
  if (keys.length !== 1) {
    errors.push({
      path,
      message: `an element has exactly one tag name key, found ${keys.length}: put siblings in an array`,
    });
    return errors;
  }
  const [tag] = keys;
  if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(tag)) {
    errors.push({ path, message: `"${tag}" is not a tag name` });
    return errors;
  }
  const props = tree[tag];
  const at = `${path}.${tag}`;
  if (props === null || typeof props !== 'object') {
    if (!['string', 'number', 'boolean'].includes(typeof props)) {
      errors.push({ path: at, message: 'props must be an object or text' });
    }
    return errors;
  }
  if (Array.isArray(props)) {
    errors.push({
      path: at,
      message: 'props must be an object: put the array in children',
    });
    return errors;
  }
  if (props.children !== undefined) {
    checkTree(props.children, `${at}.children`, errors, depth + 1);
  }
  return errors;
}

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function failure(id, code, message, data) {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data !== undefined && { data }) },
  };
}

function structured(value, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    structuredContent: value,
    isError,
  };
}

function text(message, isError = false) {
  return { content: [{ type: 'text', text: message }], isError };
}

function write(output, message) {
  output.write(`${JSON.stringify(message)}\n`);
}
