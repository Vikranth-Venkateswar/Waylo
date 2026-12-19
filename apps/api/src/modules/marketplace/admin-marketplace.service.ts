import { Injectable } from '@nestjs/common';
import { createdAtCursorOf, createdAtCursorWhere, toPage } from '../../common/http/pagination.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuditService } from '../admin/audit.service.js';
import { notFound } from './errors.js';
import type { AdminListingsQuery, ListingKind } from './marketplace.schemas.js';

export interface AdminListingDto {
  id: string;
  kind: ListingKind;
  name: string;
  image: string | null;
  place: string;
  priceMinor: number;
  partner: { id: string; businessName: string | null; username: string } | null;
  isSample: boolean;
  published: boolean;
  hidden: boolean;
  hiddenReason: string | null;
  hiddenAt: string | null;
  createdAt: string;
}

interface Row {
  id: string;
  name: string;
  imageUrls: string[];
  isSample: boolean;
  published: boolean;
  hiddenAt: Date | null;
  hiddenReason: string | null;
  createdAt: Date;
  owner: { id: string; username: string; partnerProfile: { businessName: string } | null } | null;
}

const ownerSelect = { select: { id: true, username: true, partnerProfile: { select: { businessName: true } } } } as const;

function toDto(kind: ListingKind, r: Row, place: string, priceMinor: number): AdminListingDto {
  return {
    id: r.id,
    kind,
    name: r.name,
    image: r.imageUrls[0] ?? null,
    place,
    priceMinor,
    partner: r.owner ? { id: r.owner.id, businessName: r.owner.partnerProfile?.businessName ?? null, username: r.owner.username } : null,
    isSample: r.isSample,
    published: r.published,
    hidden: r.hiddenAt !== null,
    hiddenReason: r.hiddenReason,
    hiddenAt: r.hiddenAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

/** Staff oversight of partner listings: a listing goes live without review, and staff can take it down. */
@Injectable()
export class AdminMarketplaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(q: AdminListingsQuery) {
    const where = {
      ...(q.hidden === 'true' ? { hiddenAt: { not: null } } : q.hidden === 'false' ? { hiddenAt: null } : {}),
      ...(q.owned === 'true' ? { ownerId: { not: null } } : q.owned === 'false' ? { ownerId: null } : {}),
      AND: [createdAtCursorWhere(q.cursor), q.q ? { name: { contains: q.q, mode: 'insensitive' as const } } : {}],
    };
    const args = { where, orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }], take: q.limit + 1, include: { owner: ownerSelect } };
    if (q.kind === 'stays') return toPage(await this.prisma.stay.findMany(args), q.limit, createdAtCursorOf, (r) => toDto('stays', r, `${r.locationName}, ${r.city}`, r.priceFromMinor));
    if (q.kind === 'gear') return toPage(await this.prisma.gearProduct.findMany(args), q.limit, createdAtCursorOf, (r) => toDto('gear', r, r.brand, r.priceMinor));
    return toPage(await this.prisma.experience.findMany(args), q.limit, createdAtCursorOf, (r) => toDto('experiences', r, `${r.locationName}, ${r.city}`, r.priceMinor));
  }

  async setHidden(adminId: string, kind: ListingKind, id: string, hide: boolean, reason: string | undefined, ip?: string): Promise<{ id: string; hidden: boolean }> {
    const data = hide ? { hiddenAt: new Date(), hiddenReason: reason ?? null } : { hiddenAt: null, hiddenReason: null };
    const result =
      kind === 'stays'
        ? await this.prisma.stay.updateMany({ where: { id }, data })
        : kind === 'gear'
          ? await this.prisma.gearProduct.updateMany({ where: { id }, data })
          : await this.prisma.experience.updateMany({ where: { id }, data });
    if (result.count === 0) throw notFound('Listing not found');
    await this.audit.log(adminId, hide ? 'marketplace.listing.hide' : 'marketplace.listing.unhide', { type: kind, id }, reason ? { reason } : undefined, ip);
    return { id, hidden: hide };
  }
}
