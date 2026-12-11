---
'@coherent.js/app': minor
---

`ctx.defer()` streams each part as a `<template for>` and marks the fallback with `<?start>` / `<?end>`, so a browser with declarative partial updates (Chromium 150+) puts the parts in place without JavaScript; other browsers still run the constant inline script (new `DEFER_SCRIPT_HASH`). The placeholder no longer carries `aria-busy="true"`, which stayed set after the part arrived.

Crawlers get the page with every deferred part in place: the view runs again with the settled values (up to three times, for parts deferred inside parts), so search engines and link previews never index a fallback. `createApp({ isCrawler })` decides which requests wait; the default, exported as `isCrawler(request)`, matches search engine, link preview and AI crawler user agents.
