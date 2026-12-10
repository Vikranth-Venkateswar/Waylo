import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

/**
 * The money core on its own: orders, verified webhooks, idempotency, the
 * ledger, refunds and chargebacks. A minimal handler stands in for a feature.
 */
describe('payments core', () => {
  let t: TestApp;
  let payer: TestUser;
  let creator: TestUser;
  let founder: TestUser;
  let payments: any;
  let ledger: any;
  let creators: any;
  let prisma: any;
  let mock: typeof import('../src/modules/monetisation/providers/mock.provider.js');
  let paidCalls = 0;

  const order = (creatorId: string, amountMinor: number, key: string) =>
    payments.createOrder({ payerId: payer.id, creatorId, purpose: 'SUBSCRIPTION', referenceType: 'test', referenceId: key, amountMinor, idempotencyKey: key, description: 'test' });
  const balances = (id: string) => ledger.balances(id);

  beforeAll(async () => {
    t = await createTestApp();
    const { PaymentsService } = await import('../src/modules/monetisation/payments.service.js');
    const { LedgerService } = await import('../src/modules/monetisation/ledger.service.js');
    const { CreatorsService } = await import('../src/modules/monetisation/creators.service.js');
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    mock = await import('../src/modules/monetisation/providers/mock.provider.js');
    payments = t.get(PaymentsService);
    ledger = t.get(LedgerService);
    creators = t.get(CreatorsService);
    prisma = t.get(PrismaService);
    payments.registerHandler('SUBSCRIPTION', {
      onPaid: async (tx: unknown, o: unknown) => {
        paidCalls++;
        await ledger.recordEarning(tx, { order: o, source: 'SUBSCRIPTION', description: 'test payment' });
      },
    });
    [payer, creator, founder] = await Promise.all([createUser(t), createUser(t), createUser(t)]);
    await creators.approve(creator.id, null);
    // Open a founding window, approve the founder inside it, then close it again.
    const founding = await prisma.commissionProgramme.findUniqueOrThrow({ where: { key: 'founding' } });
    await prisma.commissionProgramme.update({ where: { id: founding.id }, data: { opensAt: new Date(Date.now() - 86_400_000), closesAt: new Date(Date.now() + 86_400_000) } });
    await creators.approve(founder.id, null);
    await prisma.commissionProgramme.update({ where: { id: founding.id }, data: { closesAt: new Date(Date.now() - 1000) } });
  });
  afterAll(async () => t.close());

  it('an order is not paid, and earns nothing, until a webhook says so', async () => {
    const { order: o, checkout } = await order(creator.id, 10_000, 'k-unpaid');
    expect(o.status).toBe('created');
    expect(checkout.testMode).toBe(true);
    expect((await balances(creator.id)).pendingMinor).toBe(0);
  });

  it('the same idempotency key returns the same order; a different payment with it is refused', async () => {
    const a = await order(creator.id, 5_000, 'k-idem');
    const b = await order(creator.id, 5_000, 'k-idem');
    expect(b.order.id).toBe(a.order.id);
    expect(b.reused).toBe(true);
    await expect(payments.createOrder({ payerId: payer.id, creatorId: creator.id, purpose: 'SUBSCRIPTION', referenceType: 'test', referenceId: 'k-idem', amountMinor: 9_000, idempotencyKey: 'k-idem', description: 'x' })).rejects.toThrow(/Idempotency-Key/);
  });

  it('rejects a webhook with a missing or wrong signature', async () => {
    const { order: o } = await order(creator.id, 10_000, 'k-forged');
    const body = JSON.stringify({ id: 'forged', events: [{ kind: 'payment.captured', providerOrderId: `mock_order_${o.id}`, providerPaymentId: 'p-forged', amountMinor: 10_000, feeMinor: 0 }] });
    await t.http.post('/api/v1/payments/webhooks/mock').set('content-type', 'application/json').send(body).expect(401);
    await t.http.post('/api/v1/payments/webhooks/mock').set('content-type', 'application/json').set('x-mock-signature', 'f'.repeat(64)).send(body).expect(401);
    await t.http.post('/api/v1/payments/webhooks/razorpay').set('content-type', 'application/json').send(body).expect(404);
    expect((await t.http.get(`/api/v1/payments/${o.id}`).set('Authorization', payer.bearer).expect(200)).body.status).toBe('created');
  });

  it('a signed webhook pays the order once: regular creator earns 70 %, replays change nothing', async () => {
    const { order: o } = await order(creator.id, 10_000, 'k-paid');
    const before = paidCalls;
    const { body, headers } = mock.buildMockWebhook([{ kind: 'payment.captured', providerOrderId: `mock_order_${o.id}`, providerPaymentId: 'p-paid', amountMinor: 10_000, feeMinor: 200 }]);
    const first = await t.http.post('/api/v1/payments/webhooks/mock').set(headers).send(body).expect(200);
    expect(first.body).toEqual({ received: 1, processed: 1 });
    const replay = await t.http.post('/api/v1/payments/webhooks/mock').set(headers).send(body).expect(200);
    expect(replay.body.processed).toBe(0);
    // A second, different delivery for the same order also changes nothing.
    const again = mock.buildMockWebhook([{ kind: 'payment.captured', providerOrderId: `mock_order_${o.id}`, providerPaymentId: 'p-paid-2', amountMinor: 10_000, feeMinor: 200 }]);
    expect((await t.http.post('/api/v1/payments/webhooks/mock').set(again.headers).send(again.body).expect(200)).body.processed).toBe(0);

    expect(paidCalls).toBe(before + 1);
    const b = await balances(creator.id);
    expect(b.pendingMinor).toBe(7_000);
    expect(b.availableMinor).toBe(0);
    expect(b.bySource.subscriptions).toBe(7_000);
    const entry = await prisma.ledgerEntry.findUniqueOrThrow({ where: { dedupeKey: `earning:${o.id}` } });
    expect(entry).toMatchObject({ grossMinor: 10_000, commissionMinor: 3_000, commissionBps: 3000, feeMinor: 200, amountMinor: 7_000, bucket: 'PENDING' });
  });

  it('a founding creator earns 80 %, and keeps that rate after the window closes', async () => {
    const { order: o } = await order(founder.id, 10_000, 'k-founder');
    await payments.deliverMock([{ kind: 'payment.captured', providerOrderId: `mock_order_${o.id}`, providerPaymentId: 'p-founder', amountMinor: 10_000, feeMinor: 0 }]);
    expect((await balances(founder.id)).pendingMinor).toBe(8_000);
    const late = await createUser(t);
    await creators.approve(late.id, null);
    expect((await creators.programmeOf(late.id)).programme.key).toBe('standard');
    expect((await creators.programmeOf(founder.id)).programme.key).toBe('founding');
    await creators.approve(founder.id, null); // re-approval never replaces the programme
    expect((await creators.programmeOf(founder.id)).programme.key).toBe('founding');
  });

  it('a captured amount that differs from the order is not fulfilled', async () => {
    const other = await createUser(t);
    await creators.approve(other.id, null);
    const { order: o } = await order(other.id, 10_000, 'k-underpaid');
    await payments.deliverMock([{ kind: 'payment.captured', providerOrderId: `mock_order_${o.id}`, providerPaymentId: 'p-under', amountMinor: 100, feeMinor: 0 }]);
    expect((await prisma.paymentOrder.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('FAILED');
    expect((await balances(other.id)).pendingMinor).toBe(0);
  });

  it('only the payer can complete or read their order', async () => {
    const { order: o } = await order(creator.id, 2_000, 'k-other');
    await t.http.post(`/api/v1/payments/${o.id}/mock-complete`).set('Authorization', creator.bearer).send({}).expect(403);
    await t.http.get(`/api/v1/payments/${o.id}`).set('Authorization', creator.bearer).expect(404);
    await t.http.post(`/api/v1/payments/${o.id}/mock-complete`).send({}).expect(401);
    const done = await t.http.post(`/api/v1/payments/${o.id}/mock-complete`).set('Authorization', payer.bearer).send({ outcome: 'failed' }).expect(200);
    expect(done.body.status).toBe('failed');
  });

  it('refunds reverse the creator share proportionally; the ledger cannot be edited', async () => {
    const c = await createUser(t);
    await creators.approve(c.id, null);
    const { order: o } = await order(c.id, 10_000, 'k-refund');
    await t.http.post(`/api/v1/payments/${o.id}/mock-complete`).set('Authorization', payer.bearer).send({}).expect(200);
    expect((await balances(c.id)).pendingMinor).toBe(7_000);

    await payments.refund({ orderId: o.id, amountMinor: 4_000, reason: 'test', requestedById: null });
    expect((await balances(c.id)).pendingMinor).toBe(4_200);
    expect((await prisma.paymentOrder.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PARTIALLY_REFUNDED');
    await expect(payments.refund({ orderId: o.id, amountMinor: 7_000, reason: 'too much', requestedById: null })).rejects.toThrow(/exceeds/);
    await payments.refund({ orderId: o.id, reason: 'rest', requestedById: null });
    expect((await balances(c.id)).pendingMinor).toBe(0);
    expect((await prisma.paymentOrder.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('REFUNDED');
    await expect(payments.refund({ orderId: o.id, reason: 'again', requestedById: null })).rejects.toThrow();

    const entry = await prisma.ledgerEntry.findFirstOrThrow({ where: { creatorId: c.id } });
    await expect(prisma.ledgerEntry.update({ where: { id: entry.id }, data: { amountMinor: 1 } })).rejects.toThrow();
    await expect(prisma.ledgerEntry.delete({ where: { id: entry.id } })).rejects.toThrow();
  });

  it('earnings become available after the hold period; a later chargeback takes them back', async () => {
    const c = await createUser(t);
    await creators.approve(c.id, null);
    const { order: o } = await order(c.id, 20_000, 'k-release');
    await t.http.post(`/api/v1/payments/${o.id}/mock-complete`).set('Authorization', payer.bearer).send({}).expect(200);
    expect(await ledger.releaseDue()).toBe(0); // still inside the hold period
    expect(await ledger.releaseDue(new Date(Date.now() + 8 * 86_400_000))).toBeGreaterThanOrEqual(1);
    await ledger.releaseDue(new Date(Date.now() + 8 * 86_400_000)); // running again releases nothing twice
    let b = await balances(c.id);
    expect(b).toMatchObject({ pendingMinor: 0, availableMinor: 14_000 });

    await payments.deliverMock([{ kind: 'dispute.opened', providerPaymentId: `mock_pay_${o.id}`, amountMinor: 20_000 }]);
    expect((await prisma.paymentOrder.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('DISPUTED');
    await payments.deliverMock([{ kind: 'dispute.lost', providerPaymentId: `mock_pay_${o.id}`, amountMinor: 20_000 }]);
    b = await balances(c.id);
    expect(b).toMatchObject({ pendingMinor: 0, availableMinor: 0, totalEarnedMinor: 0 });
    expect((await prisma.paymentOrder.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('CHARGEBACK');
  });

  it('payment history lists only the caller\'s own completed payments', async () => {
    const mine = await t.http.get('/api/v1/payments/mine').set('Authorization', payer.bearer).expect(200);
    expect(mine.body.items.length).toBeGreaterThan(0);
    expect(mine.body.items.every((p: { status: string }) => p.status !== 'created')).toBe(true);
    const theirs = await t.http.get('/api/v1/payments/mine').set('Authorization', creator.bearer).expect(200);
    expect(theirs.body.items).toHaveLength(0);
    await t.http.get('/api/v1/payments/mine').expect(401);
  });
});
