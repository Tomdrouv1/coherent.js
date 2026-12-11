---
'@coherent.js/app': minor
'@coherent.js/client': minor
'@coherent.js/tooling': minor
---

New package `@coherent.js/app`: an application is one object and a route is an object `{ path, params, middleware, load, view, input, action, meta }`. The app answers Web-standard `app.fetch(Request)`; `@coherent.js/app/node` runs it on node:http (`serve`) or mounts it in Express, Koa or Fastify (`toNodeHandler`, which hands unmatched paths to `next()`).

- Form posts are checked against `Origin` and validated against the route's `input` JSON Schema; an invalid form re-renders the view with `ctx.form` and status 422. Actions return `redirect()`, `fail()`, partials, a Response or data.
- Partial requests get the page body as one morphed partial, with the page title in `Coherent-Title`; redirects are rendered in place (`Coherent-Location`). Without JavaScript everything degrades to full pages.
- `session()` (signed id cookie, pluggable store), `auth({ findUser })` and `requireUser()`.
- Request bodies are capped (`maxBodySize`, default 1 MiB) while they are read, chunked uploads included. 5xx errors go to `onError`.
- `app.manifest()` describes the routes as JSON; `manifestSchema` (also `@coherent.js/app/manifest.schema.json`) and `validateManifest()` check a manifest written by hand or proposed by an LLM before its code exists. `createApp()` refuses non-JSON `meta` or schemas, `params` that describe parameters the path lacks, and routes that match the same URLs.

`@coherent.js/client/partial`: applies 422 responses (a form sent back with its errors), updates the address bar from `Coherent-Location`, navigates on `Coherent-Redirect`, and sets `document.title` from `Coherent-Title`.

`@coherent.js/tooling/testing`: `createAppClient(app)`, a small cookie-keeping browser that calls `app.fetch()` and sends `Origin` on posts like a real one.
