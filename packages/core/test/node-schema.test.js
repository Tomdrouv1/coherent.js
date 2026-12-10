/**
 * The JSON Schema of the Coherent object (schema/coherent-node.schema.json):
 * it must stay valid, agree with what render() does, and stay in sync with
 * the TypeScript types generated from it.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { render } from '../src/index.js';
import {
  generate,
  RUNTIME_EXTENSIONS,
} from '../../../scripts/generate-node-types.mjs';

const require = createRequire(import.meta.url);
const schemaPath = fileURLToPath(
  new URL('../schema/coherent-node.schema.json', import.meta.url)
);
const generatedPath = fileURLToPath(
  new URL('../types/node.generated.d.ts', import.meta.url)
);
const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));

// strict: unknown keywords, ignored `type`s and the like fail compilation
// (union types like ["string", "null"] are standard and stay allowed).
const ajv = new Ajv2020({
  strict: true,
  allowUnionTypes: true,
  allErrors: true,
});
const validate = ajv.compile(schema);

function renderQuietly(tree) {
  // Arrays without keys warn outside production; that's not under test.
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    return render(tree);
  } finally {
    warn.mockRestore();
  }
}

const VALID = {
  'a string': 'Hello',
  'a number': 42,
  null: null,
  'a boolean': false,
  'an empty array': [],
  'text shorthand': { p: 'Hi' },
  'an empty element': { div: {} },
  'a null element value': { br: null },
  'a custom element': { 'my-widget': { 'data-state': 'idle' } },
  'a full element': {
    section: {
      id: 'main',
      className: ['a', { b: true, c: false }, false, null, ['d']],
      class: 'e',
      style: { marginTop: 4, color: 'red' },
      'aria-hidden': false,
      '@click': 'toggle',
      ':class': 'x',
      'xlink:href': '#id',
      hidden: true,
      key: 'k1',
      children: [{ h1: 'Title' }, 'text', 7, null, [{ hr: null }]],
    },
  },
  'html content': { div: { html: '<b>trusted</b>' } },
  'a single child': { ul: { children: { li: 'only' } } },
  'string style': { div: { style: 'color: red' } },
};

const INVALID = {
  'two elements in one object': { div: 'a', span: 'b' },
  'an empty object': {},
  'a tag name with a space': { 'di v': 'x' },
  'a tag name starting with a digit': { '1div': 'x' },
  'an attribute name with a quote': { div: { 'a"b': 'x' } },
  'an attribute name with a space': { div: { 'onmouseover x': 'x' } },
  'an attribute name with =': { div: { 'a=b': 'x' } },
  'an object attribute value': { div: { 'data-x': { a: 1 } } },
  'an array attribute value': { div: { 'data-x': [1] } },
  'a non-boolean class map': { div: { className: { a: 1 } } },
  'true in a class array': { div: { className: ['a', true] } },
  'a typed attribute of the wrong type': { div: { id: 5 } },
  'an object as text': { p: { text: { a: 1 } } },
  'a number as html': { div: { html: 5 } },
  'an object as key': { li: { key: {} } },
  'nested style objects': { div: { style: { a: { b: 1 } } } },
  'an invalid child': { div: { children: [{ 'a b': 1 }] } },
};

describe('coherent-node.schema.json', () => {
  it('is a self-contained JSON Schema 2020-12 document', () => {
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    // No remote refs: models and validators must not need the network.
    const refs = JSON.stringify(schema).match(/"\$ref":"[^"]*"/g) || [];
    for (const ref of refs) expect(ref).toMatch(/"\$ref":"#\/\$defs\//);
  });

  it('is exported by the package', () => {
    const pkg = require('../package.json');
    expect(pkg.exports['./schema.json']).toBe(
      './schema/coherent-node.schema.json'
    );
    expect(pkg.files).toContain('schema/');
  });

  describe('accepts what render() renders', () => {
    for (const [name, tree] of Object.entries(VALID)) {
      it(name, () => {
        expect(validate(tree), JSON.stringify(validate.errors)).toBe(true);
        expect(() => renderQuietly(tree)).not.toThrow();
      });
    }
  });

  describe('rejects', () => {
    for (const [name, tree] of Object.entries(INVALID)) {
      it(name, () => {
        expect(validate(tree)).toBe(false);
      });
    }
  });

  it('accepts no JavaScript-only value', () => {
    expect(validate({ div: () => 'x' })).toBe(false);
    expect(validate({ div: { onclick: () => {} } })).toBe(false);
    expect(validate(undefined)).toBe(false);
  });

  it('renders every element of random valid trees as an element', () => {
    // Seeded so a failure reproduces.
    let seed = 1234;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const pick = (list) => list[Math.floor(random() * list.length)];
    const tags = ['div', 'span', 'p', 'my-el', 'svg', 'h1', 'li', 'x1'];
    const attributes = ['id', 'title', 'data-a', 'aria-label', '@click'];

    function scalar() {
      return pick(['txt <&>"\'', 3.5, 0, true, false, null, '']);
    }
    function element(depth) {
      const tag = pick(tags);
      if (random() < 0.3) return { [tag]: scalar() };
      const props = {};
      for (const name of attributes) {
        if (random() < 0.3) props[name] = pick(['v', 'x"y', 1]);
      }
      if (props.id !== undefined) props.id = String(props.id);
      if (props.title !== undefined) props.title = String(props.title);
      if (props['aria-label'] !== undefined) {
        props['aria-label'] = String(props['aria-label']);
      }
      if (random() < 0.3)
        props.className = pick(['a', ['a', null], { b: true }]);
      if (random() < 0.3) props.text = scalar();
      if (depth < 4 && random() < 0.6) {
        props.children = Array.from(
          { length: 1 + Math.floor(random() * 3) },
          () => node(depth + 1)
        );
      }
      return { [tag]: props };
    }
    function node(depth) {
      const r = random();
      if (r < 0.2) return scalar();
      if (r < 0.3 && depth < 4) return [node(depth + 1), node(depth + 1)];
      return element(depth);
    }

    for (let i = 0; i < 200; i++) {
      const tree = element(0);
      expect(validate(tree), JSON.stringify(validate.errors)).toBe(true);
      const html = renderQuietly(tree);
      const tag = Object.keys(tree)[0];
      expect(html.startsWith(`<${tag}`), html).toBe(true);
    }
  });
});

describe('generated TypeScript types', () => {
  it('are in sync with the schema (pnpm types:generate)', () => {
    expect(readFileSync(generatedPath, 'utf8')).toBe(generate(schema));
  });

  it('extend only defs that exist', () => {
    for (const def of RUNTIME_EXTENSIONS)
      expect(schema.$defs).toHaveProperty(def);
  });

  it('refuse a keyword the generator would drop', () => {
    const withNot = JSON.parse(JSON.stringify(schema));
    withNot.$defs.Scalar = { not: { type: 'object' } };
    expect(() => generate(withNot)).toThrow(
      /unsupported JSON Schema keyword "not"/
    );
  });

  it('refuse a remote $ref', () => {
    const remote = JSON.parse(JSON.stringify(schema));
    remote.$defs.Scalar = { $ref: 'https://example.com/s.json' };
    expect(() => generate(remote)).toThrow(/only local refs/);
  });
});
