#!/usr/bin/env node
/**
 * Generate the node/tree TypeScript types of @coherent.js/core from its JSON
 * Schema, so the schema is the one description of the Coherent object.
 *
 *   packages/core/schema/coherent-node.schema.json   (source of truth)
 *     -> packages/core/types/node.generated.d.ts      (this script's output)
 *
 * Two flavors are written to the same file:
 *   - `Json*` types: exactly what the schema accepts, for trees that come from
 *     JSON (a file, a request, a model's structured output).
 *   - The plain names (`CoherentNode`, `ElementProps`...): the same shapes
 *     plus what only exists in JavaScript (functions, components, trusted
 *     content, undefined), taken from the hand-written types/runtime.d.ts as
 *     `Runtime<Name>` for each def listed in RUNTIME_EXTENSIONS.
 *
 * Zero dependencies on purpose: the schema sticks to a small subset of JSON
 * Schema (the subset local models' structured output handles too), and an
 * unknown keyword fails the run instead of being silently dropped.
 *
 * Usage:
 *   node scripts/generate-node-types.mjs          write the file
 *   node scripts/generate-node-types.mjs --check  exit 1 if it is out of date
 *
 * @module scripts/generate-node-types
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA_PATH = resolve(
  REPO_ROOT,
  'packages/core/schema/coherent-node.schema.json'
);
const OUTPUT_PATH = resolve(
  REPO_ROOT,
  'packages/core/types/node.generated.d.ts'
);

/** Defs whose runtime type adds `| Runtime<Name>` from types/runtime.d.ts. */
export const RUNTIME_EXTENSIONS = [
  'CoherentNode',
  'ElementValue',
  'AttributeValue',
  'TextContent',
  'HtmlContent',
  'ClassValue',
  'StyleValue',
];

/** Keywords that constrain values but have no TypeScript counterpart. */
const VALIDATION_ONLY = new Set([
  '$schema',
  '$id',
  '$comment',
  'title',
  'examples',
  'pattern',
  'propertyNames',
  'minProperties',
  'maxProperties',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'minItems',
  'maxItems',
]);

/** Keywords this generator translates. */
const TRANSLATED = new Set([
  '$ref',
  '$defs',
  'anyOf',
  'type',
  'const',
  'enum',
  'items',
  'properties',
  'required',
  'additionalProperties',
  'description',
]);

const PRIMITIVES = {
  string: 'string',
  number: 'number',
  integer: 'number',
  boolean: 'boolean',
  null: 'null',
};

function assertKnownKeywords(schema, where) {
  for (const keyword of Object.keys(schema)) {
    if (!TRANSLATED.has(keyword) && !VALIDATION_ONLY.has(keyword)) {
      throw new Error(
        `${where}: unsupported JSON Schema keyword "${keyword}". Add it to scripts/generate-node-types.mjs or keep the schema to the supported subset.`
      );
    }
  }
}

function refName(ref, where) {
  const match = /^#\/\$defs\/([A-Za-z_][\w]*)$/.exec(ref);
  if (!match) {
    throw new Error(
      `${where}: only local refs (#/$defs/Name) are supported, got ${ref}`
    );
  }
  return match[1];
}

/** Join type members, dropping duplicates; long unions go one per line. */
function union(members, indent = '') {
  const unique = [...new Set(members.flat())];
  const inline = unique.join(' | ');
  if (unique.length === 1 || (inline.length <= 60 && !inline.includes('\n'))) {
    return inline;
  }
  return unique.map((m) => `\n${indent}  | ${m}`).join('');
}

