import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { parseSchedule } from '../explore/explore.mappers.js';
import type { AnalyticsDto, AnalyticsPoint, AnalyticsRange, AnalyticsTotals, TopListing } from './analytics.types.js';
import { addDays, dateOnly, isoDate, nightsOf, startInstant, todayIst } from './calendar.js';

const IST_MS = 330 * 60_000;
/** Indian calendar date of an instant. */
const istDay = (d: Date): string => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
/** Start of an Indian calendar day as an instant. */
const dayStart = (date: string): Date => new Date(`${date}T00:00:00+05:30`);
const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);
const weekdayMon0 = (date: string): number => (dateOnly(date).getUTCDay() + 6) % 7;

type Bucket = 'day' | 'week' | 'month';

/** First day of the bucket a date falls in. */
export function bucketOf(date: string, bucket: Bucket): string {
  if (bucket === 'day') return date;
  if (bucket === 'month') return `${date.slice(0, 7)}-01`;
  return addDays(date, -weekdayMon0(date));
}

/** The reporting window: `to` is today (India), inclusive; `previous` is the same length just before. */
export function windowFor(range: AnalyticsRange, today: string): { from: string; to: string; prevFrom: string; prevTo: string; bucket: Bucket } {
  if (range === '12m') {
    const from = `${addMonths(today.slice(0, 7), -11)}-01`;
    const prevFrom = `${addMonths(today.slice(0, 7), -23)}-01`;
    return { from, to: today, prevFrom, prevTo: addDays(from, -1), bucket: 'month' };
  }
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  const from = addDays(today, -(days - 1));
  return { from, to: today, prevFrom: addDays(from, -days), prevTo: addDays(from, -1), bucket: range === '90d' ? 'week' : 'day' };
}

function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** Every bucket start from `from` to `to`. */
export function bucketsBetween(from: string, to: string, bucket: Bucket): string[] {
  const out: string[] = [];
  let cur = bucketOf(from, bucket);
  while (cur <= to) {
    out.push(cur);
    cur = bucket === 'day' ? addDays(cur, 1) : bucket === 'week' ? addDays(cur, 7) : `${addMonths(cur.slice(0, 7), 1)}-01`;
  }
  return out;
}

const emptyTotals = (): AnalyticsTotals => ({
  bookingRevenueMinor: 0,
  netEarningsMinor: 0,
  bookings: 0,
  guests: 0,
  nightsBooked: 0,
  cancelledBookings: 0,
  cancellationRate: null,
  avgBookingValueMinor: null,
  avgLeadTimeDays: null,
  gearOrders: 0,
  gearUnits: 0,
  gearRevenueMinor: 0,
  views: 0,
  conversionRate: null,
});

