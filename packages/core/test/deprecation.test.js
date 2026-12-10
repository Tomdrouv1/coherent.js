import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import * as core from '../src/index.js';
import {
  deprecate,
  DEPRECATED_TARGET,
  resetDeprecationWarnings,
} from '../src/utils/deprecation.js';

// The API that stays in 3.0. Everything else @coherent.js/core exports is
// deprecated in 2.x and must warn.
const KEPT = [
  'render',
  'renderToStream',
  'Island',
  'escapeHtml',
  'dangerouslySetInnerContent',
  'isTrustedContent',
  'memo',
  'createErrorBoundary',
  'validateComponent',
  'VERSION',
  // Server-driven partial updates (#212)
  'partial',
  'isPartialRequest',
  'renderPartialStream',
  'PARTIAL_HEADER',
];

const isDeprecated = (value) =>
  value !== null &&
  (typeof value === 'object' || typeof value === 'function') &&
  value[DEPRECATED_TARGET] !== undefined;

const names = Object.keys(core).filter((name) => name !== 'default');
const deprecatedNames = names.filter((name) => !KEPT.includes(name));

describe('core v3 deprecations', () => {
  let emitWarning;

  beforeEach(() => {
    resetDeprecationWarnings();
    emitWarning = vi.spyOn(process, 'emitWarning').mockImplementation(() => {});
  });

  afterEach(() => {
    emitWarning.mockRestore();
  });

  it('keeps exactly the 3.0 API undeprecated', () => {
    expect(names.filter((name) => !isDeprecated(core[name])).sort()).toEqual(
      [...KEPT].sort()
    );
  });

  it('deprecates the other 77 exports and the default export', () => {
    expect(deprecatedNames).toHaveLength(77);
    expect(isDeprecated(core.default)).toBe(true);
  });

  it('does not warn on import or for the kept API', () => {
    expect(core.render({ p: { text: 'hi' } })).toBe('<p>hi</p>');
    core.escapeHtml('<');
    core.memo(() => ({ p: 'x' }))();
    expect(emitWarning).not.toHaveBeenCalled();
  });

  it('warns once per export, on first use, through process.emitWarning', () => {
    const Card = core.createComponent(() => ({ div: { text: 'card' } }));
    core.createComponent(() => ({ span: 'again' }));

    expect(core.render(Card())).toBe('<div>card</div>');
    expect(emitWarning).toHaveBeenCalledTimes(1);
    const [message, options] = emitWarning.mock.calls[0];
    expect(message).toMatch(
      /^createComponent is deprecated and will be removed from @coherent\.js\/core in 3\.0\. /
    );
    expect(options).toEqual({
      type: 'DeprecationWarning',
      code: 'COHERENT_DEP_V3',
    });
  });

  it('warns on property reads of deprecated objects', () => {
    core.LIFECYCLE_PHASES.BEFORE_CREATE;
    core.default.render;
    expect(
      emitWarning.mock.calls.map(([message]) => message.split(' ')[0])
    ).toEqual(['LIFECYCLE_PHASES', 'The']);
  });

  it('keeps classes constructible and instanceof working', () => {
    class Sub extends core.Component {}
    const instance = new Sub({ name: 'Sub' });
    expect(instance).toBeInstanceOf(Sub);
    expect(instance).toBeInstanceOf(core.Component);
    expect(instance).toBeInstanceOf(core.Component[DEPRECATED_TARGET]);
    expect(emitWarning).toHaveBeenCalledTimes(1);
  });

  it('keeps the default export values identical to the named ones', () => {
    expect(core.default.render).toBe(core.render);
    expect(core.default.createComponent).toBe(core.createComponent);
  });

  it('hands the original to sibling packages without a warning', () => {
    const original = core.renderWithTemplate[DEPRECATED_TARGET];
    expect(isDeprecated(original)).toBe(false);
    expect(original({ p: 'x' }, { template: '<b>{{content}}</b>' })).toBe(
      '<b><p>x</p></b>'
    );
    expect(emitWarning).not.toHaveBeenCalled();
  });

  it('returns primitives unchanged', () => {
    expect(deprecate('x', 42, 'none')).toBe(42);
    expect(deprecate('x', null, 'none')).toBe(null);
  });

  it('falls back to console.warn without process.emitWarning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const original = process.emitWarning;
    process.emitWarning = undefined;
    try {
      deprecate('legacy', () => 1, 'Use modern().')();
      expect(warn).toHaveBeenCalledWith(
        'DeprecationWarning: legacy is deprecated and will be removed from @coherent.js/core in 3.0. Use modern().'
      );
    } finally {
      process.emitWarning = original;
      warn.mockRestore();
    }
  });
  it('lets a bundler drop the deprecated exports when only render is used', async () => {
    // Each wrapper is a top-level call; without the PURE annotation (and
    // with the hints read from an object) importing render() alone pulled
    // in the whole component system, event bus and caches.
    const index = fileURLToPath(new URL('../src/index.js', import.meta.url));
    const result = await build({
      stdin: {
        contents: `import { render } from ${JSON.stringify(index)}; console.log(render({ p: 'x' }));`,
        resolveDir: process.cwd(),
      },
      bundle: true,
      minify: true,
      write: false,
      platform: 'node',
      format: 'esm',
      logLevel: 'silent',
    });
    const code = result.outputFiles[0].text;
    expect(code).not.toMatch(/will be removed from @coherent\.js\/core/);
    expect(code).not.toMatch(/beforeCreate/);
  });
});
