/**
 * GENERATED FILE, DO NOT EDIT.
 * Source: packages/core/schema/coherent-node.schema.json
 * Regenerate with `pnpm types:generate`; CI runs `pnpm types:check`.
 *
 * Json* types are exactly what the schema accepts. The plain names add the
 * JavaScript-only values declared in ./runtime.d.ts.
 */

import type {
  RuntimeCoherentNode,
  RuntimeElementValue,
  RuntimeAttributeValue,
  RuntimeTextContent,
  RuntimeHtmlContent,
  RuntimeClassValue,
  RuntimeStyleValue,
} from './runtime.js';

// ============================================================================
// Runtime types: what render() accepts from JavaScript
// ============================================================================

/**
 * Anything render() accepts: a scalar (rendered as escaped text; booleans and
 * null render nothing), an element, or an array of nodes rendered in order.
 */
export type CoherentNode =
  | Scalar
  | CoherentElement
  | ReadonlyArray<CoherentNode>
  | RuntimeCoherentNode;

/** A JSON scalar. */
export type Scalar = string | number | boolean | null;

/**
 * One element: `{ tagName: value }`. A single key keeps the tree unambiguous;
 * put siblings in an array. (render() also renders several keys in order, but
 * this schema doesn't accept them.)
 */
export interface CoherentElement {
  [key: string]: ElementValue | undefined;
}

/** An HTML, SVG or custom element name: what render() recognizes as a tag. */
export type TagName = string;

/**
 * A scalar is the element's escaped text content (`{ p: 'Hi' }`); an object
 * holds its attributes and content.
 */
export type ElementValue = Scalar | ElementProps | RuntimeElementValue;

/**
 * Attributes and content of an element. `text`, `html` and `children` are
 * content, `key` is identity; every other property is an attribute. When
 * several content properties are set, `html` wins over `text`, and `text` is
 * followed by `children`. Void elements (img, br...) drop their content.
 */
export interface ElementProps {
  /** Text content, HTML-escaped (null renders nothing). */
  text?: TextContent;
  /**
   * Raw HTML content, emitted unescaped. Never put untrusted input here:
   * render(tree, { untrusted: true }) refuses it.
   */
  html?: HtmlContent;
  /** Child nodes: one node or an array. */
  children?: CoherentNode;
  /**
   * Identity of the element among its siblings, for client-side updates. Never
   * rendered.
   */
  key?: ElementKey;
  /** Rendered as `class`; merged with `class` when both are set. */
  className?: ClassValue;
  class?: ClassValue;
  style?: StyleValue;
  id?: string;
  href?: string;
  src?: string;
  alt?: string;
  title?: string;
  disabled?: boolean;
  checked?: boolean;
  value?: string | number;
  placeholder?: string;
  type?: string;
  name?: string;
  method?: string;
  action?: string;
  target?: string;
  rel?: string;
  role?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  [key: string]:
    | AttributeValue
    | TextContent
    | HtmlContent
    | CoherentNode
    | ElementKey
    | ClassValue
    | StyleValue
    | string
    | boolean
    | number
    | undefined;
}

/**
 * Any name that can't break out of the tag: no whitespace, quotes, '<', '>',
 * '/', '=' or control characters. data-*, aria-*, @click, :class and xlink:href
 * all qualify.
 */
export type AttributeName = string;

/**
 * true renders a bare attribute, false and null leave it out (except aria-* and
 * enumerated attributes like spellcheck, where false renders "false"); strings
 * and numbers are escaped.
 */
export type AttributeValue = Scalar | RuntimeAttributeValue;

/** Text content of an element. */
export type TextContent = Scalar | RuntimeTextContent;

/** Raw HTML content of an element. */
export type HtmlContent = string | null | RuntimeHtmlContent;

/** Sibling identity of an element. */
export type ElementKey = string | number;

/**
 * A class string, an array of class values (false and null entries are dropped)
 * or an object whose true keys are kept: `['btn', { active: true }]`.
 */
export type ClassValue =
  | string
  | ReadonlyArray<ClassValue | false | null>
  | {
  [key: string]: boolean | undefined;
}
  | RuntimeClassValue;

