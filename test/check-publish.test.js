import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const script = join(import.meta.dirname, '..', 'scripts', 'check-publish.mjs');

function run(version, agent, fields = {}, files = []) {
  const dir = mkdtempSync(join(tmpdir(), 'check-publish-'));
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: '@coherent.js/x', version, ...fields })
  );
  for (const file of files) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), '');
  }
  return spawnSync(process.execPath, [script], {
    cwd: dir,
    env: { ...process.env, npm_config_user_agent: agent },
    encoding: 'utf8',
  });
}

describe('check-publish (prepublishOnly)', () => {
  it('lets pnpm publish a versioned package', () => {
    expect(run('0.1.0-rc.0', 'pnpm/12.3.4 npm/? node/v22.12.0').status).toBe(0);
  });

  it('refuses npm publish, which ships workspace: ranges', () => {
    const result = run('0.1.0', 'npm/10.9.9 node/v22.12.0 darwin arm64');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'Publish with `pnpm publish`, not npm/10.9.9'
    );
  });

  it('refuses a package whose exports point at files that were not built', () => {
    const exports = {
      '.': { types: './types/index.d.ts', default: './dist/index.js' },
      './schema.json': './schema/s.json',
    };
    const result = run('0.1.0-rc.0', 'pnpm/12.3.4', { exports }, [
      'types/index.d.ts',
      'schema/s.json',
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'Missing ./dist/index.js: build the package first'
    );
  });

  it('lets a built package through', () => {
    const fields = {
      exports: { '.': './dist/index.js' },
      bin: { x: './bin/x.js' },
    };
    const result = run('0.1.0-rc.0', 'pnpm/12.3.4', fields, [
      'dist/index.js',
      'bin/x.js',
    ]);
    expect(result.status).toBe(0);
  });

  it('refuses version 0.0.0', () => {
    const result = run('0.0.0', 'pnpm/12.3.4');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Version is 0.0.0');
  });

  it('runs before every published package is packed', () => {
    for (const name of ['core', 'app', 'client', 'ai']) {
      const manifest = JSON.parse(
        readFileSync(
          join(import.meta.dirname, '..', 'packages', name, 'package.json'),
          'utf8'
        )
      );
      expect(manifest.scripts.prepublishOnly).toBe(
        'node ../../scripts/check-publish.mjs'
      );
    }
  });
});
