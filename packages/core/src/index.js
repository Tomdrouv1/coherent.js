/**
 * Coherent.js - Object-Based Rendering Framework
 * A pure JavaScript framework for server-side rendering using natural object syntax
 *
 * @author Coherent Framework Team
 * @license MIT
 */

import { readFileSync } from 'node:fs';
import { createTrustedContent } from './core/html-utils.js';

// Unified HTML renderer
import {
  render as renderWithHtmlRenderer,
  renderToStream as streamWithHtmlRenderer,
  streamingUtils as streamingUtilsImpl,
} from './rendering/html-renderer.js';
import { streamPartials } from './rendering/partial.js';

import { memo as memoWithOptions } from './components/component-system.js';
import { deprecate } from './utils/deprecation.js';

// Modules whose exports are deprecated in 2.x and leave core in 3.0. They
// are imported as namespaces so that the public names below can be the
// wrapped values.
import * as componentSystem from './components/component-system.js';
import * as lifecycle from './components/lifecycle.js';
import * as objectFactory from './core/object-factory.js';
import * as componentCache from './performance/component-cache.js';
import * as cacheManagerModule from './performance/cache-manager.js';
import * as errorBoundary from './components/error-boundary.js';
import * as renderUtils from './utils/render-utils.js';
import * as dependencyUtils from './utils/dependency-utils.js';
import * as objectUtils from './core/object-utils.js';
import * as htmlUtils from './core/html-utils.js';
import * as nestingRules from './core/html-nesting-rules.js';
import * as composition from './components/enhanced-composition.js';
import * as events from './events/index.js';
import * as shadowDOMModule from './shadow-dom.js';
import { performanceMonitor as performanceMonitorImpl } from './performance/monitor.js';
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
// The core API kept in 3.0
// ---------------------------------------------------------------------------

export { escapeHtml } from './core/html-utils.js';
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

function isCoherentObjectImpl(obj) {
  return obj && typeof obj === 'object' && !Array.isArray(obj);
}

