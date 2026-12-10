/**
 * Values that render inside children must render at the root too: the
 * input check rejected booleans, trusted-content markers and lazy() values
 * there ("Invalid component structure").
 */
import { describe, it, expect } from 'vitest';
import {
  render,
  renderToStream,
  dangerouslySetInnerContent,
  lazy,
} from '../src/index.js';

async function stream(tree) {
  let html = '';
  for await (const chunk of renderToStream(tree)) html += chunk;
  return html;
}

describe('root values', () => {
  it('renders booleans as nothing', async () => {
    expect(render(false)).toBe('');
    expect(render(true)).toBe('');
    expect(render([false, { p: 'a' }, true])).toBe('<p>a</p>');
    expect(await stream([false, { p: 'a' }])).toBe('<p>a</p>');
  });

  it('renders a trusted-content marker', async () => {
    const marker = dangerouslySetInnerContent('<b>x</b>');
    expect(render(marker)).toBe('<b>x</b>');
    expect(render([marker, { p: 'a' }])).toBe('<b>x</b><p>a</p>');
    expect(await stream(marker)).toBe('<b>x</b>');
  });

  it('renders a lazy() value', () => {
    expect(render(lazy(() => ({ p: 'lazy' })))).toBe('<p>lazy</p>');
  });

  it('still rejects what renders nowhere', () => {
    expect(() => render(Symbol('x'))).toThrow('Invalid component structure');
    expect(() => render({ 'not a tag': 1 })).toThrow(
      'Invalid component structure'
    );
  });
});
