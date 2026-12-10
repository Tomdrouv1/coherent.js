/**
 * Node module hooks that resolve `@coherent.js/*` to package sources, for the
 * child processes tests spawn. Load them with `--import` and
 * ./register-sources.mjs; see coherent-sources.mjs for the mapping.
 */

import { pathToFileURL } from 'node:url';
import { resolveCoherentSource } from './coherent-sources.mjs';

export async function resolve(specifier, context, nextResolve) {
  const file = resolveCoherentSource(specifier);
  if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  return nextResolve(specifier, context);
}
