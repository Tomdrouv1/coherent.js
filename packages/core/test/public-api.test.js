import { describe, it, expect } from 'vitest';
import * as core from '@coherent.js/core';

// The 3.0 public API. Adding or removing a name here is a semver decision:
// update packages/core/api-surface.txt and the changelog with it.
const PUBLIC_API = [
  'Island',
  'PARTIAL_HEADER',
  'VERSION',
  'createErrorBoundary',
  'dangerouslySetInnerContent',
  'escapeHtml',
  'isPartialRequest',
  'isTrustedContent',
  'jsonScript',
  'memo',
  'partial',
  'render',
  'renderPartialStream',
  'renderToStream',
  'untrusted',
  'validateComponent',
];

describe('@coherent.js/core public API', () => {
  it('exports exactly the 3.0 API', () => {
    expect(Object.keys(core).sort()).toEqual(PUBLIC_API);
  });

  it('has no default export', () => {
    expect(core.default).toBeUndefined();
  });

  it.each([
    'withState',
    'createComponent',
    'lazy',
    'h',
    'createEventBus',
    'compose',
    'performanceMonitor',
    'createCacheManager',
  ])('no longer exports %s (removed in 3.0)', (name) => {
    expect(core[name]).toBeUndefined();
  });

  it('exports a single escapeHtml implementation', () => {
    // index.js used to carry a second copy escaping ' as &#x27; while the
    // renderer used &#39;, so the package shipped two different escapers.
    expect(core.escapeHtml("it's")).toBe('it&#39;s');
  });
});
