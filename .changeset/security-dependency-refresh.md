---
"@coherent.js/database": patch
"@coherent.js/cli": patch
---

Accept sqlite3 6, and move the CLI to glob 15.

- **database:** the optional `sqlite3` peer range is now `>=5.1.0 <7.0.0`. sqlite3 6 only updates its dependencies and the bundled SQLite (3.52), and the SQLite adapter's test suite passes on it unchanged. It also drops node-gyp 8, which pulled in a chain of deprecated packages with open advisories.
- **cli:** `glob` goes from 13.0.7 to 15.0.2, past two `ignore`-pattern advisories (GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g) that were only fixed in 14.0.6. The CLI only calls `glob()`, which works the same. The published bundle is slightly smaller.
