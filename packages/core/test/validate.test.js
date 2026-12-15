import { describe, it, expect } from 'vitest';
import { validate, validateTree } from '@coherent.js/core/validate';

describe('@coherent.js/core/validate', () => {
  it('validates a value against a JSON Schema', () => {
    const schema = {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', minLength: 1 },
        age: { type: 'integer' },
      },
    };
    expect(validate(schema, { name: 'Ada', age: 36 }).valid).toBe(true);
    expect(validate(schema, { age: 'x' }).errors).toEqual([
      {
        field: 'name',
        message: "Required field 'name' is missing",
        rule: 'required',
      },
      { field: 'age', message: 'Expected integer, got string', rule: 'type' },
    ]);
  });

  it('coerces form strings when asked', () => {
    const schema = { type: 'object', properties: { n: { type: 'number' } } };
    expect(validate(schema, { n: '4' }, { coerceTypes: true }).data).toEqual({
      n: 4,
    });
  });

  describe('validateTree', () => {
    it('accepts a JSON tree', () => {
      expect(
        validateTree({ ul: { className: 'x', children: [{ li: 'a' }, 'b'] } })
      ).toEqual({ valid: true, errors: [] });
    });

    it.each([
      ['two tags in one object', { p: 'a', span: 'b' }, 'maxProperties'],
      ['a bad tag name', { 'p~': 'a' }, 'propertyNames'],
      ['an array as an element value', { li: [{ code: 'x' }] }, 'anyOf'],
      ['a function', { div: { children: [() => 'x'] } }, 'anyOf'],
    ])('refuses %s', (_name, tree, rule) => {
      const result = validateTree(tree);
      expect(result.valid).toBe(false);
      expect(result.errors.map((error) => error.rule)).toContain(rule);
    });

    it('stops at the first error with abortEarly', () => {
      const tree = [{ p: 'a', span: 'b' }, { 'p~': 'a' }];
      expect(validateTree(tree).errors.length).toBeGreaterThan(1);
      expect(validateTree(tree, { abortEarly: true }).errors).toHaveLength(1);
    });
  });
});
