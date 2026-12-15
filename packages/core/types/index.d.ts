/**
 * Coherent.js Core Types
 * TypeScript definitions for the core Coherent.js framework
 *
 * @version 1.0.0-beta.1
 */

// Re-export strict element types.
export * from './elements.js';

// ============================================================================
// Node Types
// ============================================================================
//
// The tree types (CoherentNode, CoherentElement, ElementProps, ...) are
// generated from schema/coherent-node.schema.json: edit the schema, or
// runtime.d.ts for JavaScript-only values, then run `pnpm types:generate`.

export * from './node.generated.js';
export type {
  RuntimeCoherentNode,
  RuntimeElementValue,
  RuntimeAttributeValue,
  RuntimeTextContent,
  RuntimeHtmlContent,
  RuntimeClassValue,
  RuntimeStyleValue,
} from './runtime.js';
import type { CoherentNode, CoherentElement, ElementProps, Scalar, TextContent } from './node.generated.js';

/** Primitive values that can be rendered as HTML */
export type Primitive = Scalar | undefined;

/**
 * Attributes of an element.
 * @deprecated Use ElementProps: attributes and content share one object.
 */
export type HTMLAttributes = ElementProps;

/** Text-only element for simple content */
export interface TextElement {
  text: TextContent;
}

/** Props passed to a component function */
export interface ComponentProps {
  [key: string]: any;
  children?: CoherentNode | CoherentNode[];
}

/** A functional component */
export interface CoherentComponent<P extends ComponentProps = ComponentProps> {
  (props?: P, ...rest: any[]): CoherentNode;
  displayName?: string;
}

/** Memoization options */
export interface MemoOptions {
  /**
   * 'lru' (default) and 'ttl' keep at most `maxSize` entries; 'simple' is an
   * unbounded Map; 'weak' keys on the identity of the first argument.
   */
  strategy?: 'lru' | 'ttl' | 'weak' | 'simple';
  maxSize?: number;
  /** Entry lifetime in milliseconds (default 5000 with the 'ttl' strategy). */
  ttl?: number;
  keyFn?: (...args: any[]) => string;
  keySerializer?: (value: any) => string;
  onHit?: (key: string, value: any, args: any[]) => void;
  onMiss?: (key: string, args: any[]) => void;
  onEvict?: (key: string, value: any) => void;
  stats?: boolean;
  debug?: boolean;
}

/** Memoized function with utilities */
export type MemoizedFunction<T extends (...args: any[]) => any> = T & {
  cache: Map<string, any>;
  clear(): void;
  delete(key: string): boolean;
  has(key: string): boolean;
  size(): number;
  refresh(...args: Parameters<T>): ReturnType<T>;
  stats?(): { hits: number; misses: number; evictions: number };
  resetStats?(): void;
};

// ============================================================================
// Core Functions
// ============================================================================

/** Render options for `render(component, options)` */
export interface RenderOptions {
  /**
   * Cache the HTML of whole renders, keyed on the full component tree.
   * Off by default; trees containing functions are never cached.
   */
  enableCache?: boolean;
  /** Cache to use instead of the shared in-memory one. */
  cache?: RenderCache;
  enableMonitoring?: boolean;
  minify?: boolean;
  maxDepth?: number;
  /** Time-to-live in milliseconds for cache entries this render adds. */
  cacheTTL?: number;
  /**
   * Called when a function component throws. Its return value is rendered in
   * place of the component (`null` omits it). Without it, the error
   * propagates out of render().
   */
  onError?: (error: unknown, info: { path: string }) => CoherentNode;
  /**
   * The tree is data (parsed JSON, user input, a model's output). Throws
   * instead of rendering `html`, `on*` attributes, function components or
   * values, trusted content, URLs other than http, https, mailto, tel or
   * relative, `srcdoc`, directive attributes that client libraries run as
   * code (`x-*`, `v-*`, `hx-*`, `@click`, `:href`, `data-coherent-*`...), forms (`form`
   * tags and the `form`, `formaction`... attributes, which post from the page's own origin),
   * and tags that run script or load other documents
   * (script, style, iframe, object, embed, base, link, meta, template...).
   */
  untrusted?: boolean;
  scoped?: boolean;
  encapsulate?: boolean;
}

/** Render a Coherent node to an HTML string */
export function render(component: CoherentNode, options?: RenderOptions): string;

export interface StreamOptions extends Omit<RenderOptions, 'enableCache' | 'cache' | 'cacheTTL' | 'minify'> {
  /** Approximate size of each yielded chunk in characters (default 8192). */
  chunkSize?: number;
}

/**
 * Stream a Coherent node as HTML chunks with the same output as render().
 * The event loop gets a turn after every chunk. Errors reject the iteration.
 *
 * @example
 * Readable.from(renderToStream(Page())).pipe(res);
 */
export function renderToStream(component: CoherentNode, options?: StreamOptions): AsyncGenerator<string, void, undefined>;

