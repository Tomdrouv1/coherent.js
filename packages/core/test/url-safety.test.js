/**
 * Script URLs and the untrusted render mode
 *
 * `{ a: { href: 'javascript:alert(1)' } }` used to render as given, so any
 * URL that came from request data was an XSS on click. Every render now drops
 * javascript:/vbscript: URLs, and `untrusted: true` refuses everything a tree
 * built from data (JSON, user input, a model's output) can only have been
 * planted with.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, dangerouslySetInnerContent } from '../src/index.js';
import { createCacheManager } from '../src/performance/cache-manager.js';
import { renderToStream } from '../src/rendering/html-renderer.js';
import { urlScheme } from '../src/core/html-utils.js';

async function streamToString(component, options) {
  let html = '';
  for await (const chunk of renderToStream(component, options)) {
    html += chunk;
  }
  return html;
}

describe('urlScheme', () => {
  it('reads the scheme as a browser does', () => {
    expect(urlScheme('https://example.com')).toBe('https');
    expect(urlScheme('JavaScript:alert(1)')).toBe('javascript');
    expect(urlScheme('\n java\tscript:alert(1)')).toBe('javascript');
    expect(urlScheme('\u0000javascript:alert(1)')).toBe('javascript');
    expect(urlScheme('/path/javascript:x')).toBe(null);
    expect(urlScheme('#top')).toBe(null);
    expect(urlScheme('page?a=b:c')).toBe(null);
  });
});

describe('script URLs in every render', () => {
  let warn;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  it.each([
    ['a', 'href'],
    ['img', 'src'],
    ['iframe', 'src'],
    ['form', 'action'],
    ['button', 'formaction'],
    ['use', 'xlink:href'],
    ['video', 'poster'],
    ['blockquote', 'cite'],
  ])('drops a javascript: URL in <%s %s>', (tag, attribute) => {
    const html = render({ [tag]: { [attribute]: 'javascript:alert(1)' } });
    expect(html).not.toContain('javascript');
    expect(html).not.toContain(`${attribute}=`);
  });

  it.each([
    'JAVASCRIPT:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    '\u0001javascript:alert(1)',
    'vbscript:msgbox(1)',
  ])('catches the obfuscated form %j', (href) => {
    expect(render({ a: { href, text: 'x' } })).toBe('<a>x</a>');
  });

  it('keeps the rest of the element', () => {
    expect(
      render({
        a: { href: 'javascript:void(0)', className: 'btn', text: 'Go' },
      })
    ).toBe('<a class="btn">Go</a>');
  });

  it('keeps safe URLs as before', () => {
    expect(render({ a: { href: 'https://example.com/?q=1&r=2' } })).toBe(
      '<a href="https://example.com/?q=1&amp;r=2"></a>'
    );
    expect(render({ a: { href: '/docs#intro' } })).toBe(
      '<a href="/docs#intro"></a>'
    );
    expect(render({ img: { src: 'data:image/png;base64,AAAA' } })).toBe(
      '<img src="data:image/png;base64,AAAA">'
    );
  });

  it('leaves non-URL attributes alone', () => {
    expect(render({ div: { title: 'javascript: the good parts' } })).toBe(
      '<div title="javascript: the good parts"></div>'
    );
  });

  it('keeps a script URL the author marked as trusted, escaped', () => {
    const href = dangerouslySetInnerContent('javascript:go("a")');
    expect(render({ a: { href } })).toBe(
      '<a href="javascript:go(&quot;a&quot;)"></a>'
    );
  });

  it('drops script URLs returned by function values', () => {
    expect(render({ a: { href: () => 'javascript:alert(1)' } })).toBe(
      '<a></a>'
    );
  });

  it('streams the same output', async () => {
    const tree = {
      ul: {
        children: Array.from({ length: 10 }, (_, i) => ({
          li: {
            children: [{ a: { href: 'javascript:alert(1)', text: `${i}` } }],
          },
        })),
      },
    };
    expect(await streamToString(tree)).toBe(render(tree));
  });
});

describe('render(tree, { untrusted: true })', () => {
  const safe = {
    article: {
      className: 'card',
      children: [
        { h2: { text: '<b>Title</b>' } },
        { a: { href: 'https://example.com', text: 'Link' } },
        { a: { href: 'mailto:hi@example.com', text: 'Mail' } },
        { a: { href: '/relative', text: 'Rel' } },
        { img: { src: '/a.png', srcset: '/a.png 1x, /a@2x.png 2x', alt: '' } },
        { p: { style: { color: 'red' }, 'data-id': '7', text: 'Body' } },
        {
          svg: {
            children: [{ use: { 'xlink:href': '#icon', 'xml:lang': 'en' } }],
          },
        },
      ],
    },
  };

  it('renders a plain data tree exactly like a normal render', () => {
    expect(render(safe, { untrusted: true })).toBe(render(safe));
  });

  it('works on a tree straight from JSON', () => {
    const tree = JSON.parse(JSON.stringify(safe));
    expect(render(tree, { untrusted: true })).toBe(render(safe));
  });

  it.each([
    ['raw html', { div: { html: '<img src=x onerror=alert(1)>' } }, /"html"/],
    ['string event handler', { div: { onclick: 'alert(1)' } }, /onclick/],
    [
      'mixed-case event handler',
      { div: { OnMouseOver: 'alert(1)' } },
      /OnMouseOver/,
    ],
    ['function handler', { button: { onclick: () => {} } }, /onclick/],
    ['function value', { div: { title: () => 'x' } }, /function value/],
    [
      'function component',
      { div: { children: [() => ({ p: 'x' })] } },
      /function components/,
    ],
    ['function element', { div: () => ({ text: 'x' }) }, /function components/],
    ['function text', { p: { text: () => 'x' } }, /plain text/],
    [
      'trusted child',
      { div: { children: [dangerouslySetInnerContent('<b>x</b>')] } },
      /trusted content/,
    ],
    [
      'trusted text',
      { div: { text: dangerouslySetInnerContent('<b>x</b>') } },
      /trusted content|plain text/,
    ],
    [
      'trusted attribute',
      { a: { href: dangerouslySetInnerContent('/x') } },
      /trusted content/,
    ],
    ['javascript URL', { a: { href: 'javascript:alert(1)' } }, /"javascript:"/],
    [
      'data URL',
      { a: { href: 'data:text/html,<script>alert(1)</script>' } },
      /"data:"/,
    ],
    ['custom scheme', { a: { href: 'intent://x' } }, /"intent:"/],
    [
      'srcset script URL',
      { img: { srcset: '/a.png 1x, javascript:alert(1) 2x' } },
      /srcset/,
    ],
    ['srcdoc', { div: { srcdoc: '<script>alert(1)</script>' } }, /srcdoc/],
    ['Alpine x-on', { button: { 'x-on:click': 'alert(1)' } }, /directive/],
    ['Alpine x-html', { div: { 'x-html': 'payload' } }, /directive/],
    ['Alpine @click', { button: { '@click': 'alert(1)' } }, /directive/],
    ['bound :href', { a: { ':href': 'payload' } }, /directive/],
    ['Vue v-html', { div: { 'v-html': 'payload' } }, /directive/],
    [
      'htmx hx-get',
      { div: { 'hx-get': '/x', 'hx-trigger': 'load' } },
      /directive/,
    ],
    [
      'htmx data-hx-on',
      { div: { 'data-hx-on:click': 'alert(1)' } },
      /directive/,
    ],
    [
      'Coherent handler id',
      { button: { 'data-coherent-click': 'h1' } },
      /directive/,
    ],
    ['hydration state', { div: { 'data-state': '{}' } }, /directive/],
    ['script tag', { script: { text: 'alert(1)' } }, '<script> is not allowed'],
    ['style tag', { style: { text: 'body{}' } }, '<style> is not allowed'],
    [
      'iframe',
      { iframe: { src: 'https://example.com' } },
      '<iframe> is not allowed',
    ],
    [
      'base',
      { base: { href: 'https://evil.example/' } },
      '<base> is not allowed',
    ],
    [
      'meta refresh',
      { meta: { 'http-equiv': 'refresh', content: '0;url=x' } },
      '<meta> is not allowed',
    ],
    [
      'svg set',
      { svg: { children: [{ set: { attributeName: 'href', to: 'x' } }] } },
      '<set> is not allowed',
    ],
    [
      'uppercase tag',
      { SCRIPT: { text: 'alert(1)' } },
      '<SCRIPT> is not allowed',
    ],
    [
      'same-origin form',
      {
        form: {
          action: '/logout',
          method: 'post',
          children: [{ button: 'Show more' }],
        },
      },
      '<form> is not allowed',
    ],
    [
      'button posting a page form elsewhere',
      { button: { form: 'chat-form', formaction: '/settings', text: 'Go' } },
      /"form" is not allowed/,
    ],
    [
      'input joining a page form',
      { input: { form: 'chat-form', name: 'message', value: 'x' } },
      /"form" is not allowed/,
    ],
    [
      'formaction alone',
      { button: { formaction: '/settings', text: 'Go' } },
      /"formaction" is not allowed/,
    ],
    [
      'mixed-case formMethod',
      { button: { formMethod: 'post', text: 'Go' } },
      /"formMethod" is not allowed/,
    ],
  ])('throws on %s', (_label, tree, message) => {
    expect(() => render(tree, { untrusted: true })).toThrow(message);
  });

  it('keeps form controls that belong to no form', () => {
    const controls = {
      div: {
        children: [
          { button: { type: 'button', text: 'Copy' } },
          { input: { type: 'checkbox', checked: true, disabled: true } },
        ],
      },
    };
    expect(render(controls, { untrusted: true })).toBe(render(controls));
  });

  it('names where in the tree the problem is', () => {
    const tree = { div: { children: [{ p: 'ok' }, { a: { onclick: 'x' } }] } };
    expect(() => render(tree, { untrusted: true })).toThrow();
    try {
      render(tree, { untrusted: true });
    } catch (error) {
      expect(JSON.stringify(error.context)).toContain('children[1]');
    }
  });

  it('applies to renderToStream too', async () => {
    await expect(
      streamToString({ div: { onclick: 'alert(1)' } }, { untrusted: true })
    ).rejects.toThrow(/onclick/);
    const big = {
      ul: {
        children: Array.from({ length: 10 }, (_, i) =>
          i === 7 ? { li: { html: '<b>x</b>' } } : { li: { text: `${i}` } }
        ),
      },
    };
    await expect(streamToString(big, { untrusted: true })).rejects.toThrow(
      /"html"/
    );
    expect(await streamToString(safe, { untrusted: true })).toBe(render(safe));
  });

  it('does not change normal renders of the same tree', () => {
    expect(render({ div: { onclick: 'go()' } })).toBe(
      '<div onclick="go()"></div>'
    );
  });

  it('never serves an untrusted render from a trusted cache entry', () => {
    const cache = createCacheManager();
    const tree = { div: { html: '<b>x</b>' } };
    expect(render(tree, { enableCache: true, cache })).toBe(
      '<div><b>x</b></div>'
    );
    expect(() =>
      render(tree, { enableCache: true, cache, untrusted: true })
    ).toThrow(/"html"/);
  });
});

describe('values that stringify to a script URL', () => {
  it('drops an array that joins into one', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(render({ a: { href: ['javascript:alert(1)'] } })).toBe('<a></a>');
    warn.mockRestore();
  });
});
