/**
 * Type tests for the @coherent.js/core 3.0 public API.
 *
 * Run with: pnpm --filter @coherent.js/core run typecheck
 */

import { expectTypeOf } from 'vitest';
import {
  render,
  renderToStream,
  renderPartialStream,
  partial,
  isPartialRequest,
  PARTIAL_HEADER,
  escapeHtml,
  validateComponent,
  dangerouslySetInnerContent,
  isTrustedContent,
  untrusted,
  createErrorBoundary,
  memo,
  VERSION,
} from '@coherent.js/core';
import type {
  CoherentNode,
  CoherentElement,
  StrictCoherentElement,
  RenderOptions,
  RenderCache,
  CoherentComponent,
  TrustedContent,
  UntrustedTree,
} from '@coherent.js/core';

// ============================================================================
// render
// ============================================================================

expectTypeOf(render).returns.toBeString();
expectTypeOf(render).parameter(0).toMatchTypeOf<CoherentNode>();

const options: RenderOptions = {
  enableCache: true,
  minify: false,
  maxDepth: 100,
  cacheTTL: 60000,
  enableMonitoring: true,
  scoped: false,
  encapsulate: false,
};
expectTypeOf(render).toBeCallableWith({ div: { text: 'test' } }, options);

// @ts-expect-error - cacheSize was ignored in 2.x and is gone in 3.0
const removedOption: RenderOptions = { cacheSize: 10 };

const strictElement: StrictCoherentElement = { div: { text: 'strict' } };
expectTypeOf(render).toBeCallableWith(strictElement);
const permissiveElement: CoherentElement = { div: { anyProp: 'value' } };
expectTypeOf(render).toBeCallableWith(permissiveElement);
expectTypeOf(render).toBeCallableWith([{ div: {} }, { span: {} }]);
expectTypeOf(render).toBeCallableWith(null);
expectTypeOf(render).toBeCallableWith(undefined);
expectTypeOf(render).toBeCallableWith('text');
expectTypeOf(render).toBeCallableWith(42);

// Any { get, set } object is a render cache
const store = new Map<string, string>();
const cache: RenderCache = {
  get: (key) => store.get(key) ?? null,
  set: (key, html) => void store.set(key, html),
};
render({ div: { text: 'x' } }, { enableCache: true, cache });

// ============================================================================
// Streaming and partials
// ============================================================================

expectTypeOf(renderToStream({ div: {} })).toMatchTypeOf<
  AsyncGenerator<string, void, undefined>
>();
const cart = partial('cart', { ul: { children: [] } });
expectTypeOf(renderPartialStream([cart, Promise.resolve(cart)])).toMatchTypeOf<
  AsyncGenerator<string, void, undefined>
>();
expectTypeOf(PARTIAL_HEADER).toEqualTypeOf<'coherent-partial'>();
expectTypeOf(isPartialRequest).returns.toBeBoolean();

// ============================================================================
// Utilities
// ============================================================================

expectTypeOf(escapeHtml('<script>')).toBeString();
expectTypeOf(validateComponent({ div: {} })).toBeBoolean();
const trusted = dangerouslySetInnerContent('<b>ok</b>');
expectTypeOf(trusted).toMatchTypeOf<TrustedContent>();
const unknownValue: unknown = trusted;
if (isTrustedContent(unknownValue)) {
  expectTypeOf(unknownValue).toMatchTypeOf<TrustedContent>();
}
const answer: unknown = JSON.parse('{"p":"x"}');
expectTypeOf(untrusted(answer)).toMatchTypeOf<UntrustedTree>();
render({ main: { children: [{ h1: 'Answer' }, untrusted(answer)] } });
expectTypeOf(createErrorBoundary()).toMatchTypeOf<CoherentComponent>();
expectTypeOf(VERSION).toBeString();

const add = (a: number, b: number): number => a + b;
expectTypeOf(memo(add)).returns.toBeNumber();

// ============================================================================
// Removed in 3.0
// ============================================================================

// @ts-expect-error - withState left core in 3.0
import { withState } from '@coherent.js/core';

void options;
void removedOption;
void cache;
void withState;

// className accepts arrays and condition objects; handlers receive the event
render({
  button: {
    className: ['btn', false, null, { 'btn--active': true }],
    onClick: (event: unknown) => void event,
    text: 'Save',
  },
});