/**
 * A CSS declaration string, or an object of properties (camelCase or
 * kebab-case) to values: `{ marginTop: 4, color: 'red' }`.
 */
export type StyleValue =
  | string
  | {
  [key: string]: string | number | undefined;
}
  | RuntimeStyleValue;

// ============================================================================
// JSON types: what the schema accepts
// ============================================================================

/**
 * Anything render() accepts: a scalar (rendered as escaped text; booleans and
 * null render nothing), an element, or an array of nodes rendered in order.
 */
export type JsonCoherentNode =
  | JsonScalar
  | JsonCoherentElement
  | ReadonlyArray<JsonCoherentNode>;

/** A JSON scalar. */
export type JsonScalar = string | number | boolean | null;

/**
 * One element: `{ tagName: value }`. A single key keeps the tree unambiguous;
 * put siblings in an array. (render() also renders several keys in order, but
 * this schema doesn't accept them.)
 */
export interface JsonCoherentElement {
  [key: string]: JsonElementValue | undefined;
}

/** An HTML, SVG or custom element name: what render() recognizes as a tag. */
export type JsonTagName = string;

/**
 * A scalar is the element's escaped text content (`{ p: 'Hi' }`); an object
 * holds its attributes and content.
 */
export type JsonElementValue = JsonScalar | JsonElementProps;

/**
 * Attributes and content of an element. `text`, `html` and `children` are
 * content, `key` is identity; every other property is an attribute. When
 * several content properties are set, `html` wins over `text`, and `text` is
 * followed by `children`. Void elements (img, br...) drop their content.
 */
export interface JsonElementProps {
  /** Text content, HTML-escaped (null renders nothing). */
  text?: JsonTextContent;
  /**
   * Raw HTML content, emitted unescaped. Never put untrusted input here:
   * render(tree, { untrusted: true }) refuses it.
   */
  html?: JsonHtmlContent;
  /** Child nodes: one node or an array. */
  children?: JsonCoherentNode;
  /**
   * Identity of the element among its siblings, for client-side updates. Never
   * rendered.
   */
  key?: JsonElementKey;
  /** Rendered as `class`; merged with `class` when both are set. */
  className?: JsonClassValue;
  class?: JsonClassValue;
  style?: JsonStyleValue;
  id?: string;
  href?: string;
  src?: string;
  alt?: string;
  title?: string;
  disabled?: boolean;
  checked?: boolean;
  value?: string | number;
  placeholder?: string;
  type?: string;
  name?: string;
  method?: string;
  action?: string;
  target?: string;
  rel?: string;
  role?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  [key: string]:
    | JsonAttributeValue
    | JsonTextContent
    | JsonHtmlContent
    | JsonCoherentNode
    | JsonElementKey
    | JsonClassValue
    | JsonStyleValue
    | string
    | boolean
    | number
    | undefined;
}

/**
 * Any name that can't break out of the tag: no whitespace, quotes, '<', '>',
 * '/', '=' or control characters. data-*, aria-*, @click, :class and xlink:href
 * all qualify.
 */
export type JsonAttributeName = string;

/**
 * true renders a bare attribute, false and null leave it out (except aria-* and
 * enumerated attributes like spellcheck, where false renders "false"); strings
 * and numbers are escaped.
 */
export type JsonAttributeValue = JsonScalar;

/** Text content of an element. */
export type JsonTextContent = JsonScalar;

/** Raw HTML content of an element. */
export type JsonHtmlContent = string | null;

/** Sibling identity of an element. */
export type JsonElementKey = string | number;

/**
 * A class string, an array of class values (false and null entries are dropped)
 * or an object whose true keys are kept: `['btn', { active: true }]`.
 */
export type JsonClassValue =
  | string
  | ReadonlyArray<JsonClassValue | false | null>
  | {
  [key: string]: boolean | undefined;
};

/**
 * A CSS declaration string, or an object of properties (camelCase or
 * kebab-case) to values: `{ marginTop: 4, color: 'red' }`.
 */
export type JsonStyleValue =
  | string
  | {
  [key: string]: string | number | undefined;
};
