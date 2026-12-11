/**
 * Scaffolded runtime combinations that `coherent create` offers but that did
 * not work: the scaffold pinned a vitest major the repo does not use, `dev`
 * did not reload, and the client hydration loader passed hydrate()'s
 * arguments in the wrong order.
 */

import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { hydrate as realHydrate } from '../../client/src/hydrate.js';
import { scaffoldProject } from '../src/generators/project-scaffold.js';
import { generateClientScaffolding } from '../src/generators/package-scaffold.js';

const tempDirs = [];

afterEach(async () => {
  while (tempDirs.length) {
    await rm(tempDirs.pop(), { recursive: true, force: true });
  }
});

async function scaffold(options) {
  const dir = await mkdtemp(join(tmpdir(), 'coherent-runtime-'));
  tempDirs.push(dir);
  await scaffoldProject(dir, {
    name: 'runtime-app',
    template: 'fullstack',
    skipInstall: true,
    skipGit: true,
    ...options,
  });
  return dir;
}

describe('generated package.json', () => {
  const repoVitestMajor = (() => {
    const rootPkg = JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../../package.json', import.meta.url)),
        'utf8'
      )
    );
    return /\d+/.exec(rootPkg.devDependencies.vitest)[0];
  })();

  it('pins vitest to the major the monorepo tests with', async () => {
    const dir = await scaffold({ runtime: 'express', packages: [] });
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    expect(pkg.devDependencies.vitest).toBe(`^${repoVitestMajor}.0.0`);
  });

  it('dev restarts on file changes (node --watch / tsx watch) and loads .env', async () => {
    const js = JSON.parse(
      readFileSync(
        join(await scaffold({ runtime: 'koa' }), 'package.json'),
        'utf8'
      )
    );
    expect(js.scripts.dev.split(/\s+/)).toEqual(
      expect.arrayContaining([
        'node',
        '--watch',
        '--env-file-if-exists=.env',
        'src/index.js',
      ])
    );

    const ts = JSON.parse(
      readFileSync(
        join(
          await scaffold({ runtime: 'koa', language: 'typescript' }),
          'package.json'
        ),
        'utf8'
      )
    );
    expect(ts.scripts.dev.split(/\s+/)).toEqual(
      expect.arrayContaining([
        'tsx',
        'watch',
        '--env-file-if-exists=.env',
        'src/index.ts',
      ])
    );
  });
});

describe('client hydration loader', () => {
  it('calls hydrate(component, container) in the order @coherent.js/client expects', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'coherent-hydration-loader-'));
    tempDirs.push(dir);
    const scaffolding = generateClientScaffolding();

    // The generated component, served from /components/ in the app
    mkdirSync(join(dir, 'components'));
    writeFileSync(
      join(dir, 'components/InteractiveCounter.js'),
      scaffolding['src/components/InteractiveCounter.js']
    );

    // Stand-in for @coherent.js/client that records how hydrate() is called
    writeFileSync(
      join(dir, 'client-stub.mjs'),
      'export const calls = []; export function hydrate(...args) { calls.push(args); }'
    );
    const loader = scaffolding['public/js/hydration.js']
      .replace(
        "'@coherent.js/client'",
        `'${pathToFileURL(join(dir, 'client-stub.mjs')).href}'`
      )
      .replace('`/components/', `\`${pathToFileURL(dir).href}/components/`);
    writeFileSync(join(dir, 'loader.mjs'), loader);

    const element = {
      getAttribute: (name) =>
        name === 'data-hydrate' ? 'InteractiveCounter' : null,
    };
    let onReady;
    globalThis.document = {
      addEventListener: (type, cb) => {
        if (type === 'DOMContentLoaded') onReady = cb;
      },
      querySelectorAll: () => [element],
    };
    const errors = [];
    const originalError = console.error;
    console.error = (...args) => errors.push(args);

    try {
      await import(pathToFileURL(join(dir, 'loader.mjs')).href);
      const { calls } = await import(
        pathToFileURL(join(dir, 'client-stub.mjs')).href
      );
      onReady();
      await expect.poll(() => calls.length + errors.length).toBeGreaterThan(0);

      expect(errors).toEqual([]);
      const [component, container] = calls[0];
      expect(component.name).toBe('InteractiveCounter');
      expect(container).toBe(element);

      // The real hydrate() rejects the old (container, component) order outright
      expect(() => realHydrate(element, component)).toThrow(
        /requires a component function/
      );
    } finally {
      console.error = originalError;
      delete globalThis.document;
    }
  });
});
