/**
 * Map `@coherent.js/<pkg>` and `@coherent.js/<pkg>/<subpath>` to package
 * sources (`src/index.js`, `src/<subpath>.js` or `src/<subpath>/index.js`)
 * instead of the built `dist/` that the package.json `exports` point at.
 *
 * Shared by the Vitest plugin in vitest.shared.js (code that runs inside
 * Vitest) and by the Node hooks in ./source-hooks.mjs (child processes a test
 * spawns, which Vitest's resolver never sees), so both resolve the same way.
 */

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const packagesDir = fileURLToPath(new URL('../../packages/', import.meta.url));

/**
 * @param {string} specifier
 * @returns {string | null} absolute path of the source file, or null when the
 *   specifier is not a Coherent.js package (or has no matching source file)
 */
export function resolveCoherentSource(specifier) {
  const match = /^@coherent\.js\/([a-z-]+)(?:\/(.+))?$/.exec(specifier);
  if (!match) return null;

  const [, pkg, subpath] = match;
  const base = `${packagesDir}${pkg}/src/`;
  const candidates = subpath
    ? [
        `${base}${subpath}.js`,
        `${base}${subpath}/index.js`,
        `${base}${subpath}`,
      ]
    : [`${base}index.js`];
  return (
    candidates.find((file) => existsSync(file) && file.endsWith('.js')) ?? null
  );
}

/**
 * `--import=<url>` of ./register-sources.mjs, for the argv or NODE_OPTIONS of
 * a Node process a test spawns: that process then resolves `@coherent.js/*`
 * to package sources too, so the test does not need a prior `pnpm build`.
 */
export const SOURCE_HOOKS_IMPORT = `--import=${new URL('./register-sources.mjs', import.meta.url).href}`;
