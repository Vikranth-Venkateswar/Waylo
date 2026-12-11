import type { LatLng } from '../types/models';
import { haversineKm } from './geo';

/** A start point or destination the rider chose. `name` is what the ride shows. */
export interface Place {
  name: string;
  address: string;
  coord: LatLng;
}

/** The parts of an on-device geocoder answer this app uses (expo-location's LocationGeocodedAddress). */
export interface AddressParts {
  name?: string | null;
  street?: string | null;
  streetNumber?: string | null;
  district?: string | null;
  city?: string | null;
  subregion?: string | null;
  region?: string | null;
  country?: string | null;
}

const MAX_NAME = 120;
const clean = (s?: string | null) => (s ?? '').trim();
/** A bare house number ("12", "12B", "12-14") is not a useful place name. */
const isBareNumber = (s: string) => /^[\d\s/-]+[a-z]?$/i.test(s);
/** A Google Plus Code ("9MCF+3F2"), which Android's geocoder can return as the name. */
const isPlusCode = (s: string) => /^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{0,3}\b/i.test(s);
const isUseful = (s: string) => !!s && !isBareNumber(s) && !isPlusCode(s);

/**
 * Turns a geocoder answer into a short name and a one-line address, without
 * repeating parts ("Munnar, Munnar"). `fallback` (usually what the rider typed)
 * is used when the geocoder gave no usable name.
 */
export function describePlace(parts: AddressParts | null | undefined, fallback: string): { name: string; address: string } {
  const p = parts ?? {};
  const candidates = [p.name, p.district, p.city, p.subregion, p.region].map(clean).filter(isUseful);
  // If what the rider typed is one of the parts ("Nandi Hills"), that is the name they mean.
  const typed = clean(fallback).toLowerCase();
  const matched = typed ? candidates.find((c) => c.toLowerCase() === typed) : undefined;
  const name = (matched || candidates[0] || clean(fallback) || 'Selected place').slice(0, MAX_NAME);
  const street = isPlusCode(clean(p.street)) ? '' : [clean(p.streetNumber), clean(p.street)].filter(Boolean).join(' ');
  const seen = new Set([name.toLowerCase()]);
  const address = [street, p.district, p.city, p.region, p.country]
    .map(clean)
    .filter((s) => {
      if (!s || seen.has(s.toLowerCase())) return false;
      seen.add(s.toLowerCase());
      return true;
    })
    .join(', ');
  return { name, address };
}

/**
 * A search result: titled with what the rider typed (up to the first comma),
 * with the address the geocoder actually found underneath, so a wrong match is
 * easy to spot before choosing it.
 */
export function describeSearchResult(parts: AddressParts | null | undefined, query: string): { name: string; address: string } {
  const found = describePlace(parts, query);
  const typed = clean(query).split(',')[0].trim();
  // Same place name as the geocoder's: use its capitalisation ("nandi hills" → "Nandi Hills").
  const name = (typed && typed.toLowerCase() !== found.name.toLowerCase() ? typed : found.name).slice(0, MAX_NAME);
  // Skip parts already said: the title, or text contained in an earlier part
  // (Android can return the street both on its own and inside the name).
  const kept: string[] = [];
  for (const s of [found.name, ...found.address.split(', ')]) {
    const low = s.toLowerCase();
    if (s && low !== name.toLowerCase() && !kept.some((k) => k.toLowerCase().includes(low))) kept.push(s);
  }
  const address = kept.join(', ');
  return { name, address };
}

/** Drops results that point at practically the same spot (within ~100 m). */
export function uniquePlaces(places: Place[]): Place[] {
  const kept: Place[] = [];
  for (const pl of places) if (!kept.some((k) => haversineKm(k.coord, pl.coord) < 0.1)) kept.push(pl);
  return kept;
}
