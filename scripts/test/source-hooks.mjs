/**
 * Node module hooks that resolve `@coherent.js/*` to package sources, for the
 * child processes tests spawn. Loaded through ./register-sources.mjs; see
 * coherent-sources.mjs for the mapping. `resolve` is synchronous so it works
 * both with `module.registerHooks()` and with `module.register()`.
 */

import { pathToFileURL } from 'node:url';
import { resolveCoherentSource } from './coherent-sources.mjs';

export function resolve(specifier, context, nextResolve) {
  const file = resolveCoherentSource(specifier);
  if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  return nextResolve(specifier, context);
}
