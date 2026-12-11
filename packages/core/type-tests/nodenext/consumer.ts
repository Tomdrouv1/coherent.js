// Type-checked with moduleResolution nodenext (see tsconfig.json here).
import { render, jsonScript } from '@coherent.js/core';
import type {
  CoherentNode,
  ElementProps,
  JsonCoherentNode,
  StrictCoherentElement,
  RuntimeCoherentNode,
} from '@coherent.js/core';

const props: ElementProps = { className: 'x', text: 'Hi' };
const node: CoherentNode = { div: props };
const json: JsonCoherentNode = { p: 'json' };
const strict: StrictCoherentElement = { span: { text: 'strict' } };
const extra: RuntimeCoherentNode = () => node;

export const html: string = render([node, json, strict, extra]);

const ldJson: { script: { type: string; text: string } } = jsonScript(
  { '@type': 'Organization' },
  { type: 'application/ld+json' }
);
render(ldJson);
