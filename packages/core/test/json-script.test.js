import { describe, it, expect } from 'vitest';
import { jsonScript, render } from '../src/index.js';

const scriptBody = (html) =>
  html.slice(html.indexOf('>') + 1, html.lastIndexOf('</script>'));

describe('jsonScript', () => {
  it('defaults to application/ld+json and round-trips the data', () => {
    const data = {
      '@type': 'Organization',
      name: 'A & B <Co>',
      tags: ['x', 1, null],
    };
    const node = jsonScript(data);

    expect(node.script.type).toBe('application/ld+json');
    expect(JSON.parse(node.script.text)).toEqual(data);
  });

  it('accepts another type for page data', () => {
    expect(jsonScript([1], { type: 'application/json' }).script.type).toBe(
      'application/json'
    );
  });

  it('keeps a value from closing the element or opening an HTML comment', () => {
    const data = {
      evil: '</script><script>alert(1)</script>',
      comment: '<!--<script>',
    };
    const html = render(jsonScript(data));

    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).not.toContain('<!--');
    expect(JSON.parse(scriptBody(html))).toEqual(data);
  });

  it('escapes the JavaScript line separators', () => {
    const text = jsonScript({ s: 'a\u2028b\u2029c' }).script.text;

    expect(text).not.toMatch(/[\u2028\u2029]/);
    expect(JSON.parse(text).s).toBe('a\u2028b\u2029c');
  });

  it('refuses data JSON cannot represent', () => {
    expect(() => jsonScript(undefined)).toThrow(TypeError);
    expect(() => jsonScript(() => {})).toThrow(TypeError);
  });
});
