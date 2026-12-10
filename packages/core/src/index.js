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

const USE = {
  component: 'Write the component as a function that returns a plain object.',
  lifecycle:
    'Server rendering has no lifecycle; mount behaviour belongs in @coherent.js/client.',
  state: 'Use @coherent.js/state.',
  memo: 'Use memo().',
  lazy: 'Put a function in the tree instead: render() calls it.',
  factory: "Write the plain object instead, e.g. { div: { text: 'Hi' } }.",
  boundary: 'Use createErrorBoundary().',
  events: 'Client-side events belong in @coherent.js/client.',
  shadowDOM: 'Browser code belongs in @coherent.js/client.',
  integration: 'Use the adapters in @coherent.js/integrations.',
  internal: 'It is an internal helper and has no public replacement.',
  monitor: 'Use the profiler in @coherent.js/devtools.',
  stream: 'Consume renderToStream() with for await or Readable.from().',
  default:
    "Use named imports, e.g. import { render } from '@coherent.js/core'.",
};

// Vue-like component class and registry
export const Component = deprecate(
  'Component',
  componentSystem.Component,
  USE.component
);
export const createComponent = deprecate(
  'createComponent',
  componentSystem.createComponent,
  USE.component
);
export const defineComponent = deprecate(
  'defineComponent',
  componentSystem.defineComponent,
  USE.component
);
export const registerComponent = deprecate(
  'registerComponent',
  componentSystem.registerComponent,
  USE.component
);
export const getComponent = deprecate(
  'getComponent',
  componentSystem.getComponent,
  USE.component
);
export const getRegisteredComponents = deprecate(
  'getRegisteredComponents',
  componentSystem.getRegisteredComponents,
  USE.component
);
export const createHOC = deprecate(
  'createHOC',
  componentSystem.createHOC,
  USE.component
);
export const hoc = deprecate('hoc', composition.hoc, USE.component);
export const compose = deprecate('compose', composition.compose, USE.component);
export const fp = deprecate(
  'fp',
  {
    /** Curried map: fp.map(fn)(array) */
    map(fn) {
      return (array) => array.map(fn);
    },
  },
  USE.component
);

// Lifecycle
export const ComponentLifecycle = deprecate(
  'ComponentLifecycle',
  lifecycle.ComponentLifecycle,
  USE.lifecycle
);
export const LIFECYCLE_PHASES = deprecate(
  'LIFECYCLE_PHASES',
  lifecycle.LIFECYCLE_PHASES,
  USE.lifecycle
);
export const withLifecycle = deprecate(
  'withLifecycle',
  lifecycle.withLifecycle,
  USE.lifecycle
);
export const createLifecycleHooks = deprecate(
  'createLifecycleHooks',
  lifecycle.createLifecycleHooks,
  USE.lifecycle
);
export const useHooks = deprecate(
  'useHooks',
  lifecycle.useHooks,
  USE.lifecycle
);
export const lifecycleUtils = deprecate(
  'lifecycleUtils',
  lifecycle.componentUtils,
  USE.lifecycle
);

// State
export const withState = deprecate(
  'withState',
  componentSystem.withState,
  USE.state
);
export const withStateUtils = deprecate(
  'withStateUtils',
  componentSystem.withStateUtils,
  USE.state
);
export const createStateManager = deprecate(
  'createStateManager',
  componentSystem.createStateManager,
  USE.state
);

// Memoization other than memo()
export const memoComponent = deprecate(
  'memoComponent',
  componentSystem.memoComponent,
  USE.memo
);
export const memoize = deprecate('memoize', componentCache.memoize, USE.memo);
export const ComponentCache = deprecate(
  'ComponentCache',
  componentCache.ComponentCache,
  USE.memo
);
export const createComponentCache = deprecate(
  'createComponentCache',
  componentCache.createComponentCache,
  USE.memo
);
export const cacheManager = deprecate(
  'cacheManager',
  cacheManagerModule.cacheManager,
  USE.memo
);
export const createCacheManager = deprecate(
  'createCacheManager',
  cacheManagerModule.createCacheManager,
  USE.memo
);

// Lazy values
export const lazy = deprecate('lazy', componentSystem.lazy, USE.lazy);
export const isLazy = deprecate('isLazy', componentSystem.isLazy, USE.lazy);
export const evaluateLazy = deprecate(
  'evaluateLazy',
  componentSystem.evaluateLazy,
  USE.lazy
);

// Element factory
export const createElement = deprecate(
  'createElement',
  objectFactory.createElement,
  USE.factory
);
export const createTextNode = deprecate(
  'createTextNode',
  objectFactory.createTextNode,
  USE.factory
);
export const h = deprecate('h', objectFactory.h, USE.factory);

// Error boundary variants
export const createErrorFallback = deprecate(
  'createErrorFallback',
  errorBoundary.createErrorFallback,
  USE.boundary
);
export const withErrorBoundary = deprecate(
  'withErrorBoundary',
  errorBoundary.withErrorBoundary,
  USE.boundary
);
export const createAsyncErrorBoundary = deprecate(
  'createAsyncErrorBoundary',
  errorBoundary.createAsyncErrorBoundary,
  USE.boundary
);
export const GlobalErrorHandler = deprecate(
  'GlobalErrorHandler',
  errorBoundary.GlobalErrorHandler,
  USE.boundary
);
export const createGlobalErrorHandler = deprecate(
  'createGlobalErrorHandler',
  errorBoundary.createGlobalErrorHandler,
  USE.boundary
);

