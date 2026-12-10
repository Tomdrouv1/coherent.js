/**
 * Type tests for @coherent.js/client/partial.
 */

import { expectTypeOf } from 'expect-type';
import {
  PARTIAL_HEADER,
  applyPartials,
  createPartialSplitter,
  enablePartials,
  fetchPartial,
  morph,
  type PartialResult,
} from '@coherent.js/client/partial';

expectTypeOf(PARTIAL_HEADER).toEqualTypeOf<'Coherent-Partial'>();
expectTypeOf(
  applyPartials('<template></template>')
).toEqualTypeOf<PartialResult>();
expectTypeOf(
  fetchPartial('/x', { method: 'POST' })
).resolves.toEqualTypeOf<PartialResult>();
expectTypeOf(enablePartials({ root: document })).toEqualTypeOf<() => void>();
expectTypeOf(morph(document.body, document.body)).toEqualTypeOf<Element>();
expectTypeOf(createPartialSplitter(() => {}).push)
  .parameter(0)
  .toBeString();

// @ts-expect-error a selector is not an options object
enablePartials('#root');
