import { describe, it, expect } from 'vitest';
import {
  render,
  renderToStream,
  untrusted,
  dangerouslySetInnerContent,
} from '../src/index.js';

async function streamed(tree, options) {
  let html = '';
  for await (const chunk of renderToStream(tree, options)) html += chunk;
  return html;
}

const page = (answer) => ({
  main: {
    children: [
      { h1: { html: '<em>Answer</em>' } },
      untrusted(answer),
      { footer: { onclick: 'track()', text: 'end' } },
    ],
  },
});

describe('untrusted(tree)', () => {
  it('renders a valid subtree like any other node', () => {
    expect(render(page({ p: { className: 'a', text: '<hi>' } }))).toBe(
      '<main><h1><em>Answer</em></h1><p class="a">&lt;hi&gt;</p>' +
        '<footer onclick="track()">end</footer></main>'
    );
  });

  it.each([
    ['raw html', { div: { html: '<img src=x onerror=alert(1)>' } }],
    ['an event handler attribute', { button: { onclick: 'steal()' } }],
    ['a script tag', { script: { text: 'alert(1)' } }],
    ['a form', { form: { action: '/logout', method: 'post' } }],
    ['a function', () => ({ p: 'x' })],
    ['trusted content', dangerouslySetInnerContent('<b>x</b>')],
  ])('refuses %s inside the subtree only', (_name, node) => {
    expect(() => render(page({ div: { children: [node] } }))).toThrow(
      /Untrusted render/
    );
  });

  it('applies the same rules when streamed', async () => {
    expect(await streamed(page({ p: 'ok' }))).toBe(render(page({ p: 'ok' })));
    await expect(streamed(page({ div: { html: '<b>x</b>' } }))).rejects.toThrow(
      /Untrusted render/
    );
  });

  it('streams a long subtree child by child with the rules on', async () => {
    const items = Array.from({ length: 20 }, (_, i) => ({ li: `item ${i}` }));
    const ok = { ul: { children: items } };
    expect(await streamed(untrusted(ok))).toBe(render(ok));
    const bad = { ul: { children: [...items, { li: { html: '<b>x</b>' } }] } };
    await expect(streamed(untrusted(bad))).rejects.toThrow(/Untrusted render/);
  });

  it('stays untrusted when nested in an untrusted render', () => {
    expect(() =>
      render([untrusted({ div: { html: 'x' } })], { untrusted: true })
    ).toThrow(/Untrusted render/);
  });

  it('cannot be forged from JSON', () => {
    const parsed = JSON.parse(JSON.stringify(untrusted({ p: 'x' })));
    expect(parsed).toEqual({});
    expect(render({ div: { children: [parsed] } })).toBe('<div></div>');
  });

  it('gives two subtrees their own cache entries', () => {
    expect(render([untrusted({ p: 'a' })], { enableCache: true })).toBe(
      '<p>a</p>'
    );
    expect(render([untrusted({ p: 'b' })], { enableCache: true })).toBe(
      '<p>b</p>'
    );
  });

  it('does not share a cache entry with the same tree unwrapped', () => {
    const tree = { div: { html: '<b>x</b>' } };
    expect(render(tree, { enableCache: true })).toBe('<div><b>x</b></div>');
    expect(() => render(untrusted(tree), { enableCache: true })).toThrow(
      /Untrusted render/
    );
  });

  it('is rendered, and scoped, in a scoped render', () => {
    expect(
      render(
        { div: { children: [untrusted({ p: { text: 'x' } })] } },
        { scoped: true }
      )
    ).toMatch(/^<div (coh-\w+)=""><p \1="">x<\/p><\/div>$/);
  });

  it('keeps its rules in a scoped render', () => {
    expect(() =>
      render(page({ div: { html: 'x' } }), { scoped: true })
    ).toThrow(/Untrusted render/);
  });

  it('throws when used as an element value instead of a child', () => {
    expect(() => render({ div: untrusted({ p: 'x' }) })).toThrow(
      /<div> has an untrusted\(\) subtree as its value/
    );
  });
});
