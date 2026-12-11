/**
 * The app manifest as data: its JSON Schema, and a check of a manifest that
 * did not come from app.manifest() (written by hand, or proposed by an LLM)
 * before any code is written for it.
 */

import { validateAgainstSchema } from '@coherent.js/api/validation';
import { manifestSchema } from './manifest-schema.js';

export { manifestSchema };

/**
 * Check a manifest against the schema, then against the rules createApp()
 * enforces that a schema cannot express: unique paths, valid and unique
 * `:name` parameters, params that only describe parameters the path has, and
 * input only on routes that accept POST, events only on routes that accept
 * GET.
 *
 * @param {unknown} manifest
 * @returns {{ valid: boolean, errors: Array<{ path: string, message: string }> }}
 *   `path` locates the problem, as in `routes[2].params`.
 */
export function validateManifest(manifest) {
  const result = validateAgainstSchema(manifestSchema, manifest);
  const errors = result.errors.map(({ field, message }) => ({
    path: field || '(root)',
    message,
  }));
  if (errors.length > 0) return { valid: false, errors };

  const seen = new Map();
  manifest.routes.forEach((route, index) => {
    const at = `routes[${index}]`;
    const shape = route.path.replace(/:[^/]+/g, ':');
    if (seen.has(shape)) {
      errors.push({
        path: `${at}.path`,
        message: `matches the same URLs as routes[${seen.get(shape)}]`,
      });
    } else {
      seen.set(shape, index);
    }

    const names = [];
    for (const segment of route.path.split('/')) {
      if (!segment.startsWith(':')) continue;
      const name = segment.slice(1);
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        errors.push({
          path: `${at}.path`,
          message: `invalid parameter "${segment}"`,
        });
      } else if (names.includes(name)) {
        errors.push({
          path: `${at}.path`,
          message: `parameter "${name}" appears twice`,
        });
      }
      names.push(name);
    }

    for (const name of Object.keys(route.params?.properties ?? {})) {
      if (!names.includes(name)) {
        errors.push({
          path: `${at}.params`,
          message: `describes "${name}", which the path does not have`,
        });
      }
    }
    if (new Set(route.methods).size !== route.methods.length) {
      errors.push({ path: `${at}.methods`, message: 'lists a method twice' });
    }
    if (route.input && !route.methods.includes('POST')) {
      errors.push({
        path: `${at}.input`,
        message: 'input needs POST (a route with an action)',
      });
    }
    if (route.events && !route.methods.includes('GET')) {
      errors.push({
        path: `${at}.events`,
        message: 'events needs GET',
      });
    }
  });
  return { valid: errors.length === 0, errors };
}
