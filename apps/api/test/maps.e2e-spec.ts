import { createTestApp, createUser, type TestApp } from './utils/app.js';

/** Road route for saving a solo trip's map offline. Tests run without a Google key. */
describe('Maps route (e2e)', () => {
  let t: TestApp;
  const body = { start: { latitude: 32.2432, longitude: 77.1892 }, destination: { latitude: 34.1526, longitude: 77.5771 }, type: 'motorcycle' };
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it('needs sign-in', async () => {
    await t.http.post('/api/v1/maps/route').send(body).expect(401);
  });

  it('checks the coordinates', async () => {
    const u = await createUser(t);
    await t.http.post('/api/v1/maps/route').set('Authorization', u.bearer).send({ ...body, start: { latitude: 120, longitude: 77 } }).expect(400);
    await t.http.post('/api/v1/maps/route').set('Authorization', u.bearer).send({ start: body.start }).expect(400);
  });

  it('answers with no road route when no map key is configured', async () => {
    const u = await createUser(t);
    const res = await t.http.post('/api/v1/maps/route').set('Authorization', u.bearer).send(body).expect(200);
    expect(res.body).toEqual({ path: null, distanceM: null, durationSec: null });
  });

  it('returns the road path when the route lookup finds one', async () => {
    const u = await createUser(t);
    // Imported here: loading app code at the top would read the database URL before the test database exists.
    const { MapsService } = await import('../src/modules/maps/maps.service.js');
    const maps = t.app.get(MapsService);
    const path = [body.start, { latitude: 33.0, longitude: 77.3 }, body.destination];
    const spy = vi.spyOn(maps, 'route').mockResolvedValueOnce({ polyline: 'x', path, distanceM: 428_000, durationSec: 36_000 });
    const res = await t.http.post('/api/v1/maps/route').set('Authorization', u.bearer).send(body).expect(200);
    expect(res.body).toEqual({ path, distanceM: 428_000, durationSec: 36_000 });
    expect(spy).toHaveBeenCalledWith(body.start, body.destination, 'TWO_WHEELER');
  });
});
