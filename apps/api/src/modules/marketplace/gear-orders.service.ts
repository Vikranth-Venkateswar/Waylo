import { Injectable } from '@nestjs/common';
import { createdAtCursorOf, createdAtCursorWhere, type Page, type PageQuery, toPage } from '../../common/http/pagination.js';
import { apiToEnum } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { type GearOrder, type GearOrderStatus, Prisma } from '../../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { referenceCode } from './calendar.js';
import { bad, conflict, notFound } from './errors.js';
import { type GearOrderDto, gearOrderInclude, toGearOrderDto } from './marketplace.mappers.js';
import type { CreateGearOrderInput, GearOrdersQuery } from './marketplace.schemas.js';

const rupees = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Gear orders, paid in cash on delivery: no money moves through Waylo. Stock
 * is taken when the order is placed and put back if it is cancelled.
 *
 *   placed → confirmed → shipped → delivered
 *   placed / confirmed → cancelled (by the buyer or the seller)
 */
@Injectable()
export class GearOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async place(buyerId: string, input: CreateGearOrderInput, idempotencyKey: string): Promise<GearOrderDto> {
    const existing = await this.prisma.gearOrder.findUnique({ where: { buyerId_idempotencyKey: { buyerId, idempotencyKey } } });
    if (existing) return this.dto(existing.id, 'buyer');

