import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    maxWorkers: 1,
    isolate: false,
    hookTimeout: 30000,
    reporters: [['default', { summary: false }]],
  },
});
