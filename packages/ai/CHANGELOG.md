# @coherent.js/ai

## 0.1.0-rc.1

### Patch Changes

- 0.1.0-rc.0 was published without its `dist/` folder, so `import '@coherent.js/ai'` failed with ERR_MODULE_NOT_FOUND. This version ships the built files. `prepublishOnly` now refuses to publish a package whose `exports`, `main` or `bin` files are missing.

## 0.1.0-rc.0

### Minor Changes

- 3d15bda: First public release of `@coherent.js/ai` (experimental, 0.x): a model answers with UI from a component catalog, every block is validated and rendered with core's untrusted rules as it streams. Model adapters for Ollama (`ollama()`) and OpenAI-compatible Chat Completions servers (`openaiCompatible()`), tool calls (`generate({ tools })`), and `mockModel()` for tests.
