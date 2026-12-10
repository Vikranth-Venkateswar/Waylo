import { createTestApp, createUser, type TestApp } from './utils/app.js';

describe('Authentication (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  const mailTo = async (email: string) => {
    const { MailService } = await import('../src/modules/mail/mail.service.js');
    const outbox = t.get<InstanceType<typeof MailService>>(MailService).outbox;
    return outbox.filter((m) => m.to === email);
  };
  const tokenFrom = (text: string) => new URL(/https?:\/\/\S+/.exec(text)![0]).searchParams.get('token')!;

  it('registers, returns a profile and tokens, and never exposes the password hash', async () => {
    const res = await t.http
      .post('/api/v1/auth/register')
      .send({ name: 'Asha Rider', username: 'Asha.Rider', email: 'Asha@Example.com', password: 'Str0ngPass!' })
      .expect(201);
    expect(res.body.user).toMatchObject({ username: 'asha.rider', email: 'asha@example.com', emailVerified: false, role: 'user', followers: 0 });
    expect(res.body.tokens.accessToken).toEqual(expect.any(String));
    expect(res.body.tokens.refreshToken).toEqual(expect.any(String));
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('rejects duplicate email and username with 409 and a code', async () => {
    const dupEmail = await t.http.post('/api/v1/auth/register').send({ name: 'X', username: 'other_name', email: 'asha@example.com', password: 'Str0ngPass!' }).expect(409);
    expect(dupEmail.body.code).toBe('email_taken');
    const dupUser = await t.http.post('/api/v1/auth/register').send({ name: 'X', username: 'asha.rider', email: 'new@example.com', password: 'Str0ngPass!' }).expect(409);
    expect(dupUser.body.code).toBe('username_taken');
  });

  it('validates registration input', async () => {
    await t.http.post('/api/v1/auth/register').send({ name: 'X', username: 'ab', email: 'not-an-email', password: 'short' }).expect(400);
    await t.http.post('/api/v1/auth/register').send({ name: 'X', username: 'valid_name', email: 'v@example.com', password: 'nodigitshere' }).expect(400);
  });

  it('signs in with the right password and answers identically for wrong password and unknown email', async () => {
    const ok = await t.http.post('/api/v1/auth/login').send({ email: 'ASHA@example.com', password: 'Str0ngPass!' }).expect(200);
    expect(ok.body.user.username).toBe('asha.rider');
    const wrong = await t.http.post('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'wrong-password' }).expect(401);
    const unknown = await t.http.post('/api/v1/auth/login').send({ email: 'nobody@example.com', password: 'wrong-password' }).expect(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it('protects routes: 401 without a token, 401 with a bad token, 200 with a valid one', async () => {
    await t.http.get('/api/v1/auth/me').expect(401);
    await t.http.get('/api/v1/auth/me').set('Authorization', 'Bearer not.a.token').expect(401);
    const u = await createUser(t);
    const me = await t.http.get('/api/v1/auth/me').set('Authorization', u.bearer).expect(200);
    expect(me.body.id).toBe(u.id);
  });

  it('rotates refresh tokens and revokes the whole family when one is reused', async () => {
    const u = await createUser(t);
    const first = await t.http.post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(200);
    expect(first.body.refreshToken).not.toBe(u.refreshToken);
    await t.http.get('/api/v1/auth/me').set('Authorization', `Bearer ${first.body.accessToken}`).expect(200);
    // Reusing the spent token is treated as theft…
    const reuse = await t.http.post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
    expect(reuse.body.code).toBe('invalid_refresh_token');
    // …and the newer token of the same family stops working too.
    await t.http.post('/api/v1/auth/refresh').send({ refreshToken: first.body.refreshToken }).expect(401);
  });

  it('logs out a device: its refresh token stops working', async () => {
    const u = await createUser(t);
    await t.http.post('/api/v1/auth/logout').send({ refreshToken: u.refreshToken }).expect(204);
    await t.http.post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
    await t.http.post('/api/v1/auth/logout').send({ refreshToken: 'unknown-token' }).expect(204);
  });

  it('verifies an email address with the emailed single-use link', async () => {
    const u = await createUser(t);
    const mail = (await mailTo(u.email)).find((m) => m.subject.includes('Confirm'));
    expect(mail).toBeDefined();
    const token = tokenFrom(mail!.text);
    const ok = await t.http.post('/api/v1/auth/verify-email').send({ token }).expect(200);
    expect(ok.body.verified).toBe(true);
    const me = await t.http.get('/api/v1/auth/me').set('Authorization', u.bearer).expect(200);
    expect(me.body.emailVerified).toBe(true);
    const again = await t.http.post('/api/v1/auth/verify-email').send({ token }).expect(200);
    expect(again.body.verified).toBe(false);
  });

  it('resets a forgotten password, signs out old sessions, and answers the same for unknown addresses', async () => {
    const u = await createUser(t);
    await t.http.post('/api/v1/auth/forgot-password').send({ email: 'nobody@example.com' }).expect(202);
    await t.http.post('/api/v1/auth/forgot-password').send({ email: u.email }).expect(202);
    // The link is sent after the response on purpose (constant-time answer): wait for it.
    let mail;
    for (let i = 0; i < 50 && !mail; i++) {
      mail = (await mailTo(u.email)).find((m) => m.subject.includes('Reset'));
      if (!mail) await new Promise((r) => setTimeout(r, 100));
    }
    expect(mail).toBeDefined();
    expect(await mailTo('nobody@example.com')).toHaveLength(0);
    const token = tokenFrom(mail!.text);
    await t.http.post('/api/v1/auth/reset-password').send({ token, password: 'weak' }).expect(400);
    const done = await t.http.post('/api/v1/auth/reset-password').send({ token, password: 'BrandNew1pass' }).expect(200);
    expect(done.body.reset).toBe(true);
    await t.http.post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(401);
    await t.http.post('/api/v1/auth/login').send({ email: u.email, password: 'BrandNew1pass' }).expect(200);
    await t.http.post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
    const reused = await t.http.post('/api/v1/auth/reset-password').send({ token, password: 'Another1pass' }).expect(200);
    expect(reused.body.reset).toBe(false);
  });

  it('changes a password only with the current one', async () => {
    const u = await createUser(t);
    const bad = await t.http.post('/api/v1/auth/change-password').set('Authorization', u.bearer).send({ currentPassword: 'nope', newPassword: 'Changed1pass' }).expect(403);
    expect(bad.body.code).toBe('wrong_password');
    const ok = await t.http.post('/api/v1/auth/change-password').set('Authorization', u.bearer).send({ currentPassword: u.password, newPassword: 'Changed1pass' }).expect(200);
    expect(ok.body.refreshToken).toEqual(expect.any(String));
    await t.http.post('/api/v1/auth/login').send({ email: u.email, password: 'Changed1pass' }).expect(200);
  });

  it('deactivates an account and reactivates it on the next sign-in', async () => {
    const u = await createUser(t);
    await t.http.post('/api/v1/auth/deactivate').set('Authorization', u.bearer).send({ password: u.password }).expect(204);
    await t.http.get('/api/v1/auth/me').set('Authorization', u.bearer).expect(401);
    await t.http.post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200);
  });

  it('deletes an account: access ends at once and the purge erases every row', async () => {
    const u = await createUser(t);
    await t.http.delete('/api/v1/auth/account').set('Authorization', u.bearer).send({ password: 'wrong' }).expect(403);
    const res = await t.http.delete('/api/v1/auth/account').set('Authorization', u.bearer).send({ password: u.password }).expect(200);
    expect(new Date(res.body.purgeAfter).getTime()).toBeGreaterThan(Date.now());
    await t.http.get('/api/v1/auth/me').set('Authorization', u.bearer).expect(401);
    await t.http.post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(401);

    const { AccountPurgeService } = await import('../src/modules/auth/account-purge.service.js');
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    const prisma = t.get<InstanceType<typeof PrismaService>>(PrismaService);
    expect(await t.get<InstanceType<typeof AccountPurgeService>>(AccountPurgeService).purgeDue()).toBe(0); // still inside the grace period
    await prisma.user.update({ where: { id: u.id }, data: { deletedAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect(await t.get<InstanceType<typeof AccountPurgeService>>(AccountPurgeService).purgeDue()).toBe(1);
    expect(await prisma.user.findUnique({ where: { id: u.id } })).toBeNull();
    expect(await prisma.refreshToken.count({ where: { userId: u.id } })).toBe(0);
  });

  it('anonymises instead of deleting an account that has payment records, without blocking other purges', async () => {
    const payer = await createUser(t);
    const plain = await createUser(t);
    const { AccountPurgeService } = await import('../src/modules/auth/account-purge.service.js');
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    const prisma = t.get<InstanceType<typeof PrismaService>>(PrismaService);
    const purger = t.get<InstanceType<typeof AccountPurgeService>>(AccountPurgeService);
    const order = await prisma.paymentOrder.create({
      data: { payerId: payer.id, purpose: 'SUBSCRIPTION', referenceType: 'subscription', referenceId: 'x', amountMinor: 5000, provider: 'mock', idempotencyKey: `purge-${payer.id}` },
    });
    for (const u of [payer, plain]) {
      await t.http.delete('/api/v1/auth/account').set('Authorization', u.bearer).send({ password: u.password }).expect(200);
    }
    // payer was created first, so it is processed first: its failure to delete must not stop plain.
    await prisma.user.updateMany({ where: { id: { in: [payer.id, plain.id] } }, data: { deletedAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect(await purger.purgeDue()).toBe(2);
    expect(await prisma.user.findUnique({ where: { id: plain.id } })).toBeNull();
    const kept = await prisma.user.findUniqueOrThrow({ where: { id: payer.id } });
    expect(kept).toMatchObject({ name: 'Deleted user', status: 'DELETED', passwordHash: null, phone: null, bio: '' });
    expect(kept.email).not.toBe(payer.email);
    expect(kept.email.endsWith('@purged.invalid')).toBe(true);
    expect(await prisma.refreshToken.count({ where: { userId: payer.id } })).toBe(0);
    expect(await prisma.paymentOrder.findUnique({ where: { id: order.id } })).not.toBeNull();
    // An anonymised shell is not picked up again, and its old email can register afresh.
    expect(await purger.purgeDue()).toBe(0);
    await t.http.post('/api/v1/auth/register').send({ name: 'New', username: `new_${Date.now()}`, email: payer.email, password: 'Str0ngPass!' }).expect(201);
  });

  it('reports username availability', async () => {
    const taken = await t.http.get('/api/v1/auth/username-available').query({ username: 'asha.rider' }).expect(200);
    expect(taken.body.available).toBe(false);
    const free = await t.http.get('/api/v1/auth/username-available').query({ username: 'definitely_free_123' }).expect(200);
    expect(free.body.available).toBe(true);
  });

  it('serves health and readiness without sign-in', async () => {
    await t.http.get('/health').expect(200);
    const ready = await t.http.get('/ready').expect(200);
    expect(ready.body.checks).toEqual({ database: 'up', redis: 'up' });
  });
});
