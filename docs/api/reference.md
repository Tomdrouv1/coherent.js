# API Reference

The public API of the three Coherent.js packages. The TypeScript declarations in `packages/*/types` are checked against the runtime exports in CI, and `packages/core/test/public-api.test.js` pins the list of core exports.

- `@coherent.js/core`: this page.
- `@coherent.js/app`: the [package README](https://github.com/Tomdrouv1/coherent.js/blob/main/packages/app/README.md) is the full reference; the [App guide](../app/guide.md) walks through it.
- `@coherent.js/client`: [Partial updates](../client/partial-updates.md), [Hydration](../client/hydration.md) and [Router](../client/router.md), plus the hydration summary below.

## `@coherent.js/core`

```javascript
import {
  render, renderToStream, renderPartialStream,
  partial, isPartialRequest, PARTIAL_HEADER,
  memo, Island, createErrorBoundary,
  escapeHtml, jsonScript, dangerouslySetInnerContent, isTrustedContent,
  untrusted,
  validateComponent, VERSION,
} from '@coherent.js/core';
```

There is no default export.

### `render(tree, options?)`

Renders a tree to an HTML string. It is **synchronous**: await data and async components before calling it (a Promise anywhere in the tree throws `Cannot render a Promise at <path>`).

```javascript
const html = render({
  div: {
    className: 'greeting',
    children: [{ h1: { text: 'Hello, World!' } }],
  },
});
// <div class="greeting"><h1>Hello, World!</h1></div>
```

**Options:**

| Option | Default | |
| --- | --- | --- |
| `onError` | none | `(error, { path }) => replacement`, called when a function component throws; its return value is rendered instead (`null` omits the component). Without it the error propagates out of `render()` as a `RenderingError` with the component's path and the original error as `cause`. |
| `untrusted` | `false` | The tree is data (parsed JSON, user input, a model's output). `render()` throws instead of rendering `html`, `on*` attributes, functions, trusted content, unsafe URLs, directive attributes (`x-*`, `hx-*`, `@click`…), forms (`form`, `formaction`…) and tags that run script or load documents. |
| `enableCache` | `false` | Cache whole renders, keyed on the complete tree. Trees containing functions, class instances or Dates are never cached. |
| `cache` | shared in-memory cache | Any object with `get(key)` (returns the HTML, or `null`) and `set(key, html, type, { ttlMs })`, such as a wrapper around Redis. |
| `cacheTTL` | 300000 | TTL in ms for entries this render adds |
| `scoped` / `encapsulate` | `false` | Scope the component's `<style>` rules (see [Styling](../components/styling.md)) |
| `minify` | `false` | Minify the output |
| `maxDepth` | 100 | Maximum tree depth |

**Rendering rules worth knowing:**

- `text` and attribute values are HTML-escaped. Raw markup only goes through `html:` or `dangerouslySetInnerContent()`.
- `null`, `undefined` and booleans in `children` render nothing, so `cond && { li: ... }` works. `text: false` prints `false`.
- `className` (or `class`) accepts a string, an array (`['btn', active && 'btn--active']`) or an object (`{ active: isActive }`).
- Function-valued `on*` props (`onClick: () => ...`) render nothing on the server; `hydrate()` attaches them in the browser. String handlers (`onclick: 'history.back()'`) are rendered as attributes.
- An attribute name containing whitespace, quotes, `<`, `>`, `/`, `=` or control characters makes `render()` throw. `data-*`, `aria-*`, `x-on:click`, `@click`, `:class` and `xlink:href` are fine.
- A multi-key object (`{ h1: ..., p: ... }`) renders each key as a sibling.

### `renderToStream(tree, options?)`

An async generator of HTML chunks whose concatenation is exactly `render()`'s output. The event loop gets a turn after every chunk. Accepts `render()`'s options (except the cache ones and `minify`) plus `chunkSize` (default 8192 characters).

```javascript
import { Readable } from 'node:stream';

Readable.from(renderToStream(Page())).pipe(res);

// or, with a Web Response
for await (const chunk of renderToStream(Page())) controller.enqueue(chunk);
```

Errors reject the iteration (they are not written into the HTML).

### Partials: `partial(target, tree?, { swap }?)`, `isPartialRequest(request)`, `renderPartialStream(items, options?)`

A partial describes an update of the element with id `target`. `@coherent.js/client/partial` applies it in the browser. `swap` is `'morph'` (default), `'inner'`, `'replace'`, `'append'`, `'prepend'` or `'remove'`.

```javascript
if (isPartialRequest(req)) {
  res.send(render([partial('count', { span: { text: '3' } }), partial('items', Item(item), { swap: 'append' })]));
}
```

- `isPartialRequest()` accepts a Node request, a Fetch `Request`, a `Headers` object or a plain headers object. `PARTIAL_HEADER` is the header name (`coherent-partial`).
- `renderPartialStream(items)` streams partials (or promises of them) in the order they settle, so a slow one does not hold back the others.

With `@coherent.js/app`, partial requests are handled for you: see the [App guide](../app/guide.md#page-updates-without-reloads).

## Components

A component is a function returning a node. You call it with its props (`Card({ title })`); a function placed directly in a tree is called by the renderer with no arguments.

### `memo(component, keyFnOrOptions?)`

Caches a component's output per props. Every memoized component has its own bounded LRU cache.

```javascript
import { memo } from '@coherent.js/core';

const ProductCard = memo(
  ({ product }) => ({ article: { text: product.name } }),
  { keyFn: ({ product }) => `${product.id}:${product.updatedAt}`, maxSize: 500 }
);

// memo(fn, keyFn) works too
const Row = memo(({ item }) => ({ li: { text: item.name } }), ({ item }) => item.id);
```

Options: `keyFn`, `maxSize` (default 100), `strategy` (`'lru'`, `'ttl'`, `'weak'`, `'simple'`), `ttl`, `stats`, `onHit`, `onMiss`, `onEvict`.

### `Island(component)`

Marks a component for client-side hydration: its root element gets `data-coherent-island` and the component's name, which `@coherent.js/client` uses to hydrate only that part of the page. See [Hydration](../client/hydration.md).

### `createErrorBoundary(options)`

```javascript
const boundary = createErrorBoundary({
  fallback: { p: { text: 'This widget is unavailable.' } },
});
const SafeWidget = boundary(Widget);
```

On the server a boundary starts from a clean state on every call. Function components nested inside the wrapped component are evaluated within the boundary. See [Error handling](../advanced/errors.md).

## Utilities

- `escapeHtml(text)`: escapes `&`, `<`, `>`, `"` and `'`.
- `jsonScript(data, { type })`: a `script` node holding `data` as JSON, `application/ld+json` by default. `<`, `>`, `&`, U+2028 and U+2029 become `\uXXXX` escapes, so a value cannot end the element. Throws a `TypeError` for data JSON cannot represent (`undefined`, a function).
- `validateComponent(tree)`: a quick structural check that throws when the value is not a component (e.g. `null` or a number) and returns `true` otherwise. `render()` performs the full validation.
- `dangerouslySetInnerContent(html)` / `isTrustedContent(value)`: mark raw HTML as trusted. Markers carry a non-enumerable symbol brand; plain objects such as `{ __html, __trusted: true }` parsed from JSON are never trusted.
- `untrusted(tree)`: wrap a subtree that is data (a model's answer, parsed JSON) so that it renders with the rules of `render(tree, { untrusted: true })` inside a trusted page. Place it where a child node goes; as an element's value it throws. The marker is symbol-branded, so JSON can't forge one.
- `VERSION`: the installed version of `@coherent.js/core`.

### `@coherent.js/core/validate`

```javascript
import { validate, validateTree } from '@coherent.js/core/validate';
```

- `validate(schema, value, options?)`: check `value` against a JSON Schema (type, required, enum, const, pattern, format, length and range keywords, items, properties, additionalProperties, min/maxProperties, propertyNames, anyOf/oneOf/allOf, local `$ref`). Returns `{ valid, errors, data }`; each error is `{ field, message, rule }`, and `data` has defaults and, with `coerceTypes: true`, form strings turned into numbers and booleans. Other options: `abortEarly`, `stripUnknown`, `allowUnknown`, `context`. It is the validator `@coherent.js/app` uses for route `input`.
- `validateTree(tree, { abortEarly }?)`: `validate()` against `@coherent.js/core/schema.json`, for a tree that is data (a model's answer, parsed JSON). Functions and components aren't JSON, so they fail it. Validation is not sanitization: render the tree with `untrusted()` as well.

## `@coherent.js/client`: hydration

### `hydrate(component, container, options?)`

Hydrates server-rendered HTML with the same component so its `on*` handlers work.

**Options:**
- `initialState` (Object): state to hydrate with; defaults to the container's `data-state` attribute
- `props` (Object): extra props passed to the component
- `detectMismatch` (Boolean): compare the DOM with the component's output. Defaults to on only when `process.env.NODE_ENV === 'development'`, or when `strict` / `onMismatch` is set
- `strict` (Boolean): throw on mismatch instead of warning
- `onMismatch` (Function): receives the detected mismatches

**Returns:** `{ unmount, rerender, getState, setState }`.

```javascript
import { hydrate } from '@coherent.js/client';
import { Counter } from './components/Counter.js';

const container = document.getElementById('counter');
const instance = hydrate(Counter, container, {
  initialState: { count: 10 },
  props: { theme: 'dark' }
});

instance.setState({ count: 11 }); // patches the DOM
instance.unmount();               // releases handlers; later setState() does nothing
```

Hydrating a container again replaces the previous hydration.

### `extractState(element)` / `serializeState(state)`

`serializeState(state)` returns the base64 string to put in a `data-state` attribute (or `null` when there is nothing serializable); `extractState(element)` reads it back.

```javascript
import { extractState } from '@coherent.js/client';

const state = extractState(document.getElementById('counter')); // parsed data-state, or null
```

## Types

`@coherent.js/core` ships declarations for `CoherentNode`, `CoherentElement`, `CoherentComponent`, `RenderOptions`, `StreamOptions` and more:

```typescript
import type { CoherentNode, RenderOptions } from '@coherent.js/core';

const Badge = ({ label }: { label: string }): CoherentNode => ({
  span: { className: ['badge', label === 'new' && 'badge--new'], text: label }
});
```

A `CoherentNode` is an element object, a string, a number, a boolean, `null`, `undefined`, or an array of nodes.

## Removed in 3.0

The 2.x component system, state, lifecycle, event bus, cache manager, performance monitor and integration helpers left core in 3.0. [Upgrading to 3.0](../migration/upgrading-to-3.0.md) lists each removed export and what replaces it.
