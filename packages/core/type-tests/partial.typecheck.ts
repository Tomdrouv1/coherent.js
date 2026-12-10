/**
 * Type tests for core's server-driven partial updates.
 */

import { expectTypeOf } from 'vitest';
import {
  partial,
  isPartialRequest,
  renderPartialStream,
  render,
  PARTIAL_HEADER,
  type PartialNode,
} from '@coherent.js/core';

const node = partial('count', { span: { text: '1' } });
expectTypeOf(node).toEqualTypeOf<PartialNode>();
expectTypeOf(
  partial('row', null, { swap: 'remove' })
).toEqualTypeOf<PartialNode>();
expectTypeOf(
  render([node, partial('list', 'x', { swap: 'append' })])
).toBeString();
expectTypeOf(
  isPartialRequest({ headers: { 'coherent-partial': '1' } })
).toBeBoolean();
expectTypeOf(isPartialRequest(new Headers())).toBeBoolean();
expectTypeOf(renderPartialStream([node, Promise.resolve(node)])).toEqualTypeOf<
  AsyncGenerator<string, void, undefined>
>();
expectTypeOf(PARTIAL_HEADER).toEqualTypeOf<'coherent-partial'>();

// @ts-expect-error unknown swap
partial('count', null, { swap: 'outerHTML' });
