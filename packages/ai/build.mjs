import { rmSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });

await build({
  entryPoints: ['src/index.js'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  outfile: 'dist/index.js',
  external: ['@coherent.js/core', 'node:*'],
  sourcemap: true,
});

console.log('✅ @coherent.js/ai built successfully');
