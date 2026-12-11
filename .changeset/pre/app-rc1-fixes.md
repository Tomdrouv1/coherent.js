---
'@coherent.js/app': patch
---

Fixes found by moving a production site to 3.0.0-rc.0:

- A `Vary` set through `ctx.headers` is now merged with the framework's `Vary: Coherent-Partial` instead of replacing it. Before, `ctx.headers.set('vary', 'Cookie')` left `Vary: Cookie` alone, and a shared cache could serve a page's partial fragment to a full navigation, or the reverse. Fields are listed once whatever their case, and `*` stays alone.
- `toRequest(req, origin, res)` declares its third argument in the types.
- The guide and the types now say that `load` runs again, with `ctx.method === 'POST'`, before the view is shown again after an action (invalid input, `fail()` or data), and that a `Response` it returns then replaces the page and its errors.
