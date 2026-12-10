---
'@coherent.js/core': minor
---

Add a JSON Schema of the Coherent tree, exported as `@coherent.js/core/schema.json`, and generate the node types (`CoherentNode`, `CoherentElement`, `ElementProps`, `ClassValue`, ...) from it. New `Json*` types (`JsonCoherentNode`, `JsonElementProps`, ...) describe exactly the trees JSON can carry. The runtime types still accept what they accepted before; `HTMLAttributes` is now an alias of `ElementProps`, and `CoherentElement` no longer lists tag names (use `StrictCoherentElement` for per-tag attributes).

`render()` and `renderToStream()` now accept booleans, trusted-content markers and `lazy()` values at the root of the tree and in a root array, as they already did in children (`render([cond && header, main])` used to throw "Invalid component structure").
