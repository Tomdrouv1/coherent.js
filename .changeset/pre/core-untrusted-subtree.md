---
'@coherent.js/core': minor
'@coherent.js/client': patch
---

New `untrusted(tree)`: renders a subtree with the rules of `render(tree, { untrusted: true })` inside an otherwise trusted tree, in `render()` and `renderToStream()`, so a model's answer or a parsed JSON tree can sit in your own layout without being rendered to a string and passed back through `html:`. The marker is symbol-branded (JSON can't forge one) and throws when used as an element's value instead of a child. `@coherent.js/client`'s hydration reads it as its subtree.

Fixed in the same place: a `scoped: true` render dropped content from `dangerouslySetInnerContent()` (`<div coh-x=""></div>`), because scoping copied the marker into a plain object without its brand.
