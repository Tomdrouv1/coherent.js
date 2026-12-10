/**
 * Test settings shared by the root vitest.config.js and every package's
 * vitest.config.js, so `pnpm vitest run <path>` at the root and
 * `pnpm --filter <package> test` exercise the same code.
 */

import { resolveCoherentSource } from './scripts/test/coherent-sources.mjs';

/**
 * Resolve `@coherent.js/<pkg>` and `@coherent.js/<pkg>/<subpath>` to package
 * sources instead of the built `dist/` that the package.json `exports` point
 * at. Tests then run without a build and never against a stale one — the
 * package configs used to have no aliases at all, and the root config only
 * covered five packages. Child processes a test spawns get the same mapping
 * from `SOURCE_HOOKS_IMPORT` (scripts/test/coherent-sources.mjs).
 *
 * @returns {import('vite').Plugin}
 */
export function coherentSources() {
  return {
    name: 'coherent-sources',
    enforce: 'pre',
    resolveId(id) {
      return resolveCoherentSource(id);
    }
  };
}

/** Test options every config shares. */
export const sharedTestOptions = {
  globals: true,
  environment: 'node',
  testTimeout: 10000,
  hookTimeout: 10000,
  teardownTimeout: 10000,
  // See the root vitest.config.js for why there are no retries.
  retry: 0,
  pool: 'forks',
  isolate: true,
  clearMocks: true,
  restoreMocks: true
};
