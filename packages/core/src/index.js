/**
 * Coherent.js - Object-Based Rendering Framework
 * A pure JavaScript framework for server-side rendering using natural object syntax
 *
 * @author Coherent Framework Team
 * @license MIT
 */

import { readFileSync } from 'node:fs';
import {
  createTrustedContent,
  createUntrustedTree,
  isTrustedContent,
  isUntrustedTree,
} from './core/html-utils.js';

// Unified HTML renderer
import {
  render as renderWithHtmlRenderer,
  renderToStream as streamWithHtmlRenderer,
} from './rendering/html-renderer.js';
import { streamPartials } from './rendering/partial.js';

import { memo as memoWithOptions } from './components/memo.js';

// CSS Scoping System (similar to Angular View Encapsulation)

/**
 * Scope id derived from the component's CSS (FNV-1a), so the same component
 * renders the same HTML every time. A global counter used to give it coh-0,
 * then coh-1..., which broke HTML caching and hydration comparisons. Two
 * components with identical CSS may share an id; their rules are the same.
 */
function generateScopeId(cssText) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < cssText.length; i++) {
    hash ^= cssText.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `coh-${(hash >>> 0).toString(36)}`;
}

// At-rules whose blocks contain style rules; others (@keyframes,
// @font-face, @page, @property...) contain declarations or keyframe
// selectors and are left untouched.
const GROUPING_AT_RULES = new Set([
  'media',
  'supports',
  'container',
  'layer',
  'document',
  'scope',
]);

