import { buildPackage } from '../../scripts/shared-build.mjs';

await buildPackage({
  packageName: '@coherent.js/core',
  entries: {
    index: './src/index.js',
    validate: './src/validate.js',
  },
  external: [],
});
