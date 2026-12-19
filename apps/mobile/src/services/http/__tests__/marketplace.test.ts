import { describe, expect, it, vi } from 'vitest';

import { bookingBody, gearOrderBody, marketplaceApi } from '../marketplace';
import { mapNotification, mapNotificationTarget } from '../notifications';

const post = vi.fn(async () => ({}));
const get = vi.fn(async () => ({}));
vi.mock('../index', () => ({ http: { post: (...a: unknown[]) => post(...(a as [])), get: (...a: unknown[]) => get(...(a as [])) } }));

describe('booking requests', () => {
  it('sends the Idempotency-Key header and a trimmed body', async () => {
    await marketplaceApi.createBooking(
      { kind: 'stay', listingId: 's1', checkIn: '2026-12-20', checkOut: '2026-12-22', rooms: 1, guests: 2, contactName: ' Asha ', contactPhone: ' +91 98765 43210 ' },
      'attempt-123456',
    );
    expect(post).toHaveBeenCalledWith(
      '/bookings',
      { kind: 'stay', listingId: 's1', checkIn: '2026-12-20', checkOut: '2026-12-22', rooms: 1, guests: 2, contactName: 'Asha', contactPhone: '+91 98765 43210', note: '' },
      { headers: { 'Idempotency-Key': 'attempt-123456' } },
    );
  });

  it('asks for availability and filtered lists with query parameters', async () => {
    await marketplaceApi.stayAvailability('s1', '2026-12-20', '2026-12-22');
    expect(get).toHaveBeenLastCalledWith('/explore/stays/s1/availability', { query: { checkIn: '2026-12-20', checkOut: '2026-12-22' } });
    await marketplaceApi.myBookings({ when: 'past' });
    expect(get).toHaveBeenLastCalledWith('/bookings/mine', { query: { when: 'past' } });
  });

  it('trims gear order addresses', () => {
    const body = gearOrderBody({ productId: 'g1', quantity: 2, delivery: { name: ' Ravi ', phone: '9876543210', addressLine: ' 12 MG Road ', city: 'Bengaluru ', state: ' Karnataka', pincode: ' 560001' } });
    expect(body.delivery).toEqual({ name: 'Ravi', phone: '9876543210', addressLine: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' });
    expect(body.note).toBe('');
    expect(bookingBody({ kind: 'experience', listingId: 'e1', date: '2026-12-20', time: '07:30', people: 2, contactName: 'A B', contactPhone: '9876543210', note: '  hi ' }).note).toBe('hi');
  });
});

describe('booking and order notifications', () => {
  it('opens the booking or order the server points at', () => {
    expect(mapNotificationTarget('booking', { kind: 'booking', id: 'b1' })).toEqual({ kind: 'booking', bookingId: 'b1' });
    expect(mapNotificationTarget('order', { kind: 'gearOrder', id: 'o1' })).toEqual({ kind: 'gearOrder', orderId: 'o1' });
  });
  it('falls back to My bookings when the id is missing', () => {
    // The server's list endpoint currently folds unknown target kinds into messageRequests.
    expect(mapNotificationTarget('booking', { kind: 'messageRequests' })).toEqual({ kind: 'myBookings', tab: 'upcoming' });
    expect(mapNotificationTarget('order', { kind: 'gearOrder' })).toEqual({ kind: 'myBookings', tab: 'orders' });
  });
  it('leaves other targets alone', () => {
    expect(mapNotificationTarget('like', { kind: 'post', postId: 'p1' })).toEqual({ kind: 'post', postId: 'p1' });
  });
  it('keeps the booking and order types', () => {
    const base = { id: 'n1', text: 'Your booking is confirmed', createdAt: '2026-12-19T10:00:00Z', read: false };
    expect(mapNotification({ ...base, type: 'booking', target: { kind: 'booking', id: 'b1' } })).toMatchObject({ type: 'booking', target: { kind: 'booking', bookingId: 'b1' } });
    expect(mapNotification({ ...base, type: 'order', target: { kind: 'gearOrder', id: 'o1' } })).toMatchObject({ type: 'order' });
    expect(mapNotification({ ...base, type: 'payout', target: { kind: 'messageRequests' } }).type).toBe('system');
  });
});
