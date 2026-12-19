import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createdAtCursorOf, createdAtCursorWhere, type Page, toPage } from '../../common/http/pagination.js';
import { apiToEnum } from '../../common/http/schemas.js';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import { type Booking, type BookingStatus, type PaymentOrder, Prisma } from '../../generated/prisma/client.js';
import { parseSchedule } from '../explore/explore.mappers.js';
import { LedgerService } from '../monetisation/ledger.service.js';
import { type AfterCommit, type PaymentHandler, PaymentsService } from '../monetisation/payments.service.js';
import { SettingsService } from '../monetisation/settings.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { dateOnly, freeCancellationOpen, isoDate, nightsBetween, referenceCode, roomsLeft, seatsLeft, startInstant, todayIst } from './calendar.js';
import { bad, conflict, notFound } from './errors.js';
import { type BookingDto, bookingInclude, type BookingRow, bookingStart, toBookingDto } from './marketplace.mappers.js';
import type { CreateBookingInput, MyBookingsQuery, PartnerBookingsQuery } from './marketplace.schemas.js';

const MAX_NIGHTS = 30;
/** Bookings that occupy rooms or seats: paid, or unpaid but still inside their hold. */
const holding = (now: Date): Prisma.BookingWhereInput => ({ OR: [{ status: 'CONFIRMED' }, { status: 'PENDING_PAYMENT', holdExpiresAt: { gt: now } }] });
const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const rupees = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export interface CreatedBooking {
  booking: BookingDto;
  payment: { orderId: string; amountMinor: number; currency: string; provider: string; testMode: boolean; checkout: Record<string, unknown> };
}

/**
 * Bookings for stays and experiences. A booking holds its rooms or seats
 * while the guest pays online; the payment webhook confirms it, inside the
 * same transaction that credits the partner's earning (minus Waylo's
 * commission). Cancellations refund through the payment provider.
 */
