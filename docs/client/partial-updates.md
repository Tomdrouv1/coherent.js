# Server-driven partial updates

Interactivity without shipping components. The server renders, the browser
applies HTML: a button, a form or a lazy section asks the server for an
update, the server answers with **partials**, and
`@coherent.js/client/partial` (about 3 KB gzipped, no dependency) swaps them
into the page, morphing so focus, scroll and typed input survive.

Use it for most interactions: counters, forms, lists, filters, deferred
sections. Keep [`hydrate()`](./hydration.md) for the islands that need
client-side state on every keystroke.

## Quick start

```javascript
// server.js
import { render, partial, isPartialRequest } from '@coherent.js/core';

const Likes = (count) => ({ span: { id: 'likes', text: String(count) } });

// Page: the button carries the URL, nothing else.
const Page = (count) => ({
  button: { 'data-coherent-post': '/like', children: ['♥ ', Likes(count)] },
});

// POST /like answers with a partial: "update #likes with this".
app.post('/like', (req, res) => {
  likes++;
  res.type('html').send(render(partial('likes', Likes(likes))));
});
```

```javascript
// browser
import { enablePartials } from '@coherent.js/client/partial';
enablePartials();
```

A runnable version with a form, a streamed server island and a no-JavaScript
fallback: [`examples/partial-updates.js`](../../examples/partial-updates.js).

## Server: `partial(target, content, { swap })`

A partial is a plain Coherent object, a `<template>` that names the element
id it updates and how:

```javascript
partial('cart-count', { span: { id: 'cart-count', text: '3' } });
// → <template data-coherent-target="cart-count" data-coherent-swap="morph">…</template>
```

Several partials in one response update several places at once. Render them
with `render([...])` or `renderToStream([...])`, like any component.

| `swap`    | Effect on the element with id `target`                      |
| --------- | ----------------------------------------------------------- |
| `morph`   | default: morph it into the content (one root element)       |
| `inner`   | morph its children into the content                         |
| `replace` | replace it with the content                                 |
| `append`  | add the content at its end                                  |
| `prepend` | add the content at its start                                |
| `remove`  | remove it                                                   |

`isPartialRequest(req)` tells a route whether the client asked for partials
(header `Coherent-Partial`), so one route can serve both the full page and
the update. It accepts a Node request, a Fetch `Request` or a headers object.
A route that branches on it must send `Vary: Coherent-Partial` on **every**
answer, the full page included: otherwise a browser or proxy cache can serve
the partials where the page was expected, or the reverse.

When the content root of a `morph` partial has no id, it takes the target's,
so `partial('count', { span: { text: '3' } })` keeps `#count` in the page.

`renderPartialStream(items)` writes partials as each one is ready: items are
partials or promises of partials, and a slow one does not hold back the
others.

```javascript
for await (const html of renderPartialStream([loadStock(), loadRecommendations()])) {
  res.write(html);
}
res.end();
```

## Client: `@coherent.js/client/partial`

`enablePartials({ root })` handles these attributes:

| Attribute                                          | Behaviour                                                    |
| -------------------------------------------------- | ------------------------------------------------------------ |
| `data-coherent-get="/url"`, `data-coherent-post`   | on click, request the URL and apply the partials             |
| `<form data-coherent-partial>`                     | on submit, send the form as the browser would (below)        |
| `data-coherent-reset` (on such a form)             | clear the form once the request succeeded                    |
| `data-coherent-trigger="load"` (with `-get`)       | request at once; the content is the fallback (server island) |
| `data-coherent-morph="skip"`                       | morphing leaves this element alone (e.g. a hydrated island)  |
| `data-coherent-events="/url"`                      | listen to the URL's server-sent events, apply `partial` ones |

`data-coherent-events` opens an `EventSource` (an empty value means the
current page) and applies each event named `partial` as a partial response.
The stream closes when its element leaves the page, so a partial navigation
to another page ends it. `@coherent.js/app` routes produce these with
`events` (see the app README).

