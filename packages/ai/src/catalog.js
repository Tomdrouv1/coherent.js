import { createRequire } from 'node:module';
import { validateAgainstSchema } from '@coherent.js/api/validation';

const require = createRequire(import.meta.url);

/**
 * A catalog of components a model may answer with. Each entry has a JSON
 * Schema for its props and a view: a plain function from props to a
 * Coherent tree. The model never writes markup, it fills props.
 *
 * The schema sent to the model is kept flat on purpose: one `anyOf` of
 * objects told apart by a `type` const, no `$ref`. llama.cpp's
 * schema-to-grammar converter, which Ollama uses for `format`, documents
 * nested `$ref`s as broken and skips keywords it doesn't know without a
 * word, so anything deeper is only checked after the fact.
 *
 * @param {Record<string, { description: string, props: object, view: (props: object) => unknown }>} entries
 * @returns {Catalog}
 */
export function defineCatalog(entries) {
  const names = Object.keys(entries);
  if (names.length === 0)
    throw new TypeError('defineCatalog: at least one component is needed');
  const schemas = Object.fromEntries(
    names.map((name) => [name, blockSchema(name, entries[name])])
  );
  return {
    mode: 'catalog',
    schema: blocksSchema({ anyOf: names.map((name) => schemas[name]) }),
    describe: () => describeCatalog(entries),
    toTree(block) {
      const entry = entries[block?.type];
      if (!entry)
        return { errors: [`"type" must be one of: ${names.join(', ')}`] };
      const errors = schemaErrors(schemas[block.type], block);
      if (errors.length > 0) return { errors };
      const { type: _type, ...props } = block;
      return { tree: entry.view(props) };
    },
  };
}

/**
 * The model writes Coherent elements directly, against the node schema of
 * @coherent.js/core. Used to measure how far a local model gets without a
 * catalog; its schema has nested `$ref`s, so the grammar is not expected
 * to hold and the validator does the real work.
 *
 * @returns {Catalog}
 */
export function freeTree() {
  const node = require('@coherent.js/core/schema.json');
  const element = { $ref: '#/$defs/CoherentElement', $defs: node.$defs };
  return {
    mode: 'free-tree',
    schema: {
      ...blocksSchema({ $ref: '#/$defs/CoherentElement' }),
      $defs: node.$defs,
    },
    describe: () =>
      'Each block is one HTML element written as a JSON object with a single key, the tag name: ' +
      '{"section":{"className":"card","children":[{"h2":"Title"},{"p":{"text":"Body"}}]}}. ' +
      'Attributes sit next to "text" and "children". No script, style, iframe, raw "html" or on* attributes.',
    toTree(block) {
      const errors = schemaErrors(element, block);
      return errors.length > 0 ? { errors } : { tree: block };
    },
  };
}

/**
 * @typedef {object} Catalog
 * @property {'catalog' | 'free-tree'} mode
 * @property {object} schema - JSON Schema of the whole answer, for the model's `format`.
 * @property {() => string} describe - Text for the system prompt.
 * @property {(block: unknown) => { tree?: unknown, errors?: string[] }} toTree
 */

function blocksSchema(items) {
  return {
    type: 'object',
    required: ['blocks'],
    additionalProperties: false,
    properties: { blocks: { type: 'array', minItems: 1, items } },
  };
}

function blockSchema(name, { props }) {
  return {
    type: 'object',
    required: ['type', ...(props.required ?? [])],
    additionalProperties: false,
    properties: { type: { const: name }, ...props.properties },
  };
}

function describeCatalog(entries) {
  return Object.entries(entries)
    .map(
      ([name, { description, props }]) =>
        `- "${name}": ${description} Props: ${JSON.stringify(props.properties)}`
    )
    .join('\n');
}

export function schemaErrors(schema, value) {
  const { errors } = validateAgainstSchema(schema, value);
  return errors.map(({ field, message }) =>
    field ? `${field}: ${message}` : message
  );
}
