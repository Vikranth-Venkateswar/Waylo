import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Experience, GearProduct, Stay } from '../../generated/prisma/client.js';
import { parseSchedule, toExperienceDto, toGearDto, toStayDto } from './explore.mappers.js';
import { experienceListQuerySchema, gearListQuerySchema, stayListQuerySchema } from './explore.schemas.js';
import { ExploreService } from './explore.service.js';

const t0 = new Date('2026-12-11T09:00:00.000Z');

const stay: Stay = {
  id: '019b0000-0000-7000-8000-000000000001',
  name: 'Misty Hills Retreat',
  type: 'GLAMPING',
  tier: 'COLLECTION',
  city: 'Munnar',
  region: 'Kerala',
  locationName: 'Chithirapuram, Munnar',
  lat: 10.05,
  lng: 77.06,
  description: 'Tents above the tea estates.',
  priceFromMinor: 650_000,
  currency: 'INR',
  amenities: ['Breakfast', 'Bonfire'],
  imageUrls: ['https://cdn.example/a.jpg'],
  rating: 4.6,
  reviewCount: 128,
  hostName: 'Misty Hills',
  units: 4,
  maxGuestsPerUnit: 2,
  checkInTime: '12:00',
  checkOutTime: '11:00',
  ownerId: null,
  hiddenAt: null,
  hiddenReason: null,
  isSample: true,
  published: true,
  createdAt: t0,
  updatedAt: t0,
};

const gear: GearProduct = {
  id: '019b0000-0000-7000-8000-000000000002',
  name: 'Rain shell',
  brand: 'Roadline',
  category: 'RAIN_THERMAL',
  priceMinor: 349_900,
  mrpMinor: 299_900,
  currency: 'INR',
  description: '',
  highlights: ['Packable'],
  imageUrls: [],
  sellerName: 'Roadline',
  isWayloBrand: false,
  rating: null,
  reviewCount: 0,
  stock: 5,
  shippingMinor: 0,
  ownerId: null,
  hiddenAt: null,
  hiddenReason: null,
  isSample: true,
  published: true,
  createdAt: t0,
  updatedAt: t0,
};

const experience: Experience = {
  id: '019b0000-0000-7000-8000-000000000003',
  name: 'Bir tandem paragliding',
  category: 'ADVENTURE',
  city: 'Bir',
  region: 'Himachal Pradesh',
  locationName: 'Billing take-off',
  lat: null,
  lng: null,
  description: '',
  priceMinor: 300_000,
  currency: 'INR',
  durationMinutes: 30,
  imageUrls: [],
  included: ['Pilot'],
  requirements: ['Under 100 kg'],
  operatorName: 'Sky Club',
  operatorVerified: true,
  cancellationPolicy: 'Free cancellation up to 24 hours before.',
  rating: 4.9,
  reviewCount: 40,
  schedule: [{ date: '2027-01-02', times: ['10:00', '09:00'] }, { date: 'bad' }, { date: '2026-12-30', times: ['9am', '11:30'] }],
  capacity: 8,
  ownerId: null,
  hiddenAt: null,
  hiddenReason: null,
  isSample: true,
  published: true,
  createdAt: t0,
  updatedAt: t0,
};

