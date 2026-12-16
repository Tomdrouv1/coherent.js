---
'@coherent.js/core': minor
'@coherent.js/app': patch
---

New entry point `@coherent.js/core/validate`: `validate(schema, value, options?)` checks a value against a JSON Schema and returns `{ valid, errors, data }`, and `validateTree(tree)` checks a tree that is data (a model's answer, parsed JSON) against `@coherent.js/core/schema.json`. It is the validator `@coherent.js/app` already used for route input and manifests, which came from a private package and couldn't be called from outside. `@coherent.js/app` now imports it from core instead of bundling its own copy (its bundle shrinks by about 19 KB unminified).
