/**
 * Local $ref, anyOf/oneOf/allOf and propertyNames: enough JSON Schema to
 * validate the Coherent node schema (packages/core/schema), which the MCP
 * server's render_view checks AI-written trees against.
 */

import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { validateAgainstSchema, validateField } from '../src/validation.js';

const nodeSchema = createRequire(import.meta.url)(
  '../../core/schema/coherent-node.schema.json'
);

describe('$ref', () => {
  it('follows a JSON pointer into $defs, recursively', () => {
    const schema = {
      $ref: '#/$defs/Tree',
      $defs: {
        Tree: {
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string' },
            children: { type: 'array', items: { $ref: '#/$defs/Tree' } },
          },
        },
      },
    };
    const ok = { name: 'a', children: [{ name: 'b', children: [] }] };
    expect(validateAgainstSchema(schema, ok).valid).toBe(true);

    const bad = { name: 'a', children: [{ children: [{ name: 1 }] }] };
    const result = validateAgainstSchema(schema, bad);
    expect(result.errors.map((e) => e.field).sort()).toEqual([
      'children[0].children[0].name',
      'children[0].name',
    ]);
  });

  it('resolves #, definitions and escaped pointer segments', () => {
    const schema = {
      type: 'object',
      properties: { self: { $ref: '#' }, n: { $ref: '#/definitions/a~1b' } },
      definitions: { 'a/b': { type: 'number' } },
    };
    expect(validateAgainstSchema(schema, { self: { n: 1 } }).valid).toBe(true);
    expect(
      validateAgainstSchema(schema, { self: { n: 'x' } }).errors[0]
    ).toMatchObject({
      field: 'self.n',
      rule: 'type',
    });
  });

  it('applies the keywords next to $ref too', () => {
    const schema = {
      $defs: { S: { type: 'string' } },
      type: 'object',
      properties: { s: { $ref: '#/$defs/S', maxLength: 2 } },
    };
    expect(validateAgainstSchema(schema, { s: 'abc' }).errors[0].rule).toBe(
      'maxLength'
    );
  });

  it('works from validateField, rooted at the field rule', () => {
    const rule = { $defs: { N: { type: 'integer' } }, $ref: '#/$defs/N' };
    expect(validateField(rule, 2.5, 'n').valid).toBe(false);
    expect(validateField(rule, 2, 'n').valid).toBe(true);
  });

  it('throws on remote, missing or self-looping references', () => {
    expect(() =>
      validateAgainstSchema({ $ref: 'https://x/s.json' }, 1)
    ).toThrow(/only local references/);
    expect(() => validateAgainstSchema({ $ref: '#/$defs/nope' }, 1)).toThrow(
      /Cannot resolve/
    );
    const loop = { $ref: '#/$defs/A', $defs: { A: { $ref: '#/$defs/A' } } };
    expect(() => validateAgainstSchema(loop, 1)).toThrow(/refers to itself/);
  });

  it('accepts boolean schemas', () => {
    const schema = {
      type: 'object',
      properties: { yes: { $ref: '#/$defs/T' }, no: { $ref: '#/$defs/F' } },
      $defs: { T: true, F: false },
    };
    expect(validateAgainstSchema(schema, { yes: 1 }).valid).toBe(true);
    expect(validateAgainstSchema(schema, { no: 1 }).errors[0].rule).toBe(
      'false'
    );
  });
});

