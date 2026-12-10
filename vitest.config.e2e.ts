import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// End-to-end tests run against a real Postgres (see test/e2e/README.md).
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
