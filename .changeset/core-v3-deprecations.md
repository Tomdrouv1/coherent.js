---
'@coherent.js/core': minor
'@coherent.js/integrations': patch
'@coherent.js/devtools': patch
'@coherent.js/cli': patch
---

Deprecate the parts of `@coherent.js/core` that leave the package in 3.0.

Core 3.0 keeps fourteen exports: `render`, `renderToStream`, `Island`, `escapeHtml`, `dangerouslySetInnerContent`, `isTrustedContent`, `memo`, `createErrorBoundary`, `validateComponent`, `VERSION`, and the partial-update helpers `partial`, `isPartialRequest`, `renderPartialStream` and `PARTIAL_HEADER`. The other 77 exports and the default export now emit a `DeprecationWarning` (code `COHERENT_DEP_V3`) on first use, once per export and per process, naming the replacement. Behaviour is unchanged. `node --no-deprecation` silences the warnings, `--throw-deprecation` makes them fatal, and the types mark each one `@deprecated`.

The integrations and dev tools no longer trigger these warnings on behalf of their users, and `coherent generate component` / `coherent generate page` now emit plain functions instead of `createComponent()`.
