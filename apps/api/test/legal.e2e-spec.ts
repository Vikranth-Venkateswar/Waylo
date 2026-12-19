import { createTestApp, createUser, type TestApp } from './utils/app.js';

/** Public privacy policy, terms and account-deletion pages, outside /api/v1. */
describe('Legal pages (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it.each([
    ['/privacy', 'erased after 30 days'],
    ['/terms', 'Never handle your phone while riding'],
    ['/delete-account', 'After 30 days'],
  ])('serves %s as a page without sign-in', async (path, phrase) => {
    const res = await t.http.get(path).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('<!doctype html>');
    expect(res.text).toContain(phrase);
    expect(res.text).not.toMatch(/undefined|\[object Object\]/);
  });

  it('is not served under /api/v1', async () => {
    await t.http.get('/api/v1/privacy').expect(404);
  });

  it('deletes an account the way the web page does: sign in, then delete with the password', async () => {
    const u = await createUser(t);
    const page = await t.http.get('/delete-account').expect(200);
    expect(page.text).toContain('/api/v1/auth/login');
    expect(page.text).toContain('/api/v1/auth/account');
    const s = await t.http.post('/api/v1/auth/login').send({ email: u.email, password: u.password });
    expect([200, 201]).toContain(s.status);
    const d = await t.http.delete('/api/v1/auth/account').set('Authorization', `Bearer ${s.body.tokens.accessToken}`).send({ password: u.password }).expect(200);
    expect(new Date(d.body.purgeAfter).getTime()).toBeGreaterThan(Date.now());
    await t.http.get('/api/v1/users/me').set('Authorization', `Bearer ${s.body.tokens.accessToken}`).expect(401);
  });
});
