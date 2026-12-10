---
"@coherent.js/core": minor
---

Drop script URLs from every render, and add an `untrusted` render mode for trees that come from data.

- **Changed:** a `javascript:` or `vbscript:` URL in a URL attribute (`href`, `src`, `action`, `formaction`, `xlink:href`, `poster`...) is no longer rendered: the attribute is left out, with a one-time warning outside production. They used to be emitted as given, so `{ a: { href: userInput } }` could run script on click. Tabs, newlines and leading spaces that browsers ignore are ignored too (`"\n java\tscript:"` is caught). This includes the `href: 'javascript:void(0)'` idiom, which now renders an `<a>` without `href` (no longer focusable): use a `<button>`, or `href: '#'` with a handler. To keep a script URL you wrote yourself, pass it through `dangerouslySetInnerContent()`.
- **Added:** `render(tree, { untrusted: true })` (and `renderToStream`) for trees built from JSON, user input or a model's output. Instead of rendering, it throws on what such a tree can only have been planted with: `html` content, `on*` attributes, directive attributes that client libraries run as code (`x-*`, `v-*`, `hx-*`, `@click`, `:href`, `data-coherent-*`, `data-state`), function components or values, trusted-content markers, URLs other than http, https, mailto, tel or relative, `srcdoc`, and tags that run script or load other documents (`script`, `style`, `iframe`, `object`, `embed`, `base`, `link`, `meta`, `template`, SVG `animate`/`set`...). Text and attribute values are escaped as usual. Renders cached with `enableCache` are keyed separately for the two modes.
- Attribute values marked with `dangerouslySetInnerContent()` now render their content (escaped) instead of `[object Object]`.
