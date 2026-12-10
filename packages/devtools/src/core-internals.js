/**
 * Helpers that @coherent.js/core deprecates in 2.x and that the dev tools
 * still use until 3.0 moves them into this package.
 *
 * Core wraps each deprecated export so that its first use warns. Reading
 * the symbol below returns the unwrapped original, so turning the dev tools
 * on never reports a warning for a call the user did not make. With a core
 * that predates the deprecations, the export is returned as is.
 */

import * as core from '@coherent.js/core';

const DEPRECATED_TARGET = Symbol.for('coherent.js.deprecated.target');
const original = (value) => value?.[DEPRECATED_TARGET] ?? value;

export const isCoherentObject = original(core.isCoherentObject);
export const hasChildren = original(core.hasChildren);
export const normalizeChildren = original(core.normalizeChildren);
export const performanceMonitor = original(core.performanceMonitor);
