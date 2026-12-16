---
'@coherent.js/core': patch
---

`render()` and `renderToStream()` now throw when an element's value is an array (`{ li: [{ code: 'x' }, ': d'] }`), naming the element and its path. The array used to be read as props, so its indexes became attributes (`<li 0="[object Object]" 1=": d">`) and the content was lost without a warning. Child nodes go under `children`: `{ li: { children: [...] } }`. The tree's JSON Schema already rejected this shape.
