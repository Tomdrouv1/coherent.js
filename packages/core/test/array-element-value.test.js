import { describe, it, expect } from 'vitest';
import { render, renderToStream } from '../src/index.js';

async function streamed(tree) {
  let html = '';
  for await (const chunk of renderToStream(tree)) html += chunk;
  return html;
}

describe('an array as an element value', () => {
  const tree = { ul: { children: [{ li: [{ code: 'x' }, ': d'] }] } };

  it('throws instead of rendering the indexes as attributes', () => {
    expect(() => render(tree)).toThrow(
      /<li> has an array as its value: put child nodes under "children"/
    );
  });

  it('names where it is in the tree', () => {
    expect(() => render(tree)).toThrow(
      expect.objectContaining({
        context: expect.objectContaining({ path: 'root.ul.children[0].li' }),
      })
    );
  });

  it('throws in untrusted renders too', () => {
    expect(() => render({ p: ['a', 'b'] }, { untrusted: true })).toThrow(
      /<p> has an array/
    );
  });

  it('throws when streamed', async () => {
    await expect(streamed(tree)).rejects.toThrow(/<li> has an array/);
  });

  it('still renders the children form', () => {
    expect(render({ li: { children: [{ code: 'x' }, ': d'] } })).toBe(
      '<li><code>x</code>: d</li>'
    );
  });
});
