import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Ip, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { Roles } from '../../common/auth/roles.js';
import { type PageQuery, pageQuerySchema } from '../../common/http/pagination.js';
import { uuidSchema } from '../../common/http/schemas.js';
import { AdminMarketplaceService } from './admin-marketplace.service.js';
import { AnalyticsService } from './analytics.service.js';
import type { AnalyticsRange } from './analytics.types.js';
import { BookingsService } from './bookings.service.js';
import { GearOrdersService } from './gear-orders.service.js';
import {
  type AdminListingsQuery,
  adminListingsQuerySchema,
  type CreateBookingInput,
  createBookingSchema,
  type CreateGearOrderInput,
  createGearOrderSchema,
  type ExperienceInput,
  experienceInputSchema,
  type ExperiencePatch,
  experiencePatchSchema,
  type GearInput,
  gearInputSchema,
  type GearOrdersQuery,
  gearOrdersQuerySchema,
  type GearPatch,
  gearPatchSchema,
  idempotencyKeySchema,
  listingKinds,
  type ListingKind,
  type MyBookingsQuery,
  myBookingsQuerySchema,
  optionalReasonSchema,
  type PartnerBookingsQuery,
  partnerBookingsQuerySchema,
  type PartnerProfileInput,
  partnerProfileSchema,
  reasonSchema,
  shipSchema,
  stayAvailabilityQuerySchema,
  type StayInput,
  stayInputSchema,
  type StayPatch,
  stayPatchSchema,
} from './marketplace.schemas.js';
import { PartnerService } from './partner.service.js';

const id = { schema: uuidSchema };
const analyticsQuerySchema = z.object({ range: z.enum(['7d', '30d', '90d', '12m']).default('30d') });
const listQuerySchema = pageQuerySchema.extend({ q: z.string().trim().max(60).optional() });
type ListQuery = z.infer<typeof listQuerySchema>;

function requireKey(raw: string | undefined): string {
  const parsed = idempotencyKeySchema.safeParse(raw);
  if (!parsed.success) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'idempotency_key_required', message: 'Send an Idempotency-Key header (8–200 characters) with this request' });
  return parsed.data;
}

/** The partner website: business profile, listings, bookings, orders, earnings. */
@ApiTags('partner')
@Controller('partner')
export class PartnerController {
  constructor(
    private readonly partner: PartnerService,
    private readonly bookings: BookingsService,
    private readonly orders: GearOrdersService,
    private readonly analytics: AnalyticsService,
  ) {}

  /** Revenue, bookings, views and conversion for a period, with the previous period for comparison. */
  @Get('analytics')
  async report(@CurrentUser('id') userId: string, @Query({ schema: analyticsQuerySchema }) q: { range: AnalyticsRange }) {
    await this.partner.requirePartner(userId);
    return this.analytics.report(userId, q.range);
  }

  @Get('me')
  me(@CurrentUser('id') userId: string) {
    return this.partner.me(userId);
  }

  @Put('profile')
  saveProfile(@CurrentUser('id') userId: string, @Body({ schema: partnerProfileSchema }) body: PartnerProfileInput) {
    return this.partner.saveProfile(userId, body);
  }

  @Get('summary')
  summary(@CurrentUser('id') userId: string) {
    return this.partner.summary(userId);
  }

  @Get('earnings')
  earnings(@CurrentUser('id') userId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.partner.earnings(userId, page);
  }

  /* ───────────── Stays ───────────── */

  @Get('stays')
  stays(@CurrentUser('id') userId: string, @Query({ schema: listQuerySchema }) q: ListQuery) {
    return this.partner.stays(userId, q);
  }

  @Post('stays')
  createStay(@CurrentUser('id') userId: string, @Body({ schema: stayInputSchema }) body: StayInput) {
    return this.partner.createStay(userId, body);
  }

  @Get('stays/:id')
  stay(@CurrentUser('id') userId: string, @Param('id', id) stayId: string) {
    return this.partner.stay(userId, stayId);
  }

  @Patch('stays/:id')
  updateStay(@CurrentUser('id') userId: string, @Param('id', id) stayId: string, @Body({ schema: stayPatchSchema }) body: StayPatch) {
    return this.partner.updateStay(userId, stayId, body);
  }

  @Delete('stays/:id')
  @HttpCode(204)
  deleteStay(@CurrentUser('id') userId: string, @Param('id', id) stayId: string) {
    return this.partner.deleteStay(userId, stayId);
  }

