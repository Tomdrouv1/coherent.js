/**
 * Type tests for the node types generated from schema/coherent-node.schema.json.
 *
 * Json* types must accept exactly JSON trees; the runtime types must keep
 * accepting everything render() handles from JavaScript.
 *
 * Run with: pnpm --filter @coherent.js/core run typecheck
 */

import { expectTypeOf } from 'vitest';
import {
  render,
  dangerouslySetInnerContent,
  type CoherentNode,
  type CoherentElement,
  type ElementProps,
  type JsonCoherentNode,
  type JsonElementProps,
  type Primitive,
  type HTMLAttributes,
} from '@coherent.js/core';

// ---------------------------------------------------------------------------
// JSON trees
// ---------------------------------------------------------------------------

const page: JsonCoherentNode = {
  main: {
    className: ['page', { wide: true }, false, null],
    style: { marginTop: 4, color: 'red' },
    'data-id': 42,
    'aria-hidden': false,
    children: [
      { h1: 'Title' },
      { p: { text: 'Body', key: 'p1' } },
      'loose text',
      7,
      null,
      [{ br: null }],
    ],
  },
};

// A JSON tree renders as is.
expectTypeOf(render(page)).toBeString();
expectTypeOf<JsonCoherentNode>().toMatchTypeOf<CoherentNode>();
expectTypeOf<JsonElementProps>().toMatchTypeOf<ElementProps>();

// @ts-expect-error functions aren't JSON
const jsonFn: JsonCoherentNode = { div: () => 'x' };
// @ts-expect-error neither are function attributes
const jsonHandler: JsonCoherentNode = { button: { onclick: () => {} } };
// @ts-expect-error undefined isn't JSON
const jsonUndefined: JsonCoherentNode = undefined;
// @ts-expect-error class objects map names to booleans
const jsonClassObject: JsonCoherentNode = { div: { className: { a: 1 } } };
// @ts-expect-error attribute values are scalars
const jsonObjectAttr: JsonCoherentNode = { div: { title: { a: 1 } } };
// @ts-expect-error children are nodes
const jsonBadChild: JsonElementProps = { children: [Symbol('x')] };

// ---------------------------------------------------------------------------
// Runtime trees: what the hand-written types accepted before stays accepted
// ---------------------------------------------------------------------------

const items = ['a', 'b'];
const isOpen = (items.length > 1) as boolean;
const count = items.length;
const Header = () => ({ header: { text: 'Hi' } });

const runtime: CoherentNode = {
  div: {
    className: { open: isOpen, many: count },
    class: ['x', undefined],
    style: { width: undefined, height: 10 },
    onClick: (_event: unknown) => {},
    onSubmit: 'return false',
    'data-computed': () => 'computed',
    children: [
      Header,
      isOpen && { span: 'open' },
      count && { b: count },
      items.map((item) => ({ li: { key: item, text: item } })),
      { p: { text: () => 'lazy text' } },
      { div: { html: dangerouslySetInnerContent('<b>ok</b>') } },
      undefined,
      () => null,
    ],
  },
};
expectTypeOf(render(runtime)).toBeString();

const permissive: CoherentElement = { 'my-widget': { anyProp: 'value' } };
expectTypeOf(permissive).toMatchTypeOf<CoherentNode>();

// Readonly arrays (`as const`) are accepted.
const frozen = [{ li: 'a' }, { li: 'b' }] as const;
expectTypeOf(frozen).toMatchTypeOf<CoherentNode>();

// Compatibility aliases.
expectTypeOf<undefined>().toMatchTypeOf<Primitive>();
expectTypeOf<HTMLAttributes>().toEqualTypeOf<ElementProps>();

// @ts-expect-error a symbol is not a node
const badNode: CoherentNode = Symbol('x');
// @ts-expect-error typed attributes keep their type
const badId: CoherentNode = { div: { id: 5 } };

export {
  jsonFn,
  jsonHandler,
  jsonUndefined,
  jsonClassObject,
  jsonObjectAttr,
  jsonBadChild,
  badNode,
  badId,
};
