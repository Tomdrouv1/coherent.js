# Installation

## Requirements

- Node.js 22.12 or later, or another runtime with the Fetch API (Bun, Deno, Cloudflare Workers) for `@coherent.js/app`.
- ES modules: the packages are ESM-only. Add `"type": "module"` to your `package.json`, or use `.mjs` files.

## Packages

```bash
npm install @coherent.js/core @coherent.js/app   # server
npm install @coherent.js/client                  # browser code, optional
```

| Package | Install it when |
| --- | --- |
| `@coherent.js/core` | Always. It renders trees to HTML, and `@coherent.js/app` takes it as a peer dependency. |
| `@coherent.js/app` | You build a site or app: routes, forms, sessions, streaming. Skip it if you only render HTML inside another framework. |
| `@coherent.js/client` | You want page updates without reloads (`@coherent.js/client/partial`) or client-side hydration. Bundle it with your browser code. |

`@coherent.js/app` has no dependencies besides core. Its optional Redis and Postgres channel adapters use the `redis` or `pg` client you install yourself.

## Check that it works

```javascript
// hello.js
import { render } from '@coherent.js/core';

console.log(render({ h1: { text: 'Hello, Coherent.js!' } }));
```

```bash
node hello.js
# <h1>Hello, Coherent.js!</h1>
```

Then continue with the [Quick Start](quick-start.md), which builds a small app.

## TypeScript

The packages ship their type definitions. Trees are typed as `CoherentNode`:

```typescript
import { render } from '@coherent.js/core';
import type { CoherentNode } from '@coherent.js/core';

interface UserProps {
  name: string;
  email: string;
}

const User = (props: UserProps): CoherentNode => ({
  div: {
    className: 'user',
    children: [{ h2: { text: props.name } }, { p: { text: props.email } }],
  },
});

render(User({ name: 'Ada', email: 'ada@example.com' }));
```

The tree's shape is also published as a JSON Schema (`@coherent.js/core/schema.json`), so a tree that comes from data or from a language model can be validated before it is rendered.

## Editor support

The [VS Code extension](../packages/vscode-extension.md) adds completion and checks for tag names and attributes in trees.

## Troubleshooting

**`SyntaxError: Cannot use import statement outside a module`**: add `"type": "module"` to `package.json`, or rename the file to `.mjs`.

**`ERR_REQUIRE_ESM`**: the packages cannot be loaded with `require()` on older Node versions. Use `import`, or Node.js 22.12+ where `require()` of ES modules works.

**Upgrading from 2.x?** See [Upgrading to 3.0](../migration/upgrading-to-3.0.md).