  /* ───────────── Gear ───────────── */

  @Get('gear')
  gear(@CurrentUser('id') userId: string, @Query({ schema: listQuerySchema }) q: ListQuery) {
    return this.partner.gear(userId, q);
  }

  @Post('gear')
  createGear(@CurrentUser('id') userId: string, @Body({ schema: gearInputSchema }) body: GearInput) {
    return this.partner.createGear(userId, body);
  }

  @Get('gear/:id')
  gearProduct(@CurrentUser('id') userId: string, @Param('id', id) productId: string) {
    return this.partner.gearProduct(userId, productId);
  }

  @Patch('gear/:id')
  updateGear(@CurrentUser('id') userId: string, @Param('id', id) productId: string, @Body({ schema: gearPatchSchema }) body: GearPatch) {
    return this.partner.updateGear(userId, productId, body);
  }

  @Delete('gear/:id')
  @HttpCode(204)
  deleteGear(@CurrentUser('id') userId: string, @Param('id', id) productId: string) {
    return this.partner.deleteGear(userId, productId);
  }

  /* ───────────── Experiences ───────────── */

  @Get('experiences')
  experiences(@CurrentUser('id') userId: string, @Query({ schema: listQuerySchema }) q: ListQuery) {
    return this.partner.experiences(userId, q);
  }

  @Post('experiences')
  createExperience(@CurrentUser('id') userId: string, @Body({ schema: experienceInputSchema }) body: ExperienceInput) {
    return this.partner.createExperience(userId, body);
  }

  @Get('experiences/:id')
  experience(@CurrentUser('id') userId: string, @Param('id', id) experienceId: string) {
    return this.partner.experience(userId, experienceId);
  }

  @Patch('experiences/:id')
  updateExperience(@CurrentUser('id') userId: string, @Param('id', id) experienceId: string, @Body({ schema: experiencePatchSchema }) body: ExperiencePatch) {
    return this.partner.updateExperience(userId, experienceId, body);
  }

  @Delete('experiences/:id')
  @HttpCode(204)
  deleteExperience(@CurrentUser('id') userId: string, @Param('id', id) experienceId: string) {
    return this.partner.deleteExperience(userId, experienceId);
  }

  /* ───────────── Bookings ───────────── */

  @Get('bookings')
  async partnerBookings(@CurrentUser('id') userId: string, @Query({ schema: partnerBookingsQuerySchema }) q: PartnerBookingsQuery) {
    await this.partner.requirePartner(userId);
    return this.bookings.forPartner(userId, q);
  }

