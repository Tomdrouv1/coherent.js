/**
 * Coherent.js server-driven partial updates.
 *
 * The server answers with `partial()` templates from `@coherent.js/core`;
 * these functions swap them into the page, morphing by default.
 */

/** Request header sent with every partial request. */
export const PARTIAL_HEADER: 'Coherent-Partial';

/** Target ids that were updated, and those not found in the page. */
export interface PartialResult {
  applied: string[];
  missing: string[];
}

export interface ApplyPartialsOptions {
  /** Document to update (default: the global `document`). */
  document?: Document;
  /** Called with each updated element and its target id. */
  onSwap?: (element: Element | Node, target: string) => void;
}

/**
 * Morph element `from` into `to`. Returns the element now in the page:
 * `from`, or `to` when they differ in tag or id.
 */
export function morph(from: Element, to: Element): Element;

/** Morph `from`'s children into `to`'s, matching children by id first. */
export function morphChildren(from: Node, to: Node): void;

/** Apply every partial in an HTML string. */
export function applyPartials(html: string, options?: ApplyPartialsOptions): PartialResult;

/** Split streamed partial HTML into complete top-level `<template>` elements. */
export function createPartialSplitter(onTemplateHTML: (html: string) => void): {
  push(text: string): void;
  end(): void;
};

/** Why fetchPartial() rejected. */
export interface PartialRequestError extends Error {
  reason: 'status' | 'redirect' | 'not-partial';
  status: number;
  /** Final URL of the response (the redirect target for 'redirect'). */
  url: string;
  response: Response;
}

/**
 * Fetch `url` with the partial header and apply partials while the response
 * streams in. Rejects with a PartialRequestError on a non-2xx status, a
 * redirect, or content without any partial.
 */
export function fetchPartial(
  url: string,
  init?: RequestInit & ApplyPartialsOptions
): Promise<PartialResult>;

export interface EnablePartialsOptions {
  /** Where the attributes are handled (default: the global `document`). */
  root?: Document | Element;
  /** Replaces fetchPartial(), e.g. to add headers. */
  fetch?: typeof fetchPartial;
  /** Allow data-coherent-get/-post and form actions on another origin. */
  allowCrossOrigin?: boolean;
}

/**
 * Handle `data-coherent-get`, `data-coherent-post`, `<form data-coherent-partial>`
 * (with optional `data-coherent-reset`) and `data-coherent-trigger="load"`
 * inside `root`. Returns a function that
 * turns them off.
 */
export function enablePartials(options?: EnablePartialsOptions): () => void;
