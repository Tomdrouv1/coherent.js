# Coherent.js

**Server-rendered web apps from plain JavaScript objects and functions.**

[![npm version](https://badge.fury.io/js/%40coherent.js%2Fcore.svg)](https://badge.fury.io/js/%40coherent.js%2Fcore)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A page is an object. A route is an object. There is no template language, no JSX and no build step, and the whole app answers Web-standard `fetch` requests.

```javascript
import { createApp, redirect } from '@coherent.js/app';
import { serve } from '@coherent.js/app/node';

const todos = [];

const app = createApp({
  routes: [
    {
      path: '/',
      view: ({ form }) => ({
        main: {
          children: [
            { h1: { text: 'Todos' } },
            { ul: { children: todos.map((title, i) => ({ li: { key: i, text: title } })) } },
            {
              form: {
                method: 'post',
                children: [
                  { input: { name: 'title', value: form?.values?.title ?? '' } },
                  form?.errors?.title && { p: { text: form.errors.title } },
                  { button: { text: 'Add' } },
                ],
              },
            },
          ],
        },
      }),
      input: {
        type: 'object',
        required: ['title'],
        properties: { title: { type: 'string', trim: true, minLength: 1 } },
      },
      action: ({ input }) => {
        todos.push(input.title);
        return redirect('/');
      },
    },
  ],
});

serve(app, { port: 3000 });
```

That route renders the page, checks the form post's `Origin`, validates the input against its JSON Schema, renders the form again with the errors and status 422 when it is invalid, and redirects after a valid post. It works without JavaScript in the browser.

## Packages

| Package | What it does |
| --- | --- |
| [`@coherent.js/core`](packages/core) | Renders a tree of plain objects to HTML, as a string or a stream. Escapes by default, and has an `untrusted` mode for trees that come from data or a language model. |
| [`@coherent.js/app`](packages/app) | Routes `{ path, load, view, input, action }`, form validation, sessions and login, CSRF check, streaming of slow parts (`ctx.defer()`), server-sent events, and an MCP server for AI coding agents. |
| [`@coherent.js/client`](packages/client) | Optional browser code: page updates without reloads (`@coherent.js/client/partial`, about 3 KB gzipped) and hydration of interactive islands. |

```bash
npm install @coherent.js/core @coherent.js/app
```

ESM-only, Node.js 22.12+ (or Bun, Deno, Workers for `@coherent.js/app`). Type definitions ship with every package.

## Why

- **Data all the way down.** Views are plain objects, and the tree's shape is published as a JSON Schema. `app.manifest()` describes the routes as JSON. A tool, a test or a language model can read, generate and validate an app's structure and pages without parsing code.
- **Web standards.** `app.fetch(Request) → Response`. Tests call it directly, with no server; the same app runs on `node:http`, Bun, Deno or a Worker, or inside an existing Express, Koa or Fastify server with `toNodeHandler(app)`.
- **Progressive by default.** Every route works as plain HTML forms and links. `@coherent.js/client` adds partial updates on top; deferred parts stream into the page natively in browsers that support declarative partial updates.
- **Small.** core and app have no runtime dependencies besides each other. Bring your own database ([guide](docs/data/bring-your-own-database.md)).

## Performance

Measured, not claimed. Run `pnpm perf:render` to reproduce on your machine:

- **~0.2 ms** to render a ~300-node page, **~5 ms** for a 1,000 × 5 table (Node 22, median, fresh data every render)
- about **4–5× the cost of a hand-written template string** producing the same HTML: the price of the object model and escaping
- **Streaming** with `renderToStream()`: the first bytes of a 10,000-row page leave after ~20 ms instead of ~80–100 ms
- Per-package bundle size and a rendering budget are gated in CI

## Documentation

- [Quick Start](docs/getting-started/quick-start.md)
- [App guide](docs/app/guide.md) and the full [`@coherent.js/app` reference](packages/app/README.md)
- [Components](docs/components/basics.md), [Partial updates](docs/client/partial-updates.md), [API reference](docs/api/reference.md)
- [Upgrading to 3.0](docs/migration/upgrading-to-3.0.md) from Coherent.js 2.x

`packages/app/demo/` is a complete todo app with accounts, partial updates and live sync across tabs: `pnpm install && pnpm build && pnpm --filter @coherent.js/app demo`.

## Coming from 2.x

3.0 publishes three packages instead of twelve. `@coherent.js/state`, `forms`, `api`, `integrations`, `devtools`, `i18n`, `seo`, `tooling`, `cli` and `database` get no 3.x release; their 2.2.0 versions stay on npm. [Upgrading to 3.0](docs/migration/upgrading-to-3.0.md) maps each one, and each removed core export, to what replaces it.

## Editor support

The **Coherent.js Language Support** extension for VS Code adds completion for tags and attributes, warnings for invalid attributes and HTML nesting, snippets and hover information. CI builds it as a VSIX (the `coherent-vscode-extension` artifact); to build it locally:

```bash
pnpm --filter coherent-language-support run package
code --install-extension packages/vscode-extension/coherent-language-support-*.vsix
```

## Quality gates

Every push runs lint, type checks, the test suite with coverage, API and type surface checks (declared types must match runtime exports), publint, bundle-size budgets, the rendering performance budget, and Playwright end-to-end tests.

## Getting help

- [Documentation](docs/)
- [Issues](https://github.com/Tomdrouv1/coherent.js/issues)
- [Discussions](https://github.com/Tomdrouv1/coherent.js/discussions)

## License

MIT © [Coherent.js Team](https://github.com/Tomdrouv1/coherent.js)
