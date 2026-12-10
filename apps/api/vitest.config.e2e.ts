import { defineConfig } from 'vitest/config';

// End-to-end tests: the real app against real PostgreSQL/PostGIS and Redis
// (start them with `docker compose -f ../../infra/docker-compose.dev.yml up -d`).
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['./test/utils/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Each file boots the whole app with its own connection pool; more than this exhausts PostgreSQL's connection limit.
    maxWorkers: 6,
    env: {
      NODE_ENV: 'test',
      WAYLO_SKIP_ENV_FILE: '1',
      DATABASE_URL: 'postgresql://waylo:waylo_dev_password@localhost:54329/waylo_test_template',
      REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6380/1',
      JWT_ACCESS_SECRET: 'test-only-secret-0123456789abcdef0123456789abcdef',
      THROTTLE_LIMIT: '100000',
      AUTH_THROTTLE_LIMIT: '100000',
      S3_ENDPOINT: 'http://localhost:9100',
      S3_FORCE_PATH_STYLE: 'true',
      S3_ACCESS_KEY_ID: 'test',
      S3_SECRET_ACCESS_KEY: 'test',
      S3_BUCKET: 'waylo-media',
      PAYMENTS_PROVIDER: 'mock',
      PAYOUT_PROVIDER: 'mock',
    },
  },
});
