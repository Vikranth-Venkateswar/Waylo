import { defineConfig } from 'vitest/config';

// Unit tests: pure logic, no database or network.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts'],
    env: {
      NODE_ENV: 'test',
      WAYLO_SKIP_ENV_FILE: '1',
      DATABASE_URL: 'postgresql://unused:unused@localhost:1/unused',
      JWT_ACCESS_SECRET: 'test-only-secret-0123456789abcdef0123456789abcdef',
    },
  },
});
