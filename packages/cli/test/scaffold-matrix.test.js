/**
 * Scaffold Matrix Tests
 * Tests scaffold permutations systematically for template x runtime x language x package combinations
 */

import { describe, test, expect } from 'vitest';
import { mkdtemp, rm, readFile, readdir } from 'fs/promises';
import { existsSync } from 'fs';
import { join, extname } from 'path';
import { tmpdir } from 'os';
import { transform } from 'esbuild';
import { scaffoldProject } from '../src/generators/project-scaffold.js';

// Test utilities
async function createTempDir() {
  return await mkdtemp(join(tmpdir(), 'coherent-matrix-test-'));
}

async function cleanupTempDir(dir) {
  if (existsSync(dir)) {
    await rm(dir, { recursive: true, force: true });
  }
}

describe('Scaffold Matrix Tests', () => {
  describe('P0: Basic template x runtime matrix', () => {
    const runtimes = ['built-in', 'express', 'fastify', 'koa'];

    for (const runtime of runtimes) {
      test(`basic template with ${runtime} runtime creates correct structure`, async () => {
        const tempDir = await createTempDir();

        try {
          await scaffoldProject(tempDir, {
            name: `test-${runtime}-app`,
            template: 'basic',
            runtime,
            skipInstall: true,
            skipGit: true,
          });

          // Assert basic structure exists
          expect(existsSync(join(tempDir, 'src/index.js'))).toBe(true);
          expect(existsSync(join(tempDir, 'src/components/HomePage.js'))).toBe(
            true
          );
          expect(existsSync(join(tempDir, 'package.json'))).toBe(true);

          // Read index.js for runtime-specific assertions
          const indexContent = await readFile(
            join(tempDir, 'src/index.js'),
            'utf-8'
          );

          // Assert runtime-specific content
          if (runtime === 'built-in') {
            expect(indexContent).toContain("import http from 'node:http'");
            expect(indexContent).toContain('server.listen');
          } else if (runtime === 'express') {
            expect(indexContent).toContain("import express from 'express'");
            expect(indexContent).toContain('render');
            expect(indexContent).toContain('app.listen');
          } else if (runtime === 'fastify') {
            expect(indexContent).toContain("import Fastify from 'fastify'");
            expect(indexContent).toContain('setupCoherent');
            expect(indexContent).toContain('fastify.listen');
          } else if (runtime === 'koa') {
            expect(indexContent).toContain("import Koa from 'koa'");
            expect(indexContent).toContain('setupCoherent');
            expect(indexContent).toContain('app.listen');
          }

          // Read and verify package.json
          const packageJsonContent = await readFile(
            join(tempDir, 'package.json'),
            'utf-8'
          );
          const packageJson = JSON.parse(packageJsonContent);

          // All should have @coherent.js/core
          expect(packageJson.dependencies['@coherent.js/core']).toBeDefined();

          // Runtime-specific deps
          if (runtime === 'express') {
            expect(packageJson.dependencies.express).toBeDefined();
            expect(
              packageJson.dependencies['@coherent.js/integrations']
            ).toBeDefined();
          } else if (runtime === 'fastify') {
            expect(packageJson.dependencies.fastify).toBeDefined();
            expect(
              packageJson.dependencies['@coherent.js/integrations']
            ).toBeDefined();
          } else if (runtime === 'koa') {
            expect(packageJson.dependencies.koa).toBeDefined();
            expect(
              packageJson.dependencies['@coherent.js/integrations']
            ).toBeDefined();
          }
        } finally {
          await cleanupTempDir(tempDir);
        }
      });
    }
  });

  describe('options removed in 3.0', () => {
    // database, auth and the Docker database setup went away with
    // @coherent.js/database; an old call must fail before writing anything.
    for (const removed of [
      { database: 'sqlite' },
      { database: 'sqlite', auth: 'jwt' },
      { dockerConfig: { port: 5432 } },
    ]) {
      test(`rejects ${Object.keys(removed).join(' + ')}`, async () => {
        const tempDir = await createTempDir();

        try {
          await expect(
            scaffoldProject(join(tempDir, 'app'), {
              name: 'test-removed-app',
              template: 'fullstack',
              runtime: 'built-in',
              ...removed,
              skipInstall: true,
              skipGit: true,
            })
          ).rejects.toThrow(/removed in 3\.0/);
          expect(existsSync(join(tempDir, 'app'))).toBe(false);
        } finally {
          await cleanupTempDir(tempDir);
        }
      });
    }
  });

  describe('P0: every generated source file parses', () => {
    const allPackages = [
      'api',
      'client',
      'i18n',
      'forms',
      'devtools',
      'seo',
      'testing',
    ];
    const configs = [
      {
        label: 'js-built-in-all-packages',
        language: 'javascript',
        runtime: 'built-in',
        packages: allPackages,
      },
      {
        label: 'js-koa-api',
        language: 'javascript',
        runtime: 'koa',
        packages: ['api'],
      },
      {
        label: 'ts-fastify-all-packages',
        language: 'typescript',
        runtime: 'fastify',
        packages: allPackages,
      },
      {
        label: 'ts-express-api',
        language: 'typescript',
        runtime: 'express',
        packages: ['api'],
      },
    ];

    for (const config of configs) {
      test(`${config.label}: all .js/.ts files are syntactically valid`, async () => {
        const tempDir = await createTempDir();

        try {
          await scaffoldProject(tempDir, {
            name: config.label,
            template: 'basic',
            runtime: config.runtime,
            language: config.language,
            packages: config.packages,
            skipInstall: true,
            skipGit: true,
          });

          const entries = await readdir(tempDir, {
            recursive: true,
            withFileTypes: true,
          });
          const sourceFiles = entries
            .filter(
              (e) => e.isFile() && ['.js', '.ts'].includes(extname(e.name))
            )
            .map((e) => join(e.parentPath, e.name));
          expect(sourceFiles.length).toBeGreaterThan(3);

          for (const file of sourceFiles) {
            const code = await readFile(file, 'utf-8');
            const loader = extname(file) === '.ts' ? 'ts' : 'js';
            // transform() throws on any syntax error, with the offending file named
            await transform(code, { loader }).catch((error) => {
              throw new Error(
                `Generated file does not parse: ${file}\n${error.message}`
              );
            });
          }
        } finally {
          await cleanupTempDir(tempDir);
        }
      });

      test(`${config.label}: test setup is runnable (vitest dep, matching script and file)`, async () => {
        const tempDir = await createTempDir();

        try {
          await scaffoldProject(tempDir, {
            name: config.label,
            template: 'basic',
            runtime: config.runtime,
            language: config.language,
            packages: config.packages,
            skipInstall: true,
            skipGit: true,
          });

          const pkg = JSON.parse(
            await readFile(join(tempDir, 'package.json'), 'utf-8')
          );
          const ext = config.language === 'typescript' ? '.ts' : '.js';

          // The test file the scaffold writes must be runnable by the test script
          expect(pkg.scripts.test).toBe('vitest run');
          expect(pkg.devDependencies.vitest).toBeDefined();
          expect(existsSync(join(tempDir, `tests/basic.test${ext}`))).toBe(
            true
          );
        } finally {
          await cleanupTempDir(tempDir);
        }
      });
    }
  });

  describe('TypeScript scaffold', () => {
    test('basic TypeScript scaffold creates correct structure', async () => {
      const tempDir = await createTempDir();

      try {
        await scaffoldProject(tempDir, {
          name: 'test-ts-app',
          template: 'basic',
          runtime: 'built-in',
          language: 'typescript',
          skipInstall: true,
          skipGit: true,
        });

        // Assert .ts files exist
        expect(existsSync(join(tempDir, 'src/index.ts'))).toBe(true);
        expect(existsSync(join(tempDir, 'src/components/HomePage.ts'))).toBe(
          true
        );

        // Assert tsconfig.json exists
        expect(existsSync(join(tempDir, 'tsconfig.json'))).toBe(true);

        // Verify tsconfig has correct settings
        const tsconfigContent = await readFile(
          join(tempDir, 'tsconfig.json'),
          'utf-8'
        );
        const tsconfig = JSON.parse(tsconfigContent);
        expect(tsconfig.compilerOptions.module).toBe('ESNext');

        // Verify package.json has typescript devDeps
        const packageJsonContent = await readFile(
          join(tempDir, 'package.json'),
          'utf-8'
        );
        const packageJson = JSON.parse(packageJsonContent);
        expect(packageJson.devDependencies.typescript).toBeDefined();
        expect(packageJson.devDependencies.tsx).toBeDefined();
      } finally {
        await cleanupTempDir(tempDir);
      }
    });
  });
});
