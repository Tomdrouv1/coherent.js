/**
 * `node --import <this file>` makes `@coherent.js/*` imports in that process
 * resolve to package sources, so a test that spawns Node does not depend on a
 * prior `pnpm build`. Tests take the flag from `SOURCE_HOOKS_IMPORT` in
 * ./coherent-sources.mjs.
 *
 * Uses the synchronous, in-thread `module.registerHooks()` where it exists
 * (Node >=22.15): Node 26 deprecates `module.register()` (DEP0205) and prints
 * a warning on stderr, which tests that read a child's output then see. The
 * `register()` fallback only covers Node 22.12–22.14, inside the engines floor.
 */

import * as nodeModule from 'node:module';
import { resolve } from './source-hooks.mjs';

if (typeof nodeModule.registerHooks === 'function') {
  nodeModule.registerHooks({ resolve });
} else {
  nodeModule.register('./source-hooks.mjs', import.meta.url);
}