@Injectable()
export class BookingsService implements PaymentHandler, OnModuleInit {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly ledger: LedgerService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.payments.registerHandler('BOOKING', this);
  }

  /* ───────────── Availability (shown before booking) ───────────── */

  async stayAvailability(stayId: string, checkIn: string, checkOut: string) {
    const stay = await this.bookableStay(this.prisma, stayId);
    const nights = nightsBetween(checkIn, checkOut);
    if (nights < 1) throw bad('invalid_dates', 'Check-out must be after check-in');
    if (nights > MAX_NIGHTS) throw bad('too_many_nights', `Stays can be booked for up to ${MAX_NIGHTS} nights`);
    const left = await this.roomsLeftFor(this.prisma, stay.id, stay.units, checkIn, checkOut);
    return { checkIn, checkOut, nights, roomsLeft: left, totalRooms: stay.units, maxGuestsPerRoom: stay.maxGuestsPerUnit, pricePerNightMinor: stay.priceFromMinor, currency: stay.currency };
  }

  /** Upcoming time slots with the seats still free in each. */
  async experienceSlots(experienceId: string) {
    const exp = await this.bookableExperience(this.prisma, experienceId);
    const now = new Date();
    const upcoming = parseSchedule(exp.schedule).flatMap((d) => d.times.map((time) => ({ date: d.date, time }))).filter((s) => startInstant(s.date, s.time) > now);
    const held = await this.prisma.booking.groupBy({
      by: ['startDate', 'slotTime'],
      where: { experienceId, startDate: { gte: dateOnly(todayIst()) }, ...holding(now) },
      _sum: { guests: true },
    });
    const used = new Map(held.map((h) => [`${isoDate(h.startDate)} ${h.slotTime}`, h._sum.guests ?? 0]));
    return {
      capacity: exp.capacity,
      priceMinor: exp.priceMinor,
      currency: exp.currency,
      slots: upcoming.slice(0, 200).map((s) => ({ ...s, seatsLeft: seatsLeft(exp.capacity, [used.get(`${s.date} ${s.time}`) ?? 0]) })),
    };
  }

  /* ───────────── Booking ───────────── */

  /**
   * Holds the rooms or seats and opens a payment. 201 does NOT mean booked:
   * the booking is confirmed when the payment provider confirms the payment.
   */
  async create(guestId: string, input: CreateBookingInput, idempotencyKey: string): Promise<CreatedBooking> {
    const existing = await this.prisma.booking.findUnique({ where: { guestId_idempotencyKey: { guestId, idempotencyKey } } });
    if (existing) return this.checkoutFor(existing, guestId);

    const holdMinutes = await this.settings.get('marketplace.holdMinutes');
    let booking: Booking;
    try {
      booking = await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        const base = { guestId, idempotencyKey, contactName: input.contactName, contactPhone: input.contactPhone, note: input.note, holdExpiresAt: new Date(now.getTime() + holdMinutes * 60_000) };
        if (input.kind === 'stay') {
          const nights = nightsBetween(input.checkIn, input.checkOut);
          if (input.checkIn < todayIst(now)) throw bad('date_in_past', 'Check-in cannot be in the past');
          if (nights < 1) throw bad('invalid_dates', 'Check-out must be after check-in');
          if (nights > MAX_NIGHTS) throw bad('too_many_nights', `Stays can be booked for up to ${MAX_NIGHTS} nights`);
          await this.lock(tx, `stay:${input.listingId}`);
          const stay = await this.bookableStay(tx, input.listingId);
          if (stay.ownerId === guestId) throw bad('own_listing', 'You cannot book your own listing');
          if (input.rooms > stay.units) throw bad('too_many_rooms', `This stay has ${stay.units} room(s)`);
          if (input.guests > input.rooms * stay.maxGuestsPerUnit) throw bad('too_many_guests', `${input.rooms} room(s) sleep up to ${input.rooms * stay.maxGuestsPerUnit} guests`);
          const left = await this.roomsLeftFor(tx, stay.id, stay.units, input.checkIn, input.checkOut);
          if (left < input.rooms) throw conflict('not_available', left === 0 ? 'No rooms are free for these dates' : `Only ${left} room(s) are free for these dates`, { roomsLeft: left });
          return tx.booking.create({
            data: {
              ...base,
              code: referenceCode('WB'),
              kind: 'STAY',
              stayId: stay.id,
              partnerId: stay.ownerId!,
              listingName: stay.name,
              startDate: dateOnly(input.checkIn),
              endDate: dateOnly(input.checkOut),
              units: input.rooms,
              guests: input.guests,
              nights,
              unitPriceMinor: stay.priceFromMinor,
              amountMinor: stay.priceFromMinor * input.rooms * nights,
              currency: stay.currency,
            },
          });
        }
        if (startInstant(input.date, input.time) <= now) throw bad('date_in_past', 'This time slot has already started');
        await this.lock(tx, `experience:${input.listingId}`);
        const exp = await this.bookableExperience(tx, input.listingId);
        if (exp.ownerId === guestId) throw bad('own_listing', 'You cannot book your own listing');
        const day = parseSchedule(exp.schedule).find((d) => d.date === input.date);
        if (!day?.times.includes(input.time)) throw bad('no_such_slot', 'That date and time is not offered');
        const left = await this.seatsLeftFor(tx, exp.id, exp.capacity, input.date, input.time);
        if (left < input.people) throw conflict('not_available', left === 0 ? 'This time slot is full' : `Only ${left} seat(s) are left in this time slot`, { seatsLeft: left });
        return tx.booking.create({
          data: {
            ...base,
            code: referenceCode('WB'),
            kind: 'EXPERIENCE',
            experienceId: exp.id,
            partnerId: exp.ownerId!,
            listingName: exp.name,
            startDate: dateOnly(input.date),
            slotTime: input.time,
            units: 1,
            guests: input.people,
            unitPriceMinor: exp.priceMinor,
            amountMinor: exp.priceMinor * input.people,
            currency: exp.currency,
          },
        });
      });
    } catch (e) {
      // Same Idempotency-Key raced in twice, or the random code collided: one retry settles both.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return this.create(guestId, input, idempotencyKey);
      throw e;
    }
    return this.checkoutFor(booking, guestId);
  }

  /** Opens (or reopens, for a retried request) the payment for a booking. */
  private async checkoutFor(booking: Booking, guestId: string): Promise<CreatedBooking> {
    if (booking.status !== 'PENDING_PAYMENT') {
      return { booking: await this.dto(booking.id, 'guest'), payment: { orderId: booking.paymentOrderId ?? '', amountMinor: booking.amountMinor, currency: booking.currency, provider: this.payments.providerName, testMode: this.payments.isMock, checkout: {} } };
    }
    let created;
    try {
      created = await this.payments.createOrder({
        payerId: guestId,
        creatorId: booking.partnerId,
        purpose: 'BOOKING',
        referenceType: 'booking',
        referenceId: booking.id,
        amountMinor: booking.amountMinor,
        idempotencyKey: `booking:${booking.id}`,
        description: `${booking.listingName} (${booking.code})`,
        metadata: { bookingCode: booking.code },
      });
    } catch (e) {
      // No payment could be opened: release the rooms or seats at once.
      await this.prisma.booking.updateMany({ where: { id: booking.id, status: 'PENDING_PAYMENT' }, data: { status: 'CANCELLED', cancelledBy: 'system', cancelReason: 'The payment could not be started', cancelledAt: new Date(), holdExpiresAt: null } });
      throw e;
    }
    if (booking.paymentOrderId !== created.order.id) await this.prisma.booking.update({ where: { id: booking.id }, data: { paymentOrderId: created.order.id } });
    return {
      booking: await this.dto(booking.id, 'guest'),
      payment: { orderId: created.order.id, amountMinor: created.order.amountMinor, currency: created.order.currency, provider: created.order.provider, testMode: this.payments.isMock, checkout: created.checkout },
    };
  }

  /* ───────────── Payment handler (runs inside the payment transaction) ───────────── */

  async onPaid(tx: Tx, order: PaymentOrder): Promise<AfterCommit | void> {
    const booking = await this.lockBooking(tx, order.referenceId);
    if (!booking) return;
    const now = new Date();
    let refundReason: string | null = null;

    if (booking.status === 'PENDING_PAYMENT' || booking.status === 'EXPIRED') {
      // Paid after the hold ran out: confirm only if the rooms or seats are still free.
      if (booking.status === 'EXPIRED' || (booking.holdExpiresAt && booking.holdExpiresAt <= now)) {
        const free = await this.stillFits(tx, booking);
        if (!free) refundReason = 'Paid after the hold expired and the place was taken';
      }
    } else if (booking.status === 'CANCELLED') {
      refundReason = 'Paid for a booking that was already cancelled';
    } else {
      return; // already confirmed (a replayed webhook)
    }

    if (refundReason) {
      await tx.booking.update({ where: { id: booking.id }, data: { status: 'CANCELLED', cancelledBy: booking.cancelledBy ?? 'system', cancelReason: booking.cancelReason ?? refundReason, cancelledAt: booking.cancelledAt ?? now, holdExpiresAt: null } });
      return async () => {
        await this.refundQuietly(order.id, refundReason);
        await this.notifications.notify({ userId: booking.guestId, type: 'BOOKING', text: `Your booking ${booking.code} for ${booking.listingName} could not be confirmed. Your payment is being refunded in full.`, target: { kind: 'booking', id: booking.id }, force: true });
      };
    }

    await tx.booking.update({ where: { id: booking.id }, data: { status: 'CONFIRMED', confirmedAt: now, holdExpiresAt: null } });
    const bps = await this.settings.get('marketplace.commissionBps', tx);
    await this.ledger.recordEarning(tx, { order, source: 'MARKETPLACE', description: `Booking ${booking.code}: ${booking.listingName}`, commission: { bps, programmeId: null } });

    const when = booking.kind === 'STAY' ? `${fmtDate(isoDate(booking.startDate))} – ${fmtDate(isoDate(booking.endDate!))}` : `${fmtDate(isoDate(booking.startDate))}, ${booking.slotTime}`;
    return async () => {
      await this.notifications.notify({ userId: booking.guestId, type: 'BOOKING', text: `Your booking at ${booking.listingName} is confirmed (${when}). Reference ${booking.code}.`, target: { kind: 'booking', id: booking.id }, force: true });
      await this.notifications.notify({
        userId: booking.partnerId,
        type: 'BOOKING',
        actorId: booking.guestId,
        text: `booked ${booking.listingName} for ${when}: ${booking.guests} guest(s), ${rupees(booking.amountMinor)}. Reference ${booking.code}.`,
        target: { kind: 'partnerBooking', id: booking.id },
        force: true,
      });
    };
  }

  async onFailed(tx: Tx, order: PaymentOrder): Promise<AfterCommit | void> {
    const booking = await this.lockBooking(tx, order.referenceId);
    if (!booking || booking.status !== 'PENDING_PAYMENT') return;
    await tx.booking.update({ where: { id: booking.id }, data: { status: 'CANCELLED', cancelledBy: 'system', cancelReason: 'The payment did not go through', cancelledAt: new Date(), holdExpiresAt: null } });
    return () => this.notifications.notify({ userId: booking.guestId, type: 'BOOKING', text: `The payment for ${booking.listingName} did not go through, so the booking was not made. You can try again.`, target: { kind: 'booking', id: booking.id }, force: true });
  }

  async onRefunded(tx: Tx, order: PaymentOrder): Promise<AfterCommit | void> {
    await tx.booking.updateMany({ where: { paymentOrderId: order.id }, data: { refundMinor: order.refundedMinor } });
  }

  /* ───────────── Cancelling and completing ───────────── */

  /**
   * The guest cancels. Unpaid: released at once. Paid: full refund until 24
   * hours before the start; after that the guest must contact the host.
   */
  async cancelByGuest(guestId: string, bookingId: string, reason?: string): Promise<BookingDto> {
    const b = await this.prisma.booking.findUnique({ where: { id: bookingId }, include: { stay: { select: { checkInTime: true } } } });
    if (!b || b.guestId !== guestId) throw notFound('Booking not found');
    if (b.status === 'CONFIRMED' && !freeCancellationOpen(bookingStart(b))) {
      throw conflict('cancellation_closed', 'Free cancellation ends 24 hours before the start. Please contact the host.');
    }
    await this.cancel(b, 'guest', reason?.trim() || 'Cancelled by the guest');
    return this.dto(b.id, 'guest');
  }

  /** The partner cancels: always a full refund to the guest. */
  async cancelByPartner(partnerId: string, bookingId: string, reason: string): Promise<BookingDto> {
    const b = await this.prisma.booking.findUnique({ where: { id: bookingId } });
    if (!b || b.partnerId !== partnerId) throw notFound('Booking not found');
    await this.cancel(b, 'partner', reason);
    return this.dto(b.id, 'partner');
  }

  private async cancel(b: Booking, by: 'guest' | 'partner', reason: string): Promise<void> {
    if (b.status !== 'PENDING_PAYMENT' && b.status !== 'CONFIRMED') throw conflict('not_cancellable', 'This booking can no longer be cancelled');
    // Claim the booking first so two cancellations (or a cancellation and a payment) cannot both act.
    const claimed = await this.prisma.booking.updateMany({
      where: { id: b.id, status: b.status },
      data: { status: 'CANCELLED', cancelledBy: by, cancelReason: reason, cancelledAt: new Date(), holdExpiresAt: null },
    });
    if (claimed.count === 0) throw conflict('not_cancellable', 'This booking changed in the meantime. Refresh and try again.');

    if (b.status === 'CONFIRMED' && b.paymentOrderId) {
      try {
        await this.payments.refund({ orderId: b.paymentOrderId, reason: by === 'guest' ? 'Guest cancelled' : `Host cancelled: ${reason}`, requestedById: by === 'guest' ? b.guestId : b.partnerId });
      } catch (e) {
        // Put it back: a booking is never shown as cancelled while its money is still taken.
        await this.prisma.booking.update({ where: { id: b.id }, data: { status: 'CONFIRMED', cancelledBy: null, cancelReason: null, cancelledAt: null } });
        throw e;
      }
    }

    const refunded = b.status === 'CONFIRMED' ? ` ${rupees(b.amountMinor)} will be refunded to the original payment method.` : '';
    if (by === 'guest') {
      if (b.status === 'CONFIRMED') await this.notifications.notify({ userId: b.partnerId, type: 'BOOKING', actorId: b.guestId, text: `cancelled booking ${b.code} for ${b.listingName}.`, target: { kind: 'partnerBooking', id: b.id }, force: true });
    } else {
      await this.notifications.notify({ userId: b.guestId, type: 'BOOKING', text: `The host cancelled your booking ${b.code} for ${b.listingName}: "${reason}".${refunded}`, target: { kind: 'booking', id: b.id }, force: true });
    }
  }

  /** The partner marks a booking as done once it has started. */
  async complete(partnerId: string, bookingId: string): Promise<BookingDto> {
    const b = await this.prisma.booking.findUnique({ where: { id: bookingId } });
    if (!b || b.partnerId !== partnerId) throw notFound('Booking not found');
    if (b.status !== 'CONFIRMED') throw conflict('not_completable', 'Only confirmed bookings can be completed');
    if (isoDate(b.startDate) > todayIst()) throw conflict('not_started', 'A booking can be completed once it has started');
    await this.prisma.booking.updateMany({ where: { id: b.id, status: 'CONFIRMED' }, data: { status: 'COMPLETED', completedAt: new Date() } });
    return this.dto(b.id, 'partner');
  }

  /* ───────────── Reading ───────────── */

  async mine(guestId: string, q: MyBookingsQuery): Promise<Page<BookingDto>> {
    const today = dateOnly(todayIst());
    const when: Prisma.BookingWhereInput =
      q.when === 'upcoming'
        ? { status: { in: ['PENDING_PAYMENT', 'CONFIRMED'] }, OR: [{ endDate: { gte: today } }, { endDate: null, startDate: { gte: today } }] }
        : q.when === 'past'
          ? { OR: [{ status: { in: ['CANCELLED', 'COMPLETED', 'EXPIRED'] } }, { endDate: { lt: today } }, { endDate: null, startDate: { lt: today } }] }
          : {};
    const rows = await this.prisma.booking.findMany({
      where: { guestId, AND: [when, createdAtCursorWhere(q.cursor)] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      include: bookingInclude,
    });
    const now = new Date();
    return toPage(rows, q.limit, createdAtCursorOf, (r) => toBookingDto(r, 'guest', now));
  }

  async forPartner(partnerId: string, q: PartnerBookingsQuery): Promise<Page<BookingDto>> {
    const today = dateOnly(todayIst());
    const and: Prisma.BookingWhereInput[] = [createdAtCursorWhere(q.cursor)];
    if (q.status) and.push({ status: apiToEnum<BookingStatus>(q.status) });
    if (q.kind) and.push({ kind: q.kind === 'stay' ? 'STAY' : 'EXPERIENCE' });
    if (q.when === 'upcoming') and.push({ OR: [{ endDate: { gte: today } }, { endDate: null, startDate: { gte: today } }] });
    if (q.when === 'past') and.push({ OR: [{ endDate: { lt: today } }, { endDate: null, startDate: { lt: today } }] });
    if (q.q) and.push({ OR: [{ code: { contains: q.q, mode: 'insensitive' } }, { contactName: { contains: q.q, mode: 'insensitive' } }, { listingName: { contains: q.q, mode: 'insensitive' } }] });
    const rows = await this.prisma.booking.findMany({
      // Unpaid holds are the guest's business until they pay.
      where: { partnerId, ...(q.status === 'pendingPayment' ? {} : { status: { not: 'PENDING_PAYMENT' } }), AND: and },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      include: bookingInclude,
    });
    const now = new Date();
    return toPage(rows, q.limit, createdAtCursorOf, (r) => toBookingDto(r, 'partner', now));
  }

  async getForGuest(guestId: string, id: string): Promise<BookingDto> {
    const row = await this.prisma.booking.findUnique({ where: { id }, include: bookingInclude });
    if (!row || row.guestId !== guestId) throw notFound('Booking not found');
    return toBookingDto(row, 'guest');
  }

  async getForPartner(partnerId: string, id: string): Promise<BookingDto> {
    const row = await this.prisma.booking.findUnique({ where: { id }, include: bookingInclude });
    if (!row || row.partnerId !== partnerId) throw notFound('Booking not found');
    return toBookingDto(row, 'partner');
  }

  private async dto(id: string, viewer: 'guest' | 'partner'): Promise<BookingDto> {
    const row: BookingRow = await this.prisma.booking.findUniqueOrThrow({ where: { id }, include: bookingInclude });
    return toBookingDto(row, viewer);
  }

  /* ───────────── Housekeeping ───────────── */

  /** Releases unpaid holds and closes bookings whose dates have passed. */
  @Cron('*/5 * * * *')
  async housekeeping(): Promise<{ expired: number; completed: number }> {
    const [lock] = await this.prisma.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_lock(7310010) AS locked`;
    if (!lock?.locked) return { expired: 0, completed: 0 };
    try {
      const expired = await this.prisma.booking.updateMany({ where: { status: 'PENDING_PAYMENT', holdExpiresAt: { lte: new Date() } }, data: { status: 'EXPIRED' } });
      const today = dateOnly(todayIst());
      const completed = await this.prisma.booking.updateMany({
        where: { status: 'CONFIRMED', OR: [{ endDate: { lt: today } }, { endDate: null, startDate: { lt: today } }] },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
      return { expired: expired.count, completed: completed.count };
    } catch (e) {
      this.logger.warn(`booking housekeeping failed: ${(e as Error).message}`);
      return { expired: 0, completed: 0 };
    } finally {
      await this.prisma.$queryRaw`SELECT pg_advisory_unlock(7310010)`;
    }
  }

  /* ───────────── Internals ───────────── */

  private async bookableStay(db: Tx | PrismaService, id: string) {
    const stay = await db.stay.findFirst({ where: { id, published: true, hiddenAt: null, isSample: false, ownerId: { not: null }, owner: { status: 'ACTIVE' } } });
    if (!stay) throw notFound('This stay cannot be booked');
    return stay;
  }

  private async bookableExperience(db: Tx | PrismaService, id: string) {
    const exp = await db.experience.findFirst({ where: { id, published: true, hiddenAt: null, isSample: false, ownerId: { not: null }, owner: { status: 'ACTIVE' } } });
    if (!exp) throw notFound('This experience cannot be booked');
    return exp;
  }

  private async roomsLeftFor(db: Tx | PrismaService, stayId: string, units: number, checkIn: string, checkOut: string, excludeId?: string): Promise<number> {
    const held = await db.booking.findMany({
      where: { stayId, startDate: { lt: dateOnly(checkOut) }, endDate: { gt: dateOnly(checkIn) }, ...holding(new Date()), ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { startDate: true, endDate: true, units: true },
    });
    return roomsLeft(units, checkIn, checkOut, held.map((h) => ({ startDate: isoDate(h.startDate), endDate: isoDate(h.endDate!), units: h.units })));
  }

  private async seatsLeftFor(db: Tx | PrismaService, experienceId: string, capacity: number, date: string, time: string, excludeId?: string): Promise<number> {
    const held = await db.booking.aggregate({
      where: { experienceId, startDate: dateOnly(date), slotTime: time, ...holding(new Date()), ...(excludeId ? { id: { not: excludeId } } : {}) },
      _sum: { guests: true },
    });
    return seatsLeft(capacity, [held._sum.guests ?? 0]);
  }

  /** For a payment that arrived after the hold expired: is the place still free? */
  private async stillFits(tx: Tx, b: Booking): Promise<boolean> {
    if (b.kind === 'STAY' && b.stayId && b.endDate) {
      await this.lock(tx, `stay:${b.stayId}`);
      const stay = await tx.stay.findUnique({ where: { id: b.stayId }, select: { units: true } });
      return !!stay && (await this.roomsLeftFor(tx, b.stayId, stay.units, isoDate(b.startDate), isoDate(b.endDate), b.id)) >= b.units;
    }
    if (b.kind === 'EXPERIENCE' && b.experienceId && b.slotTime) {
      await this.lock(tx, `experience:${b.experienceId}`);
      const exp = await tx.experience.findUnique({ where: { id: b.experienceId }, select: { capacity: true } });
      return !!exp && (await this.seatsLeftFor(tx, b.experienceId, exp.capacity, isoDate(b.startDate), b.slotTime, b.id)) >= b.guests;
    }
    return false;
  }

  /** Serialises bookings of one listing so two guests can never take the last room. */
  private async lock(tx: Tx, key: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }

  private async lockBooking(tx: Tx, id: string): Promise<Booking | null> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "bookings" WHERE "id" = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) return null;
    return tx.booking.findUnique({ where: { id } });
  }

  private async refundQuietly(orderId: string, reason: string): Promise<void> {
    try {
      await this.payments.refund({ orderId, reason, requestedById: null });
    } catch (e) {
      this.logger.error(`automatic refund of payment ${orderId} failed: ${(e as Error).message}`);
    }
  }
}