function propertyKey(name) {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

/** Word-wrap `text` to fit an 80-column comment. */
function wrap(text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function jsdoc(text, indent = '') {
  if (!text) return '';
  const lines = wrap(text, 77 - indent.length);
  if (lines.length === 1 && lines[0].length <= 73 - indent.length) {
    return `${indent}/** ${lines[0]} */\n`;
  }
  return `${indent}/**\n${lines.map((l) => `${indent} * ${l}`).join('\n')}\n${indent} */\n`;
}

/**
 * Translate one schema into the members of a TypeScript union.
 *
 * @param {object} schema
 * @param {(def: string) => string} name - Maps a def name to its TS name
 * @param {string} where - Location, for error messages
 * @param {string} indent
 * @returns {string[]}
 */
function toMembers(schema, name, where, indent = '') {
  if (schema === true) return ['unknown'];
  if (schema === false) return ['never'];
  assertKnownKeywords(schema, where);

  const parts = [];

  if (schema.$ref) parts.push(name(refName(schema.$ref, where)));

  if (schema.anyOf) {
    schema.anyOf.forEach((member, i) =>
      parts.push(...toMembers(member, name, `${where}.anyOf[${i}]`, indent))
    );
  }

  if ('const' in schema) parts.push(JSON.stringify(schema.const));
  if (schema.enum) parts.push(...schema.enum.map((v) => JSON.stringify(v)));

  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    for (const type of types) {
      if (PRIMITIVES[type]) {
        parts.push(PRIMITIVES[type]);
      } else if (type === 'array') {
        const item = schema.items
          ? toType(schema.items, name, `${where}.items`, `${indent}  `)
          : 'unknown';
        parts.push(`ReadonlyArray<${item}>`);
      } else if (type === 'object') {
        parts.push(objectBody(schema, name, where, indent));
      } else {
        throw new Error(`${where}: unsupported type "${type}"`);
      }
    }
  }

  if (parts.length === 0) {
    throw new Error(`${where}: schema has no type, $ref, anyOf, const or enum`);
  }
  return parts;
}

function toType(schema, name, where, indent = '') {
  return union(toMembers(schema, name, where, indent), indent);
}

/** An object type literal, with an index signature wide enough for TS. */
function objectBody(schema, name, where, indent) {
  const inner = `${indent}  `;
  const required = new Set(schema.required || []);
  const lines = [];
  const memberTypes = [];

  for (const [key, propSchema] of Object.entries(schema.properties || {})) {
    const where_ = `${where}.properties.${key}`;
    const members = toMembers(propSchema, name, where_, inner);
    memberTypes.push(...members);
    lines.push(
      jsdoc(propSchema.description, inner) +
        `${inner}${propertyKey(key)}${required.has(key) ? '' : '?'}: ${union(members, inner)};`
    );
  }

  const additional = schema.additionalProperties;
  if (additional !== undefined && additional !== false) {
    // TypeScript requires every named property to fit the index signature,
    // so it is the union of all of them (as json-schema-to-typescript does).
    const members = toMembers(
      additional,
      name,
      `${where}.additionalProperties`,
      inner
    );
    lines.push(
      `${inner}[key: string]: ${union([...members, ...memberTypes, 'undefined'], inner)};`
    );
  }

  if (lines.length === 0) return 'Record<string, never>';
  return `{\n${lines.join('\n')}\n${indent}}`;
}

/**
 * Emit every def, with `prefix` on each name; `runtime` appends the
 * `Runtime<Name>` extension to the defs that have one.
 */
function emitFlavor(defs, { prefix, runtime }) {
  const name = (def) => {
    if (!defs[def]) throw new Error(`Unknown def "${def}"`);
    return `${prefix}${def}`;
  };
  let out = '';
  for (const [def, schema] of Object.entries(defs)) {
    const where = `$defs.${def}`;
    const tsName = name(def);
    const extension =
      runtime && RUNTIME_EXTENSIONS.includes(def) ? `Runtime${def}` : null;
    out += jsdoc(schema.description);

    const isPlainObject =
      schema.type === 'object' && !schema.anyOf && !schema.$ref && !extension;
    if (isPlainObject) {
      out += `export interface ${tsName} ${objectBody(schema, name, where, '')}\n\n`;
    } else {
      const members = toMembers(schema, name, where);
      if (extension) members.push(extension);
      out += `export type ${tsName} = ${union(members)};\n\n`;
    }
  }
  return out;
}

export function generate(schema) {
  const defs = schema.$defs;
  if (!defs || typeof defs !== 'object') throw new Error('Schema has no $defs');
  if (schema.$ref !== '#/$defs/CoherentNode') {
    throw new Error(
      'The schema root must be { "$ref": "#/$defs/CoherentNode" }'
    );
  }
  for (const def of RUNTIME_EXTENSIONS) {
    if (!defs[def])
      throw new Error(`RUNTIME_EXTENSIONS names a missing def "${def}"`);
  }

  const source = relative(REPO_ROOT, SCHEMA_PATH);
  return (
    `/**\n` +
    ` * GENERATED FILE, DO NOT EDIT.\n` +
    ` * Source: ${source}\n` +
    ` * Regenerate with \`pnpm types:generate\`; CI runs \`pnpm types:check\`.\n` +
    ` *\n` +
    ` * Json* types are exactly what the schema accepts. The plain names add the\n` +
    ` * JavaScript-only values declared in ./runtime.d.ts.\n` +
    ` */\n\n` +
    `import type {\n${RUNTIME_EXTENSIONS.map((d) => `  Runtime${d},`).join('\n')}\n} from './runtime.js';\n\n` +
    `// ${'='.repeat(76)}\n// Runtime types: what render() accepts from JavaScript\n// ${'='.repeat(76)}\n\n` +
    emitFlavor(defs, { prefix: '', runtime: true }) +
    `// ${'='.repeat(76)}\n// JSON types: what the schema accepts\n// ${'='.repeat(76)}\n\n` +
    emitFlavor(defs, { prefix: 'Json', runtime: false }).trimEnd() +
    '\n'
  ).replace(/ +\n/g, '\n');
}

function main() {
  const check = process.argv.includes('--check');
  const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
  const output = generate(schema);
  const target = relative(REPO_ROOT, OUTPUT_PATH);

  if (check) {
    const current = existsSync(OUTPUT_PATH)
      ? readFileSync(OUTPUT_PATH, 'utf8')
      : null;
    if (current !== output) {
      console.error(
        `${target} is out of date with ${relative(REPO_ROOT, SCHEMA_PATH)}. Run \`pnpm types:generate\` and commit the result.`
      );
      process.exit(1);
    }
    console.log(`${target} is up to date.`);
    return;
  }

  writeFileSync(OUTPUT_PATH, output);
  console.log(`Wrote ${target}`);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
