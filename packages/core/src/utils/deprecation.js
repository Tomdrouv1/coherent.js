/**
 * Deprecation warnings for the exports that leave @coherent.js/core in 3.0.
 *
 * A deprecated export is the original value behind a Proxy: it behaves
 * exactly as before and warns once per export and per process, on first use
 * (a call, `new`, or a property read), never on import.
 */

const warned = new Set();

/**
 * Sibling packages (@coherent.js/integrations, @coherent.js/devtools) still
 * need some of these values until 3.0 moves them over. Reading this symbol
 * on a deprecated export returns the original without a warning, so the
 * framework never reports its own internal use as the user's.
 */
export const DEPRECATED_TARGET = Symbol.for('coherent.js.deprecated.target');

// Reads that tooling performs on any value (inspection, promise resolution,
// instanceof) and that are not a use of the export.
const SILENT_KEYS = new Set([
  'name',
  'length',
  'prototype',
  'constructor',
  'toString',
  'toJSON',
  'then',
  'valueOf',
]);

/**
 * Emit the deprecation warning for `name`, once per process.
 *
 * @param {string} name - The deprecated export
 * @param {string} replacement - What to use instead, one sentence
 */
export function warnDeprecated(name, replacement) {
  if (warned.has(name)) return;
  warned.add(name);

  const message = `${name} is deprecated and will be removed from @coherent.js/core in 3.0. ${replacement}`;
  const proc = globalThis.process;
  if (proc && typeof proc.emitWarning === 'function') {
    // Node's own channel: --no-deprecation silences it, --throw-deprecation
    // makes it fatal, --trace-deprecation prints the caller.
    proc.emitWarning(message, {
      type: 'DeprecationWarning',
      code: 'COHERENT_DEP_V3',
    });
  } else if (typeof console !== 'undefined') {
    console.warn(`DeprecationWarning: ${message}`);
  }
}

/**
 * Wrap a function, class or object so that its first use warns.
 *
 * @template T
 * @param {string} name - The export's name, as users import it
 * @param {T} value - The original export
 * @param {string} replacement - What to use instead, one sentence
 * @returns {T} The same value behind a Proxy (primitives are returned as is)
 */
export function deprecate(name, value, replacement) {
  if (
    value === null ||
    (typeof value !== 'object' && typeof value !== 'function')
  ) {
    return value;
  }

  const warn = () => warnDeprecated(name, replacement);

  const handler = {
    get(target, key, receiver) {
      if (key === DEPRECATED_TARGET) return target;
      if (typeof key === 'string' && !SILENT_KEYS.has(key)) warn();
      return Reflect.get(target, key, receiver);
    },
  };

  if (typeof value === 'function') {
    handler.apply = (target, thisArg, args) => {
      warn();
      return Reflect.apply(target, thisArg, args);
    };
    handler.construct = (target, args, newTarget) => {
      warn();
      return Reflect.construct(target, args, newTarget);
    };
  }

  return new Proxy(value, handler);
}

/** Test hook: forget which warnings were already emitted. */
export function resetDeprecationWarnings() {
  warned.clear();
}
