---
'@coherent.js/core': major
---

Coherent.js 3.0 ships three packages: `@coherent.js/core` (render plain objects to HTML), `@coherent.js/app` (routes, forms, sessions, streaming) and `@coherent.js/client` (hydration and partial updates).

**Packages no longer published.** `@coherent.js/api`, `cli`, `devtools`, `forms`, `i18n`, `integrations`, `seo`, `state`, `tooling` and `database` stay on npm at 2.2.0 and keep working with core 2.x; they get no 3.x release. Their replacements:

- `integrations` (Express, Fastify, Koa…): `toNodeHandler(app)` from `@coherent.js/app/node` mounts an app in any of them.
- `api` routing and validation: routes with an `input` JSON Schema in `@coherent.js/app`.
- `forms`: `input` schemas, `ctx.form` and 422 re-renders in `@coherent.js/app`.
- `state`: data comes from `load()`; browser state belongs in your client code.
- `tooling/testing`'s `createAppClient`: `@coherent.js/app/testing`.
- `database`: bring your own data layer (`docs/data/bring-your-own-database.md`).

**core exports only its 3.0 API:** `render`, `renderToStream`, `renderPartialStream`, `partial`, `isPartialRequest`, `PARTIAL_HEADER`, `memo`, `Island`, `createErrorBoundary`, `escapeHtml`, `dangerouslySetInnerContent`, `isTrustedContent`, `validateComponent` and `VERSION`. The 77 other exports, deprecated with a warning since 2.2.0, are removed, and so is the default export:

- Components (`Component`, `createComponent`, `defineComponent`, `registerComponent`, `createHOC`, `hoc`, `compose`, `fp`, the lifecycle helpers): write a function that returns a plain object.
- `withState`, `withStateUtils`, `createStateManager`: see `state` above.
- `memoComponent`, `memoize`: use `memo()`.
- `lazy`, `isLazy`, `evaluateLazy`: put a function in the tree; `render()` calls it.
- `createElement`, `createTextNode`, `h`: write the object, e.g. `{ div: { text: 'Hi' } }`.
- `withErrorBoundary`, `createAsyncErrorBoundary`, `createErrorFallback`, `GlobalErrorHandler`: use `createErrorBoundary()` or render's `onError`.
- The event bus, DOM integration and `shadowDOM`: browser code, outside core.
- `ComponentCache`, `cacheManager`, `createCacheManager`: `render()`'s `cache` option takes any object with `get(key)` and `set(key, html)`.
- `streamingUtils`: consume `renderToStream()` with `for await` or `Readable.from()`.
- `performanceMonitor`, `renderWithMonitoring`, the integration and object helpers: no replacement (`deepClone` is `structuredClone()`).

The `cacheSize` render option, ignored since 2.x, is gone from the types.
