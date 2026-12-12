import { defineConfig } from 'vitest/config';
import { coherentSources, sharedTestOptions } from '../../vitest.shared.js';

export default defineConfig({
  plugins: [coherentSources()],
  test: {
    ...sharedTestOptions,
    include: ['test/**/*.{test,spec}.{js,ts}'],
  },
});
