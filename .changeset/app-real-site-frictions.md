---
'@coherent.js/app': minor
'@coherent.js/core': minor
---

What a production site needed when it moved to 3.0.0-rc.0:

- `serve()` and `toNodeHandler()` take `trustProxy: true`. The CSRF check then uses the origin from the last `X-Forwarded-Proto` and `X-Forwarded-Host` (or `Host`) values, so an app behind a reverse proxy works without hard-coding `origin`. Off by default: turn it on only when a proxy you run sets those headers.
- `app.fetch(request, platform)` takes what the server knows about the request and hands it to routes as `ctx.platform` and to `context(request, platform)`. The Node adapters pass `{ ip, req, res }`; `ip` is the socket address, or the last `X-Forwarded-For` entry with `trustProxy`. `createAppClient` passes `{ ip: '127.0.0.1' }`, or the `platform` option you give it.
- `ctx.form.status` is the status a re-rendered form is sent with (422 or `fail()`'s), and `fail(status, { errors, message, data })` passes `data` to the view as `ctx.form.data`.
- `ctx.form.issues` describes each input schema failure as data, `{ code, params }` keyed by field path (for example `{ code: 'maxLength', params: { maxLength: 120 } }`), so a translated site can write its own messages. `ctx.form.errors` is unchanged.
- `getCookie(request, name)`, `setCookie(ctx, name, value, options)` and `deleteCookie(ctx, name)` are exported from `@coherent.js/app`. Session cookies are written by the same serializer, which now validates names, `SameSite` (`None` requires `Secure`), `Max-Age` and path/domain values.
- `@coherent.js/core` exports `jsonScript(data, { type })`: a `script` node with the JSON escaped so that no value can end the element or open an HTML comment, `application/ld+json` by default.
