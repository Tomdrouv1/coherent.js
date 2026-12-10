/**
 * `node --import <this file>` makes `@coherent.js/*` imports in that process
 * (and in workers it starts) resolve to package sources, so a test that spawns
 * Node does not depend on a prior `pnpm build`. Tests take the flag from
 * `SOURCE_HOOKS_IMPORT` in ./coherent-sources.mjs.
 */

import { register } from 'node:module';

register('./source-hooks.mjs', import.meta.url);
