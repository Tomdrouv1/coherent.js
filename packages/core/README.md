# @coherent.js/core

[![npm version](https://img.shields.io/npm/v/@coherent.js/core.svg)](https://www.npmjs.com/package/@coherent.js/core)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
[![Node >= 22.12](https://img.shields.io/badge/node-%3E%3D22.12-brightgreen)](https://nodejs.org)

The renderer of Coherent.js: components are plain JavaScript objects and functions, rendered to HTML. For routes, forms, sessions and streaming on top of it, see [`@coherent.js/app`](../app/README.md).

- ESM-only, Node 22.12+
- Synchronous `render()` to a string, and `renderToStream()` for large pages
- Escaped text and attribute values by default; raw HTML only through `html:` or `dangerouslySetInnerContent()`
- Opt-in scoped CSS, memoization and whole-render caching

For a high-level overview and repository-wide instructions, see the root README: ../../README.md

## Installation

```bash
pnpm add @coherent.js/core
```

## Quick start

```js
import { render } from '@coherent.js/core';

const Greeting = ({ name }) => ({
  div: {
    className: ['greeting', name === 'Ada' && 'greeting--vip'],
    children: [
      { h1: { text: `Hello ${name}` } },           // text is escaped
      name === 'Ada' && { p: { text: 'Welcome back' } } // false renders nothing
    ]
  }
});

render(Greeting({ name: 'Ada' }));
// <div class="greeting greeting--vip"><h1>Hello Ada</h1><p>Welcome back</p></div>
```

## Rendering

- `render(component, options?)` returns an HTML string. It is synchronous: await data and async components first (a Promise in the tree throws).
- A function component that throws makes `render()` throw a `RenderingError` naming the component's path, with the original error as `cause`. Pass `onError: (error, { path }) => replacement` to render something else in its place (`null` omits it).
- Options: `scoped` (scoped CSS), `minify`, `maxDepth`, `untrusted` (see the security notes below), `enableCache` / `cache` (see below), `onError`.

### Streaming

```js
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { renderToStream } from '@coherent.js/core';

// An async generator of HTML chunks with exactly render()'s output.
// pipeline() handles backpressure and destroys the response if rendering fails.
await pipeline(Readable.from(renderToStream(Page(), { chunkSize: 16384 })), res);
```

The event loop gets a turn after every chunk, so the first bytes of a large page leave early and other requests keep being served; total render time is somewhat higher than `render()`.

### Caching

Nothing is cached unless you ask:

```js
import { memo, render } from '@coherent.js/core';

// Per-component memoization; every memoized component has its own LRU
const Row = memo(({ item }) => ({ li: { text: item.name } }), {
  keyFn: ({ item }) => `${item.id}:${item.version}`,
  maxSize: 1000
});

// Whole-render cache, keyed on the complete tree (trees containing
// functions are never cached). Only useful for re-rendering identical trees.
// `cache` is any object with get(key) and set(key, html), such as an LRU.
const cache = new Map(); // unbounded: use an LRU in production
render(StaticPage(), { enableCache: true, cache });
```

### Raw HTML

Text and attribute values are always escaped. Raw markup goes through the `html:` key or `dangerouslySetInnerContent()`; markers from that function carry a symbol brand, so objects parsed from JSON are never treated as trusted. Attribute names that could break out of the tag (whitespace, quotes, `<`, `>`, `/`, `=`) make `render()` throw.

A tree that comes from data (parsed JSON, a CMS, a model's output) should be rendered with `render(tree, { untrusted: true })`, which throws on raw HTML, functions, event-handler attributes, script URLs, forms and script-running tags. Inside a page of your own, wrap only that part: `untrusted(tree)` renders it with the same rules. See the [security guide](../../docs/deployment/security.md).

### Event handlers

Function-valued `on*` props render nothing on the server; `@coherent.js/client`'s `hydrate()` attaches them in the browser. Inline string handlers (`onclick: 'history.back()'`) are rendered as attributes.

## JSON Schema of the tree

`@coherent.js/core/schema.json` is a JSON Schema (2020-12, self-contained) of the tree `render()` accepts, limited to what JSON can carry. Use it to validate a tree that comes from outside your code (a file, a request, a model's structured output) before rendering it:

```js
import { validateTree } from '@coherent.js/core/validate';

const { valid, errors } = validateTree(tree);
if (!valid) throw new Error(errors.map((e) => `${e.field}: ${e.message}`).join('\n'));
```

Any JSON Schema validator works with the schema too (Ajv: `new Ajv2020({ allowUnionTypes: true }).compile(schema)`).

It is stricter than `render()` in one place: an element object holds exactly one tag (`{ div: ... }`), siblings go in an array.

The node types (`CoherentNode`, `CoherentElement`, `ElementProps`, ...) are generated from this schema. `JsonCoherentNode` and the other `Json*` types are exactly what the schema accepts; the plain names add what only JavaScript has (functions, components, `undefined`, trusted content). Validate a model's output with the schema before rendering it even when the schema was passed as its structured-output `format`: grammar converters (llama.cpp's, which Ollama uses) ignore keywords such as `propertyNames`, `minProperties` and `maxProperties`, so a constrained model can still produce a tree the schema refuses. Validation is not sanitization either: render a tree from untrusted input with the untrusted render mode as well.

## Exports overview

The whole 3.0 API (pinned by `test/public-api.test.js`):

- Rendering: `render`, `renderToStream`, `escapeHtml`, `jsonScript`, `dangerouslySetInnerContent`, `isTrustedContent`, `untrusted`, `validateComponent`
- Partial updates: `partial`, `renderPartialStream`, `isPartialRequest`, `PARTIAL_HEADER`
- Components: `memo`, `Island`, `createErrorBoundary`
- `VERSION`
- `@coherent.js/core/validate`: `validate(schema, value, options?)` checks a value against a JSON Schema (the validator `@coherent.js/app` uses for route input) and returns `{ valid, errors, data }`; `validateTree(tree)` checks a tree against `schema.json`. A separate entry point, so code that only renders doesn't load it.

Version 3.0 removed the other 2.x exports (`withState`, `createComponent`, `lazy`, the event bus, `createCacheManager`, `performanceMonitor`, `streamingUtils`...). [Upgrading to 3.0](../../docs/migration/upgrading-to-3.0.md) lists a replacement for each.

## Development

```bash
pnpm vitest run packages/core     # tests (from the repo root)
pnpm --filter @coherent.js/core run typecheck
pnpm types:generate               # after editing schema/coherent-node.schema.json
pnpm --filter @coherent.js/core run build
pnpm perf:render                  # rendering benchmark
```

## License

MIT © Coherent.js Team
