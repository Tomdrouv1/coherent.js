---
'@coherent.js/ai': patch
---

0.1.0-rc.0 was published without its `dist/` folder, so `import '@coherent.js/ai'` failed with ERR_MODULE_NOT_FOUND. This version ships the built files. `prepublishOnly` now refuses to publish a package whose `exports`, `main` or `bin` files are missing.
