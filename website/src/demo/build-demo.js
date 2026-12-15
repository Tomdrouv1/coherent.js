/**
 * Builds the live demos into a site folder: for each, the service worker
 * bundle (at the root, so it may control its folder), the page that
 * registers it and the partial-update client the app's pages import. The
 * todo app is at /demo/ (demo-sw.js), the agent, played back from a
 * recording, at /demo/agent/ (demo-agent-sw.js). Used by website/build.js
 * and by the end-to-end tests. Needs the packages built (pnpm build).
 */

import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

export async function buildDemo(outDir) {
  const { build } = await import('esbuild');
  const worker = {
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    logLevel: 'warning',
  };
  await build({
    ...worker,
    entryPoints: [path.join(here, 'sw.js')],
    outfile: path.join(outDir, 'demo-sw.js'),
    alias: {
      '@coherent.js/app': path.join(repoRoot, 'packages/app/dist/index.js'),
      '@coherent.js/core/validate': path.join(
        repoRoot,
        'packages/core/dist/validate.js'
      ),
      '@coherent.js/core': path.join(repoRoot, 'packages/core/dist/index.js'),
    },
  });
  await build({
    ...worker,
    entryPoints: [path.join(here, '../agent-demo/sw.js')],
    outfile: path.join(outDir, 'demo-agent-sw.js'),
    alias: {
      '@coherent.js/ai': path.join(repoRoot, 'packages/ai/dist/index.js'),
      '@coherent.js/app': path.join(repoRoot, 'packages/app/dist/index.js'),
      '@coherent.js/core/schema.json': path.join(
        repoRoot,
        'packages/core/schema/coherent-node.schema.json'
      ),
      '@coherent.js/core/validate': path.join(
        repoRoot,
        'packages/core/dist/validate.js'
      ),
      '@coherent.js/core': path.join(repoRoot, 'packages/core/dist/index.js'),
    },
  });
  for (const folder of ['demo', 'demo/agent']) {
    await mkdir(path.join(outDir, folder), { recursive: true });
    await copyFile(
      path.join(repoRoot, 'website/public', folder, 'index.html'),
      path.join(outDir, folder, 'index.html')
    );
    await copyFile(
      path.join(repoRoot, 'packages/client/dist/partial.js'),
      path.join(outDir, folder, 'coherent-partial.js')
    );
  }
}
