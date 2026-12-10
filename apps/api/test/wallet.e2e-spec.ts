import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

const PAN = 'ABCPK1234F';
const ACCOUNT = '123456789012';
const KYC = { legalName: 'Asha Rider', pan: PAN, bankAccountNumber: ACCOUNT, bankIfsc: 'HDFC0001234', bankAccountName: 'Asha Rider' };

/** Creator status, founding programme enrolment, KYC and the whole withdrawal lifecycle. */
describe('creator wallet, KYC and payouts (e2e)', () => {
  let t: TestApp;
  let prisma: any;
  let payments: any;
  let ledger: any;
  let admin: TestUser;
  let keyCounter = 0;

  const api = (who: TestUser) => ({
    get: (path: string) => t.http.get(`/api/v1${path}`).set('Authorization', who.bearer),
    post: (path: string, body?: object) => t.http.post(`/api/v1${path}`).set('Authorization', who.bearer).send(body ?? {}),
    put: (path: string, body: object) => t.http.put(`/api/v1${path}`).set('Authorization', who.bearer).send(body),
    patch: (path: string, body: object) => t.http.patch(`/api/v1${path}`).set('Authorization', who.bearer).send(body),
  });
  const adm = (path: string) => `/admin/monetisation${path}`;
  const wallet = async (who: TestUser) => (await api(who).get('/creator/wallet').expect(200)).body;
  /** Money enters a test wallet through the audited admin adjustment route. */
  const fund = (who: TestUser, amountMinor: number) =>
    api(admin).post(adm(`/creators/${who.id}/adjustments`), { amountMinor, bucket: 'available', reason: 'test funding', idempotencyKey: `fund-${keyCounter++}-${who.id}` }).expect(201);
  /** An approved, KYC-verified creator with money available. */
  async function readyCreator(availableMinor = 100_000): Promise<TestUser> {
    const u = await createUser(t);
    await api(u).post('/creator/apply').expect(200);
    await api(admin).post(adm(`/creators/${u.id}/approve`)).expect(200);
    await api(u).put('/creator/kyc', KYC).expect(200);
    await api(admin).post(adm(`/creators/${u.id}/kyc/verify`)).expect(200);
    if (availableMinor) await fund(u, availableMinor);
    return u;
  }
  /** Request + approve; returns the payout id and the provider's id for webhooks. */
  async function processingPayout(who: TestUser, amountMinor: number) {
    const requested = await api(who).post('/creator/payouts', { amountMinor }).expect(201);
    const approved = await api(admin).post(adm(`/payouts/${requested.body.id}/approve`), {}).expect(200);
    expect(approved.body.sent).toBe(true);
    expect(approved.body.payout.status).toBe('processing');
    const detail = await api(admin).get(adm(`/payouts/${requested.body.id}`)).expect(200);
    return { id: requested.body.id as string, providerPayoutId: detail.body.providerPayoutId as string };
  }

  beforeAll(async () => {
    t = await createTestApp();
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    const { PaymentsService } = await import('../src/modules/monetisation/payments.service.js');
    const { LedgerService } = await import('../src/modules/monetisation/ledger.service.js');
    prisma = t.get(PrismaService);
    payments = t.get(PaymentsService);
    ledger = t.get(LedgerService);
    admin = await createUser(t, { name: 'Ada Admin' });
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
  });
  afterAll(async () => t.close());

  describe('status and commission programme', () => {
    it('requires sign-in', async () => {
      for (const path of ['/creator/me', '/creator/wallet', '/creator/wallet/ledger', '/creator/kyc', '/creator/payouts']) await t.http.get(`/api/v1${path}`).expect(401);
      await t.http.post('/api/v1/creator/apply').expect(401);
      await t.http.post('/api/v1/creator/payouts').send({ amountMinor: 50_000 }).expect(401);
    });

    it('apply → pending → approved; a creator approved outside the founding window is on standard rates', async () => {
      const u = await createUser(t);
      const fresh = (await api(u).get('/creator/me').expect(200)).body;
      expect(fresh).toMatchObject({ eligibility: 'notApplied', isFoundingCreator: false, commissionConfirmed: false, kyc: { status: 'notSubmitted' } });
      expect((await api(u).post('/creator/apply').expect(200)).body.eligibility).toBe('pending');
      expect((await api(u).post('/creator/apply').expect(200)).body.eligibility).toBe('pending'); // idempotent
      await api(admin).post(adm(`/creators/${u.id}/approve`)).expect(200);
      const me = (await api(u).get('/creator/me').expect(200)).body;
      expect(me).toMatchObject({ eligibility: 'approved', isFoundingCreator: false, commissionConfirmed: true });
      expect(me.commission).toMatchObject({
        programmeKey: 'standard',
        isFounding: false,
        subscriptions: { platform: 30, creator: 70 },
      });
      expect(me.commission.joinedAt).toBeTruthy();
      expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).isCreator).toBe(true);
    });

    it('a creator approved inside the founding window gets founding rates and keeps them after it closes', async () => {
      const programmes = (await api(admin).get(adm('/programmes')).expect(200)).body as { id: string; key: string; enrolmentOpen: boolean }[];
      const founding = programmes.find((p) => p.key === 'founding')!;
      expect(founding.enrolmentOpen).toBe(false); // no dates until an administrator sets them
      const opened = await api(admin)
        .patch(adm(`/programmes/${founding.id}`), { opensAt: new Date(Date.now() - 86_400_000).toISOString(), closesAt: new Date(Date.now() + 90 * 86_400_000).toISOString() })
        .expect(200);
      expect(opened.body.enrolmentOpen).toBe(true);

      const founder = await createUser(t);
      await api(admin).post(adm(`/creators/${founder.id}/approve`)).expect(200);
      const me = (await api(founder).get('/creator/me').expect(200)).body;
      expect(me.isFoundingCreator).toBe(true);
      expect(me.commission).toMatchObject({ programmeKey: 'founding', isFounding: true, subscriptions: { platform: 20, creator: 80 } });

      await api(admin).patch(adm(`/programmes/${founding.id}`), { closesAt: new Date(Date.now() - 1000).toISOString() }).expect(200);
      const late = await createUser(t);
      await api(admin).post(adm(`/creators/${late.id}/approve`)).expect(200);
      expect((await api(late).get('/creator/me').expect(200)).body.commission.programmeKey).toBe('standard');
      // Suspending and reinstating never replaces the founder's programme.
      await api(admin).post(adm(`/creators/${founder.id}/suspend`), { reason: 'review pending' }).expect(200);
      expect((await api(founder).get('/creator/me').expect(200)).body).toMatchObject({ eligibility: 'suspended', eligibilityNote: 'review pending' });
      await api(admin).post(adm(`/creators/${founder.id}/approve`)).expect(200);
      expect((await api(founder).get('/creator/me').expect(200)).body).toMatchObject({ eligibility: 'approved', isFoundingCreator: true });
    });
  });

  describe('KYC', () => {
    it('validates PAN, IFSC and account number', async () => {
      const u = await createUser(t);
      await api(u).put('/creator/kyc', { ...KYC, pan: 'ABCDE12345' }).expect(400);
      await api(u).put('/creator/kyc', { ...KYC, pan: 'ABCXK1234F' }).expect(400); // invalid holder-type letter
      await api(u).put('/creator/kyc', { ...KYC, bankIfsc: 'HDFC1001234' }).expect(400);
      await api(u).put('/creator/kyc', { ...KYC, bankAccountNumber: '12AB' }).expect(400);
      await api(u).put('/creator/kyc', { ...KYC, gstin: 'NOTAGSTIN' }).expect(400);
      await api(u).put('/creator/kyc', { ...KYC, legalName: '' }).expect(400);
      expect((await api(u).get('/creator/kyc').expect(200)).body.status).toBe('notSubmitted');
    });

    it('stores PAN and account number encrypted and only ever returns the last four', async () => {
      const u = await createUser(t);
      const res = await api(u).put('/creator/kyc', { ...KYC, pan: PAN.toLowerCase(), bankAccountNumber: '1234 5678 9012', gstin: '29ABCPK1234F1Z5' }).expect(200);
      expect(res.body).toMatchObject({ status: 'pending', panLast4: '234F', bankAccountLast4: '9012', bankIfsc: 'HDFC0001234', bankVerified: false, gstin: '29••••••••••1Z5' });
      expect(JSON.stringify(res.body)).not.toContain(PAN);
      expect(JSON.stringify(res.body)).not.toContain(ACCOUNT);

      const row = await prisma.creatorProfile.findUniqueOrThrow({ where: { userId: u.id } });
      expect(row.panEncrypted).toMatch(/^v1:/);
      expect(row.panEncrypted).not.toContain(PAN);
      expect(row.bankAccountEncrypted).not.toContain(ACCOUNT);
      expect(row.gstin).not.toContain(PAN); // a GSTIN embeds the PAN, so it is encrypted too
      const { decryptPii } = await import('../src/modules/wallet/pii.js');
      expect(decryptPii(row.panEncrypted)).toBe(PAN);
      expect(decryptPii(row.bankAccountEncrypted)).toBe(ACCOUNT);
      // The same value never encrypts to the same bytes twice.
      await api(u).put('/creator/kyc', KYC).expect(200);
      expect((await prisma.creatorProfile.findUniqueOrThrow({ where: { userId: u.id } })).panEncrypted).not.toBe(row.panEncrypted);

      // Staff see the same masked view.
      for (const path of [`/creators/${u.id}`, '/creators?kyc=pending']) {
        const body = JSON.stringify((await api(admin).get(adm(path)).expect(200)).body);
        expect(body).not.toContain(PAN);
        expect(body).not.toContain(ACCOUNT);
        expect(body).not.toContain('Encrypted');
      }
    });

    it('admin verifies or rejects; changing the details sends them back to review', async () => {
      const u = await createUser(t);
      await api(admin).post(adm(`/creators/${u.id}/kyc/verify`)).expect(400); // nothing submitted
      await api(u).put('/creator/kyc', KYC).expect(200);
      await api(u).post(`/admin/monetisation/creators/${u.id}/kyc/verify`).expect(403);

      const rejected = await api(admin).post(adm(`/creators/${u.id}/kyc/reject`), { reason: 'Name does not match the PAN' }).expect(200);
      expect(rejected.body).toMatchObject({ status: 'rejected', rejectionReason: 'Name does not match the PAN' });
      await api(u).put('/creator/kyc', KYC).expect(200);
      const verified = await api(admin).post(adm(`/creators/${u.id}/kyc/verify`)).expect(200);
      expect(verified.body).toMatchObject({ status: 'verified', bankVerified: true });
      expect(verified.body.rejectionReason).toBeUndefined();

      const changed = await api(u).put('/creator/kyc', { ...KYC, bankAccountNumber: '999988887777' }).expect(200);
      expect(changed.body).toMatchObject({ status: 'pending', bankVerified: false, bankAccountLast4: '7777' });
    });
  });

  describe('requesting a withdrawal', () => {
    it('is refused without approval, without verified KYC, below the minimum and above the balance', async () => {
      const u = await createUser(t);
      await fund(u, 100_000);
      expect((await wallet(u)).payoutBlockers).toEqual(['notApproved', 'kycRequired']);
      await api(u).post('/creator/payouts', { amountMinor: 60_000 }).expect(403);
      await api(admin).post(adm(`/creators/${u.id}/approve`)).expect(200);
      await api(u).post('/creator/payouts', { amountMinor: 60_000 }).expect(403);
      await api(u).put('/creator/kyc', KYC).expect(200);
      await api(u).post('/creator/payouts', { amountMinor: 60_000 }).expect(403); // submitted but not verified
      await api(admin).post(adm(`/creators/${u.id}/kyc/verify`)).expect(200);

      const w = await wallet(u);
      expect(w).toMatchObject({ minWithdrawalMinor: 50_000, canRequestPayout: true, payoutBlockers: [] });
      await api(u).post('/creator/payouts', { amountMinor: 49_999 }).expect(400);
      await api(u).post('/creator/payouts', { amountMinor: 100_001 }).expect(400);
      await api(u).post('/creator/payouts', { amountMinor: -5 }).expect(400);
      await api(u).post('/creator/payouts', { amountMinor: 500.5 }).expect(400);
      expect((await wallet(u)).balances.availableMinor).toBe(100_000);
      expect(await prisma.payoutRequest.count({ where: { creatorId: u.id } })).toBe(0);
    });

    it('pending earnings cannot be withdrawn', async () => {
      const u = await readyCreator(0);
      await api(admin).post(adm(`/creators/${u.id}/adjustments`), { amountMinor: 90_000, bucket: 'pending', reason: 'pending funds', idempotencyKey: `pend-${u.id}` }).expect(201);
      const w = await wallet(u);
      expect(w.balances).toMatchObject({ pendingMinor: 90_000, availableMinor: 0 });
      expect(w.payoutBlockers).toEqual(['belowMinimum']);
      await api(u).post('/creator/payouts', { amountMinor: 60_000 }).expect(400);
    });

    it('holds the money, allows one open request, and cancelling returns it', async () => {
      const u = await readyCreator(100_000);
      const created = await api(u).post('/creator/payouts', { amountMinor: 60_000 }).expect(201);
      expect(created.body).toMatchObject({ amountMinor: 60_000, status: 'requested', tdsMinor: 0, netMinor: 60_000 });
      expect(created.body.financialYear).toMatch(/^\d{4}-\d{2}$/);
      let w = await wallet(u);
      expect(w.balances).toMatchObject({ availableMinor: 40_000, paidOutMinor: 0 });
      expect(w).toMatchObject({ canRequestPayout: false, payoutBlockers: ['payoutInProgress', 'belowMinimum'] });
      expect(w.openPayout.id).toBe(created.body.id);
      await api(u).post('/creator/payouts', { amountMinor: 40_000 }).expect(409);
      await api(u).put('/creator/kyc', KYC).expect(409); // bank details are frozen while money is in flight

      const other = await readyCreator(0);
      await api(other).post(`/creator/payouts/${created.body.id}/cancel`).expect(404);
      expect((await api(other).get('/creator/payouts').expect(200)).body.items).toHaveLength(0);

      expect((await api(u).post(`/creator/payouts/${created.body.id}/cancel`).expect(200)).body.status).toBe('cancelled');
      await api(u).post(`/creator/payouts/${created.body.id}/cancel`).expect(409);
      w = await wallet(u);
      expect(w.balances.availableMinor).toBe(100_000);
      expect(w.canRequestPayout).toBe(true);
      const history = (await api(u).get('/creator/wallet/ledger?source=payout').expect(200)).body.items as { type: string; amountMinor: number }[];
      expect(history.map((e) => [e.type, e.amountMinor])).toEqual([
        ['payoutRelease', 60_000],
        ['payoutHold', -60_000],
      ]);
    });

    it('concurrent requests cannot overdraw the balance', async () => {
      const u = await readyCreator(100_000);
      const results = await Promise.all(Array.from({ length: 6 }, () => api(u).post('/creator/payouts', { amountMinor: 80_000 })));
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409 || r.status === 400)).toHaveLength(5);
      expect((await wallet(u)).balances.availableMinor).toBe(20_000);
      expect(await prisma.ledgerEntry.count({ where: { creatorId: u.id, type: 'PAYOUT_HOLD' } })).toBe(1);
    });
  });

  describe('payout lifecycle through provider webhooks', () => {
    it('approved → processing → paid only when the provider confirms; duplicates change nothing; TDS is recorded', async () => {
      await api(admin).put(adm('/settings/payout.tdsBps'), { value: 1000 }).expect(200);
      const u = await readyCreator(100_000);
      const { id, providerPayoutId } = await processingPayout(u, 80_000);
      await api(admin).put(adm('/settings/payout.tdsBps'), { value: 0 }).expect(200);

      let mine = (await api(u).get('/creator/payouts').expect(200)).body.items[0];
      expect(mine).toMatchObject({ id, status: 'processing', amountMinor: 80_000, tdsMinor: 8_000, netMinor: 72_000 });
      expect((await wallet(u)).balances).toMatchObject({ availableMinor: 20_000, paidOutMinor: 0 }); // not paid yet
      await api(u).post(`/creator/payouts/${id}/cancel`).expect(409);
      await api(admin).post(adm(`/payouts/${id}/approve`), {}).expect(409);
      await api(admin).post(adm(`/payouts/${id}/reject`), { reason: 'too late' }).expect(409);

      // A forged confirmation is refused.
      const forged = JSON.stringify({ id: 'forged', events: [{ kind: 'payout.processed', providerPayoutId }] });
      await t.http.post('/api/v1/payments/webhooks/mock').set('content-type', 'application/json').set('x-mock-signature', '0'.repeat(64)).send(forged).expect(401);
      expect((await api(u).get('/creator/payouts').expect(200)).body.items[0].status).toBe('processing');

      const { buildMockWebhook } = await import('../src/modules/monetisation/providers/mock.provider.js');
      const hook = buildMockWebhook([{ kind: 'payout.processed', providerPayoutId, utr: 'UTR0001' }]);
      expect((await t.http.post('/api/v1/payments/webhooks/mock').set(hook.headers).send(hook.body).expect(200)).body.processed).toBe(1);
      expect((await t.http.post('/api/v1/payments/webhooks/mock').set(hook.headers).send(hook.body).expect(200)).body.processed).toBe(0);
      await payments.deliverMock([{ kind: 'payout.processed', providerPayoutId, utr: 'UTR0001' }]); // a second delivery of the same fact

      mine = (await api(u).get('/creator/payouts').expect(200)).body.items[0];
      expect(mine).toMatchObject({ status: 'paid', utr: 'UTR0001' });
      expect(mine.processedAt).toBeTruthy();
      const w = await wallet(u);
      expect(w.balances).toMatchObject({ pendingMinor: 0, availableMinor: 20_000, paidOutMinor: 80_000 });
      expect(await prisma.ledgerEntry.count({ where: { creatorId: u.id, type: 'PAYOUT_PAID' } })).toBe(1);
      expect(await prisma.notification.count({ where: { userId: u.id, type: 'PAYOUT' } })).toBeGreaterThanOrEqual(2); // KYC verified + paid
      // A failure report after payment does not undo it.
      await payments.deliverMock([{ kind: 'payout.failed', providerPayoutId, reason: 'late noise' }]);
      expect((await wallet(u)).balances).toMatchObject({ availableMinor: 20_000, paidOutMinor: 80_000 });
    });

    it('a failed transfer returns the money to the available balance', async () => {
      const u = await readyCreator(100_000);
      const { id, providerPayoutId } = await processingPayout(u, 100_000);
      expect((await wallet(u)).balances.availableMinor).toBe(0);
      await payments.deliverMock([{ kind: 'payout.failed', providerPayoutId, reason: 'Invalid account' }]);
      await payments.deliverMock([{ kind: 'payout.failed', providerPayoutId, reason: 'Invalid account' }]);
      const mine = (await api(u).get('/creator/payouts').expect(200)).body.items[0];
      expect(mine).toMatchObject({ id, status: 'failed', failureReason: 'Invalid account' });
      const w = await wallet(u);
      expect(w.balances).toMatchObject({ availableMinor: 100_000, paidOutMinor: 0 });
      expect(w.canRequestPayout).toBe(true); // they can try again
      await api(u).post('/creator/payouts', { amountMinor: 100_000 }).expect(201);
    });

    it('a transfer reversed by the bank after it was paid is undone', async () => {
      const u = await readyCreator(70_000);
      const { providerPayoutId } = await processingPayout(u, 70_000);
      await payments.deliverMock([{ kind: 'payout.processed', providerPayoutId, utr: 'UTR0002' }]);
      expect((await wallet(u)).balances).toMatchObject({ availableMinor: 0, paidOutMinor: 70_000 });
      await payments.deliverMock([{ kind: 'payout.reversed', providerPayoutId, reason: 'Account closed' }]);
      await payments.deliverMock([{ kind: 'payout.reversed', providerPayoutId, reason: 'Account closed' }]);
      expect((await wallet(u)).balances).toMatchObject({ availableMinor: 70_000, paidOutMinor: 0 });
      expect((await api(u).get('/creator/payouts').expect(200)).body.items[0]).toMatchObject({ status: 'failed', failureReason: 'Account closed' });
      // Ledger rows are the whole story: hold, paid, un-paid, release.
      const rows = await prisma.ledgerEntry.findMany({ where: { creatorId: u.id, source: 'PAYOUT' }, orderBy: { createdAt: 'asc' } });
      expect(rows.map((r: { type: string; bucket: string; amountMinor: number }) => [r.type, r.bucket, r.amountMinor])).toEqual([
        ['PAYOUT_HOLD', 'AVAILABLE', -70_000],
        ['PAYOUT_PAID', 'PAID_OUT', 70_000],
        ['PAYOUT_PAID', 'PAID_OUT', -70_000],
        ['PAYOUT_RELEASE', 'AVAILABLE', 70_000],
      ]);
    });

    it('a webhook for an unknown payout changes nothing', async () => {
      const before = await prisma.ledgerEntry.count();
      await payments.deliverMock([{ kind: 'payout.processed', providerPayoutId: 'mock_payout_does_not_exist' }]);
      expect(await prisma.ledgerEntry.count()).toBe(before);
    });

    it('an administrator can reject a request; the money returns and the creator is told', async () => {
      const u = await readyCreator(60_000);
      const requested = await api(u).post('/creator/payouts', { amountMinor: 60_000 }).expect(201);
      await api(admin).post(adm(`/payouts/${requested.body.id}/reject`), {}).expect(400); // a reason is required
      const rejected = await api(admin).post(adm(`/payouts/${requested.body.id}/reject`), { reason: 'Bank details look wrong' }).expect(200);
      expect(rejected.body).toMatchObject({ status: 'rejected', reviewNote: 'Bank details look wrong' });
      expect((await wallet(u)).balances.availableMinor).toBe(60_000);
      await api(admin).post(adm(`/payouts/${requested.body.id}/approve`), {}).expect(409);
    });

    it('a suspended creator cannot withdraw and their request cannot be approved', async () => {
      const u = await readyCreator(60_000);
      const requested = await api(u).post('/creator/payouts', { amountMinor: 60_000 }).expect(201);
      await api(admin).post(adm(`/creators/${u.id}/suspend`), { reason: 'fraud review' }).expect(200);
      await api(admin).post(adm(`/payouts/${requested.body.id}/approve`), {}).expect(409);
      await api(admin).post(adm(`/payouts/${requested.body.id}/reject`), { reason: 'suspended' }).expect(200);
      await api(u).post('/creator/payouts', { amountMinor: 60_000 }).expect(403);
      await api(u).put('/creator/kyc', KYC).expect(403);
    });

    it('there is no way to mark a payout paid by hand', async () => {
      const u = await readyCreator(60_000);
      const { id } = await processingPayout(u, 60_000);
      for (const path of [`/payouts/${id}/paid`, `/payouts/${id}/complete`, `/payouts/${id}/mark-paid`]) await api(admin).post(adm(path), {}).expect(404);
      await t.http.patch(`/api/v1/admin/monetisation/payouts/${id}`).set('Authorization', admin.bearer).send({ status: 'paid' }).expect(404);
      await expect(ledger.balances(u.id)).resolves.toMatchObject({ paidOutMinor: 0 });
    });
  });
});
