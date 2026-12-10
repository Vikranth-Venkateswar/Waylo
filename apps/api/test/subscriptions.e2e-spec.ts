import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

const DAY = 86_400_000;

describe('Creator subscriptions and exclusive content (e2e)', () => {
  let t: TestApp;
  let prisma: any;
  let payments: any;
  let ledger: any;
  let creators: any;
  let subs: any;
  let storage: any;
  let creator: TestUser;
  let fan: TestUser;
  let stranger: TestUser;
  let n = 0;

  const api = (u: TestUser) => ({
    get: (p: string) => t.http.get(`/api/v1${p}`).set('Authorization', u.bearer),
    post: (p: string, body: unknown = {}) => t.http.post(`/api/v1${p}`).set('Authorization', u.bearer).send(body as object),
    put: (p: string, body: unknown) => t.http.put(`/api/v1${p}`).set('Authorization', u.bearer).send(body as object),
    patch: (p: string, body: unknown) => t.http.patch(`/api/v1${p}`).set('Authorization', u.bearer).send(body as object),
    del: (p: string) => t.http.delete(`/api/v1${p}`).set('Authorization', u.bearer),
  });
  const key = () => `test-key-${Date.now()}-${n++}`;

  /** Subscribes and completes the (mock) checkout. */
  async function subscribeAndPay(user: TestUser, to: TestUser) {
    const res = await api(user).post(`/users/${to.id}/subscribe`).set('Idempotency-Key', key()).expect(201);
    await api(user).post(`/payments/${res.body.payment.id}/mock-complete`).expect(200);
    return res.body as { subscription: { id: string }; payment: { id: string } };
  }

  async function approvedCreator(priceMinor = 19_900): Promise<TestUser> {
    const u = await createUser(t);
    await creators.approve(u.id, null);
    await api(u).put('/creator/subscription-plan', { enabled: true, priceMinor, benefits: 'Behind-the-scenes rides' }).expect(200);
    return u;
  }

  /** Uploads a real image through the media API. */
  async function upload(u: TestUser, purpose: 'post' | 'exclusive'): Promise<string> {
    const file = await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 200, g: 40, b: 40 } } }).jpeg().toBuffer();
    const ticket = await api(u).post('/media/uploads', { type: 'image', contentType: 'image/jpeg', sizeBytes: file.length, purpose }).expect(201);
    const put = await fetch(ticket.body.upload.url, { method: 'PUT', headers: ticket.body.upload.headers, body: new Uint8Array(file) });
    expect(put.ok).toBe(true);
    const done = await api(u).post(`/media/${ticket.body.media.id}/complete`).expect(200);
    expect(done.body.status).toBe('ready');
    return ticket.body.media.id;
  }

  beforeAll(async () => {
    t = await createTestApp();
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    const { PaymentsService } = await import('../src/modules/monetisation/payments.service.js');
    const { LedgerService } = await import('../src/modules/monetisation/ledger.service.js');
    const { CreatorsService } = await import('../src/modules/monetisation/creators.service.js');
    const { SubscriptionsService } = await import('../src/modules/subscriptions/subscriptions.service.js');
    const { StorageService } = await import('../src/modules/media/storage.service.js');
    prisma = t.get(PrismaService);
    payments = t.get(PaymentsService);
    ledger = t.get(LedgerService);
    creators = t.get(CreatorsService);
    subs = t.get(SubscriptionsService);
    storage = t.get(StorageService);
    [creator, fan, stranger] = await Promise.all([createUser(t), createUser(t), createUser(t)]);
  });
  afterAll(async () => t.close());

  describe('plan', () => {
    it('needs sign-in and creator approval', async () => {
      await t.http.get('/api/v1/creator/subscription-plan').expect(401);
      await t.http.put('/api/v1/creator/subscription-plan').send({ enabled: true, priceMinor: 9_900 }).expect(401);
      const own = await api(creator).get('/creator/subscription-plan').expect(200);
      expect(own.body).toMatchObject({ configured: false, enabled: false, eligible: false, limits: { minPriceMinor: 4_900, maxPriceMinor: 999_900 } });
      await api(creator).put('/creator/subscription-plan', { enabled: true, priceMinor: 9_900 }).expect(403);
      // Not subscribable, and no exclusive posts, until a plan exists.
      expect((await api(fan).get(`/users/${creator.id}/subscription-plan`).expect(200)).body).toMatchObject({ canSubscribe: false });
      expect((await api(fan).post(`/users/${creator.id}/subscribe`).set('Idempotency-Key', key()).expect(409)).body.code).toBe('subscriptions_not_offered');
    });

    it('validates the price against the configured limits', async () => {
      await creators.approve(creator.id, null);
      expect((await api(creator).put('/creator/subscription-plan', { enabled: true }).expect(400)).body.code).toBe('price_required');
      expect((await api(creator).put('/creator/subscription-plan', { enabled: true, priceMinor: 100 }).expect(400)).body.code).toBe('invalid_price');
      expect((await api(creator).put('/creator/subscription-plan', { enabled: true, priceMinor: 10_000_000 }).expect(400)).body.code).toBe('invalid_price');
      await api(creator).put('/creator/subscription-plan', { enabled: true, priceMinor: 99.5 }).expect(400);
      await api(creator).put('/creator/subscription-plan', {}).expect(400);
      const ok = await api(creator).put('/creator/subscription-plan', { enabled: true, priceMinor: 19_900, benefits: 'Exclusive ride films' }).expect(200);
      expect(ok.body).toMatchObject({ configured: true, enabled: true, eligible: true, priceMinor: 19_900, currency: 'INR', period: 'month', benefits: 'Exclusive ride films' });
    });

    it('shows the plan and a Subscribe option on the profile, but not to the creator themselves', async () => {
      const seen = await api(fan).get(`/users/${creator.id}/subscription-plan`).expect(200);
      expect(seen.body).toMatchObject({ creatorId: creator.id, canSubscribe: true, plan: { priceMinor: 19_900, period: 'month', benefits: 'Exclusive ride films' } });
      expect(seen.body.subscription).toBeUndefined();
      expect((await api(creator).get(`/users/${creator.id}/subscription-plan`).expect(200)).body.canSubscribe).toBe(false);
      await t.http.get(`/api/v1/users/${creator.id}/subscription-plan`).expect(401);
    });
  });

  describe('subscribing', () => {
    let subscriptionId: string;
    let paymentId: string;

    it('requires an Idempotency-Key, refuses self-subscription and blocked pairs', async () => {
      expect((await api(fan).post(`/users/${creator.id}/subscribe`).expect(400)).body.code).toBe('idempotency_key_required');
      expect((await api(creator).post(`/users/${creator.id}/subscribe`).set('Idempotency-Key', key()).expect(400)).body.code).toBe('cannot_subscribe_to_self');
      const blocked = await createUser(t);
      await api(creator).post(`/users/${blocked.id}/block`).expect((r) => expect([200, 201, 204]).toContain(r.status));
      await api(blocked).post(`/users/${creator.id}/subscribe`).set('Idempotency-Key', key()).expect(404);
      await t.http.post(`/api/v1/users/${creator.id}/subscribe`).set('Idempotency-Key', key()).expect(401);
    });

    it('starting a subscription gives no access; the same key returns the same payment', async () => {
      const k = key();
      const first = await api(fan).post(`/users/${creator.id}/subscribe`).set('Idempotency-Key', k).expect(201);
      expect(first.body.subscription).toMatchObject({ status: 'pending', active: false, priceMinor: 19_900 });
      expect(first.body.payment).toMatchObject({ status: 'created', amountMinor: 19_900, purpose: 'subscription' });
      expect(first.body.checkout.testMode).toBe(true);
      const retry = await api(fan).post(`/users/${creator.id}/subscribe`).set('Idempotency-Key', k).expect(201);
      expect(retry.body.payment.id).toBe(first.body.payment.id);
      expect(retry.body.subscription.id).toBe(first.body.subscription.id);
      subscriptionId = first.body.subscription.id;
      paymentId = first.body.payment.id;

      expect(await prisma.paymentOrder.count({ where: { payerId: fan.id } })).toBe(1);
      const seen = await api(fan).get(`/users/${creator.id}/subscription-plan`).expect(200);
      expect(seen.body.subscription).toBeUndefined();
      expect(seen.body.canSubscribe).toBe(true);
      expect((await api(fan).get('/subscriptions/mine').expect(200)).body.items).toHaveLength(0);
      expect((await ledger.balances(creator.id)).pendingMinor).toBe(0);
    });

    it('a failed payment leaves it inactive; nobody else can complete it', async () => {
      await api(stranger).post(`/payments/${paymentId}/mock-complete`).expect(403);
      await api(fan).post(`/payments/${paymentId}/mock-complete`, { outcome: 'failed' }).expect(200);
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } })).status).toBe('PENDING');
    });

    it('becomes active only when the provider confirms the charge, and credits the creator at the programme rate', async () => {
      const again = await subscribeAndPay(fan, creator);
      expect(again.subscription.id).toBe(subscriptionId); // the row is reused
      const seen = await api(fan).get(`/users/${creator.id}/subscription-plan`).expect(200);
      expect(seen.body.subscription).toMatchObject({ status: 'active', active: true, cancelAtPeriodEnd: false, priceMinor: 19_900 });
      expect(seen.body.canSubscribe).toBe(false);
      const end = new Date(seen.body.subscription.currentPeriodEnd).getTime();
      expect(end).toBeGreaterThan(Date.now() + 27 * DAY);
      expect(end).toBeLessThan(Date.now() + 32 * DAY);

      // Standard programme: the platform keeps 30 % of subscriptions.
      const b = await ledger.balances(creator.id);
      expect(b.pendingMinor).toBe(13_930);
      expect(b.bySource.subscriptions).toBe(13_930);
      const entry = await prisma.ledgerEntry.findUniqueOrThrow({ where: { dedupeKey: `earning:${again.payment.id}` } });
      expect(entry).toMatchObject({ source: 'SUBSCRIPTION', grossMinor: 19_900, commissionBps: 3000, commissionMinor: 5_970 });

      expect((await api(fan).post(`/users/${creator.id}/subscribe`).set('Idempotency-Key', key()).expect(409)).body.code).toBe('already_subscribed');
      const notes = await api(creator).get('/notifications').expect(200);
      expect(notes.body.items.some((x: { type: string }) => x.type === 'subscription')).toBe(true);
    });

    it('a forged or replayed webhook cannot activate anything', async () => {
      const res = await api(stranger).post(`/users/${creator.id}/subscribe`).set('Idempotency-Key', key()).expect(201);
      const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: res.body.subscription.id } });
      const body = JSON.stringify({ id: 'forged-1', events: [{ kind: 'subscription.charged', providerSubscriptionId: sub.providerSubscriptionId, providerPaymentId: 'forged', amountMinor: 19_900, feeMinor: 0, periodStart: new Date().toISOString(), periodEnd: new Date(Date.now() + 30 * DAY).toISOString() }] });
      await t.http.post('/api/v1/payments/webhooks/mock').set('content-type', 'application/json').set('x-mock-signature', 'a'.repeat(64)).send(body).expect(401);
      // A signed charge for the wrong amount is not honoured either.
      await payments.deliverMock([{ kind: 'subscription.charged', providerSubscriptionId: sub.providerSubscriptionId, providerPaymentId: 'underpaid', amountMinor: 100, feeMinor: 0, periodStart: new Date().toISOString(), periodEnd: new Date(Date.now() + 30 * DAY).toISOString() }]);
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe('PENDING');
      expect((await api(stranger).get(`/users/${creator.id}/subscription-plan`).expect(200)).body.subscription).toBeUndefined();
      await api(stranger).post(`/subscriptions/${sub.id}/cancel`).expect(200);
    });

    it('a renewal extends the period and earns again, exactly once', async () => {
      const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
      const start = sub.currentPeriodEnd as Date;
      const end = new Date(start.getTime() + 30 * DAY);
      const event = { kind: 'subscription.charged', providerSubscriptionId: sub.providerSubscriptionId, providerPaymentId: 'renewal-1', amountMinor: 19_900, feeMinor: 398, periodStart: start.toISOString(), periodEnd: end.toISOString() };
      expect((await payments.deliverMock([event])).processed).toBe(1);
      expect((await payments.deliverMock([event])).processed).toBe(0); // same payment, delivered again
      const after = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
      expect(after.status).toBe('ACTIVE');
      expect(after.currentPeriodEnd.getTime()).toBe(end.getTime());
      expect((await ledger.balances(creator.id)).pendingMinor).toBe(27_860);
      const history = await api(fan).get('/subscriptions/mine/payments').expect(200);
      expect(history.body.items.filter((p: { status: string }) => p.status === 'paid')).toHaveLength(2);
      expect((await api(creator).get('/subscriptions/mine/payments').expect(200)).body.items).toHaveLength(0);
    });
  });

  describe('management', () => {
    it('the subscriber sees their subscriptions; the creator sees subscribers, stats and earnings', async () => {
      const mine = await api(fan).get('/subscriptions/mine').expect(200);
      expect(mine.body.items).toHaveLength(1);
      expect(mine.body.items[0]).toMatchObject({ status: 'active', active: true, priceMinor: 19_900, creator: { id: creator.id } });
      expect(mine.body.items[0].renewsAt).toBe(mine.body.items[0].currentPeriodEnd);

      const list = await api(creator).get('/creator/subscribers').expect(200);
      expect(list.body.items).toHaveLength(1);
      expect(list.body.items[0]).toMatchObject({ status: 'active', active: true, subscriber: { id: fan.id } });
      expect((await api(creator).get('/creator/subscribers?status=ended').expect(200)).body.items).toHaveLength(0);

      const stats = await api(creator).get('/creator/subscribers/stats').expect(200);
      expect(stats.body).toMatchObject({ totalSubscribers: 1, activeSubscribers: 1, newSubscribers30d: 1, monthlyRecurringRevenueMinor: 19_900, cancellingSubscribers: 0, cancelledSubscriptions: 0, expiredSubscriptions: 0 });

      const earnings = await api(creator).get('/creator/subscription-earnings').expect(200);
      expect(earnings.body.items).toHaveLength(2);
      expect(earnings.body.items.every((e: { source: string; type: string }) => e.source === 'subscription' && e.type === 'earning')).toBe(true);
    });

    it('nobody can read or change someone else\'s subscriptions', async () => {
      const subId = (await prisma.subscription.findFirstOrThrow({ where: { subscriberId: fan.id, creatorId: creator.id } })).id;
      await t.http.get('/api/v1/creator/subscribers').expect(401);
      await t.http.get('/api/v1/subscriptions/mine').expect(401);
      expect((await api(stranger).get('/creator/subscribers').expect(200)).body.items).toHaveLength(0);
      expect((await api(stranger).get('/creator/subscribers/stats').expect(200)).body.totalSubscribers).toBe(0);
      expect((await api(stranger).get('/creator/subscription-earnings').expect(200)).body.items).toHaveLength(0);
      await api(stranger).post(`/subscriptions/${subId}/cancel`).expect(404);
      await api(stranger).post(`/creator/subscribers/${subId}/remove`).expect(404);
      await api(fan).post(`/creator/subscribers/${subId}/remove`).expect(404); // the subscriber is not the creator
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subId } })).cancelAtPeriodEnd).toBe(false);
    });

    it('a price change applies to new subscribers only', async () => {
      await api(creator).put('/creator/subscription-plan', { priceMinor: 29_900 }).expect(200);
      const old = await prisma.subscription.findFirstOrThrow({ where: { subscriberId: fan.id, creatorId: creator.id } });
      expect(old.priceMinor).toBe(19_900);
      const mine = (await api(fan).get('/subscriptions/mine').expect(200)).body.items[0];
      expect(mine).toMatchObject({ priceMinor: 19_900, currentPlanPriceMinor: 29_900 });

      // The existing subscriber renews at the old price; a charge at the new price would be the wrong amount.
      const next = new Date(old.currentPeriodEnd.getTime() + 30 * DAY);
      await payments.deliverMock([{ kind: 'subscription.charged', providerSubscriptionId: old.providerSubscriptionId, providerPaymentId: 'renewal-2', amountMinor: 19_900, feeMinor: 0, periodStart: old.currentPeriodEnd.toISOString(), periodEnd: next.toISOString() }]);
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: old.id } })).currentPeriodEnd.getTime()).toBe(next.getTime());

      const newcomer = await createUser(t);
      const res = await api(newcomer).post(`/users/${creator.id}/subscribe`).set('Idempotency-Key', key()).expect(201);
      expect(res.body.payment.amountMinor).toBe(29_900);
      expect(res.body.subscription.priceMinor).toBe(29_900);
    });
  });

  describe('cancelling, expiry, refunds', () => {
    it('cancelling keeps access until the end of the paid period, then it ends; resubscribing reuses the row at the current price', async () => {
      const c = await approvedCreator(9_900);
      const u = await createUser(t);
      const { subscription } = await subscribeAndPay(u, c);

      const cancelled = await api(u).del(`/users/${c.id}/subscription`).expect(200);
      expect(cancelled.body).toMatchObject({ status: 'active', active: true, cancelAtPeriodEnd: true });
      expect(cancelled.body.renewsAt).toBeUndefined();
      expect(cancelled.body.cancelledAt).toBeTruthy();
      await api(u).post(`/subscriptions/${subscription.id}/cancel`).expect(200); // idempotent
      expect((await api(c).get('/creator/subscribers/stats').expect(200)).body).toMatchObject({ activeSubscribers: 1, cancellingSubscribers: 1, monthlyRecurringRevenueMinor: 0 });
      expect((await api(u).post(`/users/${c.id}/subscribe`).set('Idempotency-Key', key()).expect(409)).body.code).toBe('already_subscribed');

      // Nothing ends early.
      expect(await subs.expireDue()).toEqual({ cancelled: 0, expired: 0 });
      const row = await prisma.subscription.findUniqueOrThrow({ where: { id: subscription.id } });
      expect((await subs.expireDue(new Date(row.currentPeriodEnd.getTime() + 1000))).cancelled).toBe(1);
      const ended = await prisma.subscription.findUniqueOrThrow({ where: { id: subscription.id } });
      expect(ended.status).toBe('CANCELLED');
      expect(ended.endedAt).toBeTruthy();

      await api(c).put('/creator/subscription-plan', { priceMinor: 14_900 }).expect(200);
      // (the period end is still in the future on the clock, so move it back as time would)
      await prisma.subscription.update({ where: { id: subscription.id }, data: { currentPeriodEnd: new Date(Date.now() - DAY) } });
      const back = await subscribeAndPay(u, c);
      expect(back.subscription.id).toBe(subscription.id);
      const again = await prisma.subscription.findUniqueOrThrow({ where: { id: subscription.id } });
      expect(again).toMatchObject({ status: 'ACTIVE', priceMinor: 14_900, cancelAtPeriodEnd: false, cancelledAt: null, endedAt: null });
      expect(await prisma.subscription.count({ where: { subscriberId: u.id, creatorId: c.id } })).toBe(1);
    });

    it('a subscription that is not renewed expires after a short grace; failed renewals get no grace', async () => {
      const c = await approvedCreator();
      const [a, b] = await Promise.all([createUser(t), createUser(t)]);
      const subA = (await subscribeAndPay(a, c)).subscription.id;
      const subB = (await subscribeAndPay(b, c)).subscription.id;
      const end = (await prisma.subscription.findUniqueOrThrow({ where: { id: subA } })).currentPeriodEnd as Date;

      // The provider reports that b's renewals are failing.
      const rowB = await prisma.subscription.findUniqueOrThrow({ where: { id: subB } });
      await payments.deliverMock([{ kind: 'subscription.ended', providerSubscriptionId: rowB.providerSubscriptionId, reason: 'halted' }]);
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subB } })).status).toBe('PAST_DUE');
      expect((await api(b).get(`/users/${c.id}/subscription-plan`).expect(200)).body.subscription).toMatchObject({ status: 'pastDue', active: true });

      // One hour after the period: a's renewal may still be in flight, b's is known to have failed.
      const soon = await subs.expireDue(new Date(end.getTime() + 3_600_000));
      expect(soon.expired).toBe(1);
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subA } })).status).toBe('ACTIVE');
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subB } })).status).toBe('EXPIRED');
      // Seven hours after: a has lapsed too.
      expect((await subs.expireDue(new Date(end.getTime() + 7 * 3_600_000))).expired).toBeGreaterThanOrEqual(1);
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subA } })).status).toBe('EXPIRED');
      expect((await api(c).get('/creator/subscribers/stats').expect(200)).body.expiredSubscriptions).toBe(2);
    });

    it('a full refund revokes access at once and takes the earning back; a partial refund does not revoke', async () => {
      const c = await approvedCreator(10_000);
      const u = await createUser(t);
      const { subscription, payment } = await subscribeAndPay(u, c);
      expect((await ledger.balances(c.id)).pendingMinor).toBe(7_000);

      await payments.refund({ orderId: payment.id, amountMinor: 2_000, reason: 'goodwill', requestedById: null });
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subscription.id } })).status).toBe('ACTIVE');
      expect((await ledger.balances(c.id)).pendingMinor).toBe(5_600);

      await payments.refund({ orderId: payment.id, reason: 'rest', requestedById: null });
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subscription.id } })).status).toBe('REVOKED');
      expect((await ledger.balances(c.id)).pendingMinor).toBe(0);
      expect((await api(u).get(`/users/${c.id}/subscription-plan`).expect(200)).body).toMatchObject({ canSubscribe: true, subscription: { status: 'revoked', active: false } });
    });

    it('a chargeback revokes access', async () => {
      const c = await approvedCreator(10_000);
      const u = await createUser(t);
      const { subscription, payment } = await subscribeAndPay(u, c);
      await payments.deliverMock([{ kind: 'dispute.lost', providerPaymentId: `mock_pay_${payment.id}`, amountMinor: 10_000 }]);
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subscription.id } })).status).toBe('REVOKED');
      expect((await ledger.balances(c.id)).totalEarnedMinor).toBe(0);
    });

    it('the creator can remove a subscriber (no more renewals); turning the plan off stops everyone\'s renewals but honours paid periods', async () => {
      const c = await approvedCreator();
      const [a, b] = await Promise.all([createUser(t), createUser(t)]);
      const subA = (await subscribeAndPay(a, c)).subscription.id;
      const subB = (await subscribeAndPay(b, c)).subscription.id;

      const removed = await api(c).post(`/creator/subscribers/${subA}/remove`).expect(200);
      expect(removed.body).toMatchObject({ active: true, cancelAtPeriodEnd: true });

      const off = await api(c).put('/creator/subscription-plan', { enabled: false }).expect(200);
      expect(off.body.enabled).toBe(false);
      expect(await prisma.subscription.findUniqueOrThrow({ where: { id: subB } })).toMatchObject({ status: 'ACTIVE', cancelAtPeriodEnd: true });
      const seen = await api(b).get(`/users/${c.id}/subscription-plan`).expect(200);
      expect(seen.body.plan).toBeUndefined();
      expect(seen.body.canSubscribe).toBe(false);
      expect(seen.body.subscription).toMatchObject({ active: true, cancelAtPeriodEnd: true });
      const outsider = await createUser(t);
      expect((await api(outsider).post(`/users/${c.id}/subscribe`).set('Idempotency-Key', key()).expect(409)).body.code).toBe('subscriptions_not_offered');
    });
  });

  describe('exclusive content', () => {
    const SECRET = 'TOPSECRET monsoon ridge line zq7';
    let ex: TestUser; // ex-subscriber
    let exclusiveId: string;
    let publicId: string;
    let exclusiveMediaId: string;
    let commentId: string;

    /** Nothing protected may appear anywhere in a response body. */
    const assertNoLeak = (body: unknown) => {
      const text = JSON.stringify(body);
      expect(text).not.toContain('TOPSECRET');
      expect(text).not.toContain('zq7');
      expect(text).not.toContain(exclusiveMediaId);
      expect(text).not.toContain('"x/');
      expect(text).not.toContain('/x/');
      expect(text).not.toContain('subscriber-only-comment');
    };
    const find = (body: { items: { id: string }[] }, id: string) => body.items.find((p) => p.id === id) as any;

    beforeAll(async () => {
      ex = await createUser(t);
      const { subscription } = await subscribeAndPay(ex, creator);
      // Their paid time ran out.
      await prisma.subscription.update({ where: { id: subscription.id }, data: { cancelAtPeriodEnd: true, currentPeriodEnd: new Date(Date.now() - DAY) } });
      await subs.expireDue();
      await api(fan).post(`/users/${creator.id}/follow`).expect((r) => expect(r.status).toBeLessThan(300));
      await api(stranger).post(`/users/${creator.id}/follow`).expect((r) => expect(r.status).toBeLessThan(300));
    });

    it('only a creator with an enabled plan can publish subscribers-only posts, and only plain media posts', async () => {
      const nobody = await createUser(t);
      const m = await upload(nobody, 'exclusive');
      expect((await api(nobody).post('/posts', { kind: 'photo', mediaIds: [m], audience: 'subscribers' }).expect(403)).body.code).toBe('subscriptions_not_enabled');
      await api(creator).post('/posts', { kind: 'photo', mediaIds: [await upload(creator, 'exclusive')], audience: 'nonsense' }).expect(400);
    });

    it('exclusive uploads are stored under the private prefix and served through expiring signed URLs', async () => {
      exclusiveMediaId = await upload(creator, 'exclusive');
      const row = await prisma.media.findUniqueOrThrow({ where: { id: exclusiveMediaId } });
      expect(row.storageKey.startsWith(`x/${creator.id}/`)).toBe(true);
      expect(row.thumbnailKey.startsWith('x/')).toBe(true);
      expect(Object.values(row.variants as Record<string, string>).every((k) => k.startsWith('x/'))).toBe(true);
      const own = await api(creator).get(`/media/${exclusiveMediaId}`).expect(200);
      expect(own.body.uri).toMatch(/X-Amz-Signature=/);
      expect(own.body.uri).toMatch(/X-Amz-Expires=1800/);
      await api(fan).get(`/media/${exclusiveMediaId}`).expect(404);
    });

    it('the author and subscribers get the full post with signed media URLs', async () => {
      const created = await api(creator).post('/posts', { kind: 'photo', mediaIds: [exclusiveMediaId], caption: `${SECRET} #hiddentag`, location: 'TOPSECRET pass', audience: 'subscribers' }).expect(201);
      exclusiveId = created.body.id;
      expect(created.body).toMatchObject({ audience: 'subscribers', locked: false, caption: `${SECRET} #hiddentag` });
      expect(created.body.media[0].uri).toMatch(/X-Amz-Signature=/);
      expect(created.body.hashtags).toEqual([]);
      publicId = (await api(creator).post('/posts', { kind: 'photo', mediaIds: [await upload(creator, 'post')], caption: 'Public teaser' }).expect(201)).body.id;

      const seen = await api(fan).get(`/posts/${exclusiveId}`).expect(200);
      expect(seen.body).toMatchObject({ locked: false, audience: 'subscribers', caption: `${SECRET} #hiddentag`, location: 'TOPSECRET pass' });
      expect(seen.body.media).toHaveLength(1);
      expect(seen.body.media[0].uri).toMatch(/X-Amz-Signature=/);
      expect(seen.body.media[0].thumbnailUri).toMatch(/X-Amz-Signature=/);
      // The signed URL really serves the file.
      const file = await fetch(seen.body.media[0].uri);
      expect(file.ok).toBe(true);
      expect(file.headers.get('content-type')).toContain('image/');

      const comment = await api(fan).post(`/posts/${exclusiveId}/comments`, { text: 'subscriber-only-comment' }).expect(201);
      commentId = comment.body.id;
      await api(fan).post(`/posts/${exclusiveId}/like`).expect(200);
      await api(fan).post(`/posts/${exclusiveId}/save`).expect(200);
      // Notifications about exclusive posts never carry a media preview.
      const notes = await api(creator).get('/notifications').expect(200);
      const aboutPost = notes.body.items.filter((x: { target?: { id?: string }; targetId?: string }) => JSON.stringify(x).includes(exclusiveId));
      expect(aboutPost.length).toBeGreaterThan(0);
      expect(JSON.stringify(aboutPost)).not.toContain('X-Amz');
      expect(JSON.stringify(aboutPost)).not.toContain('/x/');
      expect(await prisma.notification.count({ where: { targetId: exclusiveId, previewMediaId: { not: null } } })).toBe(0);
    });

    for (const who of ['stranger', 'ex-subscriber'] as const) {
      it(`a ${who} gets a locked post everywhere, with no caption, media, tags or comments`, async () => {
        const u = who === 'stranger' ? stranger : ex;
        const detail = await api(u).get(`/posts/${exclusiveId}`).expect(200);
        expect(detail.body).toMatchObject({ id: exclusiveId, locked: true, audience: 'subscribers', caption: '', media: [], hashtags: [], viewer: { liked: false, saved: false } });
        expect(detail.body.location).toBeUndefined();
        expect(detail.body.lockedPreview).toMatchObject({ mediaCount: 1, mediaTypes: ['image'], subscription: { creatorId: creator.id, priceMinor: 29_900, currency: 'INR', period: 'month' } });
        assertNoLeak(detail.body);

        const lists = await Promise.all([
          api(u).get(`/users/${creator.id}/posts`).expect(200),
          api(u).get('/feed/explore').expect(200),
          api(u).get('/feed/home').expect(200),
          ...(who === 'stranger' ? [api(u).get('/feed/following').expect(200)] : []),
        ]);
        for (const res of lists) {
          const p = find(res.body, exclusiveId);
          expect(p, 'the locked post is listed as a teaser').toBeTruthy();
          expect(p).toMatchObject({ locked: true, caption: '', media: [] });
          expect(find(res.body, publicId)?.locked ?? false).toBe(false);
          assertNoLeak(res.body);
        }

        // Search can neither return it nor confirm what it says.
        for (const q of ['TOPSECRET', 'zq7', '%23hiddentag']) {
          const res = await api(u).get(`/posts/search?q=${q}`).expect(200);
          expect(res.body.items).toHaveLength(0);
        }
        const all = await api(u).get('/search?q=TOPSECRET').expect(200);
        expect(all.body.posts).toHaveLength(0);
        assertNoLeak(all.body);
        expect((await api(u).get('/hashtags/hiddentag/posts').expect(200)).body.items).toHaveLength(0);
        expect((await api(u).get('/hashtags?q=hiddentag').expect(200)).body.items).toHaveLength(0);

        // No reading or writing of comments, no reactions.
        for (const res of [
          await api(u).get(`/posts/${exclusiveId}/comments`).expect(403),
          await api(u).post(`/posts/${exclusiveId}/comments`, { text: 'let me in' }).expect(403),
          await api(u).post(`/comments/${commentId}/like`).expect(403),
          await api(u).post(`/posts/${exclusiveId}/like`).expect(403),
          await api(u).post(`/posts/${exclusiveId}/save`).expect(403),
          await api(u).post(`/posts/${exclusiveId}/share`, {}).expect(403),
        ]) {
          expect(res.body.code).toBe('subscription_required');
          assertNoLeak(res.body);
        }
        expect((await api(u).get('/posts/saved').expect(200)).body.items).toHaveLength(0);
        await api(u).get(`/media/${exclusiveMediaId}`).expect(404);
        await api(u).patch(`/posts/${exclusiveId}`, { audience: 'public' }).expect(403);
      });
    }

    it('signed out, nothing is served at all', async () => {
      await t.http.get(`/api/v1/posts/${exclusiveId}`).expect(401);
      await t.http.get(`/api/v1/posts/${exclusiveId}/comments`).expect(401);
    });

    it('a subscriber finds it by search; a saved exclusive post locks again when the subscription ends', async () => {
      expect((await api(fan).get('/posts/search?q=TOPSECRET').expect(200)).body.items.map((p: { id: string }) => p.id)).toEqual([exclusiveId]);
      expect((await api(creator).get('/posts/search?q=TOPSECRET').expect(200)).body.items).toHaveLength(1);
      expect(find((await api(fan).get('/posts/saved').expect(200)).body, exclusiveId)).toMatchObject({ locked: false });
      expect((await api(fan).get(`/posts/${exclusiveId}/comments?flat=true`).expect(200)).body.items[0].text).toBe('subscriber-only-comment');

      // Paid time over → the same person is locked out of the same saved post.
      const row = await prisma.subscription.findFirstOrThrow({ where: { subscriberId: fan.id, creatorId: creator.id } });
      const paidUntil = row.currentPeriodEnd;
      await prisma.subscription.update({ where: { id: row.id }, data: { currentPeriodEnd: new Date(Date.now() - DAY) } });
      const saved = await api(fan).get('/posts/saved').expect(200);
      expect(find(saved.body, exclusiveId)).toMatchObject({ locked: true, caption: '', media: [] });
      assertNoLeak(saved.body);
      await api(fan).get(`/posts/${exclusiveId}/comments`).expect(403);
      expect((await api(fan).get('/posts/search?q=TOPSECRET').expect(200)).body.items).toHaveLength(0);
      await prisma.subscription.update({ where: { id: row.id }, data: { currentPeriodEnd: paidUntil } });
      expect((await api(fan).get(`/posts/${exclusiveId}`).expect(200)).body.locked).toBe(false);
    });

    it('staff can open exclusive posts to moderate them', async () => {
      const mod = await createUser(t);
      await prisma.user.update({ where: { id: mod.id }, data: { role: 'MODERATOR' } });
      expect((await api(mod).get(`/posts/${exclusiveId}`).expect(200)).body).toMatchObject({ locked: false, caption: `${SECRET} #hiddentag` });
    });

    it('changing the audience moves the files between private and public storage', async () => {
      const publicMedia = await upload(creator, 'post');
      const before = await prisma.media.findUniqueOrThrow({ where: { id: publicMedia } });
      expect(before.storageKey.startsWith('u/')).toBe(true);
      const post = await api(creator).post('/posts', { kind: 'photo', mediaIds: [publicMedia], caption: 'Was public #movetag' }).expect(201);
      expect(post.body.media[0].uri).not.toMatch(/X-Amz-Signature=/);

      const locked = await api(creator).patch(`/posts/${post.body.id}`, { audience: 'subscribers' }).expect(200);
      expect(locked.body).toMatchObject({ audience: 'subscribers', locked: false, hashtags: [] });
      expect(locked.body.media[0].uri).toMatch(/X-Amz-Signature=/);
      const moved = await prisma.media.findUniqueOrThrow({ where: { id: publicMedia } });
      expect(moved.storageKey.startsWith('x/')).toBe(true);
      // The public objects are gone: the old public URL can no longer serve the file.
      for (const k of [before.storageKey, before.thumbnailKey, ...Object.values(before.variants as Record<string, string>)]) expect(await storage.head(k)).toBeNull();
      expect((await fetch(post.body.media[0].uri)).ok).toBe(false);
      expect((await api(stranger).get(`/posts/${post.body.id}`).expect(200)).body).toMatchObject({ locked: true, media: [], caption: '' });
      expect((await api(stranger).get('/hashtags/movetag/posts').expect(200)).body.items).toHaveLength(0);

      const reopened = await api(creator).patch(`/posts/${post.body.id}`, { audience: 'public' }).expect(200);
      expect(reopened.body).toMatchObject({ audience: 'public', locked: false, hashtags: ['movetag'] });
      expect((await prisma.media.findUniqueOrThrow({ where: { id: publicMedia } })).storageKey.startsWith('u/')).toBe(true);
      expect((await api(stranger).get(`/posts/${post.body.id}`).expect(200)).body).toMatchObject({ locked: false, caption: 'Was public #movetag' });
    });

    it('one file cannot be both public and exclusive', async () => {
      const shared = await upload(creator, 'post');
      await api(creator).post('/posts', { kind: 'photo', mediaIds: [shared], caption: 'public use' }).expect(201);
      expect((await api(creator).post('/posts', { kind: 'photo', mediaIds: [shared], audience: 'subscribers' }).expect(400)).body.code).toBe('media_in_use');
      expect((await api(creator).post('/posts', { kind: 'photo', mediaIds: [exclusiveMediaId], caption: 'leak attempt' }).expect(400)).body.code).toBe('media_in_use');
      expect((await prisma.media.findUniqueOrThrow({ where: { id: exclusiveMediaId } })).storageKey.startsWith('x/')).toBe(true);
    });
  });

  describe('administration', () => {
    let admin: TestUser;
    let moderator: TestUser;

    beforeAll(async () => {
      [admin, moderator] = await Promise.all([createUser(t), createUser(t)]);
      await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
      await prisma.user.update({ where: { id: moderator.id }, data: { role: 'MODERATOR' } });
    });

    it('is closed to ordinary users', async () => {
      for (const p of ['/admin/subscriptions', '/admin/subscriptions/plans', '/admin/subscriptions/transactions']) {
        await t.http.get(`/api/v1${p}`).expect(401);
        await api(fan).get(p).expect(403);
        await api(creator).get(p).expect(403);
      }
      const sub = await prisma.subscription.findFirstOrThrow({ where: { subscriberId: fan.id } });
      await api(fan).post(`/admin/subscriptions/${sub.id}/revoke`, { reason: 'because' }).expect(403);
      await api(moderator).post(`/admin/subscriptions/${sub.id}/revoke`, { reason: 'because' }).expect(403);
    });

    it('lists plans, subscriptions and transactions', async () => {
      const plans = await api(admin).get('/admin/subscriptions/plans?enabled=true').expect(200);
      const mine = plans.body.items.find((p: { creatorId: string }) => p.creatorId === creator.id);
      expect(mine).toMatchObject({ enabled: true, priceMinor: 29_900, activeSubscribers: 1, creator: { id: creator.id } });

      const list = await api(moderator).get(`/admin/subscriptions?creatorId=${creator.id}&status=active`).expect(200);
      expect(list.body.items.map((s: { subscriber: { id: string } }) => s.subscriber.id)).toEqual([fan.id]);
      await api(admin).get('/admin/subscriptions?status=bogus').expect(400);

      const tx = await api(admin).get(`/admin/subscriptions/transactions?subscriberId=${fan.id}`).expect(200);
      const paid = tx.body.items.filter((x: { status: string }) => x.status === 'paid');
      expect(paid).toHaveLength(3);
      expect(paid.filter((x: { renewal: boolean }) => x.renewal)).toHaveLength(2);
      expect(tx.body.items.every((x: { amountMinor: number }) => x.amountMinor === 19_900)).toBe(true);
      expect(tx.body.items.filter((x: { status: string }) => x.status === 'failed')).toHaveLength(1); // the declined first attempt
    });

    it('an admin can revoke a subscription; it is audited and takes effect immediately', async () => {
      const sub = await prisma.subscription.findFirstOrThrow({ where: { subscriberId: fan.id, creatorId: creator.id } });
      await api(admin).post(`/admin/subscriptions/${sub.id}/revoke`, {}).expect(400);
      await api(admin).post(`/admin/subscriptions/${sub.id}/revoke`, { reason: 'Fraudulent card' }).expect(200);
      expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe('REVOKED');
      const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'subscription.revoke', targetId: sub.id } });
      expect(log.actorId).toBe(admin.id);
      expect(log.metadata).toMatchObject({ reason: 'Fraudulent card' });
      expect((await api(fan).get('/feed/home').expect(200)).body.items.filter((p: { locked: boolean }) => p.locked).length).toBeGreaterThan(0);
      // A subscriber or creator can report a subscription; outsiders cannot.
      await api(fan).post('/reports', { targetType: 'subscription', targetId: sub.id, reason: 'scam' }).expect(201);
      await api(stranger).post('/reports', { targetType: 'subscription', targetId: sub.id, reason: 'scam' }).expect(404);
    });
  });
});