describe('explore mappers', () => {
  it('maps a stay with lowercase enums; a sample is not bookable', () => {
    expect(toStayDto(stay)).toMatchObject({ type: 'glamping', tier: 'collection', images: ['https://cdn.example/a.jpg'], isSample: true, bookable: false });
    expect(toStayDto({ ...stay, tier: null }).tier).toBeNull();
    expect(toStayDto(stay)).not.toHaveProperty('imageUrls');
    expect(toStayDto(stay)).not.toHaveProperty('published');
  });

  it('maps gear: snake_case category, MRP only when above the price, samples not purchasable', () => {
    const dto = toGearDto(gear);
    expect(dto).toMatchObject({ category: 'rain_thermal', mrpMinor: null, purchasable: false });
    expect(toGearDto({ ...gear, mrpMinor: 399_900 }).mrpMinor).toBe(399_900);
  });

  it('maps an experience with operator and a cleaned schedule', () => {
    const dto = toExperienceDto(experience);
    expect(dto).toMatchObject({ category: 'adventure', operator: { name: 'Sky Club', verified: true }, bookable: false });
    expect(dto.schedule).toEqual([
      { date: '2026-12-30', times: ['11:30'] },
      { date: '2027-01-02', times: ['09:00', '10:00'] },
    ]);
  });

  it('makes only live partner listings bookable, never samples or hidden ones', () => {
    const owned = { ownerId: '019b0000-0000-7000-8000-0000000000aa', isSample: false };
    expect(toStayDto({ ...stay, ...owned }).bookable).toBe(true);
    expect(toStayDto({ ...stay, ...owned, hiddenAt: t0 }).bookable).toBe(false);
    expect(toStayDto({ ...stay, ...owned, published: false }).bookable).toBe(false);
    expect(toExperienceDto({ ...experience, ...owned }).bookable).toBe(true);
    expect(toGearDto({ ...gear, ...owned }).purchasable).toBe(true);
    expect(toGearDto({ ...gear, ...owned, stock: 0 }).purchasable).toBe(false);
  });

  it('treats a malformed schedule as empty', () => {
    expect(parseSchedule(null)).toEqual([]);
    expect(parseSchedule({ date: '2027-01-01' })).toEqual([]);
  });
});

describe('explore query schemas', () => {
  it('accepts lowercase snake enums and rejects others', () => {
    expect(gearListQuerySchema.parse({ category: 'rain_thermal' }).category).toBe('rain_thermal');
    expect(gearListQuerySchema.safeParse({ category: 'RAIN_THERMAL' }).success).toBe(false);
    expect(stayListQuerySchema.safeParse({ type: 'castle' }).success).toBe(false);
    expect(experienceListQuerySchema.parse({}).limit).toBe(20);
  });
});

function serviceWith(rows: { stay?: Stay[]; gear?: GearProduct[]; experience?: Experience[] }) {
  const prisma = {
    stay: { findMany: vi.fn().mockResolvedValue(rows.stay ?? []), findFirst: vi.fn().mockResolvedValue(rows.stay?.[0] ?? null) },
    gearProduct: { findMany: vi.fn().mockResolvedValue(rows.gear ?? []), findFirst: vi.fn().mockResolvedValue(rows.gear?.[0] ?? null) },
    experience: { findMany: vi.fn().mockResolvedValue(rows.experience ?? []), findFirst: vi.fn().mockResolvedValue(rows.experience?.[0] ?? null) },
  };
  return { prisma, service: new ExploreService(prisma as never) };
}

describe('ExploreService', () => {
  it('lists only visible rows, filtered by type and search, one extra for the cursor', async () => {
    const { prisma, service } = serviceWith({ stay: [stay] });
    const page = await service.stays(stayListQuerySchema.parse({ type: 'glamping', q: 'munnar', limit: '5' }));
    const args = prisma.stay.findMany.mock.calls[0]![0];
    expect(args.where).toMatchObject({ published: true, hiddenAt: null, type: 'GLAMPING' });
    expect(args.where.OR).toEqual([{ ownerId: null }, { owner: { status: 'ACTIVE' } }]);
    expect(args.where.AND[1].OR).toHaveLength(4);
    expect(args.take).toBe(6);
    expect(page).toEqual({ items: [toStayDto(stay)], nextCursor: null });
  });

  it('returns a cursor when there are more rows', async () => {
    const { service } = serviceWith({ gear: [gear, { ...gear, id: '019b0000-0000-7000-8000-000000000009' }] });
    const page = await service.gear(gearListQuerySchema.parse({ limit: 1, category: 'rain_thermal' }));
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toEqual(expect.any(String));
  });

  it('maps experience categories to the database enum', async () => {
    const { prisma, service } = serviceWith({ experience: [experience] });
    await service.experiences(experienceListQuerySchema.parse({ category: 'water' }));
    expect(prisma.experience.findMany.mock.calls[0]![0].where).toMatchObject({ published: true, category: 'WATER' });
  });

  it('404s for a missing or unpublished listing', async () => {
    const { prisma, service } = serviceWith({});
    await expect(service.stay(stay.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.gearProduct(gear.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.experience(experience.id)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.stay.findFirst.mock.calls[0]![0].where).toMatchObject({ id: stay.id, published: true, hiddenAt: null });
  });
});
