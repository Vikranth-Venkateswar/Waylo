import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

const V1 = '/api/v1';
const MISSING = '019a0000-0000-7000-8000-000000000000';
type Item = { id: string; name: string };

describe('Explore marketplace (e2e)', () => {
  let t: TestApp;
  let prisma: PrismaService;
  let u: TestUser;
  beforeAll(async () => {
    t = await createTestApp();
    prisma = t.get<PrismaService>((await import('../src/common/prisma/prisma.service.js')).PrismaService);
    u = await createUser(t);
  });
  afterAll(async () => {
    await t.close();
  });

  const get = (path: string) => t.http.get(`${V1}${path}`).set('Authorization', u.bearer);
  const names = (res: { body: { items: Item[] } }) => res.body.items.map((i) => i.name);

  it('requires sign-in and validates filters', async () => {
    await t.http.get(`${V1}/explore/stays`).expect(401);
    await t.http.get(`${V1}/explore/gear`).expect(401);
    await t.http.get(`${V1}/explore/experiences`).expect(401);
    await get('/explore/stays?type=castle').expect(400);
    await get('/explore/gear?category=RAIN_THERMAL').expect(400);
    await get('/explore/experiences/not-a-uuid').expect(400);
    await get(`/explore/stays/${MISSING}`).expect(404);
  });

  it('ships the sample listings, labelled as samples and not bookable', async () => {
    const stays = await get('/explore/stays?limit=50').expect(200);
    expect(stays.body.items.length).toBeGreaterThan(0);
    for (const s of stays.body.items) expect(s).toMatchObject({ isSample: true, bookable: false });
    expect(stays.body.items[0].images.length).toBeGreaterThan(0);
    const gear = await get('/explore/gear?limit=50').expect(200);
    for (const g of gear.body.items) expect(g).toMatchObject({ isSample: true, purchasable: false });
    const exp = await get('/explore/experiences?limit=50').expect(200);
    for (const e of exp.body.items) expect(e).toMatchObject({ isSample: true, bookable: false, operator: { name: expect.any(String) } });
  });

  it('lists only published stays, filters by type and search, and pages', async () => {
    const base = { city: 'Zzyzx', region: 'Test', locationName: 'Zzyzx valley', priceFromMinor: 100_000, hostName: 'Host', amenities: [], imageUrls: [] };
    const a = await prisma.stay.create({ data: { ...base, name: 'Zzyzx Camp A', type: 'CAMPSITE', published: true } });
    await prisma.stay.create({ data: { ...base, name: 'Zzyzx Camp B', type: 'CAMPSITE', tier: 'SELECT', published: true } });
    const hidden = await prisma.stay.create({ data: { ...base, name: 'Zzyzx Draft', type: 'CAMPSITE', published: false } });
    await prisma.stay.create({ data: { ...base, name: 'Zzyzx Villa', type: 'VILLA', published: true } });

    expect(names(await get('/explore/stays?q=zzyzx&type=campsite').expect(200)).sort()).toEqual(['Zzyzx Camp A', 'Zzyzx Camp B']);
    const page1 = await get('/explore/stays?q=zzyzx&limit=2').expect(200);
    expect(page1.body.items).toHaveLength(2);
    const page2 = await get(`/explore/stays?q=zzyzx&limit=2&cursor=${page1.body.nextCursor}`).expect(200);
    expect(page2.body.nextCursor).toBeNull();
    expect([...names(page1), ...names(page2)].sort()).toEqual(['Zzyzx Camp A', 'Zzyzx Camp B', 'Zzyzx Villa']);

    expect((await get(`/explore/stays/${a.id}`).expect(200)).body).toMatchObject({ id: a.id, type: 'campsite', tier: null, isSample: false, bookable: false });
    await get(`/explore/stays/${hidden.id}`).expect(404);
  });

  it('filters gear by snake_case category and experiences by category, with schedules', async () => {
    const g = await prisma.gearProduct.create({
      data: { name: 'Zzyzx Thermal', brand: 'Testline', category: 'RAIN_THERMAL', priceMinor: 199_900, mrpMinor: 249_900, sellerName: 'Testline', highlights: ['Warm'], imageUrls: [], published: true },
    });
    const res = await get('/explore/gear?category=rain_thermal&q=zzyzx').expect(200);
    expect(res.body.items).toEqual([expect.objectContaining({ id: g.id, category: 'rain_thermal', mrpMinor: 249_900, purchasable: false })]);
    expect((await get('/explore/gear?category=helmets&q=zzyzx').expect(200)).body.items).toEqual([]);

    const e = await prisma.experience.create({
      data: {
        name: 'Zzyzx Kayak',
        category: 'WATER',
        city: 'Zzyzx',
        region: 'Test',
        locationName: 'Lake',
        priceMinor: 150_000,
        durationMinutes: 120,
        operatorName: 'Paddlers',
        included: [],
        requirements: ['Can swim'],
        imageUrls: [],
        schedule: [{ date: '2027-01-05', times: ['07:00'] }],
        published: true,
      },
    });
    expect((await get('/explore/experiences?category=water&q=zzyzx').expect(200)).body.items.map((i: Item) => i.id)).toEqual([e.id]);
    expect((await get(`/explore/experiences/${e.id}`).expect(200)).body).toMatchObject({ schedule: [{ date: '2027-01-05', times: ['07:00'] }], requirements: ['Can swim'], bookable: false });
  });
});
