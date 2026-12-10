import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

const MISSING = '019b0000-0000-7000-8000-000000000000';
const KYC = { legalName: 'Kiran Creator', pan: 'ABCPK1234F', bankAccountNumber: '123456789012', bankIfsc: 'HDFC0001234', bankAccountName: 'Kiran Creator' };

/** `/admin/monetisation/**`: access control, audit trail, programmes, settings, money oversight. */
describe('monetisation administration (e2e)', () => {
  let t: TestApp;
  let prisma: any;
  let payments: any;
  let ledger: any;
  let admin: TestUser;
  let mod: TestUser;
  let user: TestUser;
  let payer: TestUser;
  let n = 0;

  const base = '/api/v1/admin/monetisation';
  const as = (who: TestUser) => ({
    get: (path: string) => t.http.get(`${base}${path}`).set('Authorization', who.bearer),
    post: (path: string, body?: object) => t.http.post(`${base}${path}`).set('Authorization', who.bearer).send(body ?? {}),
    patch: (path: string, body: object) => t.http.patch(`${base}${path}`).set('Authorization', who.bearer).send(body),
    put: (path: string, body: object) => t.http.put(`${base}${path}`).set('Authorization', who.bearer).send(body),
  });
  const audits = (action: string, targetId?: string) => prisma.auditLog.findMany({ where: { action, targetId }, orderBy: { createdAt: 'asc' } });
  const approved = async () => {
    const u = await createUser(t);
    await as(admin).post(`/creators/${u.id}/approve`).expect(200);
    return u;
  };
  /** A real paid order from `from` to `creator` through the signed mock webhook. */
  async function pay(creator: TestUser, amountMinor: number, from: TestUser = payer) {
    const key = `adm-${n++}`;
    const { order } = await payments.createOrder({ payerId: from.id, creatorId: creator.id, purpose: 'SUBSCRIPTION', referenceType: 'test', referenceId: key, amountMinor, idempotencyKey: key, description: 'test' });
    await payments.mockComplete(order.id, from.id, 'paid');
    return order.id as string;
  }

  beforeAll(async () => {
    t = await createTestApp();
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    const { PaymentsService } = await import('../src/modules/monetisation/payments.service.js');
    const { LedgerService } = await import('../src/modules/monetisation/ledger.service.js');
    prisma = t.get(PrismaService);
    payments = t.get(PaymentsService);
    ledger = t.get(LedgerService);
    // Stands in for a paid feature so that real payments produce real earnings here.
    payments.registerHandler('SUBSCRIPTION', {
      onPaid: async (tx: unknown, o: unknown) => {
        await ledger.recordEarning(tx, { order: o, source: 'SUBSCRIPTION', description: 'test payment' });
      },
    });
    [admin, mod, user, payer] = await Promise.all([createUser(t, { name: 'Ada Admin' }), createUser(t, { name: 'Mo Moderator' }), createUser(t), createUser(t)]);
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
    await prisma.user.update({ where: { id: mod.id }, data: { role: 'MODERATOR' } });
  });
  afterAll(async () => t.close());

  describe('access control', () => {
    /** Every route: [method, path, minimum role]. */
    const ROUTES: [string, string, 'mod' | 'admin'][] = [
      ['get', '/overview', 'mod'],
      ['get', '/programmes', 'mod'],
      ['post', '/programmes', 'admin'],
      ['patch', `/programmes/${MISSING}`, 'admin'],
      ['get', '/settings', 'mod'],
      ['put', '/settings/payout.minWithdrawalMinor', 'admin'],
      ['get', '/creators', 'mod'],
      ['get', `/creators/${MISSING}`, 'mod'],
      ['get', `/creators/${MISSING}/ledger`, 'mod'],
      ['post', `/creators/${MISSING}/approve`, 'admin'],
      ['post', `/creators/${MISSING}/suspend`, 'admin'],
      ['post', `/creators/${MISSING}/programme`, 'admin'],
      ['post', `/creators/${MISSING}/kyc/verify`, 'admin'],
      ['post', `/creators/${MISSING}/kyc/reject`, 'admin'],
      ['post', `/creators/${MISSING}/adjustments`, 'admin'],
      ['get', '/payouts', 'mod'],
      ['get', `/payouts/${MISSING}`, 'mod'],
      ['post', `/payouts/${MISSING}/approve`, 'admin'],
      ['post', `/payouts/${MISSING}/send`, 'admin'],
      ['post', `/payouts/${MISSING}/reject`, 'admin'],
      ['get', '/payments', 'mod'],
      ['get', `/payments/${MISSING}`, 'mod'],
      ['post', `/payments/${MISSING}/refund`, 'admin'],
      ['get', '/webhook-events', 'mod'],
      ['get', '/suspicious', 'mod'],
      ['get', '/reports/payouts', 'admin'],
    ];
    const call = (who: TestUser | null, method: string, path: string) => {
      const req = (t.http as any)[method](`${base}${path}`);
      if (who) req.set('Authorization', who.bearer);
      return method === 'get' ? req : req.send({});
    };

    it('refuses anonymous callers and ordinary users on every route', async () => {
      for (const [method, path] of ROUTES) {
        expect((await call(null, method, path)).status, `${method} ${path} anonymous`).toBe(401);
        expect((await call(user, method, path)).status, `${method} ${path} user`).toBe(403);
      }
    });

    it('moderators may look but never change money, eligibility, programmes, settings, KYC or payouts', async () => {
      const auditsBefore = await prisma.auditLog.count();
      for (const [method, path, min] of ROUTES) {
        const status = (await call(mod, method, path)).status;
        if (min === 'admin') expect(status, `${method} ${path} moderator`).toBe(403);
        else expect(status, `${method} ${path} moderator`).not.toBe(403);
      }
      expect(await prisma.auditLog.count()).toBe(auditsBefore);
    });
  });

  describe('programmes', () => {
    it('lists the two seeded programmes with the owner\'s proposed rates', async () => {
      const list = (await as(mod).get('/programmes').expect(200)).body as any[];
      const founding = list.find((p) => p.key === 'founding');
      const standard = list.find((p) => p.key === 'standard');
      expect(founding).toMatchObject({ isFounding: true, isDefault: false, subscriptionPlatformBps: 2000 });
      expect(founding.rates).toMatchObject({ subscriptions: { platform: 20, creator: 80 } });
      expect(standard).toMatchObject({ isFounding: false, isDefault: true, subscriptionPlatformBps: 3000 });
      expect(standard.rates).toMatchObject({ subscriptions: { platform: 30, creator: 70 } });
      expect(standard).not.toHaveProperty('superChatGiftPlatformBps');
      expect(standard).not.toHaveProperty('brandPlatformBps');
    });

    it('creates a future programme; validates rates, key and window; audits it', async () => {
      const body = { key: 'season-two', name: 'Season two', subscriptionPlatformBps: 2500 };
      await as(admin).post('/programmes', { ...body, subscriptionPlatformBps: 10_001 }).expect(400);
      await as(admin).post('/programmes', { ...body, key: 'Bad Key' }).expect(400);
      await as(admin).post('/programmes', { ...body, opensAt: '2027-06-01T00:00:00Z', closesAt: '2027-05-01T00:00:00Z' }).expect(400);
      const created = await as(admin).post('/programmes', { ...body, opensAt: '2027-06-01T00:00:00Z', closesAt: '2027-09-01T00:00:00Z' }).expect(201);
      expect(created.body).toMatchObject({ key: 'season-two', isDefault: false, enrolmentOpen: false, creatorCount: 0 });
      await as(admin).post('/programmes', body).expect(409);
      const [entry] = await audits('monetisation.programme.create', created.body.id);
      expect(entry.actorId).toBe(admin.id);
      expect(entry.metadata.after.subscriptionPlatformBps).toBe(2500);
      await as(admin).patch(`/programmes/${created.body.id}`, { closesAt: '2027-01-01T00:00:00Z' }).expect(400);
      await as(admin).patch(`/programmes/${MISSING}`, { name: 'Nope' }).expect(404);
    });

    it('there is always exactly one default programme', async () => {
      const list = (await as(admin).get('/programmes').expect(200)).body as any[];
      const standard = list.find((p) => p.key === 'standard');
      const other = list.find((p) => p.key === 'season-two');
      await as(admin).patch(`/programmes/${standard.id}`, { active: false }).expect(400);
      await as(admin).patch(`/programmes/${standard.id}`, { isDefault: false }).expect(400); // only "make this one the default" exists
      await as(admin).patch(`/programmes/${other.id}`, { isDefault: true }).expect(200);
      expect(await prisma.commissionProgramme.count({ where: { isDefault: true } })).toBe(1);
      expect((await prisma.commissionProgramme.findFirstOrThrow({ where: { isDefault: true } })).key).toBe('season-two');
      await as(admin).patch(`/programmes/${standard.id}`, { isDefault: true }).expect(200);
      expect((await prisma.commissionProgramme.findMany({ where: { isDefault: true } })).map((p: any) => p.key)).toEqual(['standard']);
      expect((await audits('monetisation.programme.update', standard.id)).at(-1).metadata).toMatchObject({ before: { isDefault: false }, after: { isDefault: true } });
    });

    it('changing a programme\'s rates applies to future earnings only', async () => {
      const creator = await approved();
      const first = await pay(creator, 10_000);
      const before = await prisma.ledgerEntry.findUniqueOrThrow({ where: { dedupeKey: `earning:${first}` } });
      expect(before).toMatchObject({ amountMinor: 7_000, commissionBps: 3000, commissionMinor: 3_000 });

      const standard = await prisma.commissionProgramme.findUniqueOrThrow({ where: { key: 'standard' } });
      await as(admin).patch(`/programmes/${standard.id}`, { subscriptionPlatformBps: 2500 }).expect(200);
      const second = await pay(creator, 10_000);
      expect(await prisma.ledgerEntry.findUniqueOrThrow({ where: { dedupeKey: `earning:${second}` } })).toMatchObject({ amountMinor: 7_500, commissionBps: 2500 });
      // The earlier entry is exactly as it was written.
      expect(await prisma.ledgerEntry.findUniqueOrThrow({ where: { dedupeKey: `earning:${first}` } })).toEqual(before);
      expect((await ledger.balances(creator.id)).pendingMinor).toBe(14_500);
      const [entry] = (await audits('monetisation.programme.update', standard.id)).slice(-1);
      expect(entry.metadata).toMatchObject({ before: { subscriptionPlatformBps: 3000 }, after: { subscriptionPlatformBps: 2500 } });
      await as(admin).patch(`/programmes/${standard.id}`, { subscriptionPlatformBps: 3000 }).expect(200);
    });

    it('a creator can be moved to another programme explicitly, with a reason, and it is audited', async () => {
      const creator = await approved();
      const founding = await prisma.commissionProgramme.findUniqueOrThrow({ where: { key: 'founding' } });
      await as(admin).post(`/creators/${creator.id}/programme`, { programmeId: founding.id }).expect(400);
      await as(admin).post(`/creators/${creator.id}/programme`, { programmeId: MISSING, reason: 'no such programme' }).expect(404);
      const moved = await as(admin).post(`/creators/${creator.id}/programme`, { programmeId: founding.id, reason: 'Accepted late by the founders' }).expect(200);
      expect(moved.body.commission).toMatchObject({ programmeKey: 'founding', isFounding: true });
      expect((await audits('monetisation.creator.programme', creator.id))[0].metadata).toMatchObject({ before: 'standard', after: 'founding', reason: 'Accepted late by the founders' });
      const orderId = await pay(creator, 10_000);
      expect((await prisma.ledgerEntry.findUniqueOrThrow({ where: { dedupeKey: `earning:${orderId}` } })).amountMinor).toBe(8_000);
    });
  });

  describe('settings', () => {
    it('lists every setting with its value and default (₹500 minimum withdrawal to start)', async () => {
      const list = (await as(mod).get('/settings').expect(200)).body as any[];
      expect(list.find((s) => s.key === 'payout.minWithdrawalMinor')).toMatchObject({ value: 50_000, default: 50_000, isDefault: true, type: 'number' });
      expect(list.map((s) => s.key)).toEqual(expect.arrayContaining(['earnings.holdDays', 'tax.gstBps', 'subscription.minPriceMinor', 'monetisation.liveEnabled']));
    });

    it('validates, stores and audits a change', async () => {
      await as(admin).put('/settings/not.a.setting', { value: 1 }).expect(400);
      await as(admin).put('/settings/payout.minWithdrawalMinor', { value: -1 }).expect(400);
      await as(admin).put('/settings/payout.minWithdrawalMinor', { value: 'lots' }).expect(400);
      await as(admin).put('/settings/payout.tdsBps', { value: 10_001 }).expect(400);
      await as(admin).put('/settings/monetisation.liveEnabled', { value: 1 }).expect(400);
      await as(admin).put('/settings/payout.minWithdrawalMinor', {}).expect(400);
      expect((await as(admin).put('/settings/payout.minWithdrawalMinor', { value: 100_000 }).expect(200)).body).toEqual({ key: 'payout.minWithdrawalMinor', value: 100_000 });
      const list = (await as(admin).get('/settings').expect(200)).body as any[];
      expect(list.find((s) => s.key === 'payout.minWithdrawalMinor')).toMatchObject({ value: 100_000, isDefault: false });
      const entries = await audits('monetisation.setting.update', 'payout.minWithdrawalMinor');
      expect(entries).toHaveLength(1);
      expect(entries[0].metadata).toEqual({ before: 50_000, after: 100_000 });

      // The new threshold is what the creator's wallet enforces.
      const creator = await approved();
      await t.http.put('/api/v1/creator/kyc').set('Authorization', creator.bearer).send(KYC).expect(200);
      await as(admin).post(`/creators/${creator.id}/kyc/verify`).expect(200);
      await as(admin).post(`/creators/${creator.id}/adjustments`, { amountMinor: 90_000, reason: 'threshold test', idempotencyKey: `thr-${creator.id}` }).expect(201);
      await t.http.post('/api/v1/creator/payouts').set('Authorization', creator.bearer).send({ amountMinor: 90_000 }).expect(400);
      await as(admin).put('/settings/payout.minWithdrawalMinor', { value: 50_000 }).expect(200);
      await t.http.post('/api/v1/creator/payouts').set('Authorization', creator.bearer).send({ amountMinor: 90_000 }).expect(201);
    });
  });

  describe('creators', () => {
    it('approve, suspend and reinstate are audited; unknown users are 404', async () => {
      const u = await createUser(t);
      await t.http.post('/api/v1/creator/apply').set('Authorization', u.bearer).expect(200);
      const pending = (await as(mod).get('/creators?eligibility=pending').expect(200)).body.items as any[];
      expect(pending.map((c) => c.user.id)).toContain(u.id);
      await as(admin).post(`/creators/${MISSING}/approve`).expect(404);
      await as(admin).post(`/creators/${u.id}/approve`).expect(200);
      await as(admin).post(`/creators/${u.id}/suspend`, {}).expect(400);
      await as(admin).post(`/creators/${u.id}/suspend`, { reason: 'Chargeback pattern' }).expect(200);
      const detail = (await as(mod).get(`/creators/${u.id}`).expect(200)).body;
      expect(detail).toMatchObject({ eligibility: 'suspended', eligibilityNote: 'Chargeback pattern', commission: { programmeKey: 'standard' }, balances: { pendingMinor: 0, availableMinor: 0 } });
      await as(admin).post(`/creators/${u.id}/approve`).expect(200);
      expect((await audits('monetisation.creator.approve', u.id))[0].metadata).toMatchObject({ before: 'pending', after: 'approved', programme: 'standard' });
      expect((await audits('monetisation.creator.suspend', u.id))[0].metadata).toMatchObject({ before: 'approved', after: 'suspended', reason: 'Chargeback pattern' });
      expect(await audits('monetisation.creator.reinstate', u.id)).toHaveLength(1);
      const listed = (await as(admin).get(`/creators?q=${u.username}`).expect(200)).body.items;
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({ eligibility: 'approved', kycStatus: 'notSubmitted', programme: { key: 'standard' } });
    });

    it('KYC decisions are audited without the PAN or account number', async () => {
      const u = await approved();
      await t.http.put('/api/v1/creator/kyc').set('Authorization', u.bearer).send(KYC).expect(200);
      await as(admin).post(`/creators/${u.id}/kyc/reject`, {}).expect(400);
      await as(admin).post(`/creators/${u.id}/kyc/reject`, { reason: 'Blurry document' }).expect(200);
      await as(admin).post(`/creators/${u.id}/kyc/verify`).expect(200);
      const entries = [...(await audits('monetisation.kyc.reject', u.id)), ...(await audits('monetisation.kyc.verify', u.id))];
      expect(entries.map((e: any) => e.metadata)).toEqual([
        { before: 'pending', after: 'rejected', reason: 'Blurry document' },
        { before: 'rejected', after: 'verified' },
      ]);
      const everything = JSON.stringify(await prisma.auditLog.findMany());
      expect(everything).not.toContain(KYC.pan);
      expect(everything).not.toContain(KYC.bankAccountNumber);
    });

    it('a manual adjustment needs a reason, happens once per idempotency key, and is audited', async () => {
      const u = await approved();
      const body = { amountMinor: 25_000, bucket: 'available', reason: 'Goodwill credit after outage', idempotencyKey: `adj-${u.id}` };
      await as(admin).post(`/creators/${u.id}/adjustments`, { ...body, reason: '' }).expect(400);
      await as(admin).post(`/creators/${u.id}/adjustments`, { ...body, amountMinor: 0 }).expect(400);
      await as(admin).post(`/creators/${u.id}/adjustments`, { ...body, idempotencyKey: undefined }).expect(400);
      await as(admin).post(`/creators/${MISSING}/adjustments`, body).expect(404);
      const first = await as(admin).post(`/creators/${u.id}/adjustments`, body).expect(201);
      const again = await as(admin).post(`/creators/${u.id}/adjustments`, body).expect(200);
      expect(again.body.entry.id).toBe(first.body.entry.id);
      expect(again.body.created).toBe(false);
      await as(admin).post(`/creators/${u.id}/adjustments`, { ...body, amountMinor: 99 }).expect(409);
      const racing = await Promise.all(Array.from({ length: 4 }, () => as(admin).post(`/creators/${u.id}/adjustments`, { ...body, idempotencyKey: `race-${u.id}`, amountMinor: -5_000, reason: 'Correction for duplicate credit' })));
      expect(racing.filter((r) => r.status === 201)).toHaveLength(1);
      expect(racing.every((r) => r.status === 201 || r.status === 200)).toBe(true);

      expect((await ledger.balances(u.id)).availableMinor).toBe(20_000);
      expect(await audits('monetisation.ledger.adjust', u.id)).toHaveLength(2);
      const entries = (await as(mod).get(`/creators/${u.id}/ledger`).expect(200)).body.items as any[];
      expect(entries.map((e) => [e.type, e.source, e.amountMinor])).toEqual(expect.arrayContaining([['adjustment', 'adjustment', 25_000], ['adjustment', 'adjustment', -5_000]]));
      expect(entries).toHaveLength(2);
    });
  });

  describe('payments, refunds and payouts', () => {
    it('lists and filters payments, shows one in full, and refunds through the provider', async () => {
      const creator = await approved();
      const orderId = await pay(creator, 20_000);
      const list = (await as(mod).get(`/payments?creatorId=${creator.id}&status=paid&purpose=subscription`).expect(200)).body.items as any[];
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ id: orderId, amountMinor: 20_000, status: 'paid', payer: { id: payer.id }, creator: { id: creator.id }, feeMinor: 400 });
      expect((await as(mod).get(`/payments?creatorId=${creator.id}&status=refunded`).expect(200)).body.items).toHaveLength(0);
      await as(mod).get(`/payments/${MISSING}`).expect(404);

      await as(admin).post(`/payments/${orderId}/refund`, { amountMinor: 5_000 }).expect(400); // reason required
      await as(admin).post(`/payments/${orderId}/refund`, { amountMinor: 50_000, reason: 'too much' }).expect(400);
      const partial = await as(admin).post(`/payments/${orderId}/refund`, { amountMinor: 5_000, reason: 'Accidental double tap' }).expect(200);
      expect(partial.body.refund).toMatchObject({ amountMinor: 5_000, status: 'processed' });
      expect(partial.body.payment).toMatchObject({ status: 'partiallyRefunded', refundedMinor: 5_000 });
      expect((await ledger.balances(creator.id)).pendingMinor).toBe(10_500); // 14 000 − 25 % of it
      await as(admin).post(`/payments/${orderId}/refund`, { reason: 'Rest of it' }).expect(200);
      const detail = (await as(mod).get(`/payments/${orderId}`).expect(200)).body;
      expect(detail).toMatchObject({ status: 'refunded', refundedMinor: 20_000 });
      expect(detail.refunds).toHaveLength(2);
      expect(detail.ledger.map((e: any) => e.type)).toEqual(['earning', 'refundReversal', 'refundReversal']);
      expect((await ledger.balances(creator.id)).pendingMinor).toBe(0);
      await as(admin).post(`/payments/${orderId}/refund`, { reason: 'Again' }).expect(409);
      const entries = await audits('monetisation.payment.refund', orderId);
      expect(entries).toHaveLength(2);
      expect(entries[0].metadata).toMatchObject({ amountMinor: 5_000, reason: 'Accidental double tap' });

      const events = (await as(mod).get('/webhook-events?type=refund').expect(200)).body.items as any[];
      expect(events.length).toBeGreaterThanOrEqual(2);
      expect(events[0]).toMatchObject({ provider: 'mock', outcome: 'processed', type: 'mock.refund.processed' });
    });

    it('payout queue, approval with audit, and the financial-year report (JSON and CSV)', async () => {
      const creator = await approved();
      await t.http.put('/api/v1/creator/kyc').set('Authorization', creator.bearer).send({ ...KYC, gstin: '29ABCPK1234F1Z5' }).expect(200);
      await as(admin).post(`/creators/${creator.id}/kyc/verify`).expect(200);
      await as(admin).post(`/creators/${creator.id}/adjustments`, { amountMinor: 200_000, reason: 'report test funding', idempotencyKey: `rep-${creator.id}` }).expect(201);
      await as(admin).put('/settings/payout.tdsBps', { value: 500 }).expect(200);
      const requested = await t.http.post('/api/v1/creator/payouts').set('Authorization', creator.bearer).send({ amountMinor: 200_000 }).expect(201);

      const queue = (await as(mod).get('/payouts?status=requested').expect(200)).body.items as any[];
      expect(queue.find((p) => p.id === requested.body.id)).toMatchObject({ amountMinor: 200_000, creator: { id: creator.id } });
      await as(admin).post(`/payouts/${MISSING}/approve`, {}).expect(404);
      const approval = await as(admin).post(`/payouts/${requested.body.id}/approve`, { note: 'Checked' }).expect(200);
      expect(approval.body).toMatchObject({ sent: true, payout: { status: 'processing', tdsMinor: 10_000, netMinor: 190_000, reviewNote: 'Checked' } });
      await as(admin).put('/settings/payout.tdsBps', { value: 0 }).expect(200);
      expect((await audits('monetisation.payout.approve', requested.body.id))[0].metadata).toMatchObject({ before: 'requested', after: 'processing', amountMinor: 200_000, tdsMinor: 10_000, sent: true });
      await as(admin).post(`/payouts/${requested.body.id}/send`).expect(409); // already with the provider

      const detail = (await as(mod).get(`/payouts/${requested.body.id}`).expect(200)).body;
      expect(detail.transactions).toHaveLength(1);
      expect(detail.transactions[0]).toMatchObject({ provider: 'mock', status: 'initiated' });
      expect(detail.kyc).toMatchObject({ status: 'verified', panLast4: '234F', bankAccountLast4: '9012' });
      expect(JSON.stringify(detail)).not.toContain(KYC.pan);
      expect(JSON.stringify(detail)).not.toContain(KYC.bankAccountNumber);

      // Not in the report until the provider confirms it.
      const fy = requested.body.financialYear as string;
      expect(((await as(admin).get(`/reports/payouts?financialYear=${fy}`).expect(200)).body.rows as any[]).find((r) => r.creatorId === creator.id)).toBeUndefined();
      await payments.deliverMock([{ kind: 'payout.processed', providerPayoutId: detail.providerPayoutId, utr: 'UTR777' }]);
      const report = (await as(admin).get(`/reports/payouts?financialYear=${fy}`).expect(200)).body;
      expect(report.rows.find((r: any) => r.creatorId === creator.id)).toMatchObject({ legalName: 'Kiran Creator', panLast4: '234F', payouts: 1, grossPaidOutMinor: 200_000, tdsMinor: 10_000, netPaidMinor: 190_000 });
      expect(JSON.stringify(report)).not.toContain(KYC.pan);

      const csv = await as(admin).get(`/reports/payouts?financialYear=${fy}&format=csv`).expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.headers['content-disposition']).toContain(`waylo-payouts-${fy}.csv`);
      const lines = csv.text.trim().split('\r\n');
      expect(lines[0]).toBe('financial_year,creator_id,username,name,legal_name,pan_last4,gstin,payouts,gross_paid_out_inr,tds_inr,net_paid_inr');
      expect(lines.find((l) => l.includes(creator.id))).toContain(',Kiran Creator,234F,');
      expect(lines.find((l) => l.includes(creator.id))).toMatch(/,1,2000\.00,100\.00,1900\.00$/);
      expect(csv.text).not.toContain(KYC.pan);
      expect(await audits('monetisation.report.export')).toHaveLength(1);
      await as(admin).get('/reports/payouts?financialYear=2026').expect(400);
      expect((await as(admin).get('/reports/payouts?financialYear=2019-20').expect(200)).body.rows).toHaveLength(0);
    });

    it('surfaces chargebacks, amount mismatches, rapid payments and concentrated payouts', async () => {
      const creator = await approved();
      const burstPayer = await createUser(t);
      // Chargeback
      const disputed = await pay(creator, 30_000, burstPayer);
      await payments.deliverMock([{ kind: 'dispute.lost', providerPaymentId: `mock_pay_${disputed}`, amountMinor: 30_000 }]);
      // Captured amount differs from the order
      const { order } = await payments.createOrder({ payerId: burstPayer.id, creatorId: creator.id, purpose: 'SUBSCRIPTION', referenceType: 'test', referenceId: 'mismatch', amountMinor: 10_000, idempotencyKey: `mismatch-${creator.id}`, description: 'x' });
      await payments.deliverMock([{ kind: 'payment.captured', providerOrderId: `mock_order_${order.id}`, providerPaymentId: 'p-mismatch', amountMinor: 1, feeMinor: 0 }]);
      // Several payments from one payer inside an hour
      for (let i = 0; i < 3; i++) await pay(creator, 40_000, burstPayer);
      // … withdrawn as soon as they clear
      await ledger.releaseDue(new Date(Date.now() + 8 * 86_400_000));
      await t.http.put('/api/v1/creator/kyc').set('Authorization', creator.bearer).send(KYC).expect(200);
      await as(admin).post(`/creators/${creator.id}/kyc/verify`).expect(200);
      const available = (await ledger.balances(creator.id)).availableMinor;
      expect(available).toBe(84_000);
      const payout = await t.http.post('/api/v1/creator/payouts').set('Authorization', creator.bearer).send({ amountMinor: available }).expect(201);

      const s = (await as(mod).get('/suspicious?rapidCount=3').expect(200)).body;
      expect(s.disputesAndChargebacks.map((p: any) => p.id)).toContain(disputed);
      expect(s.amountMismatches.map((p: any) => p.id)).toContain(order.id);
      const rapid = s.rapidPayments.find((r: any) => r.creator?.id === creator.id);
      expect(rapid).toMatchObject({ payer: { id: burstPayer.id } });
      expect(rapid.count).toBeGreaterThanOrEqual(3);
      expect(s.payoutsAfterConcentratedEarnings.find((p: any) => p.payoutId === payout.body.id)).toMatchObject({ creator: { id: creator.id }, distinctPayers: 1, amountMinor: 84_000 });
      // A quiet creator is not flagged.
      expect((await as(mod).get('/suspicious?rapidCount=500').expect(200)).body.rapidPayments).toHaveLength(0);
      await as(mod).get('/suspicious?days=0').expect(400);
    });

    it('the overview adds up from the ledger', async () => {
      const o = (await as(mod).get('/overview').expect(200)).body;
      const sums = await prisma.ledgerEntry.groupBy({ by: ['bucket'], _sum: { amountMinor: true } });
      const of = (b: string) => sums.find((x: any) => x.bucket === b)?._sum.amountMinor ?? 0;
      expect(o.creatorBalances).toEqual({ pendingMinor: of('PENDING'), availableMinor: of('AVAILABLE'), paidOutMinor: of('PAID_OUT') });
      const subs = o.bySource.find((x: any) => x.source === 'subscription');
      expect(subs.grossMinor - subs.taxMinor).toBe(subs.platformCommissionMinor + subs.creatorEarningsMinor);
      expect(o.providers.payments).toBe('mock');
      expect(o.queues).toHaveProperty('creatorsAwaitingApproval');
    });
  });
});