describe('anyOf / oneOf / allOf', () => {
  it('anyOf keeps the output of the first matching branch', () => {
    const schema = {
      type: 'object',
      properties: {
        v: {
          anyOf: [
            { type: 'number' },
            {
              type: 'object',
              properties: { a: { type: 'string', default: 'x' } },
            },
          ],
        },
      },
    };
    expect(validateAgainstSchema(schema, { v: {} }).data).toEqual({
      v: { a: 'x' },
    });
    expect(validateAgainstSchema(schema, { v: 3 }).valid).toBe(true);
  });

  it('reports the closest branch when one got further than the type check', () => {
    const schema = {
      anyOf: [
        { type: 'string' },
        { type: 'object', properties: { n: { type: 'number' } } },
      ],
    };
    expect(validateAgainstSchema(schema, { n: 'x' }).errors).toEqual([
      { field: 'n', message: 'Expected number, got string', rule: 'type' },
    ]);
    expect(validateAgainstSchema(schema, true).errors).toEqual([
      {
        field: '',
        message: 'Does not match any of the 2 allowed shapes',
        rule: 'anyOf',
      },
    ]);
  });

  it('oneOf needs exactly one match', () => {
    const schema = { oneOf: [{ type: 'integer' }, { type: 'number' }] };
    expect(validateAgainstSchema(schema, 1.5).valid).toBe(true);
    expect(validateAgainstSchema(schema, 1).errors[0].rule).toBe('oneOf');
  });

  it('allOf applies every branch', () => {
    const schema = { allOf: [{ type: 'string' }, { minLength: 3 }] };
    expect(validateAgainstSchema(schema, 'ab').errors[0].rule).toBe(
      'minLength'
    );
    expect(validateAgainstSchema(schema, 'abc').valid).toBe(true);
  });

  it('abortEarly still stops at the first error', () => {
    const schema = {
      type: 'object',
      properties: {
        a: { anyOf: [{ type: 'string' }] },
        b: { type: 'string' },
      },
    };
    const result = validateAgainstSchema(
      schema,
      { a: 1, b: 2 },
      { abortEarly: true }
    );
    expect(result.errors).toHaveLength(1);
  });
});

describe('annotation-only schemas', () => {
  it('accept anything, as in JSON Schema', () => {
    const schema = {
      type: 'object',
      properties: { tree: { description: 'Any JSON value', title: 'Tree' } },
    };
    for (const tree of [[1], 'x', 2, null, { a: 1 }]) {
      expect(validateAgainstSchema(schema, { tree }).valid).toBe(true);
    }
  });
});

describe('propertyNames', () => {
  it('checks every key of an object', () => {
    const schema = { type: 'object', propertyNames: { pattern: '^[a-z]+$' } };
    expect(validateAgainstSchema(schema, { ok: 1 }).valid).toBe(true);
    expect(validateAgainstSchema(schema, { 'Not ok': 1 }).errors).toEqual([
      {
        field: 'Not ok',
        message: "Invalid property name 'Not ok': Invalid format",
        rule: 'propertyNames',
      },
    ]);
  });
});

describe('the Coherent node schema', () => {
  const check = (tree) => validateAgainstSchema(nodeSchema, tree);

  it('accepts the trees render() accepts as JSON', () => {
    for (const tree of [
      'text',
      null,
      [1, true, [{ br: {} }]],
      { p: 'Hi' },
      {
        div: {
          className: ['a', { b: true }, false, null],
          style: { color: 'red', margin: 0 },
          'data-x': 1,
          children: [
            { a: { href: '/x', text: 'link' } },
            { 'my-el': { html: '<b>' } },
          ],
        },
      },
    ]) {
      expect(check(tree), JSON.stringify(tree)).toMatchObject({ valid: true });
    }
  });

  it('names the node that is wrong', () => {
    expect(
      check({ div: { children: [{ p: 'a', span: 'b' }] } }).errors
    ).toEqual([
      {
        field: 'div.children[0]',
        message: 'Object must have at most 1 properties',
        rule: 'maxProperties',
      },
    ]);
    expect(check({ 'bad tag': 'x' }).errors[0].rule).toBe('propertyNames');
    expect(check({ div: { 'a"b': 'x' } }).errors[0].rule).toBe('propertyNames');
    expect(check({ div: { disabled: 'yes' } }).errors[0]).toMatchObject({
      field: 'div.disabled',
      rule: 'type',
    });
    expect(check({ div: { onclick: () => {} } }).errors[0].field).toBe(
      'div.onclick'
    );
  });

  it('handles deep trees', () => {
    let tree = 'leaf';
    for (let i = 0; i < 100; i++) tree = { div: { children: [tree] } };
    expect(check(tree).valid).toBe(true);
  });
});