function splitSelectorList(prelude) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < prelude.length; i++) {
    const ch = prelude[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(prelude.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(prelude.slice(start));
  return parts;
}

function scopeSelector(selector, scopeId) {
  const trimmed = selector.trim();
  if (!trimmed) return selector;

  // Handle pseudo-selectors and complex selectors
  if (trimmed.includes(':')) {
    return trimmed.replace(/([^:]+)(:.*)?/, `$1[${scopeId}]$2`);
  }

  // Simple selector scoping
  return `${trimmed}[${scopeId}]`;
}

/**
 * Add the scope attribute to every selector in a stylesheet, recursing into
 * grouping at-rules. The previous regex treated `@media (max-width: 600px)`
 * and keyframe selectors (`from`, `50%`) as selectors and corrupted them.
 */
function scopeCSS(css, scopeId) {
  if (!css || typeof css !== 'string') return css;

  let result = '';
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open === -1) {
      result += css.slice(i);
      break;
    }

    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
      j++;
    }
    const body = css.slice(open + 1, depth === 0 ? j - 1 : j);

    // Statements before the rule (`@import ...;`) pass through verbatim.
    const rawPrelude = css.slice(i, open);
    const semicolon = rawPrelude.lastIndexOf(';');
    const lead = semicolon === -1 ? '' : rawPrelude.slice(0, semicolon + 1);
    const prelude =
      semicolon === -1 ? rawPrelude : rawPrelude.slice(semicolon + 1);
    const trimmed = prelude.trim();

    if (trimmed.startsWith('@')) {
      const name = trimmed
        .slice(1)
        .split(/[\s({]/)[0]
        .toLowerCase();
      const inner = GROUPING_AT_RULES.has(name)
        ? scopeCSS(body, scopeId)
        : body;
      result += `${lead}${prelude}{${inner}}`;
    } else {
      const leading = prelude.match(/^\s*/)[0];
      const scoped = splitSelectorList(prelude)
        .map((part) => scopeSelector(part, scopeId))
        .join(', ');
      result += `${lead}${leading}${scoped} {${body}}`;
    }

    i = j;
  }
  return result;
}

function applyScopeToElement(element, scopeId) {
  if (typeof element === 'string' || typeof element === 'number' || !element) {
    return element;
  }

  if (Array.isArray(element)) {
    return element.map((item) => applyScopeToElement(item, scopeId));
  }

  // Markers keep their brand only as the same object: copied as a plain
  // object they lost it, so trusted content and untrusted() subtrees
  // rendered as nothing.
  if (isTrustedContent(element)) return element;
  if (isUntrustedTree(element)) {
    return createUntrustedTree(applyScopeToElement(element.tree, scopeId));
  }

  if (typeof element === 'object') {
    const scoped = {};

    for (const [tagName, props] of Object.entries(element)) {
      if (typeof props === 'object' && props !== null) {
        const scopedProps = { ...props };

        // Add scope attribute to the element
        scopedProps[scopeId] = '';

        // Recursively scope children
        if (scopedProps.children) {
          scopedProps.children = applyScopeToElement(
            scopedProps.children,
            scopeId
          );
        }

        scoped[tagName] = scopedProps;
      } else {
        // For simple text content elements, keep them as is
        // Don't add scope attributes to text-only elements
        scoped[tagName] = props;
      }
    }

    return scoped;
  }

  return element;
}

/**
 * Mark content as safe/trusted to skip HTML escaping
 * USE WITH EXTREME CAUTION - only for developer-controlled content
 * NEVER use with user input!
 *
 * @param {string} content - Trusted content (e.g., inline scripts/styles)
 * @returns {Object} Marked safe content
 */
export function dangerouslySetInnerContent(content) {
  return createTrustedContent(content);
}

export { isTrustedContent } from './core/html-utils.js';

/**
 * Render a subtree that is data (a model's answer, user input, JSON) with
 * the rules of `render(tree, { untrusted: true })`, inside an otherwise
 * trusted tree: no raw `html`, no event handler or directive attributes,
 * no functions, no script-like tags or forms, only http(s)/mailto/tel URLs.
 * A violation throws, as in an untrusted render.
 *
 * @example
 * render({ main: { children: [{ h1: 'Answer' }, untrusted(modelTree)] } });
 *
 * @param {*} tree - The untrusted subtree
 * @returns {Readonly<{tree: *}>} A marker to place where a child node goes
 */
export function untrusted(tree) {
  return createUntrustedTree(tree);
}

// Hydration attribute injection
function injectHydrationAttributes(component, options) {
  if (!component || typeof component !== 'object' || Array.isArray(component)) {
    return component;
  }

  const tagName = Object.keys(component)[0];
  if (!tagName) return component;

  const props = component[tagName];
  if (typeof props !== 'object' || props === null) return component;

  const injected = { ...props };

  if (options.hydratable) {
    injected['data-hydratable'] = 'true';
  }

  if (options.island) {
    injected['data-coherent-island'] = 'true';
  }

  if (options._islandComponentName) {
    injected['data-coherent-island-component'] = options._islandComponentName;
  }

  return { [tagName]: injected };
}

/**
 * Island wrapper - marks a component for island-based hydration
 * @param {Function} componentFn - A function component to wrap as an island
 * @returns {Function} Wrapped component that renders with island attributes
 */
export function Island(componentFn) {
  const componentName = componentFn.name || 'Anonymous';

  return function IslandComponent(props) {
    const result = componentFn(props);
    return injectHydrationAttributes(result, {
      island: true,
      _islandComponentName: componentName,
    });
  };
}

// Shared by render() and renderToStream(): top-level function, scoping and
// hydration attributes, then the options the renderer itself takes.
function prepareRender(obj, options) {
  const scoped = options.scoped ?? options.encapsulate ?? false;

  const {
    scoped: _scoped,
    encapsulate: _encapsulate,
    hydratable: _hydratable,
    island: _island,
    ...rendererOptions
  } = options;

  // Handle function components passed directly to render. Called before
  // scoping: scoping a function was a no-op, so render(Fn, { scoped: true })
  // came out unscoped.
  let component = typeof obj === 'function' ? obj(options) : obj;

  if (scoped) {
    component = renderScopedComponent(component);
  }

  // Inject hydration attributes if needed
  if (_hydratable || _island) {
    component = injectHydrationAttributes(component, {
      hydratable: _hydratable,
      island: _island,
    });
  }

  return { component, rendererOptions };
}

// Main rendering function
export function render(obj, options = {}) {
  const { component, rendererOptions } = prepareRender(obj, options);
  return renderWithHtmlRenderer(component, rendererOptions);
}

/**
 * Stream a component as HTML chunks (an async generator of strings) with
 * the same output as render(). The event loop gets a turn after each chunk.
 *
 * @example
 * import { Readable } from 'node:stream';
 * Readable.from(renderToStream(Page(), { chunkSize: 16384 })).pipe(res);
 *
 * @param {*} obj - Component to render
 * @param {Object} [options] - render() options plus `chunkSize` (default 8192)
 * @returns {AsyncGenerator<string>}
 */
export function renderToStream(obj, options = {}) {
  const { component, rendererOptions } = prepareRender(obj, options);
  return streamWithHtmlRenderer(component, rendererOptions);
}

// Server-driven partial updates (applied by @coherent.js/client/partial)
export {
  partial,
  isPartialRequest,
  PARTIAL_HEADER,
} from './rendering/partial.js';

/**
 * Stream partials as each one is ready, rendered with render(): a slow
 * partial does not hold back the others. Items are partial() nodes or
 * promises of them, and are written in the order they settle.
 *
 * @example
 * for await (const html of renderPartialStream([cart(), recommendations()])) res.write(html);
 *
 * @param {Iterable<Object|Promise<Object>>} items
 * @param {Object} [options] - render() options
 * @returns {AsyncGenerator<string>}
 */
export function renderPartialStream(items, options = {}) {
  return streamPartials(items, (node) => render(node, options));
}

function collectStyleText(element, out = []) {
  if (Array.isArray(element)) {
    element.forEach((item) => collectStyleText(item, out));
  } else if (element && typeof element === 'object') {
    for (const [tagName, props] of Object.entries(element)) {
      if (
        tagName === 'style' &&
        props &&
        typeof props === 'object' &&
        typeof props.text === 'string'
      ) {
        out.push(props.text);
      } else if (props && typeof props === 'object' && props.children) {
        collectStyleText(props.children, out);
      }
    }
  }
  return out;
}

// Internal: Scoped rendering with CSS encapsulation
function renderScopedComponent(component) {
  const scopeId = generateScopeId(collectStyleText(component).join('\n'));

  // Handle style elements specially
  function processScopedElement(element) {
    if (!element || typeof element !== 'object') {
      return element;
    }

    if (Array.isArray(element)) {
      return element.map(processScopedElement);
    }

    // An untrusted subtree's style text isn't scoped (untrusted renders
    // refuse <style>); applyScopeToElement still marks its elements.
    if (isTrustedContent(element) || isUntrustedTree(element)) return element;

    const result = {};

    for (const [tagName, props] of Object.entries(element)) {
      if (tagName === 'style' && typeof props === 'object' && props.text) {
        // Scope CSS within style tags
        result[tagName] = {
          ...props,
          text: scopeCSS(props.text, scopeId),
        };
      } else if (typeof props === 'object' && props !== null) {
        // Recursively process children
        const scopedProps = { ...props };
        if (scopedProps.children) {
          scopedProps.children = processScopedElement(scopedProps.children);
        }
        result[tagName] = scopedProps;
      } else {
        result[tagName] = props;
      }
    }

    return result;
  }

  // First process styles, then apply scope attributes
  const processedComponent = processScopedElement(component);
  const scopedComponent = applyScopeToElement(processedComponent, scopeId);

  return scopedComponent;
}

// ---------------------------------------------------------------------------
// The core API
// ---------------------------------------------------------------------------

export { escapeHtml } from './core/html-utils.js';
export { jsonScript } from './core/json-script.js';
export { createErrorBoundary } from './components/error-boundary.js';

/**
 * Memoize a component (or any function). Each memoized function has its own
 * cache: this used to be one module-level Map keyed only by props, so two
 * components called with the same props returned each other's output.
 *
 * @param {Function} component - Component or function to memoize
 * @param {Function|Object} [options] - Key function `(props) => key`, or
 *   options `{ keyFn, maxSize, strategy, ttl, stats, onHit, onMiss, onEvict }`
 * @returns {Function} Memoized function with `clear()`, `has()`, `size()`...
 */
export function memo(component, options = {}) {
  // Components receive `{}` when called without props, as they always have.
  const withDefaultProps = (props = {}, ...rest) => component(props, ...rest);
  if (typeof options === 'function') {
    const keyGenerator = options;
    return memoWithOptions(withDefaultProps, {
      keyFn: (props = {}, ...rest) => keyGenerator(props, ...rest),
    });
  }
  return memoWithOptions(withDefaultProps, options);
}

export function validateComponent(obj) {
  if (!obj || typeof obj !== 'object') {
    throw new Error('Component must be an object');
  }
  return true;
}

/* global __COHERENT_VERSION__ */
// Substituted with the manifest version by esbuild `define` at build time
// (a literal, so it works in both the ESM and CJS bundles); the fallback
// covers running from source inside the monorepo.
export const VERSION =
  typeof __COHERENT_VERSION__ !== 'undefined'
    ? __COHERENT_VERSION__
    : JSON.parse(
        readFileSync(new URL('../package.json', import.meta.url), 'utf8')
      ).version;