function deepCloneImpl(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  if (obj instanceof Date) return new Date(obj);
  if (Array.isArray(obj)) return obj.map(deepCloneImpl);

  const cloned = {};
  for (const [key, value] of Object.entries(obj)) {
    cloned[key] = deepCloneImpl(value);
  }
  return cloned;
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

// ---------------------------------------------------------------------------
// Deprecated in 2.x, removed in 3.0
//
// Each value is the original behind a Proxy that warns once per process on
// first use (see utils/deprecation.js). Behaviour is unchanged.
// ---------------------------------------------------------------------------

// Replacement hints. Plain string constants, not object members: a member
// read counts as a side effect, which would keep every deprecate() call
// below (and the module it wraps) in bundles that only import render().
const USE_COMPONENT =
  'Write the component as a function that returns a plain object.';
const USE_LIFECYCLE =
  'Server rendering has no lifecycle; mount behaviour belongs in @coherent.js/client.';
const USE_STATE = 'Use @coherent.js/state.';
const USE_MEMO = 'Use memo().';
const USE_LAZY = 'Put a function in the tree instead: render() calls it.';
const USE_FACTORY =
  "Write the plain object instead, e.g. { div: { text: 'Hi' } }.";
const USE_BOUNDARY = 'Use createErrorBoundary().';
const USE_EVENTS = 'Client-side events belong in @coherent.js/client.';
const USE_SHADOWDOM = 'Browser code belongs in @coherent.js/client.';
const USE_INTEGRATION = 'Use the adapters in @coherent.js/integrations.';
const USE_INTERNAL = 'It is an internal helper and has no public replacement.';
const USE_MONITOR = 'Use the profiler in @coherent.js/devtools.';
const USE_STREAM =
  'Consume renderToStream() with for await or Readable.from().';
const USE_DEFAULT =
  "Use named imports, e.g. import { render } from '@coherent.js/core'.";

// Vue-like component class and registry
export const Component = /* @__PURE__ */ deprecate(
  'Component',
  componentSystem.Component,
  USE_COMPONENT
);
export const createComponent = /* @__PURE__ */ deprecate(
  'createComponent',
  componentSystem.createComponent,
  USE_COMPONENT
);
export const defineComponent = /* @__PURE__ */ deprecate(
  'defineComponent',
  componentSystem.defineComponent,
  USE_COMPONENT
);
export const registerComponent = /* @__PURE__ */ deprecate(
  'registerComponent',
  componentSystem.registerComponent,
  USE_COMPONENT
);
export const getComponent = /* @__PURE__ */ deprecate(
  'getComponent',
  componentSystem.getComponent,
  USE_COMPONENT
);
export const getRegisteredComponents = /* @__PURE__ */ deprecate(
  'getRegisteredComponents',
  componentSystem.getRegisteredComponents,
  USE_COMPONENT
);
export const createHOC = /* @__PURE__ */ deprecate(
  'createHOC',
  componentSystem.createHOC,
  USE_COMPONENT
);
export const hoc = /* @__PURE__ */ deprecate(
  'hoc',
  composition.hoc,
  USE_COMPONENT
);
export const compose = /* @__PURE__ */ deprecate(
  'compose',
  composition.compose,
  USE_COMPONENT
);
export const fp = /* @__PURE__ */ deprecate(
  'fp',
  {
    /** Curried map: fp.map(fn)(array) */
    map(fn) {
      return (array) => array.map(fn);
    },
  },
  USE_COMPONENT
);

// Lifecycle
export const ComponentLifecycle = /* @__PURE__ */ deprecate(
  'ComponentLifecycle',
  lifecycle.ComponentLifecycle,
  USE_LIFECYCLE
);
export const LIFECYCLE_PHASES = /* @__PURE__ */ deprecate(
  'LIFECYCLE_PHASES',
  lifecycle.LIFECYCLE_PHASES,
  USE_LIFECYCLE
);
export const withLifecycle = /* @__PURE__ */ deprecate(
  'withLifecycle',
  lifecycle.withLifecycle,
  USE_LIFECYCLE
);
export const createLifecycleHooks = /* @__PURE__ */ deprecate(
  'createLifecycleHooks',
  lifecycle.createLifecycleHooks,
  USE_LIFECYCLE
);
export const useHooks = /* @__PURE__ */ deprecate(
  'useHooks',
  lifecycle.useHooks,
  USE_LIFECYCLE
);
export const lifecycleUtils = /* @__PURE__ */ deprecate(
  'lifecycleUtils',
  lifecycle.componentUtils,
  USE_LIFECYCLE
);

// State
export const withState = /* @__PURE__ */ deprecate(
  'withState',
  componentSystem.withState,
  USE_STATE
);
export const withStateUtils = /* @__PURE__ */ deprecate(
  'withStateUtils',
  componentSystem.withStateUtils,
  USE_STATE
);
export const createStateManager = /* @__PURE__ */ deprecate(
  'createStateManager',
  componentSystem.createStateManager,
  USE_STATE
);

// Memoization other than memo()
export const memoComponent = /* @__PURE__ */ deprecate(
  'memoComponent',
  componentSystem.memoComponent,
  USE_MEMO
);
export const memoize = /* @__PURE__ */ deprecate(
  'memoize',
  componentCache.memoize,
  USE_MEMO
);
export const ComponentCache = /* @__PURE__ */ deprecate(
  'ComponentCache',
  componentCache.ComponentCache,
  USE_MEMO
);
export const createComponentCache = /* @__PURE__ */ deprecate(
  'createComponentCache',
  componentCache.createComponentCache,
  USE_MEMO
);
export const cacheManager = /* @__PURE__ */ deprecate(
  'cacheManager',
  cacheManagerModule.cacheManager,
  USE_MEMO
);
export const createCacheManager = /* @__PURE__ */ deprecate(
  'createCacheManager',
  cacheManagerModule.createCacheManager,
  USE_MEMO
);

// Lazy values
export const lazy = /* @__PURE__ */ deprecate(
  'lazy',
  componentSystem.lazy,
  USE_LAZY
);
export const isLazy = /* @__PURE__ */ deprecate(
  'isLazy',
  componentSystem.isLazy,
  USE_LAZY
);
export const evaluateLazy = /* @__PURE__ */ deprecate(
  'evaluateLazy',
  componentSystem.evaluateLazy,
  USE_LAZY
);

// Element factory
export const createElement = /* @__PURE__ */ deprecate(
  'createElement',
  objectFactory.createElement,
  USE_FACTORY
);
export const createTextNode = /* @__PURE__ */ deprecate(
  'createTextNode',
  objectFactory.createTextNode,
  USE_FACTORY
);
export const h = /* @__PURE__ */ deprecate('h', objectFactory.h, USE_FACTORY);

// Error boundary variants
export const createErrorFallback = /* @__PURE__ */ deprecate(
  'createErrorFallback',
  errorBoundary.createErrorFallback,
  USE_BOUNDARY
);
export const withErrorBoundary = /* @__PURE__ */ deprecate(
  'withErrorBoundary',
  errorBoundary.withErrorBoundary,
  USE_BOUNDARY
);
export const createAsyncErrorBoundary = /* @__PURE__ */ deprecate(
  'createAsyncErrorBoundary',
  errorBoundary.createAsyncErrorBoundary,
  USE_BOUNDARY
);
export const GlobalErrorHandler = /* @__PURE__ */ deprecate(
  'GlobalErrorHandler',
  errorBoundary.GlobalErrorHandler,
  USE_BOUNDARY
);
export const createGlobalErrorHandler = /* @__PURE__ */ deprecate(
  'createGlobalErrorHandler',
  errorBoundary.createGlobalErrorHandler,
  USE_BOUNDARY
);

// Event system
export const eventSystem = /* @__PURE__ */ deprecate(
  'eventSystem',
  events.default,
  USE_EVENTS
);
export const EventBus = /* @__PURE__ */ deprecate(
  'EventBus',
  events.EventBus,
  USE_EVENTS
);
export const createEventBus = /* @__PURE__ */ deprecate(
  'createEventBus',
  events.createEventBus,
  USE_EVENTS
);
export const globalEventBus = /* @__PURE__ */ deprecate(
  'globalEventBus',
  events.globalEventBus,
  USE_EVENTS
);
export const emit = /* @__PURE__ */ deprecate('emit', events.emit, USE_EVENTS);
export const emitSync = /* @__PURE__ */ deprecate(
  'emitSync',
  events.emitSync,
  USE_EVENTS
);
export const on = /* @__PURE__ */ deprecate('on', events.on, USE_EVENTS);
export const once = /* @__PURE__ */ deprecate('once', events.once, USE_EVENTS);
export const off = /* @__PURE__ */ deprecate('off', events.off, USE_EVENTS);
export const registerAction = /* @__PURE__ */ deprecate(
  'registerAction',
  events.registerAction,
  USE_EVENTS
);
export const handleAction = /* @__PURE__ */ deprecate(
  'handleAction',
  events.handleAction,
  USE_EVENTS
);
export const DOMEventIntegration = /* @__PURE__ */ deprecate(
  'DOMEventIntegration',
  events.DOMEventIntegration,
  USE_EVENTS
);
export const globalDOMIntegration = /* @__PURE__ */ deprecate(
  'globalDOMIntegration',
  events.globalDOMIntegration,
  USE_EVENTS
);
export const initializeDOMIntegration = /* @__PURE__ */ deprecate(
  'initializeDOMIntegration',
  events.initializeDOMIntegration,
  USE_EVENTS
);
export const withEventBus = /* @__PURE__ */ deprecate(
  'withEventBus',
  events.withEventBus,
  USE_EVENTS
);
export const withEventState = /* @__PURE__ */ deprecate(
  'withEventState',
  events.withEventState,
  USE_EVENTS
);
export const createActionHandlers = /* @__PURE__ */ deprecate(
  'createActionHandlers',
  events.createActionHandlers,
  USE_EVENTS
);
export const createEventHandlers = /* @__PURE__ */ deprecate(
  'createEventHandlers',
  events.createEventHandlers,
  USE_EVENTS
);
export const createEventComponent = /* @__PURE__ */ deprecate(
  'createEventComponent',
  events.createEventComponent,
  USE_EVENTS
);

// Shadow DOM
export const shadowDOM = /* @__PURE__ */ deprecate(
  'shadowDOM',
  shadowDOMModule,
  USE_SHADOWDOM
);

// Framework integration helpers
export const renderWithMonitoring = /* @__PURE__ */ deprecate(
  'renderWithMonitoring',
  renderUtils.renderWithMonitoring,
  USE_INTEGRATION
);
export const renderWithTemplate = /* @__PURE__ */ deprecate(
  'renderWithTemplate',
  renderUtils.renderWithTemplate,
  USE_INTEGRATION
);
export const renderComponentFactory = /* @__PURE__ */ deprecate(
  'renderComponentFactory',
  renderUtils.renderComponentFactory,
  USE_INTEGRATION
);
export const isCoherentComponent = /* @__PURE__ */ deprecate(
  'isCoherentComponent',
  renderUtils.isCoherentComponent,
  USE_INTEGRATION
);
export const createErrorResponse = /* @__PURE__ */ deprecate(
  'createErrorResponse',
  renderUtils.createErrorResponse,
  USE_INTEGRATION
);
export const isPeerDependencyAvailable = /* @__PURE__ */ deprecate(
  'isPeerDependencyAvailable',
  dependencyUtils.isPeerDependencyAvailable,
  USE_INTEGRATION
);
export const importPeerDependency = /* @__PURE__ */ deprecate(
  'importPeerDependency',
  dependencyUtils.importPeerDependency,
  USE_INTEGRATION
);
export const createLazyIntegration = /* @__PURE__ */ deprecate(
  'createLazyIntegration',
  dependencyUtils.createLazyIntegration,
  USE_INTEGRATION
);
export const checkPeerDependencies = /* @__PURE__ */ deprecate(
  'checkPeerDependencies',
  dependencyUtils.checkPeerDependencies,
  USE_INTEGRATION
);

// Tree and HTML internals
export const isCoherentObject = /* @__PURE__ */ deprecate(
  'isCoherentObject',
  isCoherentObjectImpl,
  USE_INTERNAL
);
export const deepClone = /* @__PURE__ */ deprecate(
  'deepClone',
  deepCloneImpl,
  'Use structuredClone().'
);
export const hasChildren = /* @__PURE__ */ deprecate(
  'hasChildren',
  objectUtils.hasChildren,
  USE_INTERNAL
);
export const normalizeChildren = /* @__PURE__ */ deprecate(
  'normalizeChildren',
  objectUtils.normalizeChildren,
  USE_INTERNAL
);
export const isVoidElement = /* @__PURE__ */ deprecate(
  'isVoidElement',
  htmlUtils.isVoidElement,
  USE_INTERNAL
);
export const formatAttributes = /* @__PURE__ */ deprecate(
  'formatAttributes',
  htmlUtils.formatAttributes,
  USE_INTERNAL
);
export const isValidAttributeName = /* @__PURE__ */ deprecate(
  'isValidAttributeName',
  htmlUtils.isValidAttributeName,
  USE_INTERNAL
);
export const validateNesting = /* @__PURE__ */ deprecate(
  'validateNesting',
  nestingRules.validateNesting,
  USE_INTERNAL
);
export const FORBIDDEN_CHILDREN = /* @__PURE__ */ deprecate(
  'FORBIDDEN_CHILDREN',
  nestingRules.FORBIDDEN_CHILDREN,
  USE_INTERNAL
);
export const HTMLNestingError = /* @__PURE__ */ deprecate(
  'HTMLNestingError',
  nestingRules.HTMLNestingError,
  USE_INTERNAL
);

// Measurement and streaming helpers
export const performanceMonitor = /* @__PURE__ */ deprecate(
  'performanceMonitor',
  performanceMonitorImpl,
  USE_MONITOR
);
export const streamingUtils = /* @__PURE__ */ deprecate(
  'streamingUtils',
  streamingUtilsImpl,
  USE_STREAM
);

// Default export: the same values under one object, itself deprecated in
// favour of named imports.
const coherent = {
  // Core rendering
  render,
  renderToStream,

  // Shadow DOM (client-side only)
  shadowDOM,

  // Component system
  createComponent,
  defineComponent,
  registerComponent,
  getComponent,
  getRegisteredComponents,
  lazy,
  isLazy,
  evaluateLazy,

  // Component lifecycle
  ComponentLifecycle,
  LIFECYCLE_PHASES,
  withLifecycle,
  createLifecycleHooks,
  useHooks,
  lifecycleUtils,

  // Object factory
  createElement,
  createTextNode,
  h,

  // Component cache
  ComponentCache,
  createComponentCache,
  memoize,

  // State management
  withState,
  withStateUtils,
  createStateManager,
  memo,

  // Error boundaries
  createErrorBoundary: errorBoundary.createErrorBoundary,
  createErrorFallback,
  withErrorBoundary,
  createAsyncErrorBoundary,
  GlobalErrorHandler,
  createGlobalErrorHandler,

  // Event system
  eventSystem,
  emit,
  emitSync,
  on,
  once,
  off,
  registerAction,
  handleAction,
  withEventBus,
  withEventState,

  // Utilities
  validateComponent,
  isCoherentObject,
  deepClone,
  escapeHtml: htmlUtils.escapeHtml,
  performanceMonitor,
  VERSION,
};

export default /* @__PURE__ */ deprecate(
  'The default export',
  coherent,
  USE_DEFAULT
);
