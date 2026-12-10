import { execFileSync } from 'node:child_process';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

/**
 * Runs once per e2e run: creates a template database with every migration
 * applied. Each test file clones it in a few milliseconds, so files run in
 * parallel without sharing rows. Names include this run's process id, so
 * several runs on one machine (or several developers / agents) never collide.
 */
const ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgresql://waylo:waylo_dev_password@localhost:54329/postgres';

declare module 'vitest' {
  export interface ProvidedContext {
    templateDb: string;
    adminUrl: string;
  }
}

function urlFor(db: string): string {
  const u = new URL(ADMIN_URL);
  u.pathname = `/${db}`;
  return u.toString();
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const run = `${process.pid}_${Date.now().toString(36)}`;
  const template = `waylo_tpl_${run}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  // Databases left by runs that were killed more than two hours ago.
  const stale = await admin.query<{ datname: string }>(
    `SELECT d.datname FROM pg_database d WHERE (d.datname LIKE 'waylo_tpl_%' OR d.datname LIKE 'waylo_t_%')
       AND (pg_stat_file('base/' || d.oid || '/PG_VERSION')).modification < now() - interval '2 hours'`,
  );
  for (const { datname } of stale.rows) await admin.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`).catch(() => undefined);
  await admin.query(`CREATE DATABASE "${template}"`);
  await admin.end();

  execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: urlFor(template), WAYLO_SKIP_ENV_FILE: '1' },
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });

  project.provide('templateDb', template);
  project.provide('adminUrl', ADMIN_URL);

  return async () => {
    const c = new pg.Client({ connectionString: ADMIN_URL });
    await c.connect();
    const mine = await c.query<{ datname: string }>(`SELECT datname FROM pg_database WHERE datname = $1 OR datname LIKE $2`, [template, `waylo_t_${run}_%`]);
    for (const { datname } of mine.rows) await c.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`).catch(() => undefined);
    await c.end();
  };
}
