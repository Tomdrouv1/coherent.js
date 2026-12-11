---
'@coherent.js/api': minor
'@coherent.js/app': minor
---

The schema validator (`@coherent.js/api/validation`, also used for `input` in `@coherent.js/app`) understands more JSON Schema: local `$ref` (`#`, `#/$defs/...`, any JSON pointer, recursive), `anyOf` / `oneOf` / `allOf`, `propertyNames` and boolean schemas. A schema holding only annotations (`{ description: '...' }`) now accepts any value, as JSON Schema does; it used to be read as a field map and required an object. Remote `$ref` throws instead of being skipped.

The MCP server's `render_view` now checks a tree against the whole node schema (`get_schemas().node`) before rendering it, and accepts arrays and strings as `tree` (its argument check used to require an object).
