/**
 * Type tests for components and memo().
 *
 * Run with: pnpm --filter @coherent.js/core run typecheck
 */

import { expectTypeOf } from 'vitest';
import type {
  CoherentComponent,
  ComponentProps,
  CoherentNode,
  MemoizedFunction,
  MemoOptions,
} from '@coherent.js/core';
import { memo, Island, render } from '@coherent.js/core';

// ============================================================================
// Component Function Types
// ============================================================================

// Basic component function type
interface MyProps extends ComponentProps {
  name: string;
  count?: number;
}

const MyComponent: CoherentComponent<MyProps> = (props) => ({
  div: { text: `${props?.name}: ${props?.count ?? 0}` },
});

// Props are correctly typed (including undefined for optional call)
expectTypeOf(MyComponent).parameter(0).toMatchTypeOf<MyProps | undefined>();

// Return type is CoherentNode
expectTypeOf(MyComponent).returns.toMatchTypeOf<CoherentNode>();

// Component with required children
interface LayoutProps extends ComponentProps {
  title: string;
  children: CoherentNode;
}

const Layout: CoherentComponent<LayoutProps> = (props) => ({
  div: {
    children: [{ h1: { text: props?.title ?? '' } }, props?.children],
  },
});

expectTypeOf(Layout).parameter(0).toMatchTypeOf<LayoutProps | undefined>();

// Component returning array
const ListItems: CoherentComponent<{ items: string[] }> = (props) =>
  (props?.items ?? []).map((item, i) => ({ li: { key: i, text: item } }));

expectTypeOf(ListItems).returns.toMatchTypeOf<CoherentNode>();

// Component returning null
const ConditionalComponent: CoherentComponent<{ show: boolean }> = (props) =>
  props?.show ? { div: { text: 'Visible' } } : null;

expectTypeOf(ConditionalComponent).returns.toMatchTypeOf<CoherentNode>();

// Component with displayName
const NamedComponent: CoherentComponent = () => ({ div: {} });
NamedComponent.displayName = 'NamedComponent';
expectTypeOf(NamedComponent.displayName).toBeString();

// ============================================================================
// memo Types
// ============================================================================

// memo wraps a function
const expensiveFn = (x: number): number => x * 2;
const memoized = memo(expensiveFn);

// Return type is original function plus cache methods
expectTypeOf(memoized).toBeCallableWith(5);
expectTypeOf(memoized).returns.toBeNumber();
expectTypeOf(memoized.cache).toMatchTypeOf<Map<string, unknown>>();
expectTypeOf(memoized.clear).toBeFunction();
expectTypeOf(memoized.has).toBeCallableWith('key');
expectTypeOf(memoized.size).returns.toBeNumber();
expectTypeOf(memoized.delete).toBeCallableWith('key');
expectTypeOf(memoized.refresh).toBeCallableWith(5);

// memo with options
const memoOptions: MemoOptions = {
  strategy: 'lru',
  maxSize: 100,
  ttl: 60000,
  keyFn: (...args) => JSON.stringify(args),
  stats: true,
  debug: false,
  onHit: (key, value, args) => console.log('Hit:', key),
  onMiss: (key, args) => console.log('Miss:', key),
  onEvict: (key, value) => console.log('Evict:', key),
};

const memoizedWithOptions = memo(expensiveFn, memoOptions);

// memo(fn, keyFn): the original signature
const memoizedByKey = memo(
  (props: { id: number }) => ({ div: { text: String(props.id) } }),
  (props) => String(props.id)
);
expectTypeOf(memoizedByKey).toBeCallableWith({ id: 1 });

// @ts-expect-error - comparison options were never implemented
memo(expensiveFn, { shallow: true });
expectTypeOf(memoizedWithOptions).toBeCallableWith(5);

// MemoizedFunction type properties
type MemoizedExpensive = MemoizedFunction<typeof expensiveFn>;
expectTypeOf<MemoizedExpensive>().toHaveProperty('cache');
expectTypeOf<MemoizedExpensive>().toHaveProperty('clear');
expectTypeOf<MemoizedExpensive>().toHaveProperty('delete');
expectTypeOf<MemoizedExpensive>().toHaveProperty('has');
expectTypeOf<MemoizedExpensive>().toHaveProperty('size');
expectTypeOf<MemoizedExpensive>().toHaveProperty('refresh');

// ============================================================================
// Island
// ============================================================================

const Counter = (props?: { start: number }) => ({
  button: { text: String(props?.start ?? 0) },
});
const CounterIsland = Island(Counter);
expectTypeOf(CounterIsland).toMatchTypeOf<
  CoherentComponent<{ start: number }>
>();
expectTypeOf(render(CounterIsland({ start: 1 }))).toBeString();

void memoizedWithOptions;
