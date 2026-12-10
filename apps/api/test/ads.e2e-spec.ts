import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

type Prisma = InstanceType<typeof import('../src/common/prisma/prisma.service.js').PrismaService>;

const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms);
const ahead = (ms: number) => new Date(Date.now() + ms);

describe('Ads and sponsored events (e2e)', () => {
  let t: TestApp;
  let prisma: Prisma;
  let alice: TestUser;
  let bob: TestUser;
  let sponsorId: string;

  const campaign = (data: Record<string, unknown> = {}) =>
    prisma.campaign.create({ data: { sponsorId, type: 'ADVERTISING', name: 'Campaign', status: 'ACTIVE', startsAt: ago(DAY), endsAt: ahead(DAY), ...data } as never });
  const ad = (campaignId: string, data: Record<string, unknown> = {}) =>
    prisma.ad.create({ data: { campaignId, placement: 'HOME_FEED', headline: 'Ride further', ctaUrl: 'https://example.com/gear', status: 'ACTIVE', ...data } as never });
  const next = (user: TestUser, query: string) => t.http.get(`/api/v1/ads/next?${query}`).set('Authorization', user.bearer);
  const ids = (res: { body: { items: { id: string }[] } }) => res.body.items.map((i) => i.id);
  /** Every ad that the API would ever serve for a placement (rotation is random, so ask many times). */
  async function servedIds(user: TestUser, placement: string): Promise<Set<string>> {
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) for (const id of ids(await next(user, `placement=${placement}&count=3`).expect(200))) seen.add(id);
    return seen;
  }
  const clearAds = async () => {
    await prisma.campaign.deleteMany({});
  };

  beforeAll(async () => {
    t = await createTestApp();
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    prisma = t.get(PrismaService);
    alice = await createUser(t);
    bob = await createUser(t);
    sponsorId = (await prisma.sponsor.create({ data: { name: 'Trailhead Gear', website: 'https://example.com' } })).id;
  });
  afterAll(async () => {
    await t.close();
  });

  describe('GET /ads/next', () => {
    beforeEach(clearAds);

    it('requires sign-in', async () => {
      await t.http.get('/api/v1/ads/next?placement=homeFeed').expect(401);
    });

    it('serves only the two approved placements', async () => {
      await next(alice, 'placement=tracking').expect(400);
      await next(alice, 'placement=map').expect(400);
      await next(alice, 'placement=groupRide').expect(400);
      await next(alice, '').expect(400);
      await next(alice, 'placement=homeFeed&count=9').expect(400);
      await next(alice, 'placement=homeFeed').expect(200);
      await next(alice, 'placement=story').expect(200);
    });

    it('returns an empty list when nothing is running', async () => {
      const res = await next(alice, 'placement=homeFeed').expect(200);
      expect(res.body).toEqual({ items: [] });
    });

    it('labels every ad as sponsored and names the sponsor', async () => {
      const c = await campaign();
      const a = await ad(c.id, { body: 'Panniers that survive the monsoon.', ctaLabel: 'Shop now' });
      const res = await next(alice, 'placement=homeFeed').expect(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0]).toMatchObject({
        id: a.id,
        sponsored: true,
        label: 'Sponsored',
        sponsor: { name: 'Trailhead Gear' },
        headline: 'Ride further',
        body: 'Panniers that survive the monsoon.',
        ctaLabel: 'Shop now',
        ctaUrl: 'https://example.com/gear',
      });
    });

    it('keeps placements separate', async () => {
      const c = await campaign();
      const feed = await ad(c.id);
      const story = await ad(c.id, { placement: 'STORY' });
      expect([...(await servedIds(alice, 'homeFeed'))]).toEqual([feed.id]);
      expect([...(await servedIds(alice, 'story'))]).toEqual([story.id]);
    });

    it('serves only active ads of active campaigns inside their dates', async () => {
      const live = await ad((await campaign()).id);
      const notStarted = await ad((await campaign({ startsAt: ahead(DAY), endsAt: ahead(2 * DAY) })).id);
      const finished = await ad((await campaign({ startsAt: ago(3 * DAY), endsAt: ago(DAY) })).id);
      const pausedCampaign = await ad((await campaign({ status: 'PAUSED' })).id);
      const draftCampaign = await ad((await campaign({ status: 'DRAFT' })).id);
      const endedCampaign = await ad((await campaign({ status: 'ENDED' })).id);
      const c = await campaign();
      const draftAd = await ad(c.id, { status: 'DRAFT' });
      const pausedAd = await ad(c.id, { status: 'PAUSED' });
      const rejectedAd = await ad(c.id, { status: 'REJECTED' });

      const seen = await servedIds(alice, 'homeFeed');
      expect([...seen]).toEqual([live.id]);
      for (const hidden of [notStarted, finished, pausedCampaign, draftCampaign, endedCampaign, draftAd, pausedAd, rejectedAd]) expect(seen.has(hidden.id)).toBe(false);
    });

    it('stops serving a paused or archived sponsor', async () => {
      const other = await prisma.sponsor.create({ data: { name: 'Paused Brand', status: 'PAUSED' } });
      await ad((await campaign({ sponsorId: other.id })).id);
      expect((await servedIds(alice, 'homeFeed')).size).toBe(0);
    });

    it('stops at the campaign impression cap', async () => {
      const c = await campaign({ impressionCap: 2 });
      const a = await ad(c.id);
      expect(ids(await next(alice, 'placement=homeFeed').expect(200))).toEqual([a.id]);
      await t.http.post(`/api/v1/ads/${a.id}/impression`).set('Authorization', alice.bearer).expect(200);
      expect(ids(await next(alice, 'placement=homeFeed').expect(200))).toEqual([a.id]);
      await t.http.post(`/api/v1/ads/${a.id}/impression`).set('Authorization', bob.bearer).expect(200);
      expect(ids(await next(alice, 'placement=homeFeed').expect(200))).toEqual([]);
    });

    it('targets by stated interests only, and never returns the same ad twice', async () => {
      const cycling = await ad((await campaign({ targeting: { activityTypes: ['CYCLING'] } })).id);
      const moto = await ad((await campaign({ targeting: { activityTypes: ['MOTORCYCLE'] } })).id);
      const everyone = await ad((await campaign()).id);

      // No interests chosen: untargeted delivery.
      await prisma.user.update({ where: { id: alice.id }, data: { interests: [] } });
      expect(await servedIds(alice, 'homeFeed')).toEqual(new Set([cycling.id, moto.id, everyone.id]));

      await prisma.user.update({ where: { id: alice.id }, data: { interests: ['CYCLING'] } });
      expect(await servedIds(alice, 'homeFeed')).toEqual(new Set([cycling.id, everyone.id]));

      const res = await next(alice, 'placement=homeFeed&count=3').expect(200);
      expect(new Set(ids(res)).size).toBe(res.body.items.length);
      expect(res.body.items.length).toBe(2);
    });

    it('respects weights in rotation', async () => {
      const { AdsService } = await import('../src/modules/ads/ads.service.js');
      const svc = t.get<InstanceType<typeof AdsService>>(AdsService);
      const c = await campaign();
      const heavy = await ad(c.id, { weight: 99 });
      const light = await ad(c.id, { weight: 1 });
      const original = svc.random;
      try {
        // A draw of 0.5 lands inside the heavy ad's 99 % share whichever order the rows come back in.
        svc.random = () => 0.5;
        expect(ids(await next(alice, 'placement=homeFeed').expect(200))).toEqual([heavy.id]);
        expect(ids(await next(alice, 'placement=homeFeed&count=2').expect(200)).sort()).toEqual([heavy.id, light.id].sort());
      } finally {
        svc.random = original;
      }
    });
  });

  describe('impression and click tracking', () => {
    beforeEach(clearAds);

    it('counts once per viewer inside the dedupe window and rolls up by day', async () => {
      const a = await ad((await campaign()).id);
      const imp = (u: TestUser) => t.http.post(`/api/v1/ads/${a.id}/impression`).set('Authorization', u.bearer);
      const clk = (u: TestUser) => t.http.post(`/api/v1/ads/${a.id}/click`).set('Authorization', u.bearer);

      expect((await imp(alice).expect(200)).body).toEqual({ counted: true });
      expect((await imp(alice).expect(200)).body).toEqual({ counted: false });
      expect((await imp(alice).expect(200)).body).toEqual({ counted: false });
      expect((await imp(bob).expect(200)).body).toEqual({ counted: true });
      expect((await clk(alice).expect(200)).body).toEqual({ counted: true });
      expect((await clk(alice).expect(200)).body).toEqual({ counted: false });

      const row = await prisma.ad.findUniqueOrThrow({ where: { id: a.id } });
      expect(row.impressionCount).toBe(2);
      expect(row.clickCount).toBe(1);
      expect(await prisma.adEvent.count({ where: { adId: a.id, kind: 'IMPRESSION' } })).toBe(2);
      expect(await prisma.adEvent.count({ where: { adId: a.id, kind: 'CLICK' } })).toBe(1);
      const daily = await prisma.adStatDaily.findMany({ where: { adId: a.id } });
      expect(daily).toHaveLength(1);
      expect(daily[0]).toMatchObject({ impressions: 2, clicks: 1 });
      expect(daily[0]!.day.toISOString().slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
    });

    it('rejects unknown, malformed and non-active ads, and anonymous callers', async () => {
      const paused = await ad((await campaign()).id, { status: 'PAUSED' });
      await t.http.post(`/api/v1/ads/${paused.id}/impression`).set('Authorization', alice.bearer).expect(404);
      await t.http.post('/api/v1/ads/019b0000-0000-7000-8000-000000000000/click').set('Authorization', alice.bearer).expect(404);
      await t.http.post('/api/v1/ads/not-an-id/impression').set('Authorization', alice.bearer).expect(400);
      await t.http.post(`/api/v1/ads/${paused.id}/impression`).expect(401);
      expect((await prisma.ad.findUniqueOrThrow({ where: { id: paused.id } })).impressionCount).toBe(0);
    });
  });

  describe('sponsored events and challenges', () => {
    let campaignId: string;
    let n = 0;

    const event = (data: Record<string, unknown> = {}) =>
      prisma.sponsoredEvent.create({
        data: { campaignId, kind: 'CHALLENGE', title: `Monsoon 100 #${++n}`, description: 'Ride 100 km', startsAt: ago(2 * DAY), endsAt: ahead(5 * DAY), goalType: 'DISTANCE_KM', goalValue: 100, published: true, ...data } as never,
      });
    const activity = (userId: string, data: Record<string, unknown> = {}) =>
      prisma.activity.create({
        data: { userId, type: 'CYCLING', status: 'COMPLETED', title: 'Ride', startedAt: ago(DAY), endedAt: ago(DAY - 3_600_000), distanceM: 40_000, movingSec: 3600, elevationGainM: 300, ...data } as never,
      });
    async function complete(row: { id: string; userId: string; type: string; distanceM: number; movingSec: number; elevationGainM: number | null; startedAt: Date | null; endedAt: Date | null }) {
      const { EventEmitter2 } = await import('@nestjs/event-emitter');
      await t.get<InstanceType<typeof EventEmitter2>>(EventEmitter2).emitAsync('activity.completed', {
        activityId: row.id,
        userId: row.userId,
        type: row.type,
        distanceM: row.distanceM,
        movingSec: row.movingSec,
        elevationGainM: row.elevationGainM,
        startedAt: row.startedAt,
        endedAt: row.endedAt,
      });
    }
    const join = (u: TestUser, id: string) => t.http.post(`/api/v1/sponsored-events/${id}/join`).set('Authorization', u.bearer);
    const mine = async (u: TestUser, id: string) => (await t.http.get(`/api/v1/sponsored-events/${id}`).set('Authorization', u.bearer).expect(200)).body.me;

    beforeAll(async () => {
      await clearAds();
      campaignId = (await prisma.campaign.create({ data: { sponsorId, type: 'SPONSORED_CHALLENGE', name: 'Monsoon', status: 'ACTIVE', startsAt: ago(3 * DAY), endsAt: ahead(7 * DAY) } })).id;
    });
    beforeEach(async () => {
      await prisma.sponsoredEvent.deleteMany({});
      await prisma.activity.deleteMany({});
    });

    it('lists published events with a sponsored label, to anyone', async () => {
      const shown = await event();
      const draft = await event({ published: false });
      const over = await event({ startsAt: ago(9 * DAY), endsAt: ago(DAY) });
      const upcoming = await event({ kind: 'RIDE', goalType: 'NONE', goalValue: null, startsAt: ahead(DAY), endsAt: ahead(2 * DAY), locationName: 'Marina Beach', lat: 13.05, lng: 80.28 });

      const res = await t.http.get('/api/v1/sponsored-events').expect(200);
      expect(ids(res)).toEqual([shown.id, upcoming.id]);
      expect(res.body.items[0]).toMatchObject({ sponsored: true, label: 'Sponsored', sponsor: { name: 'Trailhead Gear' }, kind: 'challenge', state: 'active', goal: { type: 'distanceKm', value: 100, unit: 'km' }, participantCount: 0 });
      expect(res.body.items[0].me).toBeUndefined();
      expect(res.body.items[1]).toMatchObject({ kind: 'ride', state: 'upcoming', locationName: 'Marina Beach', coord: { latitude: 13.05, longitude: 80.28 } });
      expect(res.body.items[1].goal).toBeUndefined();

      expect(ids(await t.http.get('/api/v1/sponsored-events?when=active').expect(200))).toEqual([shown.id]);
      expect(ids(await t.http.get('/api/v1/sponsored-events?kind=ride').expect(200))).toEqual([upcoming.id]);
      await t.http.get(`/api/v1/sponsored-events/${draft.id}`).expect(404);
      await t.http.get('/api/v1/sponsored-events?kind=livestream').expect(400);
      // An ended event stays readable by link, but is never listed and cannot be joined.
      expect((await t.http.get(`/api/v1/sponsored-events/${over.id}`).expect(200)).body.state).toBe('ended');
      expect((await join(alice, over.id).expect(409)).body.code).toBe('event_ended');
    });

    it('hides events when the campaign is paused', async () => {
      const e = await event();
      await prisma.campaign.update({ where: { id: campaignId }, data: { status: 'PAUSED' } });
      try {
        expect(ids(await t.http.get('/api/v1/sponsored-events').expect(200))).toEqual([]);
        await t.http.get(`/api/v1/sponsored-events/${e.id}`).expect(404);
        await join(alice, e.id).expect(404);
      } finally {
        await prisma.campaign.update({ where: { id: campaignId }, data: { status: 'ACTIVE' } });
      }
    });

    it('joins and leaves idempotently, keeping the participant count right', async () => {
      const e = await event();
      await t.http.post(`/api/v1/sponsored-events/${e.id}/join`).expect(401);
      expect((await join(alice, e.id).expect(200)).body).toMatchObject({ participantCount: 1, me: { joined: true, progress: 0, completed: false } });
      expect((await join(alice, e.id).expect(200)).body.participantCount).toBe(1);
      expect((await join(bob, e.id).expect(200)).body.participantCount).toBe(2);
      await t.http.delete(`/api/v1/sponsored-events/${e.id}/join`).set('Authorization', alice.bearer).expect(204);
      await t.http.delete(`/api/v1/sponsored-events/${e.id}/join`).set('Authorization', alice.bearer).expect(204);
      expect((await prisma.sponsoredEvent.findUniqueOrThrow({ where: { id: e.id } })).participantCount).toBe(1);
      expect(await mine(alice, e.id)).toEqual({ joined: false, progress: 0, completed: false });
    });

    it('advances a distance challenge when an activity completes, without double counting', async () => {
      const e = await event();
      await join(alice, e.id).expect(200);

      const first = await activity(alice.id);
      await complete(first);
      expect(await mine(alice, e.id)).toEqual({ joined: true, progress: 40, completed: false });

      // The same completion delivered twice must not add the distance again.
      await complete(first);
      expect(await mine(alice, e.id)).toEqual({ joined: true, progress: 40, completed: false });

      const second = await activity(alice.id, { distanceM: 65_500, startedAt: ago(7_200_000), endedAt: ago(3_600_000) });
      await complete(second);
      expect(await mine(alice, e.id)).toEqual({ joined: true, progress: 105.5, completed: true });
      const row = await prisma.sponsoredEventParticipant.findUniqueOrThrow({ where: { eventId_userId: { eventId: e.id, userId: alice.id } } });
      expect(row.completedAt).not.toBeNull();
    });

    it('ignores activities of the wrong type, outside the window, simulated, or by people who have not joined', async () => {
      const e = await event({ activityType: 'CYCLING' });
      await join(alice, e.id).expect(200);

      await complete(await activity(alice.id, { type: 'RUNNING' }));
      await complete(await activity(alice.id, { startedAt: ago(5 * DAY), endedAt: ago(5 * DAY - 3_600_000) }));
      await complete(await activity(alice.id, { source: 'SIMULATED' }));
      await complete(await activity(alice.id, { status: 'DISCARDED' }));
      await complete(await activity(bob.id));
      expect(await mine(alice, e.id)).toEqual({ joined: true, progress: 0, completed: false });
      expect(await prisma.sponsoredEventParticipant.count({ where: { eventId: e.id } })).toBe(1);

      await complete(await activity(alice.id, { distanceM: 12_340 }));
      expect(await mine(alice, e.id)).toEqual({ joined: true, progress: 12.34, completed: false });
    });

    it('counts activities already completed inside the window when joining', async () => {
      const e = await event({ goalType: 'ACTIVITY_COUNT', goalValue: 2 });
      await activity(alice.id);
      await activity(alice.id, { startedAt: ago(7_200_000), endedAt: ago(3_600_000) });
      expect((await join(alice, e.id).expect(200)).body.me).toEqual({ joined: true, progress: 2, completed: true });
    });

    it('supports moving-time and elevation goals', async () => {
      const hours = await event({ goalType: 'MOVING_HOURS', goalValue: 10 });
      const climb = await event({ goalType: 'ELEVATION_M', goalValue: 1000 });
      await join(alice, hours.id).expect(200);
      await join(alice, climb.id).expect(200);
      await complete(await activity(alice.id, { movingSec: 5400, elevationGainM: 450 }));
      // An activity with no reliable altitude adds nothing to the climb (never estimated).
      await complete(await activity(alice.id, { movingSec: 1800, elevationGainM: null, startedAt: ago(7_200_000), endedAt: ago(3_600_000) }));
      expect((await mine(alice, hours.id)).progress).toBe(2);
      expect((await mine(alice, climb.id)).progress).toBe(450);
    });

    it('ranks the leaderboard by progress and exposes no location', async () => {
      const e = await event();
      await join(alice, e.id).expect(200);
      await join(bob, e.id).expect(200);
      await complete(await activity(alice.id, { distanceM: 20_000 }));
      await complete(await activity(bob.id, { distanceM: 120_000 }));

      const res = await t.http.get(`/api/v1/sponsored-events/${e.id}/leaderboard`).expect(200);
      expect(res.body.items.map((i: { rank: number; user: { id: string }; progress: number; completed: boolean }) => [i.rank, i.user.id, i.progress, i.completed])).toEqual([
        [1, bob.id, 120, true],
        [2, alice.id, 20, false],
      ]);
      expect(JSON.stringify(res.body)).not.toMatch(/latitude|longitude|polyline|"lat"|"lng"|email/i);
    });
  });
});
