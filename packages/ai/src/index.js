/**
 * @coherent.js/ai: a model answers with UI. It fills the props of a
 * component catalog (or writes Coherent elements); every block is validated,
 * rendered in untrusted mode and handed over as soon as it is complete.
 *
 *   for await (const event of generate({ model: ollama({ model }), catalog, messages })) ...
 */

export { defineCatalog, freeTree } from './catalog.js';
export { generate, toHtml } from './generate.js';
export { streamBlocks, createScanner } from './stream-blocks.js';
export { ollama, listOllamaModels } from './ollama.js';
export { openaiCompatible } from './openai-compatible.js';
export { mockModel } from './mock-model.js';