Forms are sent as a native submit would be: `action`, `method` and
`enctype`, overridden by the submit button's `formaction`, `formmethod` and
`formenctype`. The body is urlencoded (so `express.urlencoded()` reads it)
unless the enctype is `multipart/form-data`; a GET form's fields replace the
action's query string; `method="dialog"` is left to the browser.

During a request the element has `aria-busy="true"`. Each swap dispatches a
bubbling `coherent:partial` event (`detail: { target, swap }`). A failed
request dispatches `coherent:partial-error` on the element, with
`detail.error.reason` set to `status` (non-2xx), `redirect` (the response was
redirected, for example an expired session sent to `/login`) or `not-partial`
(content without any partial, such as a full page); `detail.error.url` is the
final URL. An empty body is not an error. A `422` response is not a failure either: its
partials are applied, since it is a form sent back with its errors (as
Turbo does).

Three response headers let the server steer the client:

- `Coherent-Location: /path`: the server followed a redirect itself and
  rendered the new page as partials; once they are applied, the address bar
  shows `/path` (`history.pushState`).
- `Coherent-Redirect: url`: navigate there for real; the body is ignored.
- `Coherent-Title: text`: the new page title, URI-encoded
  (`encodeURIComponent`, since header values are Latin-1); the client sets
  `document.title`, which a partial navigation would otherwise leave stale.

To fall back to a full navigation:

```javascript
document.addEventListener('coherent:partial-error', ({ detail }) => {
  if (detail.error.reason !== 'status') location.assign(detail.error.url);
});
```

Requests to another origin are skipped unless
`enablePartials({ allowCrossOrigin: true })`. Clicks with a modifier key or
a mouse button other than the main one are left to the browser.

Lower-level functions: `fetchPartial(url, init)` (applies the response while
it streams in), `applyPartials(html)`, `morph(from, to)`.

## How morphing treats state

- Children with an `id` are matched by id, so a reordered list moves its
  elements instead of rebuilding them. Give ids to elements that must keep
  their identity; other children are matched in order by tag.
- A field keeps what the user typed unless the server changes its `value`
  (or `checked`, or an option's `selected`) attribute; the focused field always keeps its value, so a
  live search does not overwrite what is being typed. This is why
  `data-coherent-reset` exists.
- Scripts inside partials never run (as with `innerHTML`). Inline `on*`
  attributes in partials do, as in any HTML: partials are trusted server
  output like the page itself. Do not put user- or LLM-provided trees in
  partials without validating them first.

## Design notes

**Why.** `hydrate()` re-runs the component in the browser to attach its
handlers, so every interactive component ships its code. Most interactions
only need the server to render a new piece of HTML. htmx 4 (built-in
idiomorph morphing, `<hx-partial>` multi-target responses, fetch streaming)
and Astro server islands (deferred, independently fetched server-rendered
sections with fallback content) show the model; this brings it to Coherent
without changing what a component is.

**Choices.**

- *Partials are Coherent objects*, not a new response format: `render()`,
  `renderToStream()`, escaping and caching apply unchanged, and the core
  addition is three small functions with no dependency.
- *`<template>` as the envelope*: its content is inert in the browser
  (nothing loads, nothing runs) until swapped, and the HTML parser handles it
  without a custom format.
- *The server names the targets* (as `<hx-partial>`), by element id only: no
  selectors to keep in sync between client and server.
- *Streaming*: the client splits the response at top-level `</template>` and
  applies each partial as soon as it is complete. Coherent escapes `<` in
  text and attributes, so only raw `html:` content containing a literal
  `<template` or `</template>` string can confuse the splitter.
- *Own morph (~150 lines) instead of idiomorph*, to keep the client
  dependency-free: id matching plus in-order matching covers server-rendered
  updates; idiomorph's finer heuristics (matching id-less parents through the
  ids of their descendants) are not reproduced.

**Not included yet.** Polling and other triggers than click, submit and load;
history (`pushState`) integration; request cancellation or queuing when the
same element fires twice; SSE/WebSocket transports; re-hydrating islands
inside swapped content (listen to `coherent:partial` and call `hydrate()`).
