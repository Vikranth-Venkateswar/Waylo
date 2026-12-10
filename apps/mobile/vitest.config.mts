import { defineConfig } from 'vitest/config';

/**
 * Unit tests for the pure TypeScript parts of the app (tracking engine, sync
 * queue, HTTP client). They run in Node and must not import react-native or
 * expo modules.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
