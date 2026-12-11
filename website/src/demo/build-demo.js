/**
 * Builds the live demo into a site folder: the service worker bundle
 * (demo-sw.js at the root, so it may control /demo/), the page that
 * registers it (demo/index.html) and the partial-update client the app's
 * pages import (demo/coherent-partial.js). Used by website/build.js and by
 * the end-to-end test. Needs the packages built (pnpm build).
 */

import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

export async function buildDemo(outDir) {
  const { build } = await import('esbuild');
  await build({
    entryPoints: [path.join(here, 'sw.js')],
    outfile: path.join(outDir, 'demo-sw.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    alias: {
      '@coherent.js/app': path.join(repoRoot, 'packages/app/dist/index.js'),
      '@coherent.js/core': path.join(repoRoot, 'packages/core/dist/index.js'),
    },
    logLevel: 'warning',
  });
  await mkdir(path.join(outDir, 'demo'), { recursive: true });
  await copyFile(
    path.join(repoRoot, 'website/public/demo/index.html'),
    path.join(outDir, 'demo', 'index.html')
  );
  await copyFile(
    path.join(repoRoot, 'packages/client/dist/partial.js'),
    path.join(outDir, 'demo', 'coherent-partial.js')
  );
}
