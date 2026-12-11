---
'@coherent.js/app': minor
---

`@coherent.js/app/mcp` and the `coherent-mcp` binary: an MCP server for an app, with no dependency. Its tools are `get_manifest`, `get_schemas` (manifest and view tree schemas), `validate_manifest`, `render_view` (renders a proposed view in untrusted mode) and `fetch_page` (GET a page of the running app; POST only with `allowActions`). It speaks the stateless 2026-07-28 protocol and the `initialize` handshake of 2024-11-05 to 2025-11-25.
