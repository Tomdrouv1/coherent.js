import { describe, it, expect } from 'vitest';
import { render } from '../src/index.js';

describe('async components and lazy values', () => {
  it('rejects a Promise child with an explicit error', () => {
    const AsyncWidget = async () => ({ p: { text: 'loaded' } });

    // It used to render <div></div>.
    expect(() => render({ div: { children: [AsyncWidget] } })).toThrow(
      /Cannot render a Promise at root\.div\.children\[0\]/
    );
    expect(() =>
      render({ div: { children: [Promise.resolve({ p: 'x' })] } })
    ).toThrow(/render\(\) is synchronous/);
  });

  it('rejects an async component passed to render()', () => {
    expect(() => render(async () => ({ p: 'x' }))).toThrow(
      /Cannot render a Promise/
    );
  });
});

describe('function components', () => {
  it('are called without arguments, whatever their arity', () => {
    // A function declaring a parameter used to get a render callback.
    expect(
      render({ div: { children: [(arg) => ({ p: { text: typeof arg } })] } })
    ).toBe('<div><p>undefined</p></div>');
  });
});
