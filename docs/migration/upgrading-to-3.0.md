# Upgrading to 3.0

Coherent.js 3.0 is a smaller framework with a bigger scope. It now publishes three packages:

| Package | Role |
| --- | --- |
| `@coherent.js/core` | Renders plain-object trees to HTML |
| `@coherent.js/app` | **New.** Routes, forms, validation, sessions, streaming and live updates on Web-standard `fetch` |
| `@coherent.js/client` | Partial page updates and hydration in the browser |

Everything else either moved into these three or stopped being published. The 2.x packages stay on npm at 2.2.0 and keep working with core 2.x, so nothing breaks until you upgrade core.

## Before you start

1. Upgrade to 2.2.0 first and run your app. Every core export that 3.0 removes logs a deprecation warning the first time it is used, with what to use instead.
2. Fix the warnings, then upgrade:

```bash
npm install @coherent.js/core@3 @coherent.js/client@3
npm install @coherent.js/app   # if you adopt the app layer
```

Don't mix core 3.x with the 2.x feature packages: `integrations`, `api`, `forms`, `devtools`, `seo` and `tooling` 2.2.0 declare a peer dependency on core `^2.2.0`, and the others were written against core 2.x.

## Packages that are no longer published

| 2.x package | In 3.0 |
| --- | --- |
| `@coherent.js/integrations` | `toNodeHandler(app)` from `@coherent.js/app/node` mounts an app in Express, Koa or Fastify; paths the app does not handle go to `next()`. For a single page, call `render()` and send the string. |
| `@coherent.js/api` | Routes with `input` and `params` JSON Schemas in `@coherent.js/app`; `json()` for JSON responses. |
| `@coherent.js/forms` | `input` schemas, `ctx.form` and the 422 re-render in `@coherent.js/app`. |
| `@coherent.js/state` | Server data comes from `load()`. State that lives in the browser belongs in your client code. |
| `@coherent.js/tooling` | `createAppClient` moved to `@coherent.js/app/testing`. The language server ships inside the VS Code extension. |
| `@coherent.js/cli` | Start from the [Quick Start](../getting-started/quick-start.md): an app is one file. |
| `@coherent.js/devtools`, `i18n`, `seo` | No replacement in the framework; use a general-purpose library. |
| `@coherent.js/database` | Bring your own data layer: see [Bring your own database](../data/bring-your-own-database.md). |

When 3.0 is released, these packages are marked deprecated on npm with a pointer to this page. Their source stays in the repository's history at the [v2.2.0 tag](https://github.com/Tomdrouv1/coherent.js/tree/v2.2.0).

## Exports removed from `@coherent.js/core`

core 3.0 exports `render`, `renderToStream`, `renderPartialStream`, `partial`, `isPartialRequest`, `PARTIAL_HEADER`, `memo`, `Island`, `createErrorBoundary`, `escapeHtml`, `jsonScript`, `dangerouslySetInnerContent`, `isTrustedContent`, `untrusted`, `validateComponent` and `VERSION`. There is no default export: use named imports.

| Removed | Use instead |
| --- | --- |
| `Component`, `createComponent`, `defineComponent`, `registerComponent`, `getComponent`, `getRegisteredComponents` | A function that returns a plain object. |
| `createHOC`, `hoc`, `compose`, `fp` | Ordinary function composition: `const Page = (props) => Layout({ children: Content(props) })`. |
| `ComponentLifecycle`, `withLifecycle`, `createLifecycleHooks`, `useHooks`, `lifecycleUtils`, `LIFECYCLE_PHASES` | Server rendering has no lifecycle. Browser behaviour belongs in client code. |
| `withState`, `withStateUtils`, `createStateManager` | Load data in `load()`; keep browser state in client code. |
| `memoComponent`, `memoize` | `memo(fn, keyFn)` or `memo(fn, options)`. |
| `lazy`, `isLazy`, `evaluateLazy` | Put a function in the tree: `render()` calls it. |
| `createElement`, `createTextNode`, `h` | Write the object: `{ div: { text: 'Hi' } }`. |
| `withErrorBoundary`, `createAsyncErrorBoundary`, `createErrorFallback`, `GlobalErrorHandler`, `createGlobalErrorHandler` | `createErrorBoundary()`, or `render(tree, { onError })`. |
| `eventSystem`, `EventBus`, `createEventBus`, `globalEventBus`, `emit`, `emitSync`, `on`, `once`, `off`, `registerAction`, `handleAction`, the DOM integration helpers | Browser code, outside core. On the server, `channel()` in `@coherent.js/app` connects actions to live streams. |
| `shadowDOM` | Browser code, outside core. |
| `ComponentCache`, `createComponentCache`, `cacheManager`, `createCacheManager` | `render(tree, { enableCache: true, cache })` accepts any object with `get(key)` and `set(key, html)`. |
| `streamingUtils` | `renderToStream()` with `for await`, or `Readable.from(renderToStream(tree))`. |
| `deepClone` | `structuredClone()`. |
| `performanceMonitor`, `renderWithMonitoring`, `renderWithTemplate`, `renderComponentFactory`, `isCoherentComponent`, `createErrorResponse`, the peer dependency helpers, `isCoherentObject`, `hasChildren`, `normalizeChildren`, `isVoidElement`, `formatAttributes`, `isValidAttributeName`, `validateNesting`, `FORBIDDEN_CHILDREN`, `HTMLNestingError` | Internal helpers with no public replacement. |

The `cacheSize` render option, ignored since 2.x, is gone from the types.

## From an Express integration to an app

A 2.x Express app that rendered Coherent.js trees:

```javascript
// 2.x
import express from 'express';
import { setupCoherent } from '@coherent.js/integrations/express';

const server = express();
setupCoherent(server);
server.get('/posts/:id', async (req, res) => {
  const post = await db.posts.find(req.params.id);
  res.coherent(PostPage(post));
});
```

The same page as a 3.0 route, mounted in the same Express server so the rest of it keeps running:

```javascript
// 3.0
import express from 'express';
import { createApp, notFound } from '@coherent.js/app';
import { toNodeHandler } from '@coherent.js/app/node';

const app = createApp({
  routes: [
    {
      path: '/posts/:id',
      load: async ({ params }) => {
        const post = await db.posts.find(params.id);
        if (!post) throw notFound();
        return { post };
      },
      view: ({ data }) => PostPage(data.post),
    },
  ],
});

const server = express();
server.use(toNodeHandler(app)); // before any body parser
// …your other Express routes still work
```

Move routes over one by one. When none are left in Express, replace it with `serve(app, { port })`.
