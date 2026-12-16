import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(import.meta.dirname, '..', 'scripts', 'check-publish.mjs');

function run(version, agent) {
  const dir = mkdtempSync(join(tmpdir(), 'check-publish-'));
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: '@coherent.js/x', version })
  );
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
