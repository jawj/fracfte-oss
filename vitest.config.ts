import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Compile JSX the same way the Worker does (hono/jsx), so views render in tests.
  esbuild: { jsx: 'automatic', jsxImportSource: 'hono/jsx' },
  test: {
    environment: 'node',
    globalSetup: './test/global-setup.ts',
    setupFiles: ['./test/setup.ts'],
    hookTimeout: 30_000,
    testTimeout: 30_000,
    // Integration tests share one Postgres; run files sequentially to keep data deterministic.
    fileParallelism: false,
  },
});
