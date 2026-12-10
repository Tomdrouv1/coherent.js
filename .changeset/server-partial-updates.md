---
'@coherent.js/core': minor
'@coherent.js/client': minor
---

Server-driven partial updates. Core adds `partial()`, `isPartialRequest()` and `renderPartialStream()`: a route answers with `<template>` partials that name the element id to update and how (`morph`, `inner`, `replace`, `append`, `prepend`, `remove`). The new `@coherent.js/client/partial` entry (about 2.5 KB gzipped, no dependency) applies them while the response streams in, morphing so focus and typed input survive, and handles `data-coherent-get`, `data-coherent-post`, `<form data-coherent-partial>` and `data-coherent-trigger="load"` (server islands). See docs/client/partial-updates.md.
