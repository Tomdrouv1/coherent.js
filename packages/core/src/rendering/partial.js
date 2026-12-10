/**
 * Server-driven partial updates.
 *
 * A partial is an ordinary Coherent object: a `<template>` that names the
 * element it updates (`data-coherent-target`, an element id) and how
 * (`data-coherent-swap`). Render one or several with `render()` and send the
 * HTML; `@coherent.js/client/partial` swaps each one into the page, morphing
 * by default so focus, scroll and typed input survive.
 *
 *   render([
 *     partial('cart-count', { span: { text: String(count) } }),
 *     partial('cart-items', { li: { text: name } }, { swap: 'append' }),
 *   ]);
 *
 * `<template>` content is inert in the browser: nothing in it loads or runs
 * until the client moves it into the page, and scripts never run.
 *
 * @module @coherent.js/core/rendering/partial
 */

/** How a partial updates its target. */
export const PARTIAL_SWAPS = Object.freeze([
  'morph', // morph the target into the content (one root element)
  'inner', // morph the target's children into the content
  'replace', // replace the target with the content
  'append', // add the content at the end of the target
  'prepend', // add the content at the start of the target
  'remove', // remove the target (content is ignored)
]);

/** Request header the client sends with every partial request. */
export const PARTIAL_HEADER = 'coherent-partial';

/**
 * Describe an update of the element with id `target`.
 *
 * @param {string} target - id of the element to update, without `#`
 * @param {*} [content] - any Coherent component (object, array, string…)
 * @param {{ swap?: string }} [options]
 * @returns {object} a Coherent `<template>` node
 */
export function partial(target, content = null, options = {}) {
  const { swap = 'morph' } = options;
  if (typeof target !== 'string' || target === '' || target.startsWith('#')) {
    throw new TypeError(
      `partial(): target must be an element id without "#", got ${JSON.stringify(target)}`
    );
  }
  if (!PARTIAL_SWAPS.includes(swap)) {
    throw new TypeError(
      `partial(): unknown swap "${swap}". Use one of: ${PARTIAL_SWAPS.join(', ')}`
    );
  }

  const children =
    swap === 'remove' || content === null || content === undefined
      ? []
      : [content];
  return {
    template: {
      key: target, // not rendered; keeps arrays of partials keyed
      'data-coherent-target': target,
      'data-coherent-swap': swap,
      children,
    },
  };
}

/**
 * Whether a request came from `@coherent.js/client/partial`, so a route can
 * answer with partials instead of the full page.
 *
 * Accepts a Node `IncomingMessage` (Express, Koa's `ctx.req`, Fastify's
 * `request.raw`), a Fetch `Request`, a `Headers` object, or a plain headers
 * object.
 *
 * @param {*} requestOrHeaders
 * @returns {boolean}
 */
export function isPartialRequest(requestOrHeaders) {
  if (!requestOrHeaders) return false;
  const headers = requestOrHeaders.headers ?? requestOrHeaders;
  let value;
  if (typeof headers.get === 'function') {
    value = headers.get(PARTIAL_HEADER);
  } else {
    value = headers[PARTIAL_HEADER];
    if (value === undefined) {
      const name = Object.keys(headers).find(
        (key) => key.toLowerCase() === PARTIAL_HEADER
      );
      value = name === undefined ? undefined : headers[name];
    }
  }
  if (Array.isArray(value)) value = value[0];
  return (
    value !== undefined &&
    value !== null &&
    value !== '' &&
    value !== '0' &&
    value !== 'false'
  );
}

/**
 * Yield `renderOne(item)` for each item as it settles: a slow one does not
 * hold back the others. Items are partials or promises of partials. A
 * rejected item ends the stream with its error, after the partials that
 * settled before it. Core's renderPartialStream() wraps this with render().
 *
 * @param {Iterable<object|Promise<object>>} items
 * @param {(item: object) => string} renderOne
 * @returns {AsyncGenerator<string>}
 */
export async function* streamPartials(items, renderOne) {
  const pending = new Map();
  let index = 0;
  for (const item of items) {
    const id = index++;
    pending.set(
      id,
      Promise.resolve(item).then(
        (value) => ({ id, value }),
        (error) => ({ id, error, failed: true })
      )
    );
  }

  while (pending.size > 0) {
    const { id, value, error, failed } = await Promise.race(pending.values());
    pending.delete(id);
    if (failed) throw error;
    yield renderOne(value);
  }
}