    let order: GearOrder;
    try {
      order = await this.prisma.$transaction(async (tx) => {
        const product = await tx.gearProduct.findFirst({ where: { id: input.productId, published: true, hiddenAt: null, isSample: false, ownerId: { not: null }, owner: { status: 'ACTIVE' } } });
        if (!product) throw notFound('This product cannot be ordered');
        if (product.ownerId === buyerId) throw bad('own_listing', 'You cannot order your own product');
        // Take the stock atomically: never sells more than is left, even when two buyers race.
        const taken = await tx.gearProduct.updateMany({ where: { id: product.id, stock: { gte: input.quantity } }, data: { stock: { decrement: input.quantity } } });
        if (taken.count === 0) {
          const left = (await tx.gearProduct.findUnique({ where: { id: product.id }, select: { stock: true } }))?.stock ?? 0;
          throw conflict('out_of_stock', left === 0 ? 'This product is out of stock' : `Only ${left} left in stock`, { stock: left });
        }
        const d = input.delivery;
        return tx.gearOrder.create({
          data: {
            code: referenceCode('WG'),
            productId: product.id,
            buyerId,
            sellerId: product.ownerId!,
            productName: product.name,
            quantity: input.quantity,
            unitPriceMinor: product.priceMinor,
            shippingMinor: product.shippingMinor,
            amountMinor: product.priceMinor * input.quantity + product.shippingMinor,
            currency: product.currency,
            deliveryName: d.name,
            deliveryPhone: d.phone,
            addressLine: d.addressLine,
            city: d.city,
            state: d.state,
            pincode: d.pincode,
            note: input.note,
            idempotencyKey,
          },
        });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return this.place(buyerId, input, idempotencyKey);
      throw e;
    }
    await this.notifications.notify({
      userId: order.sellerId,
      type: 'ORDER',
      actorId: buyerId,
      text: `ordered ${order.quantity} × ${order.productName} (cash on delivery, ${rupees(order.amountMinor)}). Order ${order.code}.`,
      target: { kind: 'partnerOrder', id: order.id },
      force: true,
    });
    return this.dto(order.id, 'buyer');
  }

  /* ───────────── Seller steps ───────────── */

  async confirm(sellerId: string, id: string): Promise<GearOrderDto> {
    const o = await this.sellerOrder(sellerId, id);
    await this.move(o, ['PLACED'], { status: 'CONFIRMED', confirmedAt: new Date() }, 'confirmed');
    await this.tellBuyer(o, `The seller confirmed your order ${o.code} for ${o.productName}.`);
    return this.dto(o.id, 'seller');
  }

  async ship(sellerId: string, id: string, trackingInfo: string): Promise<GearOrderDto> {
    const o = await this.sellerOrder(sellerId, id);
    await this.move(o, ['PLACED', 'CONFIRMED'], { status: 'SHIPPED', shippedAt: new Date(), confirmedAt: o.confirmedAt ?? new Date(), trackingInfo }, 'shipped');
    await this.tellBuyer(o, `Your order ${o.code} for ${o.productName} has been shipped.${trackingInfo ? ` Tracking: ${trackingInfo}` : ''} Keep ${rupees(o.amountMinor)} ready to pay on delivery.`);
    return this.dto(o.id, 'seller');
  }

  async deliver(sellerId: string, id: string): Promise<GearOrderDto> {
    const o = await this.sellerOrder(sellerId, id);
    await this.move(o, ['SHIPPED'], { status: 'DELIVERED', deliveredAt: new Date() }, 'delivered');
    await this.tellBuyer(o, `Your order ${o.code} for ${o.productName} was delivered.`);
    return this.dto(o.id, 'seller');
  }

  async cancelBySeller(sellerId: string, id: string, reason: string): Promise<GearOrderDto> {
    const o = await this.sellerOrder(sellerId, id);
    await this.cancel(o, 'seller', reason);
    await this.tellBuyer(o, `The seller cancelled your order ${o.code} for ${o.productName}: "${reason}". Nothing is due.`);
    return this.dto(o.id, 'seller');
  }

  /* ───────────── Buyer ───────────── */

  async cancelByBuyer(buyerId: string, id: string, reason?: string): Promise<GearOrderDto> {
    const o = await this.prisma.gearOrder.findUnique({ where: { id } });
    if (!o || o.buyerId !== buyerId) throw notFound('Order not found');
    await this.cancel(o, 'buyer', reason?.trim() || 'Cancelled by the buyer');
    await this.notifications.notify({ userId: o.sellerId, type: 'ORDER', actorId: buyerId, text: `cancelled order ${o.code} for ${o.productName}.`, target: { kind: 'partnerOrder', id: o.id }, force: true });
    return this.dto(o.id, 'buyer');
  }

  /* ───────────── Reading ───────────── */

  async mine(buyerId: string, page: PageQuery): Promise<Page<GearOrderDto>> {
    const rows = await this.prisma.gearOrder.findMany({ where: { buyerId, ...createdAtCursorWhere(page.cursor) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: page.limit + 1, include: gearOrderInclude });
    return toPage(rows, page.limit, createdAtCursorOf, (r) => toGearOrderDto(r, 'buyer'));
  }

  async forSeller(sellerId: string, q: GearOrdersQuery): Promise<Page<GearOrderDto>> {
    const and: Prisma.GearOrderWhereInput[] = [createdAtCursorWhere(q.cursor)];
    if (q.status) and.push({ status: apiToEnum<GearOrderStatus>(q.status) });
    if (q.q) and.push({ OR: [{ code: { contains: q.q, mode: 'insensitive' } }, { deliveryName: { contains: q.q, mode: 'insensitive' } }, { productName: { contains: q.q, mode: 'insensitive' } }] });
    const rows = await this.prisma.gearOrder.findMany({ where: { sellerId, AND: and }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit + 1, include: gearOrderInclude });
    return toPage(rows, q.limit, createdAtCursorOf, (r) => toGearOrderDto(r, 'seller'));
  }

  async getForBuyer(buyerId: string, id: string): Promise<GearOrderDto> {
    const row = await this.prisma.gearOrder.findUnique({ where: { id }, include: gearOrderInclude });
    if (!row || row.buyerId !== buyerId) throw notFound('Order not found');
    return toGearOrderDto(row, 'buyer');
  }

  async getForSeller(sellerId: string, id: string): Promise<GearOrderDto> {
    const row = await this.prisma.gearOrder.findUnique({ where: { id }, include: gearOrderInclude });
    if (!row || row.sellerId !== sellerId) throw notFound('Order not found');
    return toGearOrderDto(row, 'seller');
  }

  /* ───────────── Internals ───────────── */

  private async cancel(o: GearOrder, by: 'buyer' | 'seller', reason: string): Promise<void> {
    if (o.status !== 'PLACED' && o.status !== 'CONFIRMED') {
      throw conflict('not_cancellable', o.status === 'SHIPPED' ? 'This order has already been shipped' : 'This order can no longer be cancelled');
    }
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.gearOrder.updateMany({ where: { id: o.id, status: o.status }, data: { status: 'CANCELLED', cancelledBy: by, cancelReason: reason, cancelledAt: new Date() } });
      if (moved.count === 0) throw conflict('order_changed', 'This order changed in the meantime. Refresh and try again.');
      if (o.productId) await tx.gearProduct.updateMany({ where: { id: o.productId }, data: { stock: { increment: o.quantity } } });
    });
  }

  private async move(o: GearOrder, from: GearOrderStatus[], data: Prisma.GearOrderUpdateManyMutationInput, verb: string): Promise<void> {
    if (!from.includes(o.status)) throw conflict('invalid_step', `An order that is ${o.status.toLowerCase()} cannot be marked ${verb}`);
    const moved = await this.prisma.gearOrder.updateMany({ where: { id: o.id, status: o.status }, data });
    if (moved.count === 0) throw conflict('order_changed', 'This order changed in the meantime. Refresh and try again.');
  }

  private async sellerOrder(sellerId: string, id: string): Promise<GearOrder> {
    const o = await this.prisma.gearOrder.findUnique({ where: { id } });
    if (!o || o.sellerId !== sellerId) throw notFound('Order not found');
    return o;
  }

  private tellBuyer(o: GearOrder, text: string): Promise<void> {
    return this.notifications.notify({ userId: o.buyerId, type: 'ORDER', text, target: { kind: 'gearOrder', id: o.id }, force: true });
  }

  private async dto(id: string, viewer: 'buyer' | 'seller'): Promise<GearOrderDto> {
    return toGearOrderDto(await this.prisma.gearOrder.findUniqueOrThrow({ where: { id }, include: gearOrderInclude }), viewer);
  }
}