// ============================================================================
// Server-driven partial updates (applied by @coherent.js/client/partial)
// ============================================================================

/** How a partial updates its target element. */
export type PartialSwap = 'morph' | 'inner' | 'replace' | 'append' | 'prepend' | 'remove';

/**
 * A partial: a `<template>` naming its target id and swap. A type alias, not
 * an interface, so it stays assignable to CoherentNode.
 */
export type PartialNode = {
  template: {
    key: string;
    'data-coherent-target': string;
    'data-coherent-swap': PartialSwap;
    children: CoherentNode[];
  };
};

/** Request header the client sends with partial requests (lowercase). */
export const PARTIAL_HEADER: 'coherent-partial';

/**
 * Describe an update of the element with id `target` (no `#`). Render it, or
 * an array of them, with render() or renderToStream().
 *
 * @example
 * render([partial('count', { span: { text: '3' } }), partial('items', item, { swap: 'append' })]);
 */
export function partial(
  target: string,
  content?: CoherentNode,
  options?: { swap?: PartialSwap }
): PartialNode;

/**
 * Whether a request was sent by @coherent.js/client/partial. Accepts a Node
 * request, a Fetch Request, a Headers object or a plain headers object.
 */
export function isPartialRequest(
  requestOrHeaders:
    | { headers: Record<string, string | string[] | undefined> | { get(name: string): string | null } }
    | Record<string, string | string[] | undefined>
    | { get(name: string): string | null }
    | null
    | undefined
): boolean;

/**
 * Render partials as each one settles, so a slow one does not hold back the
 * others. A rejected item ends the stream with its error.
 */
export function renderPartialStream(
  items: Iterable<PartialNode | Promise<PartialNode>>,
  options?: RenderOptions
): AsyncGenerator<string, void, undefined>;

/** Memoization function */
export function memo<T extends (...args: any[]) => any>(
  fn: T,
  options?: MemoOptions | ((props: Parameters<T>[0]) => string)
): MemoizedFunction<T>;

/** Validate component structure */
export function validateComponent(obj: any, name?: string): boolean;

/**
 * Cache for whole renders (`render(tree, { enableCache: true, cache })`).
 * Any object with these two methods works, such as a wrapper around a Map
 * or Redis. Values are HTML strings.
 */
export interface RenderCache {
  /** Returns the cached HTML, or null when missing or expired. */
  get(key: string, type?: string): string | null | undefined;
  set(key: string, html: string, type?: string, metadata?: { ttlMs?: number; [key: string]: any }): void;
}

// ============================================================================
// HTML Utilities
// ============================================================================

/** Escape HTML special characters in text */
export function escapeHtml(text: string): string;

/**
 * A script node holding JSON (default type application/ld+json), with <, >,
 * &, U+2028 and U+2029 escaped so no value can end or derail the element.
 */
export function jsonScript(
  data: unknown,
  options?: { type?: string }
): { script: { type: string; text: string } };

/** Mark content as trusted so it is emitted without escaping */
export function dangerouslySetInnerContent(content: string): TrustedContent;

/** Content marked trusted by dangerouslySetInnerContent() (frozen, symbol-branded) */
export interface TrustedContent {
  readonly __html: string;
  readonly __trusted: true;
}

/**
 * Detect content marked by dangerouslySetInnerContent(). Markers carry a
 * symbol brand, so objects parsed from JSON are never trusted.
 */
export function isTrustedContent(value: unknown): value is TrustedContent;

/**
 * Render a subtree that is data (a model's answer, user input, JSON) with
 * the rules of `render(tree, { untrusted: true })` inside a trusted tree.
 * Place the marker where a child node goes.
 */
export function untrusted(tree: unknown): UntrustedTree;

/** A subtree wrapped with untrusted() (frozen, symbol-branded) */
export interface UntrustedTree {
  readonly tree: unknown;
  readonly [untrustedTreeBrand]: true;
}
declare const untrustedTreeBrand: unique symbol;

// ============================================================================
// Utility Types and Constants
// ============================================================================

/** Framework version */
export const VERSION: string;

// ============================================================================
// Error Boundaries
// ============================================================================

export interface ErrorBoundaryOptions {
  /** Rendered instead of the children when a render throws */
  fallback?: CoherentNode | ((error: Error, reset: () => void) => CoherentNode);
  /** Notified when a render throws */
  onError?: (error: Error, errorInfo: Record<string, unknown>) => void;
  /** Clear the error when any of these values change */
  resetKeys?: unknown[];
  [option: string]: unknown;
}

/** Wrap children so a render error shows a fallback instead of propagating. */
export function createErrorBoundary(options?: ErrorBoundaryOptions): CoherentComponent;

/** Mark a component as an interactive island for client-side hydration. */
export function Island<P extends ComponentProps = ComponentProps>(
  componentFn: (props?: P) => CoherentNode
): CoherentComponent<P>;
