import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { inject } from 'vitest';

const ADMIN_URL = inject('adminUrl');
const TEMPLATE_DB = inject('templateDb');

function urlFor(db: string): string {
  const u = new URL(ADMIN_URL);
  u.pathname = `/${db}`;
  return u.toString();
}

export interface TestApp {
  app: INestApplication<App>;
  http: ReturnType<typeof request>;
  /** Injects a provider from the running app. */
  get<T>(token: unknown): T;
  close(): Promise<void>;
}

export interface TestUser {
  id: string;
  email: string;
  username: string;
  password: string;
  accessToken: string;
  refreshToken: string;
  /** `Authorization` header value. */
  bearer: string;
}

/**
 * Boots the real application against a fresh database cloned from the
 * migrated template. Call once per test file (`beforeAll`) and `close()` in
 * `afterAll`.
 */
export async function createTestApp(): Promise<TestApp> {
  const dbName = `${TEMPLATE_DB.replace('waylo_tpl_', 'waylo_t_')}_${randomBytes(5).toString('hex')}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${dbName}" TEMPLATE "${TEMPLATE_DB}"`);
  await admin.end();

  // The environment is read when the modules are first imported, so set it first.
  process.env.DATABASE_URL = urlFor(dbName);
  const { AppModule } = await import('../../src/app.module.js');
  const { configureApp } = await import('../../src/app.setup.js');
  const { PasswordHasher } = await import('@nestjs/authentication');

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PasswordHasher)
    .useValue(new PasswordHasher({ logN: 10 })) // the production cost is ~0.3 s per hash
    .compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({ rawBody: true });
  configureApp(app);
  await app.init();

  return {
    app,
    http: request(app.getHttpServer()),
    get: <T>(token: unknown) => app.get(token as never) as T,
    close: async () => {
      await app.close();
      const c = new pg.Client({ connectionString: ADMIN_URL });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`).catch(() => undefined);
      await c.end();
    },
  };
}

let counter = 0;

/** Registers a user through the real API and returns their credentials and tokens. */
export async function createUser(t: TestApp, overrides: Partial<{ name: string; username: string; email: string; password: string }> = {}): Promise<TestUser> {
  const n = `${Date.now().toString(36)}${(counter++).toString(36)}${randomBytes(2).toString('hex')}`;
  const body = {
    name: overrides.name ?? `Test User ${n}`,
    username: overrides.username ?? `user_${n}`,
    email: overrides.email ?? `user_${n}@example.com`,
    password: overrides.password ?? 'Passw0rd!test',
  };
  const res = await t.http.post('/api/v1/auth/register').send(body).expect(201);
  return {
    id: res.body.user.id,
    email: body.email,
    username: body.username,
    password: body.password,
    accessToken: res.body.tokens.accessToken,
    refreshToken: res.body.tokens.refreshToken,
    bearer: `Bearer ${res.body.tokens.accessToken}`,
  };
}
