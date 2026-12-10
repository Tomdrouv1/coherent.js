/**
 * Helpers that @coherent.js/core deprecates in 2.x and that the adapters
 * still use until 3.0 moves them into this package.
 *
 * Core wraps each deprecated export so that its first use warns. Reading
 * the symbol below returns the unwrapped original, so a user of an adapter
 * never sees a warning for a call they did not make. With a core that
 * predates the deprecations, the export is returned as is.
 */

import * as core from '@coherent.js/core';

const DEPRECATED_TARGET = Symbol.for('coherent.js.deprecated.target');
const original = (value) => value?.[DEPRECATED_TARGET] ?? value;

export const renderWithTemplate = original(core.renderWithTemplate);
export const renderComponentFactory = original(core.renderComponentFactory);
export const isCoherentComponent = original(core.isCoherentComponent);
export const importPeerDependency = original(core.importPeerDependency);
export const performanceMonitor = original(core.performanceMonitor);
