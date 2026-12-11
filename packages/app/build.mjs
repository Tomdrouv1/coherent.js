import { rmSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });

// The JSON Schema validator comes from @coherent.js/api and is bundled in,
// so the published package depends on @coherent.js/core alone.
for (const entry of [
  'src/index.js',
  'src/node.js',
  'src/mcp.js',
  'src/redis.js',
  'src/postgres.js',
  'src/testing.js',
]) {
  await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    outfile: entry.replace('src/', 'dist/'),
    external: ['@coherent.js/core', 'node:*'],
    minify: false,
    sourcemap: true,
  });
}

console.log('✅ @coherent.js/app built successfully');