  @Get('bookings/:id')
  partnerBooking(@CurrentUser('id') userId: string, @Param('id', id) bookingId: string) {
    return this.bookings.getForPartner(userId, bookingId);
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  cancelBooking(@CurrentUser('id') userId: string, @Param('id', id) bookingId: string, @Body({ schema: reasonSchema }) body: { reason: string }) {
    return this.bookings.cancelByPartner(userId, bookingId, body.reason);
  }

  @Post('bookings/:id/complete')
  @HttpCode(200)
  completeBooking(@CurrentUser('id') userId: string, @Param('id', id) bookingId: string) {
    return this.bookings.complete(userId, bookingId);
  }

  /* ───────────── Gear orders ───────────── */

  @Get('orders')
  async partnerOrders(@CurrentUser('id') userId: string, @Query({ schema: gearOrdersQuerySchema }) q: GearOrdersQuery) {
    await this.partner.requirePartner(userId);
    return this.orders.forSeller(userId, q);
  }

  @Get('orders/:id')
  partnerOrder(@CurrentUser('id') userId: string, @Param('id', id) orderId: string) {
    return this.orders.getForSeller(userId, orderId);
  }

  @Post('orders/:id/confirm')
  @HttpCode(200)
  confirmOrder(@CurrentUser('id') userId: string, @Param('id', id) orderId: string) {
    return this.orders.confirm(userId, orderId);
  }

  @Post('orders/:id/ship')
  @HttpCode(200)
  shipOrder(@CurrentUser('id') userId: string, @Param('id', id) orderId: string, @Body({ schema: shipSchema }) body: { trackingInfo: string }) {
    return this.orders.ship(userId, orderId, body.trackingInfo);
  }

  @Post('orders/:id/deliver')
  @HttpCode(200)
  deliverOrder(@CurrentUser('id') userId: string, @Param('id', id) orderId: string) {
    return this.orders.deliver(userId, orderId);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  cancelOrder(@CurrentUser('id') userId: string, @Param('id', id) orderId: string, @Body({ schema: reasonSchema }) body: { reason: string }) {
    return this.orders.cancelBySeller(userId, orderId, body.reason);
  }
}

/** Availability shown on a listing before booking. */
@ApiTags('explore')
@Controller('explore')
export class ExploreAvailabilityController {
  constructor(private readonly bookings: BookingsService) {}

  @Get('stays/:id/availability')
  stayAvailability(@Param('id', id) stayId: string, @Query({ schema: stayAvailabilityQuerySchema }) q: { checkIn: string; checkOut: string }) {
    return this.bookings.stayAvailability(stayId, q.checkIn, q.checkOut);
  }

  @Get('experiences/:id/slots')
  experienceSlots(@Param('id', id) experienceId: string) {
    return this.bookings.experienceSlots(experienceId);
  }
}

/** The guest's side: book, pay, see and cancel bookings. */
@ApiTags('bookings')
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  /**
   * Holds the rooms or seats and opens a payment. 201 does NOT mean booked:
   * the booking is confirmed when the payment is confirmed.
   */
  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  create(@CurrentUser('id') userId: string, @Headers('idempotency-key') key: string | undefined, @Body({ schema: createBookingSchema }) body: CreateBookingInput) {
    return this.bookings.create(userId, body, requireKey(key));
  }

  @Get('mine')
  mine(@CurrentUser('id') userId: string, @Query({ schema: myBookingsQuerySchema }) q: MyBookingsQuery) {
    return this.bookings.mine(userId, q);
  }

  @Get(':id')
  get(@CurrentUser('id') userId: string, @Param('id', id) bookingId: string) {
    return this.bookings.getForGuest(userId, bookingId);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser('id') userId: string, @Param('id', id) bookingId: string, @Body({ schema: optionalReasonSchema }) body: { reason?: string }) {
    return this.bookings.cancelByGuest(userId, bookingId, body.reason);
  }
}

/** The buyer's side of gear orders (cash on delivery). */
@ApiTags('bookings')
@Controller('gear-orders')
export class GearOrdersController {
  constructor(private readonly orders: GearOrdersService) {}

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  place(@CurrentUser('id') userId: string, @Headers('idempotency-key') key: string | undefined, @Body({ schema: createGearOrderSchema }) body: CreateGearOrderInput) {
    return this.orders.place(userId, body, requireKey(key));
  }

  @Get('mine')
  mine(@CurrentUser('id') userId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.orders.mine(userId, page);
  }

  @Get(':id')
  get(@CurrentUser('id') userId: string, @Param('id', id) orderId: string) {
    return this.orders.getForBuyer(userId, orderId);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser('id') userId: string, @Param('id', id) orderId: string, @Body({ schema: optionalReasonSchema }) body: { reason?: string }) {
    return this.orders.cancelByBuyer(userId, orderId, body.reason);
  }
}

const kindParam = { schema: z.enum(listingKinds) };
const hideSchema = z.object({ reason: z.string().trim().min(3).max(500) });

/** Staff: see every listing and take any of them off Explore. */
@ApiTags('admin')
@Roles('ADMIN', 'MODERATOR')
@Controller('admin/marketplace')
export class AdminMarketplaceController {
  constructor(private readonly svc: AdminMarketplaceService) {}

  @Get('listings')
  list(@Query({ schema: adminListingsQuerySchema }) q: AdminListingsQuery) {
    return this.svc.list(q);
  }

  @Post(':kind/:id/hide')
  @HttpCode(200)
  hide(@CurrentUser('id') adminId: string, @Param('kind', kindParam) kind: ListingKind, @Param('id', id) listingId: string, @Body({ schema: hideSchema }) body: { reason: string }, @Ip() ip: string) {
    return this.svc.setHidden(adminId, kind, listingId, true, body.reason, ip);
  }

  @Post(':kind/:id/unhide')
  @HttpCode(200)
  unhide(@CurrentUser('id') adminId: string, @Param('kind', kindParam) kind: ListingKind, @Param('id', id) listingId: string, @Ip() ip: string) {
    return this.svc.setHidden(adminId, kind, listingId, false, undefined, ip);
  }
}
