import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, todayIst } from '../src/modules/marketplace/calendar.js';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

describe('Partner marketplace (e2e)', () => {
  let t: TestApp;
  let prisma: any;
  let bookingsSvc: any;
  let partner: TestUser;
  let guest: TestUser;
  let guest2: TestUser;
  let admin: TestUser;
  let n = 0;

  const api = (u: TestUser) => ({
    get: (p: string) => t.http.get(`/api/v1${p}`).set('Authorization', u.bearer),
    post: (p: string, body: unknown = {}) => t.http.post(`/api/v1${p}`).set('Authorization', u.bearer).send(body as object),
    put: (p: string, body: unknown) => t.http.put(`/api/v1${p}`).set('Authorization', u.bearer).send(body as object),
    patch: (p: string, body: unknown) => t.http.patch(`/api/v1${p}`).set('Authorization', u.bearer).send(body as object),
    del: (p: string) => t.http.delete(`/api/v1${p}`).set('Authorization', u.bearer),
  });
  const key = () => `mk-key-${Date.now()}-${n++}`;
  const day = (offset: number) => addDays(todayIst(), offset);

  const profile = { businessName: 'Hilltop Stays & Trails', phone: '+91 98450 00000', email: 'hello@hilltop.example', city: 'Chikmagalur', about: 'Family-run homestay.' };
  const stayBody = (over: Record<string, unknown> = {}) => ({
    name: 'Coffee Estate Homestay',
    type: 'homestay',
    city: 'Chikmagalur',
    region: 'Karnataka',
    locationName: 'Mullayanagiri Road',
    priceFromMinor: 250_000,
    amenities: ['Breakfast', 'Parking'],
    units: 2,
    maxGuestsPerUnit: 3,
    ...over,
  });
  const contact = { contactName: 'Asha Rider', contactPhone: '+91 90000 11111' };

  async function upload(u: TestUser): Promise<string> {
    const file = await sharp({ create: { width: 320, height: 240, channels: 3, background: { r: 20, g: 90, b: 200 } } }).jpeg().toBuffer();
    const ticket = await api(u).post('/media/uploads', { type: 'image', contentType: 'image/jpeg', sizeBytes: file.length, purpose: 'listing' }).expect(201);
    const put = await fetch(ticket.body.upload.url, { method: 'PUT', headers: ticket.body.upload.headers, body: new Uint8Array(file) });
    expect(put.ok).toBe(true);
    await api(u).post(`/media/${ticket.body.media.id}/complete`).expect(200);
    return ticket.body.media.id;
  }

  async function bookAndPay(u: TestUser, body: Record<string, unknown>) {
    const res = await api(u).post('/bookings', body).set('Idempotency-Key', key()).expect(201);
    await api(u).post(`/payments/${res.body.payment.orderId}/mock-complete`, { outcome: 'paid' }).expect(200);
    return (await api(u).get(`/bookings/${res.body.booking.id}`).expect(200)).body;
  }

  beforeAll(async () => {
    t = await createTestApp();
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    const { BookingsService } = await import('../src/modules/marketplace/bookings.service.js');
    prisma = t.get(PrismaService);
    bookingsSvc = t.get(BookingsService);
    [partner, guest, guest2, admin] = await Promise.all([createUser(t), createUser(t), createUser(t), createUser(t)]);
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
  });
  afterAll(async () => t.close());

  describe('partner profile and listings', () => {
    it('needs sign-in, then a business profile before listing anything', async () => {
      await t.http.get('/api/v1/partner/me').expect(401);
      expect((await api(partner).get('/partner/me').expect(200)).body).toEqual({ profile: null });
      expect((await api(partner).post('/partner/stays', stayBody()).expect(403)).body.code).toBe('partner_profile_required');
      await api(partner).put('/partner/profile', { ...profile, phone: 'abc' }).expect(400);
      const saved = await api(partner).put('/partner/profile', profile).expect(200);
      expect(saved.body.profile).toMatchObject({ businessName: profile.businessName, city: 'Chikmagalur' });
    });

    it('creates a stay with an uploaded photo; it is on Explore at once and bookable', async () => {
      const photo = await upload(partner);
      const res = await api(partner).post('/partner/stays', stayBody({ photos: [{ mediaId: photo }] })).expect(201);
      expect(res.body).toMatchObject({ name: 'Coffee Estate Homestay', type: 'homestay', units: 2, hostName: profile.businessName, published: true, hidden: false, bookable: true, isSample: false });
      expect(res.body.images).toHaveLength(1);
      const explore = await api(guest).get(`/explore/stays/${res.body.id}`).expect(200);
      expect(explore.body).toMatchObject({ bookable: true, hostName: profile.businessName });
      expect(explore.body).not.toHaveProperty('published');
    });

    it('uploads a photo through the API for the website (no presigned URL), images only, own uploads only', async () => {
      const file = await sharp({ create: { width: 200, height: 150, channels: 3, background: { r: 200, g: 120, b: 20 } } }).png().toBuffer();
      const ticket = await api(partner).post('/media/uploads', { type: 'image', contentType: 'image/png', sizeBytes: file.length, purpose: 'listing' }).expect(201);
      const mediaId = ticket.body.media.id;
      // Someone else cannot fill this upload.
      await t.http.put(`/api/v1/media/${mediaId}/file`).set('Authorization', guest.bearer).set('Content-Type', 'image/png').send(file).expect(404);
      // Bytes that are not an image are refused.
      expect((await t.http.put(`/api/v1/media/${mediaId}/file`).set('Authorization', partner.bearer).set('Content-Type', 'image/png').send(Buffer.from('not really a png')).expect(400)).body.code).toBe('content_mismatch');
      const ticket2 = await api(partner).post('/media/uploads', { type: 'image', contentType: 'image/png', sizeBytes: file.length, purpose: 'listing' }).expect(201);
      const done = await t.http.put(`/api/v1/media/${ticket2.body.media.id}/file`).set('Authorization', partner.bearer).set('Content-Type', 'image/png').send(file).expect(200);
      expect(['uploaded', 'processing', 'ready']).toContain(done.body.status);
      const created = await api(partner).post('/partner/stays', stayBody({ name: 'Upload check', photos: [{ mediaId: ticket2.body.media.id }], published: false })).expect(201);
      expect(created.body.images).toHaveLength(1);
      await api(partner).del(`/partner/stays/${created.body.id}`).expect(204);
    });

    it("refuses someone else's photo and URLs that are not already on the listing", async () => {
      const othersPhoto = await upload(guest);
      expect((await api(partner).post('/partner/stays', stayBody({ photos: [{ mediaId: othersPhoto }] })).expect(400)).body.code).toBe('invalid_photo');
      expect((await api(partner).post('/partner/stays', stayBody({ photos: [{ url: 'https://evil.example/x.jpg' }] })).expect(400)).body.code).toBe('invalid_photo');
    });

    it('lists, edits and unpublishes only its own listings', async () => {
      const list = await api(partner).get('/partner/stays').expect(200);
      expect(list.body.items).toHaveLength(1);
      const id = list.body.items[0].id;
      const kept = list.body.items[0].images[0];
      const edited = await api(partner).patch(`/partner/stays/${id}`, { priceFromMinor: 300_000, photos: [{ url: kept }] }).expect(200);
      expect(edited.body).toMatchObject({ priceFromMinor: 300_000, images: [kept] });
      // Another user cannot see or change it.
      await api(guest).put('/partner/profile', { ...profile, businessName: 'Guest Co' }).expect(200);
      await api(guest).get(`/partner/stays/${id}`).expect(404);
      await api(guest).patch(`/partner/stays/${id}`, { name: 'Hijacked' }).expect(404);
      // Unpublished: gone from Explore.
      await api(partner).patch(`/partner/stays/${id}`, { published: false }).expect(200);
      await api(guest).get(`/explore/stays/${id}`).expect(404);
      await api(partner).patch(`/partner/stays/${id}`, { published: true, priceFromMinor: 250_000 }).expect(200);
    });

    it('renaming the business renames every listing', async () => {
      await api(partner).put('/partner/profile', { ...profile, businessName: 'Hilltop Homestays' }).expect(200);
      const list = await api(partner).get('/partner/stays').expect(200);
      expect(list.body.items[0].hostName).toBe('Hilltop Homestays');
      await api(partner).put('/partner/profile', profile).expect(200);
    });
  });

  describe('stay bookings (paid online, test mode)', () => {
    let stayId: string;

    beforeAll(async () => {
      stayId = (await api(partner).get('/partner/stays').expect(200)).body.items[0].id;
    });

    it('shows rooms left and validates dates, rooms and guests', async () => {
      const avail = await api(guest).get(`/explore/stays/${stayId}/availability?checkIn=${day(10)}&checkOut=${day(12)}`).expect(200);
      expect(avail.body).toMatchObject({ nights: 2, roomsLeft: 2, totalRooms: 2, maxGuestsPerRoom: 3, pricePerNightMinor: 250_000 });
      const base = { kind: 'stay', listingId: stayId, ...contact };
      await api(guest).post('/bookings', { ...base, checkIn: day(10), checkOut: day(12), rooms: 1, guests: 2 }).expect(400); // no Idempotency-Key
      const bad = async (body: object, code: string) => expect((await api(guest).post('/bookings', { ...base, ...body }).set('Idempotency-Key', key()).expect(400)).body.code).toBe(code);
      await bad({ checkIn: day(-1), checkOut: day(1), rooms: 1, guests: 1 }, 'date_in_past');
      await bad({ checkIn: day(5), checkOut: day(5), rooms: 1, guests: 1 }, 'invalid_dates');
      await bad({ checkIn: day(5), checkOut: day(6), rooms: 3, guests: 1 }, 'too_many_rooms');
      await bad({ checkIn: day(5), checkOut: day(6), rooms: 1, guests: 4 }, 'too_many_guests');
      expect((await api(partner).post('/bookings', { ...base, checkIn: day(5), checkOut: day(6), rooms: 1, guests: 1 }).set('Idempotency-Key', key()).expect(400)).body.code).toBe('own_listing');
    });

    it('holds rooms, is confirmed by the payment, credits the partner minus 10 %, and notifies both', async () => {
      const k = key();
      const body = { kind: 'stay', listingId: stayId, checkIn: day(10), checkOut: day(12), rooms: 1, guests: 2, ...contact };
      const res = await api(guest).post('/bookings', body).set('Idempotency-Key', k).expect(201);
      expect(res.body.booking).toMatchObject({ status: 'pendingPayment', nights: 2, rooms: 1, amountMinor: 500_000, partner: { name: profile.businessName, phone: null } });
      expect(res.body.payment).toMatchObject({ amountMinor: 500_000, testMode: true });
      // A retried request returns the same booking and payment.
      const again = await api(guest).post('/bookings', body).set('Idempotency-Key', k).expect(201);
      expect(again.body.booking.id).toBe(res.body.booking.id);
      expect(again.body.payment.orderId).toBe(res.body.payment.orderId);
      // The unpaid hold already takes the room.
      expect((await api(guest2).get(`/explore/stays/${stayId}/availability?checkIn=${day(11)}&checkOut=${day(13)}`).expect(200)).body.roomsLeft).toBe(1);
      // Partners do not see unpaid holds.
      expect((await api(partner).get('/partner/bookings').expect(200)).body.items).toHaveLength(0);

      await api(guest).post(`/payments/${res.body.payment.orderId}/mock-complete`, { outcome: 'paid' }).expect(200);
      const confirmed = await api(guest).get(`/bookings/${res.body.booking.id}`).expect(200);
      expect(confirmed.body).toMatchObject({ status: 'confirmed', freeCancellation: true, partner: { phone: profile.phone, email: profile.email } });

      const seen = await api(partner).get(`/partner/bookings/${res.body.booking.id}`).expect(200);
      expect(seen.body).toMatchObject({ status: 'confirmed', contactName: 'Asha Rider', guest: { id: guest.id } });
      expect(seen.body).not.toHaveProperty('partner');

      const earnings = await api(partner).get('/partner/earnings').expect(200);
      expect(earnings.body.balances).toMatchObject({ pendingMinor: 450_000, marketplaceTotalMinor: 450_000 });
      expect(earnings.body.entries.items[0]).toMatchObject({ amountMinor: 450_000 });

      const partnerNotes = await prisma.notification.findMany({ where: { userId: partner.id, type: 'BOOKING' } });
      const guestNotes = await prisma.notification.findMany({ where: { userId: guest.id, type: 'BOOKING' } });
      expect(partnerNotes).toHaveLength(1);
      expect(guestNotes[0].text).toContain('confirmed');
      // The app receives the booking id so tapping opens the booking.
      const feed = await api(guest).get('/notifications').expect(200);
      const note = feed.body.items.find((x: { type: string }) => x.type === 'booking');
      expect(note.target).toEqual({ kind: 'booking', id: res.body.booking.id, bookingId: res.body.booking.id });
    });

    it('never sells more rooms than exist, even when guests race', async () => {
      // One room is left for nights 10–11. Five guests try at once.
      const tries = await Promise.all(
        [guest2, guest2, guest2, admin, admin].map((u) => api(u).post('/bookings', { kind: 'stay', listingId: stayId, checkIn: day(10), checkOut: day(11), rooms: 1, guests: 1, ...contact }).set('Idempotency-Key', key())),
      );
      expect(tries.filter((r) => r.status === 201)).toHaveLength(1);
      expect(tries.filter((r) => r.status === 409).every((r) => r.body.code === 'not_available')).toBe(true);
    });

    it('releases an expired hold, and confirms a late payment only if the room is still free', async () => {
      const held = await prisma.booking.findFirstOrThrow({ where: { status: 'PENDING_PAYMENT', stayId } });
      await prisma.booking.update({ where: { id: held.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
      expect((await bookingsSvc.housekeeping()).expired).toBeGreaterThanOrEqual(1);
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: held.id } })).status).toBe('EXPIRED');
      // Still free: the late payment confirms it.
      const payer = held.guestId === guest2.id ? guest2 : admin;
      await api(payer).post(`/payments/${held.paymentOrderId}/mock-complete`, { outcome: 'paid' }).expect(200);
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: held.id } })).status).toBe('CONFIRMED');
    });

    it('refunds a late payment when the room was taken in the meantime', async () => {
      const first = await api(guest2).post('/bookings', { kind: 'stay', listingId: stayId, checkIn: day(20), checkOut: day(21), rooms: 2, guests: 2, ...contact }).set('Idempotency-Key', key()).expect(201);
      await prisma.booking.update({ where: { id: first.body.booking.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
      await bookAndPay(admin, { kind: 'stay', listingId: stayId, checkIn: day(20), checkOut: day(21), rooms: 1, guests: 1, ...contact });
      await api(guest2).post(`/payments/${first.body.payment.orderId}/mock-complete`, { outcome: 'paid' }).expect(200);
      const b = await api(guest2).get(`/bookings/${first.body.booking.id}`).expect(200);
      expect(b.body).toMatchObject({ status: 'cancelled', cancelledBy: 'system', refundMinor: 500_000 }); // 2 rooms, refunded in full
    });

    it('a failed payment cancels the booking and frees the room', async () => {
      const res = await api(guest2).post('/bookings', { kind: 'stay', listingId: stayId, checkIn: day(30), checkOut: day(31), rooms: 2, guests: 2, ...contact }).set('Idempotency-Key', key()).expect(201);
      await api(guest2).post(`/payments/${res.body.payment.orderId}/mock-complete`, { outcome: 'failed' }).expect(200);
      expect((await api(guest2).get(`/bookings/${res.body.booking.id}`).expect(200)).body.status).toBe('cancelled');
      expect((await api(guest2).get(`/explore/stays/${stayId}/availability?checkIn=${day(30)}&checkOut=${day(31)}`).expect(200)).body.roomsLeft).toBe(2);
    });

    it('guest cancels in time: full refund and the earning is reversed', async () => {
      const b = await bookAndPay(guest2, { kind: 'stay', listingId: stayId, checkIn: day(40), checkOut: day(41), rooms: 1, guests: 1, ...contact });
      const before = (await api(partner).get('/partner/earnings').expect(200)).body.balances.pendingMinor;
      const res = await api(guest2).post(`/bookings/${b.id}/cancel`, {}).expect(200);
      expect(res.body).toMatchObject({ status: 'cancelled', cancelledBy: 'guest', refundMinor: 250_000 });
      const after = (await api(partner).get('/partner/earnings').expect(200)).body.balances.pendingMinor;
      expect(before - after).toBe(225_000);
    });

    it('guest cannot cancel inside 24 hours; the partner can, always with a full refund', async () => {
      const b = await bookAndPay(guest2, { kind: 'stay', listingId: stayId, checkIn: day(50), checkOut: day(51), rooms: 1, guests: 1, ...contact });
      await prisma.booking.update({ where: { id: b.id }, data: { startDate: new Date(`${day(0)}T00:00:00Z`), endDate: new Date(`${day(1)}T00:00:00Z`) } });
      expect((await api(guest2).post(`/bookings/${b.id}/cancel`, {}).expect(409)).body.code).toBe('cancellation_closed');
      await api(partner).post(`/partner/bookings/${b.id}/cancel`, {}).expect(400); // a reason is required
      const res = await api(partner).post(`/partner/bookings/${b.id}/cancel`, { reason: 'Water supply problem' }).expect(200);
      expect(res.body).toMatchObject({ status: 'cancelled', cancelledBy: 'partner', refundMinor: 250_000 });
      const note = await prisma.notification.findFirst({ where: { userId: guest2.id, type: 'BOOKING', text: { contains: 'Water supply problem' } } });
      expect(note).not.toBeNull();
    });

    it('partner completes a started booking; the guest sees it under past bookings', async () => {
      const b = await bookAndPay(guest, { kind: 'stay', listingId: stayId, checkIn: day(60), checkOut: day(61), rooms: 1, guests: 1, ...contact });
      expect((await api(partner).post(`/partner/bookings/${b.id}/complete`).expect(409)).body.code).toBe('not_started');
      await prisma.booking.update({ where: { id: b.id }, data: { startDate: new Date(`${day(-2)}T00:00:00Z`), endDate: new Date(`${day(-1)}T00:00:00Z`) } });
      expect((await api(partner).post(`/partner/bookings/${b.id}/complete`).expect(200)).body.status).toBe('completed');
      const past = await api(guest).get('/bookings/mine?when=past').expect(200);
      expect(past.body.items.map((x: { id: string }) => x.id)).toContain(b.id);
      const upcoming = await api(guest).get('/bookings/mine?when=upcoming').expect(200);
      expect(upcoming.body.items.map((x: { id: string }) => x.id)).not.toContain(b.id);
    });

    it("guests and partners only ever see their own bookings", async () => {
      const mine = await api(guest).get('/bookings/mine').expect(200);
      const someoneElses = mine.body.items[0].id;
      await api(guest2).get(`/bookings/${someoneElses}`).expect(404);
      await api(guest2).post(`/bookings/${someoneElses}/cancel`, {}).expect(404);
      await api(guest2).get(`/partner/bookings/${someoneElses}`).expect(404);
    });

    it('cannot delete a stay with open bookings', async () => {
      expect((await api(partner).del(`/partner/stays/${stayId}`).expect(409)).body.code).toBe('listing_has_bookings');
    });
  });

  describe('experience bookings', () => {
    let expId: string;

    it('creates an experience with time slots and seat capacity', async () => {
      const res = await api(partner)
        .post('/partner/experiences', {
          name: 'Sunrise trek to Mullayanagiri',
          category: 'trekking',
          city: 'Chikmagalur',
          region: 'Karnataka',
          locationName: 'Sarpadhari trailhead',
          priceMinor: 120_000,
          durationMinutes: 240,
          capacity: 3,
          schedule: [{ date: day(15), times: ['06:00', '05:30'] }],
        })
        .expect(201);
      expId = res.body.id;
      expect(res.body.schedule).toEqual([{ date: day(15), times: ['05:30', '06:00'] }]);
      await api(partner).post('/partner/experiences', { ...res.body, schedule: [{ date: '2026-02-30', times: ['06:00'] }] }).expect(400);
    });

    it('shows seats left per slot and books by seats', async () => {
      const slots = await api(guest).get(`/explore/experiences/${expId}/slots`).expect(200);
      expect(slots.body.slots).toEqual([
        { date: day(15), time: '05:30', seatsLeft: 3 },
        { date: day(15), time: '06:00', seatsLeft: 3 },
      ]);
      const b = await bookAndPay(guest, { kind: 'experience', listingId: expId, date: day(15), time: '05:30', people: 2, ...contact });
      expect(b).toMatchObject({ status: 'confirmed', kind: 'experience', startTime: '05:30', guests: 2, amountMinor: 240_000 });
      const full = await api(guest2).post('/bookings', { kind: 'experience', listingId: expId, date: day(15), time: '05:30', people: 2, ...contact }).set('Idempotency-Key', key()).expect(409);
      expect(full.body).toMatchObject({ code: 'not_available', seatsLeft: 1 });
      expect((await api(guest2).post('/bookings', { kind: 'experience', listingId: expId, date: day(15), time: '07:00', people: 1, ...contact }).set('Idempotency-Key', key()).expect(400)).body.code).toBe('no_such_slot');
    });

    it('partner filters bookings by kind and searches by reference', async () => {
      const exp = await api(partner).get('/partner/bookings?kind=experience').expect(200);
      expect(exp.body.items.every((b: { kind: string }) => b.kind === 'experience')).toBe(true);
      const code = exp.body.items[0].code;
      expect((await api(partner).get(`/partner/bookings?q=${code}`).expect(200)).body.items).toHaveLength(1);
    });
  });

  describe('gear orders (cash on delivery)', () => {
    let productId: string;
    const delivery = { name: 'Asha Rider', phone: '+91 90000 11111', addressLine: '12, 4th Cross, Indiranagar', city: 'Bengaluru', state: 'Karnataka', pincode: '560038' };

    it('lists a product with stock and shipping', async () => {
      const res = await api(partner).post('/partner/gear', { name: 'Waterproof riding gloves', brand: 'Hilltop', category: 'gloves', priceMinor: 149_900, stock: 2, shippingMinor: 9_900 }).expect(201);
      productId = res.body.id;
      expect(res.body).toMatchObject({ purchasable: true, stock: 2, sellerName: profile.businessName });
    });

    it('places an order, takes the stock, and refuses more than is left', async () => {
      const k = key();
      const res = await api(guest).post('/gear-orders', { productId, quantity: 2, delivery }).set('Idempotency-Key', k).expect(201);
      expect(res.body).toMatchObject({ status: 'placed', quantity: 2, amountMinor: 309_700, paymentMethod: 'cashOnDelivery', seller: { name: profile.businessName } });
      expect((await api(guest).post('/gear-orders', { productId, quantity: 2, delivery }).set('Idempotency-Key', k).expect(201)).body.id).toBe(res.body.id);
      const out = await api(guest2).post('/gear-orders', { productId, quantity: 1, delivery }).set('Idempotency-Key', key()).expect(409);
      expect(out.body.code).toBe('out_of_stock');
      expect((await api(guest2).get(`/explore/gear/${productId}`).expect(200)).body.purchasable).toBe(false);
      await api(guest).post('/gear-orders', { productId, quantity: 1, delivery: { ...delivery, pincode: '5600' } }).set('Idempotency-Key', key()).expect(400);
    });

    it('seller moves it through confirmed → shipped → delivered; steps cannot be skipped', async () => {
      const list = await api(partner).get('/partner/orders?status=placed').expect(200);
      const id = list.body.items[0].id;
      expect(list.body.items[0]).toMatchObject({ buyer: { id: guest.id }, delivery: { pincode: '560038' } });
      expect((await api(partner).post(`/partner/orders/${id}/deliver`).expect(409)).body.code).toBe('invalid_step');
      await api(partner).post(`/partner/orders/${id}/confirm`).expect(200);
      expect((await api(partner).post(`/partner/orders/${id}/ship`, { trackingInfo: 'DTDC 123456' }).expect(200)).body).toMatchObject({ status: 'shipped', trackingInfo: 'DTDC 123456' });
      expect((await api(guest).post(`/gear-orders/${id}/cancel`, {}).expect(409)).body.code).toBe('not_cancellable');
      expect((await api(partner).post(`/partner/orders/${id}/deliver`).expect(200)).body.status).toBe('delivered');
      const notes = await prisma.notification.findMany({ where: { userId: guest.id, type: 'ORDER' } });
      expect(notes.length).toBe(3);
    });

    it('a cancelled order puts the stock back', async () => {
      await api(partner).patch(`/partner/gear/${productId}`, { stock: 1 }).expect(200);
      const o = await api(guest2).post('/gear-orders', { productId, quantity: 1, delivery }).set('Idempotency-Key', key()).expect(201);
      expect((await api(partner).get(`/partner/gear/${productId}`).expect(200)).body.stock).toBe(0);
      await api(guest2).post(`/gear-orders/${o.body.id}/cancel`, {}).expect(200);
      expect((await api(partner).get(`/partner/gear/${productId}`).expect(200)).body.stock).toBe(1);
      await api(partner).get(`/gear-orders/${o.body.id}`).expect(404);
    });
  });

  describe('analytics', () => {
    it("counts guests' listing views but not the partner's own", async () => {
      const stayId = (await api(partner).get('/partner/stays').expect(200)).body.items[0].id;
      const count = async () => (await prisma.listingViewDaily.findMany({ where: { listingId: stayId } })).reduce((a: number, r: { views: number }) => a + r.views, 0);
      const before = await count();
      await api(guest).get(`/explore/stays/${stayId}`).expect(200);
      await api(guest2).get(`/explore/stays/${stayId}`).expect(200);
      await api(partner).get(`/explore/stays/${stayId}`).expect(200);
      expect(await count()).toBe(before + 2);
    });

    it('reports revenue, earnings, bookings, orders, views, conversion and upcoming occupancy', async () => {
      const stranger = await createUser(t);
      expect((await api(stranger).get('/partner/analytics').expect(403)).body.code).toBe('partner_profile_required');
      const r = (await api(partner).get('/partner/analytics?range=30d').expect(200)).body;
      expect(r.range).toMatchObject({ key: '30d', bucket: 'day' });
      expect(r.series).toHaveLength(30);
      expect(r.totals.bookings).toBeGreaterThanOrEqual(5);
      expect(r.totals.bookingRevenueMinor).toBe(r.series.reduce((a: number, p: { bookingRevenueMinor: number }) => a + p.bookingRevenueMinor, 0));
      expect(r.totals.netEarningsMinor).toBeGreaterThan(0);
      expect(r.totals.netEarningsMinor).toBeLessThan(r.totals.bookingRevenueMinor);
      expect(r.totals.cancelledBookings).toBeGreaterThanOrEqual(2);
      expect(r.totals.cancellationRate).toBeGreaterThan(0);
      expect(r.totals.gearOrders).toBe(1); // one delivered; the other was cancelled
      expect(r.totals.gearUnits).toBe(2);
      const views = (await prisma.listingViewDaily.aggregate({ where: { ownerId: partner.id }, _sum: { views: true } }))._sum.views;
      expect(r.totals.views).toBe(views);
      expect(r.totals.conversionRate).toBeGreaterThan(0);
      expect(r.previous.bookings).toBe(0);
      expect(r.bookingsByWeekday).toHaveLength(7);
      expect(r.topListings[0].revenueMinor).toBeGreaterThan(0);
      expect(r.upcoming.stays).toHaveLength(1);
      expect(r.upcoming.stays[0].roomNightsAvailable).toBe(60);
      expect(r.upcoming.experiences[0]).toMatchObject({ seatsBooked: 2, slots: 2, seatsOffered: 6 });
      const y = (await api(partner).get('/partner/analytics?range=12m').expect(200)).body;
      expect(y.series).toHaveLength(12);
      await api(partner).get('/partner/analytics?range=5y').expect(400);
    });
  });

  describe('dashboard and admin', () => {
    it('summarises listings, bookings, orders and earnings', async () => {
      const s = await api(partner).get('/partner/summary').expect(200);
      expect(s.body.listings).toEqual({ stays: 1, gear: 1, experiences: 1 });
      expect(s.body.upcomingBookings).toBeGreaterThanOrEqual(2);
      expect(s.body.earnings.marketplaceTotalMinor).toBeGreaterThan(0);
    });

    it('only staff can list and hide listings; a hidden listing leaves Explore and cannot be booked', async () => {
      await api(guest).get('/admin/marketplace/listings').expect(403);
      const list = await api(admin).get('/admin/marketplace/listings?kind=stays&owned=true').expect(200);
      expect(list.body.items).toHaveLength(1);
      const stay = list.body.items[0];
      expect(stay.partner).toMatchObject({ id: partner.id, businessName: profile.businessName });

      await api(admin).post(`/admin/marketplace/stays/${stay.id}/hide`, { reason: 'Misleading photos' }).expect(200);
      await api(guest).get(`/explore/stays/${stay.id}`).expect(404);
      await api(guest).post('/bookings', { kind: 'stay', listingId: stay.id, checkIn: day(70), checkOut: day(71), rooms: 1, guests: 1, ...contact }).set('Idempotency-Key', key()).expect(404);
      const own = await api(partner).get(`/partner/stays/${stay.id}`).expect(200);
      expect(own.body).toMatchObject({ hidden: true, hiddenReason: 'Misleading photos', bookable: false });
      expect(await prisma.auditLog.count({ where: { action: 'marketplace.listing.hide', targetId: stay.id } })).toBe(1);

      await api(admin).post(`/admin/marketplace/stays/${stay.id}/unhide`).expect(200);
      await api(guest).get(`/explore/stays/${stay.id}`).expect(200);
    });

    it("a deactivated partner's listings disappear from Explore", async () => {
      const stays = (await api(partner).get('/partner/stays').expect(200)).body.items;
      await prisma.user.update({ where: { id: partner.id }, data: { status: 'SUSPENDED' } });
      await api(guest).get(`/explore/stays/${stays[0].id}`).expect(404);
      await prisma.user.update({ where: { id: partner.id }, data: { status: 'ACTIVE' } });
    });
  });
});
