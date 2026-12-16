# @coherent.js/app

## 3.0.0-rc.2

### Patch Changes

- 9034dbc: New entry point `@coherent.js/core/validate`: `validate(schema, value, options?)` checks a value against a JSON Schema and returns `{ valid, errors, data }`, and `validateTree(tree)` checks a tree that is data (a model's answer, parsed JSON) against `@coherent.js/core/schema.json`. It is the validator `@coherent.js/app` already used for route input and manifests, which came from a private package and couldn't be called from outside. `@coherent.js/app` now imports it from core instead of bundling its own copy (its bundle shrinks by about 19 KB unminified).

## 3.0.0-rc.1

### Minor Changes

- df3019e: What a production site needed when it moved to 3.0.0-rc.0:

  - `serve()` and `toNodeHandler()` take `trustProxy: true`. The CSRF check then uses the origin from the last `X-Forwarded-Proto` and `X-Forwarded-Host` (or `Host`) values, so an app behind a reverse proxy works without hard-coding `origin`. Off by default: turn it on only when a proxy you run sets those headers.
  - `app.fetch(request, platform)` takes what the server knows about the request and hands it to routes as `ctx.platform` and to `context(request, platform)`. The Node adapters pass `{ ip, req, res }`; `ip` is the socket address, or the last `X-Forwarded-For` entry with `trustProxy`. `createAppClient` passes `{ ip: '127.0.0.1' }`, or the `platform` option you give it.
  - `ctx.form.status` is the status a re-rendered form is sent with (422 or `fail()`'s), and `fail(status, { errors, message, data })` passes `data` to the view as `ctx.form.data`.
  - `ctx.form.issues` describes each input schema failure as data, `{ code, params }` keyed by field path (for example `{ code: 'maxLength', params: { maxLength: 120 } }`), so a translated site can write its own messages. `ctx.form.errors` is unchanged.
  - `getCookie(request, name)`, `setCookie(ctx, name, value, options)` and `deleteCookie(ctx, name)` are exported from `@coherent.js/app`. Session cookies are written by the same serializer, which now validates names, `SameSite` (`None` requires `Secure`), `Max-Age` and path/domain values.
  - `@coherent.js/core` exports `jsonScript(data, { type })`: a `script` node with the JSON escaped so that no value can end the element or open an HTML comment, `application/ld+json` by default.

### Patch Changes

- 7770053: Fixes found by moving a production site to 3.0.0-rc.0:

  - A `Vary` set through `ctx.headers` is now merged with the framework's `Vary: Coherent-Partial` instead of replacing it. Before, `ctx.headers.set('vary', 'Cookie')` left `Vary: Cookie` alone, and a shared cache could serve a page's partial fragment to a full navigation, or the reverse. Fields are listed once whatever their case, and `*` stays alone.
  - `toRequest(req, origin, res)` declares its third argument in the types.
  - The guide and the types now say that `load` runs again, with `ctx.method === 'POST'`, before the view is shown again after an action (invalid input, `fail()` or data), and that a `Response` it returns then replaces the page and its errors.

## 3.0.0-rc.0

### Minor Changes

- 60441d8: `channel({ adapter })` carries messages between instances. `@coherent.js/app/redis` (`redisAdapter`, Redis pub/sub with the `redis` client) and `@coherent.js/app/postgres` (`postgresAdapter`, LISTEN/NOTIFY with a `pg` pool) ship without dependencies; `memoryAdapter()` stays the default, and any `{ publish, subscribe }` object works. The channel subscribes upstream only while it has local subscribers. `publish()` now returns a promise that never rejects (failures go to `channel({ onError })`), and `subscribe()` carries `ready`, which resolves once the adapter subscription is up.
- 8c18ac7: `@coherent.js/app/mcp` and the `coherent-mcp` binary: an MCP server for an app, with no dependency. Its tools are `get_manifest`, `get_schemas` (manifest and view tree schemas), `validate_manifest`, `render_view` (renders a proposed view in untrusted mode) and `fetch_page` (GET a page of the running app; POST only with `allowActions`). It speaks the stateless 2026-07-28 protocol and the `initialize` handshake of 2024-11-05 to 2025-11-25.
- c0d3b1b: `ctx.defer()` streams each part as a `<template for>` and marks the fallback with `<?start>` / `<?end>`, so a browser with declarative partial updates (Chromium 150+) puts the parts in place without JavaScript; other browsers still run the constant inline script (new `DEFER_SCRIPT_HASH`). The placeholder no longer carries `aria-busy="true"`, which stayed set after the part arrived.
  
  Crawlers get the page with every deferred part in place: the view runs again with the settled values (up to three times, for parts deferred inside parts), so search engines and link previews never index a fallback. `createApp({ isCrawler })` decides which requests wait; the default, exported as `isCrawler(request)`, matches search engine, link preview and AI crawler user agents.
- 019b043: New package `@coherent.js/app`: an application is one object and a route is an object `{ path, params, middleware, load, view, input, action, meta }`. The app answers Web-standard `app.fetch(Request)`; `@coherent.js/app/node` runs it on node:http (`serve`) or mounts it in Express, Koa or Fastify (`toNodeHandler`, which hands unmatched paths to `next()`).
  
  - Form posts are checked against `Origin` and validated against the route's `input` JSON Schema; an invalid form re-renders the view with `ctx.form` and status 422. Actions return `redirect()`, `fail()`, partials, a Response or data.
  - Partial requests get the page body as one morphed partial, with the page title in `Coherent-Title`; redirects are rendered in place (`Coherent-Location`). Without JavaScript everything degrades to full pages.
  - `session()` (signed id cookie, pluggable store), `auth({ findUser })` and `requireUser()`.
  - Request bodies are capped (`maxBodySize`, default 1 MiB) while they are read, chunked uploads included. 5xx errors go to `onError`.
  - `app.manifest()` describes the routes as JSON; `manifestSchema` (also `@coherent.js/app/manifest.schema.json`) and `validateManifest()` check a manifest written by hand or proposed by an LLM before its code exists. `createApp()` refuses non-JSON `meta` or schemas, `params` that describe parameters the path lacks, and routes that match the same URLs.
  
  `@coherent.js/client/partial`: applies 422 responses (a form sent back with its errors), updates the address bar from `Coherent-Location`, navigates on `Coherent-Redirect`, and sets `document.title` from `Coherent-Title`.
  
  `@coherent.js/app/testing`: `createAppClient(app)`, a small cookie-keeping browser that calls `app.fetch()` and sends `Origin` on posts like a real one.
- 6e05674: `@coherent.js/app`: responses that keep going after the first byte.
  
  - `ctx.defer(promise, view, { fallback, error, tag })` sends the page at once with a fallback and streams the part into it, in the same response, when the promise settles. The parts work without `@coherent.js/client` (a constant inline script, allowed by `DEFER_SCRIPT_HASH` in a CSP); without JavaScript the fallback stays. A failed part is reported to `onError` and never breaks the page.
  - A route's `events` async generator answers GET requests that accept `text/event-stream` with server-sent events: yielded `partial()` nodes, strings or `{ event, data, id, retry }` objects. Middleware runs first; `ctx.signal` aborts when the client disconnects. The manifest marks such routes `events: true`.
  - `channel()`: in-process publish/subscribe for those generators.
  - `@coherent.js/app/node` aborts the request signal and stops reading the body when the client closes the connection, and waits for `drain` on a full socket.
  
  `@coherent.js/client/partial`: `data-coherent-events="/url"` opens an EventSource and applies its `partial` events; it closes when the element leaves the page.
  
  `@coherent.js/app/testing`: `createAppClient` takes `stream: true` to leave an endless body unread.
- 03d011d: The schema validator behind `input` in `@coherent.js/app` understands more JSON Schema: local `$ref` (`#`, `#/$defs/...`, any JSON pointer, recursive), `anyOf` / `oneOf` / `allOf`, `propertyNames` and boolean schemas. A schema holding only annotations (`{ description: '...' }`) now accepts any value, as JSON Schema does; it used to be read as a field map and required an object. Remote `$ref` throws instead of being skipped.
  
  The MCP server's `render_view` now checks a tree against the whole node schema (`get_schemas().node`) before rendering it, and accepts arrays and strings as `tree` (its argument check used to require an object).

### Patch Changes

- Updated dependencies [f1003de]
  - @coherent.js/core@3.0.0-rc.0
