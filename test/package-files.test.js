/**
 * Every file a published package names in `files` must exist, or npm packs
 * the tarball without it and says nothing. Ten packages listed LICENSE
 * without having one, so 2.1.1 and earlier shipped with no license file.
 */

import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const packagesDir = join(import.meta.dirname, '..', 'packages');

const published = readdirSync(packagesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => join(packagesDir, entry.name))
  .filter((dir) => existsSync(join(dir, 'package.json')))
  .map((dir) => ({
    dir,
    manifest: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')),
  }))
  .filter(
    ({ manifest }) =>
      !manifest.private && manifest.name?.startsWith('@coherent.js/')
  );

describe('published package files', () => {
  it('publishes the three 3.0 packages and ai', () => {
    // Every other workspace package is private: 3.0 ships core, app and
    // client, and ai ships on its own 0.x versions.
    expect(published.map(({ manifest }) => manifest.name).sort()).toEqual([
      '@coherent.js/ai',
      '@coherent.js/app',
      '@coherent.js/client',
      '@coherent.js/core',
    ]);
  });

  for (const { dir, manifest } of published) {
    // Plain file names only: directories ("dist/") are built, globs may match nothing.
    const plainFiles = (manifest.files ?? []).filter(
      (f) => !f.endsWith('/') && !f.includes('*')
    );

    it(`${manifest.name} has every plain file it lists in "files"`, () => {
      const missing = plainFiles.filter((f) => !existsSync(join(dir, f)));
      expect(missing).toEqual([]);
    });

    it(`${manifest.name} ships a license`, () => {
      expect(plainFiles).toContain('LICENSE');
    });
  }
});
