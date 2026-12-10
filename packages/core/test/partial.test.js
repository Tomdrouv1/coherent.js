import { describe, it, expect } from 'vitest';
import {
  render,
  renderToStream,
  partial,
  isPartialRequest,
  renderPartialStream,
  PARTIAL_HEADER,
} from '../src/index.js';

describe('partial()', () => {
  it('is a plain Coherent <template> node naming its target and swap', () => {
    expect(partial('count', { span: { text: '3' } })).toEqual({
      template: {
        key: 'count',
        'data-coherent-target': 'count',
        'data-coherent-swap': 'morph',
        children: [{ span: { text: '3' } }],
      },
    });
  });

  it('renders with render() and renderToStream(), escaped as usual', async () => {
    const parts = [
      partial('count', { span: { text: '<3>' } }),
      partial('items', { li: { text: 'x' } }, { swap: 'append' }),
    ];
    const html = render(parts);
    expect(html).toBe(
      '<template data-coherent-target="count" data-coherent-swap="morph"><span>&lt;3&gt;</span></template>' +
        '<template data-coherent-target="items" data-coherent-swap="append"><li>x</li></template>'
    );

    let streamed = '';
    for await (const chunk of renderToStream(parts)) streamed += chunk;
    expect(streamed).toBe(html);
  });

  it('escapes the target id in the attribute', () => {
    expect(render(partial('a"b', null))).toContain(
      'data-coherent-target="a&quot;b"'
    );
  });

  it('drops content for remove', () => {
    expect(
      render(partial('row-1', { p: { text: 'x' } }, { swap: 'remove' }))
    ).toBe(
      '<template data-coherent-target="row-1" data-coherent-swap="remove"></template>'
    );
  });

  it('rejects a selector, an empty id and an unknown swap', () => {
    expect(() => partial('#count')).toThrow(/without "#"/);
    expect(() => partial('')).toThrow(TypeError);
    expect(() => partial('count', null, { swap: 'outerHTML' })).toThrow(
      /unknown swap/
    );
  });
});

describe('isPartialRequest()', () => {
  it('reads Node, Fetch and plain headers', () => {
    expect(PARTIAL_HEADER).toBe('coherent-partial');
    expect(isPartialRequest({ headers: { 'coherent-partial': '1' } })).toBe(
      true
    );
    expect(isPartialRequest({ headers: { 'Coherent-Partial': '1' } })).toBe(
      true
    );
    expect(
      isPartialRequest(
        new Request('http://x/', { headers: { 'Coherent-Partial': '1' } })
      )
    ).toBe(true);
    expect(isPartialRequest(new Headers({ 'coherent-partial': 'true' }))).toBe(
      true
    );
    expect(isPartialRequest({ 'coherent-partial': ['1'] })).toBe(true);
  });

  it('is false without the header or with a false value', () => {
    expect(isPartialRequest({ headers: {} })).toBe(false);
    expect(isPartialRequest({ headers: { 'coherent-partial': '0' } })).toBe(
      false
    );
    expect(isPartialRequest(new Request('http://x/'))).toBe(false);
    expect(isPartialRequest(null)).toBe(false);
  });
});

describe('renderPartialStream()', () => {
  const later = (ms, value) =>
    new Promise((resolve) => setTimeout(() => resolve(value), ms));

  it('yields each partial as it settles, not in list order', async () => {
    const out = [];
    for await (const html of renderPartialStream([
      later(30, partial('slow', { p: { text: 'slow' } })),
      partial('now', { p: { text: 'now' } }),
      later(5, partial('soon', { p: { text: 'soon' } })),
    ])) {
      out.push(html.match(/data-coherent-target="(\w+)"/)[1]);
    }
    expect(out).toEqual(['now', 'soon', 'slow']);
  });

  it('ends with the error of a rejected item, after the ones before it', async () => {
    const out = [];
    const run = async () => {
      for await (const html of renderPartialStream([
        partial('a', 'a'),
        later(5, null).then(() => {
          throw new Error('boom');
        }),
        later(50, partial('b', 'b')),
      ])) {
        out.push(html);
      }
    };
    await expect(run()).rejects.toThrow('boom');
    expect(out).toHaveLength(1);
  });
});
