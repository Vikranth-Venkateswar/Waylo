import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

describe('Admin costs and budget alerts (e2e)', () => {
  let t: TestApp;
  let admin: TestUser;
  let mod: TestUser;
  let prisma: InstanceType<typeof import('../src/common/prisma/prisma.service.js').PrismaService>;
  let costs: InstanceType<typeof import('../src/modules/admin/admin-costs.service.js').AdminCostsService>;
  let env: Record<string, unknown>;
  const saved: Record<string, unknown> = {};
  const realFetch = globalThis.fetch;
  let charges = 0;

  beforeAll(async () => {
    t = await createTestApp();
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    const { AdminCostsService } = await import('../src/modules/admin/admin-costs.service.js');
    env = (await import('../src/config/env.js')).env as unknown as Record<string, unknown>;
    prisma = t.get(PrismaService);
    costs = t.get(AdminCostsService);
    admin = await createUser(t);
    mod = await createUser(t);
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
    await prisma.user.update({ where: { id: mod.id }, data: { role: 'MODERATOR' } });

    for (const k of ['BUNNY_STREAM_LIBRARY_ID', 'BUNNY_STREAM_API_KEY', 'BUNNY_STREAM_CDN_HOST', 'BUNNY_BILLING_API_KEY', 'COSTS_MONTHLY_BUDGET_USD']) saved[k] = env[k];
    Object.assign(env, { BUNNY_STREAM_LIBRARY_ID: '77', BUNNY_STREAM_API_KEY: 'lib-key', BUNNY_STREAM_CDN_HOST: 'vz-fake.b-cdn.net', BUNNY_BILLING_API_KEY: 'billing-key', COSTS_MONTHLY_BUDGET_USD: 4 });

    // Fake Bunny: billing and library usage on the account API, views on the Stream API.
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const key = (init?.headers as Record<string, string> | undefined)?.AccessKey;
      if (url === 'https://api.bunny.net/billing') return key === 'billing-key' ? Response.json({ ThisMonthCharges: charges, Balance: 18.5, MonthlyBandwidthUsed: 3e9 }) : new Response('', { status: 401 });
      if (url === 'https://api.bunny.net/videolibrary/77') return Response.json({ StorageUsage: 2e9, TrafficUsage: 3e9, VideoCount: 4 });
      if (url.startsWith('https://video.bunnycdn.com/library/77/statistics')) return key === 'lib-key' ? Response.json({ viewsChart: { a: 10, b: 32 } }) : new Response('', { status: 401 });
      return realFetch(input, init);
    }) as typeof fetch;
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    Object.assign(env, saved);
    await t.close();
  });

  it('is for administrators only', async () => {
    await t.http.get('/api/v1/admin/costs').set('Authorization', mod.bearer).expect(403);
  });

  it("shows storage, Bunny's actual bill and the budget", async () => {
    charges = 1.2;
    const res = await t.http.get('/api/v1/admin/costs').set('Authorization', admin.bearer).expect(200);
    expect(res.body).toMatchObject({ budgetUsd: 4, bunny: { enabled: true, billingConnected: true, thisMonthChargesUsd: 1.2, balanceUsd: 18.5, storageBytes: 2e9, trafficBytesThisMonth: 3e9, videoCount: 4, viewsThisMonth: 42, errors: [] } });
    expect(res.body.lines.find((l: { label: string }) => l.label === 'Bunny Stream')).toMatchObject({ basis: 'actual', monthToDateUsd: 1.2 });
    expect(res.body.usedPct).toBeCloseTo(30, 0);
    expect(Array.isArray(res.body.storage)).toBe(true);
  });

  it('alerts each administrator once per threshold per month', async () => {
    charges = 3.1; // 77.5 % of $4
    expect(await costs.checkAlerts()).toBe(75);
    expect(await costs.checkAlerts()).toBeNull(); // already announced
    const sent = await prisma.notification.findMany({ where: { userId: admin.id, type: 'SYSTEM' } });
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('75%');
    expect(await prisma.notification.count({ where: { userId: mod.id, type: 'SYSTEM' } })).toBe(0); // admins only

    charges = 4.5; // over budget: one more alert, at 100 %
    expect(await costs.checkAlerts()).toBe(100);
    const list = await t.http.get('/api/v1/notifications').set('Authorization', admin.bearer).expect(200);
    expect(list.body.items[0]).toMatchObject({ type: 'system', target: { kind: 'system' } });
  });

  it("still answers when Bunny refuses the billing key, and says why", async () => {
    env.BUNNY_BILLING_API_KEY = 'wrong';
    try {
      const res = await t.http.get('/api/v1/admin/costs').set('Authorization', admin.bearer).expect(200);
      expect(res.body.bunny.thisMonthChargesUsd).toBeNull();
      expect(res.body.bunny.errors.join(' ')).toContain('401');
      expect(JSON.stringify(res.body)).not.toContain('billing-key');
    } finally {
      env.BUNNY_BILLING_API_KEY = 'billing-key';
    }
  });
});
