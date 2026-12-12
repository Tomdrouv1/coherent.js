import { rmSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });

// The JSON Schema validator comes from @coherent.js/api and is bundled in,
// as in @coherent.js/app, so the package depends on @coherent.js/core alone.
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
