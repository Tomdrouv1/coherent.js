---
'@coherent.js/app': minor
'@coherent.js/client': minor
'@coherent.js/tooling': minor
---

`@coherent.js/app`: responses that keep going after the first byte.

- `ctx.defer(promise, view, { fallback, error, tag })` sends the page at once with a fallback and streams the part into it, in the same response, when the promise settles. The parts work without `@coherent.js/client` (a constant inline script, allowed by `DEFER_SCRIPT_HASH` in a CSP); without JavaScript the fallback stays. A failed part is reported to `onError` and never breaks the page.
- A route's `events` async generator answers GET requests that accept `text/event-stream` with server-sent events: yielded `partial()` nodes, strings or `{ event, data, id, retry }` objects. Middleware runs first; `ctx.signal` aborts when the client disconnects. The manifest marks such routes `events: true`.
- `channel()`: in-process publish/subscribe for those generators.
- `@coherent.js/app/node` aborts the request signal and stops reading the body when the client closes the connection, and waits for `drain` on a full socket.

`@coherent.js/client/partial`: `data-coherent-events="/url"` opens an EventSource and applies its `partial` events; it closes when the element leaves the page.

`@coherent.js/tooling/testing`: `createAppClient` takes `stream: true` to leave an endless body unread.