// Event system
export const eventSystem = deprecate('eventSystem', events.default, USE.events);
export const EventBus = deprecate('EventBus', events.EventBus, USE.events);
export const createEventBus = deprecate(
  'createEventBus',
  events.createEventBus,
  USE.events
);
export const globalEventBus = deprecate(
  'globalEventBus',
  events.globalEventBus,
  USE.events
);
export const emit = deprecate('emit', events.emit, USE.events);
export const emitSync = deprecate('emitSync', events.emitSync, USE.events);
export const on = deprecate('on', events.on, USE.events);
export const once = deprecate('once', events.once, USE.events);
export const off = deprecate('off', events.off, USE.events);
export const registerAction = deprecate(
  'registerAction',
  events.registerAction,
  USE.events
);
export const handleAction = deprecate(
  'handleAction',
  events.handleAction,
  USE.events
);
export const DOMEventIntegration = deprecate(
  'DOMEventIntegration',
  events.DOMEventIntegration,
  USE.events
);
export const globalDOMIntegration = deprecate(
  'globalDOMIntegration',
  events.globalDOMIntegration,
  USE.events
);
export const initializeDOMIntegration = deprecate(
  'initializeDOMIntegration',
  events.initializeDOMIntegration,
  USE.events
);
export const withEventBus = deprecate(
  'withEventBus',
  events.withEventBus,
  USE.events
);
export const withEventState = deprecate(
  'withEventState',
  events.withEventState,
  USE.events
);
export const createActionHandlers = deprecate(
  'createActionHandlers',
  events.createActionHandlers,
  USE.events
);
export const createEventHandlers = deprecate(
  'createEventHandlers',
  events.createEventHandlers,
  USE.events
);
export const createEventComponent = deprecate(
  'createEventComponent',
  events.createEventComponent,
  USE.events
);

// Shadow DOM
export const shadowDOM = deprecate('shadowDOM', shadowDOMModule, USE.shadowDOM);

// Framework integration helpers
export const renderWithMonitoring = deprecate(
  'renderWithMonitoring',
  renderUtils.renderWithMonitoring,
  USE.integration
);
export const renderWithTemplate = deprecate(
  'renderWithTemplate',
  renderUtils.renderWithTemplate,
  USE.integration
);
export const renderComponentFactory = deprecate(
  'renderComponentFactory',
  renderUtils.renderComponentFactory,
  USE.integration
);
export const isCoherentComponent = deprecate(
  'isCoherentComponent',
  renderUtils.isCoherentComponent,
  USE.integration
);
export const createErrorResponse = deprecate(
  'createErrorResponse',
  renderUtils.createErrorResponse,
  USE.integration
);
export const isPeerDependencyAvailable = deprecate(
  'isPeerDependencyAvailable',
  dependencyUtils.isPeerDependencyAvailable,
  USE.integration
);
export const importPeerDependency = deprecate(
  'importPeerDependency',
  dependencyUtils.importPeerDependency,
  USE.integration
);
export const createLazyIntegration = deprecate(
  'createLazyIntegration',
  dependencyUtils.createLazyIntegration,
  USE.integration
);
export const checkPeerDependencies = deprecate(
  'checkPeerDependencies',
  dependencyUtils.checkPeerDependencies,
  USE.integration
);

// Tree and HTML internals
export const isCoherentObject = deprecate(
  'isCoherentObject',
  isCoherentObjectImpl,
  USE.internal
);
export const deepClone = deprecate(
  'deepClone',
  deepCloneImpl,
  'Use structuredClone().'
);
export const hasChildren = deprecate(
  'hasChildren',
  objectUtils.hasChildren,
  USE.internal
);
export const normalizeChildren = deprecate(
  'normalizeChildren',
  objectUtils.normalizeChildren,
  USE.internal
);
export const isVoidElement = deprecate(
  'isVoidElement',
  htmlUtils.isVoidElement,
  USE.internal
);
export const formatAttributes = deprecate(
  'formatAttributes',
  htmlUtils.formatAttributes,
  USE.internal
);
export const isValidAttributeName = deprecate(
  'isValidAttributeName',
  htmlUtils.isValidAttributeName,
  USE.internal
);
export const validateNesting = deprecate(
  'validateNesting',
  nestingRules.validateNesting,
  USE.internal
);
export const FORBIDDEN_CHILDREN = deprecate(
  'FORBIDDEN_CHILDREN',
  nestingRules.FORBIDDEN_CHILDREN,
  USE.internal
);
export const HTMLNestingError = deprecate(
  'HTMLNestingError',
  nestingRules.HTMLNestingError,
  USE.internal
);

// Measurement and streaming helpers
export const performanceMonitor = deprecate(
  'performanceMonitor',
  performanceMonitorImpl,
  USE.monitor
);
export const streamingUtils = deprecate(
  'streamingUtils',
  streamingUtilsImpl,
  USE.stream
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

export default deprecate('The default export', coherent, USE.default);
