/**
 * What render() accepts from JavaScript on top of the JSON shapes described
 * by schema/coherent-node.schema.json. Each `Runtime<Name>` here is appended
 * to the generated `<Name>` in node.generated.d.ts (see RUNTIME_EXTENSIONS in
 * scripts/generate-node-types.mjs).
 *
 * Keep this file to values JSON can't carry: functions, component values,
 * trusted-content and untrusted-subtree markers and `undefined`. A new data shape belongs in the
 * schema instead, so that the types, the validator and the AI format stay one.
 */

import type {
  CoherentNode,
  ElementValue,
  ClassValue,
  Scalar,
} from './node.generated.js';
import type {
  CoherentComponent,
  TrustedContent,
  UntrustedTree,
} from './index.js';
import type { StrictCoherentElement } from './elements.js';

/**
 * Functions are called with no arguments and their result rendered;
 * components and context providers are functions too. Content marked with
 * dangerouslySetInnerContent() is emitted as is; a subtree wrapped with
 * untrusted() is rendered with the untrusted rules.
 */
export type RuntimeCoherentNode =
  | undefined
  | StrictCoherentElement
  | CoherentComponent
  | (() => CoherentNode)
  | TrustedContent
  | UntrustedTree;

/** A function value is called and its result used as the element's value. */
export type RuntimeElementValue = undefined | (() => ElementValue);

/**
 * `on*` functions render nothing (@coherent.js/client's hydrate() attaches
 * them); any other function is called and its result rendered.
 */
export type RuntimeAttributeValue =
  | undefined
  | TrustedContent
  | ((...args: any[]) => unknown);

/** A function is called for the text; a marker is emitted unescaped. */
export type RuntimeTextContent = undefined | TrustedContent | (() => Scalar | undefined);

/** A function is called for the HTML; a marker's HTML is emitted. */
export type RuntimeHtmlContent =
  | undefined
  | TrustedContent
  | (() => string | TrustedContent | null | undefined);

/**
 * Arrays may hold `undefined`, objects any truthy/falsy value (`{ active:
 * count > 0 }` and `{ active: count }` both work).
 */
export type RuntimeClassValue =
  | undefined
  | ReadonlyArray<ClassValue | false | null | undefined>
  | Record<string, unknown>;

/** Style objects may leave values undefined or null (left out). */
export type RuntimeStyleValue =
  | undefined
  | Record<string, string | number | null | undefined>;
