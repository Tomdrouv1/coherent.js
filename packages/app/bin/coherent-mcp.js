#!/usr/bin/env node
/**
 * coherent-mcp <module> [--export <name>] [--allow-actions] [--origin <url>]
 *
 * Serve the MCP server of the app a module exports (its default export, or
 * the named one), over stdio. For example, in an MCP client's config:
 *
 *   { "command": "npx", "args": ["coherent-mcp", "./src/app.js"] }
 */

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { serveMcp } from '@coherent.js/app/mcp';

const USAGE =
  'Usage: coherent-mcp <module> [--export <name>] [--allow-actions] [--origin <url>]';

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      export: { type: 'string' },
      'allow-actions': { type: 'boolean', default: false },
      origin: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
} catch (error) {
  process.stderr.write(`${error.message}\n${USAGE}\n`);
  process.exit(2);
}
const { values, positionals } = parsed;
if (values.help || positionals.length !== 1) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(values.help ? 0 : 2);
}

const module = await import(pathToFileURL(resolve(positionals[0])).href);
const name = values.export ?? ('default' in module ? 'default' : 'app');
const app = await module[name];
if (
  !app ||
  typeof app.fetch !== 'function' ||
  typeof app.manifest !== 'function'
) {
  process.stderr.write(
    `coherent-mcp: ${positionals[0]} has no app in its "${name}" export (expected what createApp() returns)\n`
  );
  process.exit(1);
}

await serveMcp(app, {
  name: 'coherent-app',
  allowActions: values['allow-actions'],
  ...(values.origin && { origin: values.origin }),
});