/** Partner analytics. One partner's data is small, so rows are aggregated in memory. */
@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async report(partnerId: string, range: AnalyticsRange, now = new Date()): Promise<AnalyticsDto> {
    const today = todayIst(now);
    const w = windowFor(range, today);
    const startAt = dayStart(w.prevFrom);
    const endAt = dayStart(addDays(w.to, 1));
    const inCur = (day: string) => day >= w.from && day <= w.to;
    const inPrev = (day: string) => day >= w.prevFrom && day <= w.prevTo;

    const [bookings, cancelled, ledger, orders, views, stays, gear, experiences] = await Promise.all([
      this.prisma.booking.findMany({
        where: { partnerId, confirmedAt: { gte: startAt, lt: endAt } },
        select: { id: true, kind: true, stayId: true, experienceId: true, amountMinor: true, refundMinor: true, guests: true, nights: true, status: true, confirmedAt: true, createdAt: true, startDate: true },
      }),
      this.prisma.booking.findMany({ where: { partnerId, confirmedAt: { not: null }, status: 'CANCELLED', cancelledAt: { gte: startAt, lt: endAt } }, select: { cancelledAt: true } }),
      this.prisma.ledgerEntry.findMany({
        where: { creatorId: partnerId, source: 'MARKETPLACE', type: { in: ['EARNING', 'REFUND_REVERSAL', 'CHARGEBACK_REVERSAL'] }, createdAt: { gte: startAt, lt: endAt } },
        select: { amountMinor: true, createdAt: true },
      }),
      this.prisma.gearOrder.findMany({ where: { sellerId: partnerId, createdAt: { gte: startAt, lt: endAt } }, select: { productId: true, quantity: true, amountMinor: true, status: true, createdAt: true } }),
      this.prisma.listingViewDaily.findMany({ where: { ownerId: partnerId, day: { gte: dateOnly(w.prevFrom), lte: dateOnly(w.to) } }, select: { kind: true, listingId: true, day: true, views: true } }),
      this.prisma.stay.findMany({ where: { ownerId: partnerId }, select: { id: true, name: true, imageUrls: true, units: true, published: true, hiddenAt: true } }),
      this.prisma.gearProduct.findMany({ where: { ownerId: partnerId }, select: { id: true, name: true, imageUrls: true } }),
      this.prisma.experience.findMany({ where: { ownerId: partnerId }, select: { id: true, name: true, imageUrls: true, capacity: true, schedule: true, published: true, hiddenAt: true } }),
    ]);

    const cur = emptyTotals();
    const prev = emptyTotals();
    const series = new Map<string, AnalyticsPoint>(
      bucketsBetween(w.from, w.to, w.bucket).map((date) => [date, { date, bookingRevenueMinor: 0, netEarningsMinor: 0, bookings: 0, gearRevenueMinor: 0, gearOrders: 0, views: 0 }]),
    );
    const point = (day: string) => series.get(bucketOf(day, w.bucket));
    const leadDays: { cur: number[]; prev: number[] } = { cur: [], prev: [] };
    const weekday = [0, 0, 0, 0, 0, 0, 0];
    const status = { confirmed: 0, completed: 0, cancelled: 0 };
    const perListing = new Map<string, { revenueMinor: number; sales: number; views: number }>();
    const listingStat = (kind: string, id: string | null) => {
      const k = `${kind}:${id}`;
      let s = perListing.get(k);
      if (!s) perListing.set(k, (s = { revenueMinor: 0, sales: 0, views: 0 }));
      return s;
    };

    for (const b of bookings) {
      const day = istDay(b.confirmedAt!);
      const net = b.amountMinor - b.refundMinor;
      const t = inCur(day) ? cur : inPrev(day) ? prev : null;
      if (!t) continue;
      t.bookingRevenueMinor += net;
      t.bookings += 1;
      t.guests += b.guests;
      t.nightsBooked += b.nights;
      const lead = Math.max(0, Math.round((dateOnly(isoDate(b.startDate)).getTime() - dateOnly(istDay(b.createdAt)).getTime()) / 86_400_000));
      (t === cur ? leadDays.cur : leadDays.prev).push(lead);
      if (t === cur) {
        const p = point(day);
        if (p) {
          p.bookingRevenueMinor += net;
          p.bookings += 1;
        }
        weekday[weekdayMon0(isoDate(b.startDate))]! += 1;
        if (b.status === 'CANCELLED') status.cancelled += 1;
        else if (b.status === 'COMPLETED') status.completed += 1;
        else status.confirmed += 1;
        const s = listingStat(b.kind === 'STAY' ? 'stays' : 'experiences', b.stayId ?? b.experienceId);
        s.revenueMinor += net;
        s.sales += 1;
      }
    }
    for (const c of cancelled) {
      const day = istDay(c.cancelledAt!);
      if (inCur(day)) cur.cancelledBookings += 1;
      else if (inPrev(day)) prev.cancelledBookings += 1;
    }
    for (const e of ledger) {
      const day = istDay(e.createdAt);
      if (inCur(day)) {
        cur.netEarningsMinor += e.amountMinor;
        const p = point(day);
        if (p) p.netEarningsMinor += e.amountMinor;
      } else if (inPrev(day)) prev.netEarningsMinor += e.amountMinor;
    }
    const orderStatus = { placed: 0, confirmed: 0, shipped: 0, delivered: 0, cancelled: 0 };
    for (const o of orders) {
      const day = istDay(o.createdAt);
      const t = inCur(day) ? cur : inPrev(day) ? prev : null;
      if (!t) continue;
      if (t === cur) orderStatus[o.status.toLowerCase() as keyof typeof orderStatus] += 1;
      if (o.status === 'CANCELLED') continue;
      t.gearOrders += 1;
      t.gearUnits += o.quantity;
      t.gearRevenueMinor += o.amountMinor;
      if (t === cur) {
        const p = point(day);
        if (p) {
          p.gearRevenueMinor += o.amountMinor;
          p.gearOrders += 1;
        }
        const s = listingStat('gear', o.productId);
        s.revenueMinor += o.amountMinor;
        s.sales += 1;
      }
    }
    for (const v of views) {
      const day = isoDate(v.day);
      if (inCur(day)) {
        cur.views += v.views;
        const p = point(day);
        if (p) p.views += v.views;
        listingStat(v.kind, v.listingId).views += v.views;
      } else if (inPrev(day)) prev.views += v.views;
    }
    for (const [t, leads] of [[cur, leadDays.cur], [prev, leadDays.prev]] as const) {
      t.cancellationRate = ratio(t.cancelledBookings, t.bookings + t.cancelledBookings);
      t.avgBookingValueMinor = t.bookings ? Math.round(t.bookingRevenueMinor / t.bookings) : null;
      t.avgLeadTimeDays = leads.length ? Math.round((leads.reduce((a, b) => a + b, 0) / leads.length) * 10) / 10 : null;
      t.conversionRate = ratio(t.bookings + t.gearOrders, t.views);
    }

    const topListings: TopListing[] = [
      ...stays.map((l) => ({ kind: 'stays' as const, l })),
      ...gear.map((l) => ({ kind: 'gear' as const, l })),
      ...experiences.map((l) => ({ kind: 'experiences' as const, l })),
    ]
      .map(({ kind, l }) => {
        const s = perListing.get(`${kind}:${l.id}`) ?? { revenueMinor: 0, sales: 0, views: 0 };
        return { kind, id: l.id, name: l.name, image: l.imageUrls[0] ?? null, revenueMinor: s.revenueMinor, sales: s.sales, views: s.views, conversionRate: ratio(s.sales, s.views) };
      })
      .sort((a, b) => b.revenueMinor - a.revenueMinor || b.sales - a.sales || b.views - a.views || a.name.localeCompare(b.name))
      .slice(0, 10);

    return {
      range: { key: range, from: w.from, to: w.to, bucket: w.bucket },
      currency: 'INR',
      totals: cur,
      previous: prev,
      series: [...series.values()],
      upcoming: await this.upcoming(partnerId, today, now, stays, experiences),
      topListings,
      bookingsByWeekday: weekday,
      statusBreakdown: status,
      orderStatusBreakdown: orderStatus,
    };
  }

  /** The next 30 days: room-nights and seats booked against what is on offer. */
  private async upcoming(
    partnerId: string,
    today: string,
    now: Date,
    stays: { id: string; name: string; units: number; published: boolean; hiddenAt: Date | null }[],
    experiences: { id: string; name: string; capacity: number; schedule: unknown; published: boolean; hiddenAt: Date | null }[],
  ): Promise<AnalyticsDto['upcoming']> {
    const from = today;
    const to = addDays(today, 29);
    const end = addDays(to, 1);
    const booked = await this.prisma.booking.findMany({
      where: { partnerId, status: 'CONFIRMED', startDate: { lt: dateOnly(end) }, OR: [{ endDate: { gt: dateOnly(from) } }, { endDate: null, startDate: { gte: dateOnly(from) } }] },
      select: { stayId: true, experienceId: true, startDate: true, endDate: true, units: true, guests: true, amountMinor: true, refundMinor: true },
    });

    const liveStays = stays.filter((s) => s.published && !s.hiddenAt);
    const stayRows = liveStays.map((s) => {
      let roomNightsBooked = 0;
      for (const b of booked) {
        if (b.stayId !== s.id || !b.endDate) continue;
        roomNightsBooked += nightsOf(isoDate(b.startDate), isoDate(b.endDate)).filter((n) => n >= from && n <= to).length * b.units;
      }
      const roomNightsAvailable = s.units * 30;
      return { id: s.id, name: s.name, roomNightsBooked, roomNightsAvailable, occupancy: roomNightsAvailable ? roomNightsBooked / roomNightsAvailable : 0 };
    });

    const liveExps = experiences.filter((e) => e.published && !e.hiddenAt);
    const expRows = liveExps.map((e) => {
      const slots = parseSchedule(e.schedule).flatMap((d) => d.times.map((t) => ({ date: d.date, t }))).filter((s) => s.date >= from && s.date <= to && startInstant(s.date, s.t) > now).length;
      const seatsBooked = booked.filter((b) => b.experienceId === e.id).reduce((a, b) => a + b.guests, 0);
      const seatsOffered = slots * e.capacity;
      return { id: e.id, name: e.name, seatsBooked, seatsOffered, slots, fill: ratio(seatsBooked, seatsOffered) };
    });

    const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);
    const inWindow = booked.filter((b) => isoDate(b.startDate) >= from && isoDate(b.startDate) <= to);
    return {
      from,
      to,
      stayOccupancy: stayRows.length ? ratio(sum(stayRows, (r) => r.roomNightsBooked), sum(stayRows, (r) => r.roomNightsAvailable)) : null,
      stays: stayRows.sort((a, b) => b.occupancy - a.occupancy),
      seatFill: ratio(sum(expRows, (r) => r.seatsBooked), sum(expRows, (r) => r.seatsOffered)),
      experiences: expRows.sort((a, b) => (b.fill ?? -1) - (a.fill ?? -1)),
      confirmedBookings: inWindow.length,
      expectedRevenueMinor: sum(inWindow, (b) => b.amountMinor - b.refundMinor),
    };
  }
}
