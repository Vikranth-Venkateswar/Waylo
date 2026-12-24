import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bed, CalendarClock, Clock, Eye, MapPin, Package, Star, TriangleAlert, Truck, Users } from 'lucide-react';
import { type FocusEvent, type FormEvent, type ReactNode, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { get, patch, post } from '../api';
import { duration as fmtDuration, inr, minorToRupees, rupeesToMinor, todayIst } from '../format';
import {
  type AnyListing,
  EXPERIENCE_CATEGORIES,
  type ExperienceCategory,
  enumLabel,
  GEAR_CATEGORIES,
  type GearCategory,
  type ListingKind,
  type OwnExperience,
  type OwnGear,
  type OwnStay,
  type PartnerProfile,
  type ScheduleDay,
  STAY_TYPES,
  type StayType,
} from '../types';
import { APP_NAME, BackLink, Button, Callout, ChipsInput, Cover, cx, ErrorBox, errorText, Field, PageHeader, QueryState, Select, Skeleton, Spinner, useToast } from '../ui';
import { isKind, KINDS, StatusPill } from './Listings';
import { PhotosField, type PhotosState, usePhotos } from './Photos';
import { ScheduleEditor, scheduleProblem } from './Schedule';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MIN_PRICE = 100; // ₹1
const MAX_PRICE = 100_000_000; // ₹10,00,000

type Errors = Record<string, string | undefined>;

/* ───────────── Validation helpers (mirror the API's limits) ───────────── */

const len = (v: string, min: number, max: number, what = 'This') => {
  const n = v.trim().length;
  if (n < min) return min <= 1 ? `${what} is required.` : `At least ${min} characters.`;
  if (n > max) return `At most ${max} characters.`;
  return undefined;
};

function price(v: string, required = true): { minor: number | null; error?: string } {
  if (!v.trim()) return required ? { minor: null, error: 'Enter a price.' } : { minor: null };
  const minor = rupeesToMinor(v);
  if (minor === null) return { minor: null, error: 'Enter an amount in rupees, like 2500 or 2499.50.' };
  if (minor < MIN_PRICE || minor > MAX_PRICE) return { minor, error: 'Between ₹1 and ₹10,00,000.' };
  return { minor };
}

function int(v: string, min: number, max: number): { n: number | null; error?: string } {
  if (!/^\d+$/.test(v.trim())) return { n: null, error: 'Enter a whole number.' };
  const n = Number.parseInt(v, 10);
  if (n < min || n > max) return { n, error: `Between ${min.toLocaleString('en-IN')} and ${max.toLocaleString('en-IN')}.` };
  return { n };
}

const digits = (v: string) => v.replace(/\D/g, '');
const money = (v: string) => v.replace(/[^\d.]/g, '');
const clean = (e: Errors) => Object.fromEntries(Object.entries(e).filter(([, v]) => v)) as Errors;

/* ───────────── Shared shell ───────────── */

interface Ctx {
  kind: ListingKind;
  existing?: AnyListing;
}

/** Sends the form, then returns to the list. */
function useSave({ kind, existing }: Ctx) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      if (existing) await patch(`/partner/${kind}/${existing.id}`, body);
      else await post(`/partner/${kind}`, body);
      await qc.invalidateQueries();
      toast(existing ? 'Changes saved' : body.published ? 'Listed: it is on Explore now' : 'Saved as unpublished', 'ok');
      navigate(`/listings/${kind}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, error };
}

/**
 * Inline validation: a field shows its error once it has been left (blur) or
 * after a save attempt. Fields are identified by their `name` attribute.
 */
function useValidation(errors: Errors) {
  const [tried, setTried] = useState(false);
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const onBlurCapture = (e: FocusEvent<HTMLFormElement>) => {
    const name = (e.target as unknown as { name?: unknown }).name;
    if (typeof name !== 'string') return;
    if (!name) return;
    const key = name === 'hours' || name === 'minutes' ? 'duration' : name;
    if (!touched.has(key)) setTouched((s) => new Set(s).add(key));
  };
  const shown: Errors = tried ? errors : Object.fromEntries(Object.entries(errors).filter(([k]) => touched.has(k)));
  const attempt = (): boolean => {
    setTried(true);
    const ok = Object.keys(errors).length === 0;
    if (!ok) {
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>('[aria-invalid="true"]');
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el?.focus({ preventScroll: true });
      });
    }
    return ok;
  };
  return { e: shown, onBlurCapture, attempt, count: Object.keys(errors).filter((k) => k !== 'photos').length, tried };
}

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={id} className="card scroll-mt-24">
      <div className="flex items-start gap-3.5 border-b border-line px-5 py-4 sm:px-6 sm:py-5">
        <span className="step-num grad-tile size-8 rounded-xl font-display text-[14px] font-extrabold" aria-hidden />
        <div className="grid min-w-0 gap-0.5">
          <h2 className="text-[17px] leading-snug font-bold">{title}</h2>
          {description && <p className="text-[13px] text-ink-3">{description}</p>}
        </div>
      </div>
      <div className="grid gap-5 p-5 sm:p-6">{children}</div>
    </section>
  );
}

interface PreviewData {
  name: string;
  priceText: string;
  unit: string;
  place: string;
  tag: string;
  facts: { icon: typeof Bed; text: string; warn?: boolean }[];
  extra?: ReactNode;
}

/** A listing card the way guests see it on Explore, updated as you type. */
function GuestPreview({ kind, photos, d, published }: { kind: ListingKind; photos: PhotosState; d: PreviewData; published: boolean }) {
  const me = useQuery({ queryKey: ['/partner/me'], queryFn: () => get<{ profile: PartnerProfile | null }>('/partner/me') });
  const host = me.data?.profile?.businessName ?? 'Your business';
  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-ink-3 uppercase">
          <Eye className="size-3.5" aria-hidden /> How guests will see it
        </div>
        <span className={cx('text-xs font-medium', published ? 'text-good' : 'text-ink-3')}>{published ? 'Will be live' : 'Draft'}</span>
      </div>
      <div className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
        <div className="relative aspect-[4/3] bg-surface-2">
          <Cover src={photos.cover} className="h-full w-full" />
          {!photos.cover && <span className="absolute inset-0 grid place-items-center text-xs text-ink-3">Your cover photo shows here</span>}
          <span className="absolute top-3 left-3 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-semibold text-navy shadow-sm">{d.tag}</span>
          {photos.items.length > 1 && (
            <span className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1" aria-hidden>
              {photos.items.slice(0, 5).map((p, i) => (
                <span key={p.key} className={cx('size-1.5 rounded-full', i === 0 ? 'bg-white' : 'bg-white/55')} />
              ))}
            </span>
          )}
        </div>
        <div className="grid gap-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className={cx('text-[15px] leading-snug font-semibold [overflow-wrap:anywhere]', !d.name && 'text-ink-3')}>{d.name || `Your ${KINDS[kind].one} name`}</div>
            <span className="flex shrink-0 items-center gap-1 text-[12.5px] text-ink-2">
              <Star className="size-3.5 fill-current text-warn-dot" aria-hidden /> New
            </span>
          </div>
          {d.place && (
            <div className="flex items-center gap-1 text-[12.5px] text-ink-3">
              {kind === 'gear' ? <Package className="size-3.5 shrink-0" aria-hidden /> : <MapPin className="size-3.5 shrink-0" aria-hidden />}
              <span className="truncate">{d.place}</span>
            </div>
          )}
          {d.facts.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {d.facts.map((f) => (
                <li key={f.text} className={cx('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs', f.warn ? 'bg-warn-soft text-warn' : 'bg-surface-2 text-ink-2')}>
                  <f.icon className="size-3.5" aria-hidden /> {f.text}
                </li>
              ))}
            </ul>
          )}
          {d.extra}
          <div className="mt-1 flex items-end justify-between gap-2 border-t border-line pt-3">
            <div>
              <span className="figure text-[20px]">{d.priceText || '₹—'}</span> <span className="text-xs text-ink-3">{d.unit}</span>
            </div>
            <span className="text-[11px] text-ink-3">by {host}</span>
          </div>
        </div>
      </div>
      <p className="text-xs text-ink-3">A simplified preview. Guests see the full description and details when they open the listing in the {APP_NAME} app.</p>
    </div>
  );
}

function FormShell({
  ctx,
  onSubmit,
  busy,
  error,
  photos,
  published,
  setPublished,
  children,
  v,
  preview,
}: {
  ctx: Ctx;
  onSubmit: () => void;
  busy: boolean;
  error: string | null;
  photos: PhotosState;
  published: boolean;
  setPublished: (v: boolean) => void;
  children: ReactNode;
  v: ReturnType<typeof useValidation>;
  preview: PreviewData;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  const problems = v.tried && v.count > 0;
  return (
    <form className="form-steps grid gap-6" onSubmit={submit} onBlurCapture={v.onBlurCapture} noValidate>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 gap-6">
          {children}
          <Section id="photos" title="Photos" description="Show guests what to expect. The first photo is the cover on Explore.">
            <PhotosField photos={photos} />
          </Section>
          <Section id="visibility" title="Visibility">
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line p-4 transition-colors hover:border-[color-mix(in_srgb,var(--brand)_35%,var(--line))] hover:bg-surface-2 has-[:checked]:border-[color-mix(in_srgb,var(--brand)_45%,var(--line))] has-[:checked]:bg-brand-soft">
              <input type="checkbox" className="mt-0.5 shrink-0" checked={published} onChange={(e) => setPublished(e.target.checked)} />
              <span className="grid gap-0.5">
                <strong className="text-[14px] font-semibold">Published</strong>
                <span className="text-[13px] text-ink-3">
                  Shown on {APP_NAME} Explore and open for {ctx.kind === 'gear' ? 'orders' : 'bookings'}. Untick to keep it as a draft.
                </span>
              </span>
            </label>
            {ctx.existing?.hidden && (
              <Callout tone="bad">
                <strong>Hidden by {APP_NAME}:</strong> {ctx.existing.hiddenReason || 'No reason given.'} It stays off Explore even when published.
              </Callout>
            )}
          </Section>
        </div>
        <aside className="hidden xl:sticky xl:top-24 xl:block">
          {/* Jump to a section */}
          <nav aria-label="Form sections" className="card mb-5 grid gap-0.5 p-2">
            {(
              [
                ['about', 'Details'],
                ['pricing', 'Price'],
                ...(ctx.kind === 'experiences' ? ([['schedule', 'Dates and times']] as const) : []),
                ['photos', 'Photos'],
                ['visibility', 'Visibility'],
              ] as const
            ).map(([href, label]) => (
              <a
                key={href}
                href={`#${href}`}
                onClick={(ev) => {
                  ev.preventDefault();
                  document.getElementById(href)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="rounded-xl px-3 py-2 text-[13px] font-medium text-ink-2 no-underline hover:bg-surface-2 hover:text-ink">
                {label}
              </a>
            ))}
          </nav>
          <GuestPreview kind={ctx.kind} photos={photos} d={preview} published={published} />
        </aside>
      </div>

      <details className="card xl:hidden">
        <summary className="min-h-12 cursor-pointer rounded-card px-5 py-3.5 text-[13.5px] font-semibold">Preview how guests will see it</summary>
        <div className="border-t border-line p-4">
          <GuestPreview kind={ctx.kind} photos={photos} d={preview} published={published} />
        </div>
      </details>

      {error && <ErrorBox>{error}</ErrorBox>}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface/90 px-4 py-3 shadow-[0_-12px_30px_-20px_rgba(11,21,48,0.35)] backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="min-w-0 text-[13px]">
          {problems ? (
            <span className="flex items-center gap-1.5 font-medium text-bad" role="alert">
              <TriangleAlert className="size-4 shrink-0" aria-hidden /> {v.count === 1 ? '1 field needs attention' : `${v.count} fields need attention`}. Check the messages above.
            </span>
          ) : photos.failed ? (
            <span className="text-bad">Some photos did not upload. Retry or remove them.</span>
          ) : (
            <span className="text-ink-3">{published ? 'Goes live on Explore when saved' : 'Saved as a draft, hidden from guests'}</span>
          )}
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <Link className="btn btn-ghost max-sm:flex-1" to={`/listings/${ctx.kind}`}>
            Cancel
          </Link>
          <Button type="submit" kind="primary" className="max-sm:flex-[2]" disabled={busy || photos.uploading}>
            {(busy || photos.uploading) && <Spinner />}
            {photos.uploading ? 'Uploading photos…' : busy ? 'Saving…' : ctx.existing ? 'Save changes' : 'Create listing'}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** City, region and place name, shared by stays and experiences. */
function PlaceFields({ f, set, errors }: { f: { city: string; region: string; locationName: string }; set: (k: 'city' | 'region' | 'locationName', v: string) => void; errors: Errors }) {
  return (
    <div className="grid gap-5 sm:grid-cols-3">
      <Field label="City or town" error={errors.city}>
        <input name="city" value={f.city} onChange={(e) => set('city', e.target.value)} maxLength={80} aria-invalid={!!errors.city} placeholder="Manali" />
      </Field>
      <Field label="State or region" error={errors.region}>
        <input name="region" value={f.region} onChange={(e) => set('region', e.target.value)} maxLength={80} aria-invalid={!!errors.region} placeholder="Himachal Pradesh" />
      </Field>
      <Field label="Location name" hint="Area, road or landmark guests will recognise." error={errors.locationName}>
        <input name="locationName" value={f.locationName} onChange={(e) => set('locationName', e.target.value)} maxLength={160} aria-invalid={!!errors.locationName} placeholder="Old Manali Road" />
      </Field>
    </div>
  );
}

const placeErrors = (f: { city: string; region: string; locationName: string }): Errors => ({
  city: len(f.city, 2, 80),
  region: len(f.region, 2, 80),
  locationName: len(f.locationName, 2, 160),
});

const place = (f: { city: string; region: string }) => [f.city.trim(), f.region.trim()].filter(Boolean).join(', ');
const priceText = (v: string) => {
  const m = rupeesToMinor(v);
  return m === null ? '' : inr(m);
};

/* ───────────── Stay ───────────── */

function StayForm({ ctx }: { ctx: Ctx }) {
  const s = ctx.existing as OwnStay | undefined;
  const [f, setF] = useState({
    name: s?.name ?? '',
    type: (s?.type ?? 'homestay') as StayType,
    city: s?.city ?? '',
    region: s?.region ?? '',
    locationName: s?.locationName ?? '',
    description: s?.description ?? '',
    price: minorToRupees(s?.priceFromMinor),
    amenities: s?.amenities ?? [],
    units: s ? String(s.units) : '1',
    maxGuests: s ? String(s.maxGuestsPerUnit) : '2',
    checkIn: s?.checkInTime ?? '12:00',
    checkOut: s?.checkOutTime ?? '11:00',
  });
  const [published, setPublished] = useState(s?.published ?? true);
  const photos = usePhotos(s?.images ?? []);
  const { save, busy, error } = useSave(ctx);
  const set = (k: keyof typeof f, v: unknown) => setF((x) => ({ ...x, [k]: v }));

  const p = price(f.price);
  const units = int(f.units, 1, 500);
  const guests = int(f.maxGuests, 1, 30);
  const errors = clean({
    name: len(f.name, 2, 120),
    ...placeErrors(f),
    description: len(f.description, 0, 5000),
    price: p.error,
    units: units.error,
    maxGuests: guests.error,
    checkIn: TIME_RE.test(f.checkIn) ? undefined : 'Use a time like 12:00.',
    checkOut: TIME_RE.test(f.checkOut) ? undefined : 'Use a time like 11:00.',
    photos: photos.failed ? 'x' : undefined,
  });
  const v = useValidation(errors);
  const e = v.e;

  const submit = () => {
    if (!v.attempt()) return;
    void save({
      name: f.name.trim(),
      type: f.type,
      city: f.city.trim(),
      region: f.region.trim(),
      locationName: f.locationName.trim(),
      description: f.description.trim(),
      priceFromMinor: p.minor,
      amenities: f.amenities,
      units: units.n,
      maxGuestsPerUnit: guests.n,
      checkInTime: f.checkIn,
      checkOutTime: f.checkOut,
      photos: photos.payload,
      published,
    });
  };

  const preview: PreviewData = {
    name: f.name.trim(),
    priceText: priceText(f.price),
    unit: '/ room / night',
    place: place(f),
    tag: enumLabel(f.type),
    facts: [
      { icon: Bed, text: `${units.n ?? '—'} ${units.n === 1 ? 'room' : 'rooms'}` },
      { icon: Users, text: `Up to ${guests.n ?? '—'} per room` },
      { icon: Clock, text: `Check-in ${f.checkIn}` },
    ],
    extra: f.amenities.length ? <div className="text-xs text-ink-3">{f.amenities.slice(0, 4).join(' · ')}{f.amenities.length > 4 ? ` · +${f.amenities.length - 4} more` : ''}</div> : undefined,
  };

  return (
    <FormShell ctx={ctx} onSubmit={submit} busy={busy} error={error} photos={photos} published={published} setPublished={setPublished} v={v} preview={preview}>
      <Section id="about" title="About the stay" description="The basics guests use to find and choose your place.">
        <div className="grid gap-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Field label="Name" error={e.name}>
            <input name="name" value={f.name} onChange={(ev) => set('name', ev.target.value)} maxLength={120} autoFocus={!s} aria-invalid={!!e.name} placeholder="e.g. Riverside Homestay" />
          </Field>
          <Field label="Type">
            <Select label="Type" value={f.type} onChange={(val) => set('type', val)} options={STAY_TYPES.map((t) => [t, enumLabel(t)] as [StayType, string])} />
          </Field>
        </div>
        <PlaceFields f={f} set={set} errors={e} />
        <Field label="Description" hint={`${f.description.length}/5000`} error={e.description}>
          <textarea name="description" value={f.description} onChange={(ev) => set('description', ev.target.value)} rows={6} maxLength={5000} aria-invalid={!!e.description} placeholder="The rooms, the view, the food, parking for bikes…" />
        </Field>
        <Field label="Amenities" hint="Press Enter after each one. Up to 30.">
          <ChipsInput label="Amenities" value={f.amenities} onChange={(val) => set('amenities', val)} max={30} maxLen={60} placeholder="e.g. Breakfast, Parking, Wi-Fi" />
        </Field>
      </Section>
      <Section id="pricing" title="Rooms and pricing" description={`Guests pay online. You receive the total minus a 10% ${APP_NAME} commission.`}>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Price per room per night (₹)" error={e.price}>
            <input name="price" inputMode="decimal" value={f.price} onChange={(ev) => set('price', money(ev.target.value))} placeholder="2500" aria-invalid={!!e.price} />
          </Field>
          <Field label="Rooms" hint="How many identical rooms you offer." error={e.units}>
            <input name="units" inputMode="numeric" value={f.units} onChange={(ev) => set('units', digits(ev.target.value))} maxLength={3} aria-invalid={!!e.units} />
          </Field>
          <Field label="Guests per room" error={e.maxGuests}>
            <input name="maxGuests" inputMode="numeric" value={f.maxGuests} onChange={(ev) => set('maxGuests', digits(ev.target.value))} maxLength={2} aria-invalid={!!e.maxGuests} />
          </Field>
          <Field label="Check-in from" error={e.checkIn}>
            <input name="checkIn" type="time" value={f.checkIn} onChange={(ev) => set('checkIn', ev.target.value)} aria-invalid={!!e.checkIn} />
          </Field>
          <Field label="Check-out by" error={e.checkOut}>
            <input name="checkOut" type="time" value={f.checkOut} onChange={(ev) => set('checkOut', ev.target.value)} aria-invalid={!!e.checkOut} />
          </Field>
        </div>
      </Section>
    </FormShell>
  );
}

/* ───────────── Gear ───────────── */

function GearForm({ ctx }: { ctx: Ctx }) {
  const g = ctx.existing as OwnGear | undefined;
  const [f, setF] = useState({
    name: g?.name ?? '',
    brand: g?.brand ?? '',
    category: (g?.category ?? 'helmets') as GearCategory,
    price: minorToRupees(g?.priceMinor),
    mrp: minorToRupees(g?.mrpMinor),
    description: g?.description ?? '',
    highlights: g?.highlights ?? [],
    stock: g ? String(g.stock) : '1',
    shipping: g ? minorToRupees(g.shippingMinor) : '0',
  });
  const [published, setPublished] = useState(g?.published ?? true);
  const photos = usePhotos(g?.images ?? []);
  const { save, busy, error } = useSave(ctx);
  const set = (k: keyof typeof f, v: unknown) => setF((x) => ({ ...x, [k]: v }));

  const p = price(f.price);
  const mrp = price(f.mrp, false);
  const stock = int(f.stock, 0, 100_000);
  const ship = f.shipping.trim() === '' ? 0 : rupeesToMinor(f.shipping);
  const errors = clean({
    name: len(f.name, 2, 120),
    brand: len(f.brand, 1, 80, 'Brand'),
    price: p.error,
    mrp: mrp.error,
    description: len(f.description, 0, 5000),
    stock: stock.error,
    shipping: ship === null ? 'Enter an amount in rupees.' : ship > 1_000_000 ? 'At most ₹10,000.' : undefined,
    photos: photos.failed ? 'x' : undefined,
  });
  const v = useValidation(errors);
  const e = v.e;
  const mrpIgnored = mrp.minor !== null && p.minor !== null && !mrp.error && mrp.minor <= p.minor;
  const discount = mrp.minor && p.minor && mrp.minor > p.minor ? Math.round((1 - p.minor / mrp.minor) * 100) : null;

  const submit = () => {
    if (!v.attempt()) return;
    void save({
      name: f.name.trim(),
      brand: f.brand.trim(),
      category: f.category,
      priceMinor: p.minor,
      mrpMinor: mrp.minor,
      description: f.description.trim(),
      highlights: f.highlights,
      stock: stock.n,
      shippingMinor: ship ?? 0,
      photos: photos.payload,
      published,
    });
  };

  const preview: PreviewData = {
    name: f.name.trim(),
    priceText: priceText(f.price),
    unit: '',
    place: [f.brand.trim(), enumLabel(f.category)].filter(Boolean).join(' · '),
    tag: enumLabel(f.category),
    facts: [
      { icon: Package, text: stock.n === 0 ? 'Out of stock' : stock.n !== null ? `${stock.n} in stock` : 'Stock —', warn: stock.n !== null && stock.n <= 2 },
      { icon: Truck, text: ship ? `Delivery ${inr(ship)}` : 'Free delivery' },
    ],
    extra: discount ? (
      <div className="text-xs">
        <span className="text-ink-3 line-through">{inr(mrp.minor)}</span> <span className="font-semibold text-good">{discount}% off</span>
      </div>
    ) : undefined,
  };

  return (
    <FormShell ctx={ctx} onSubmit={submit} busy={busy} error={error} photos={photos} published={published} setPublished={setPublished} v={v} preview={preview}>
      <Callout title="Cash on delivery">The buyer pays you when the parcel arrives. {APP_NAME} does not collect money for gear.</Callout>
      <Section id="about" title="About the product">
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Name" error={e.name}>
            <input name="name" value={f.name} onChange={(ev) => set('name', ev.target.value)} maxLength={120} autoFocus={!g} aria-invalid={!!e.name} placeholder="e.g. Touring helmet" />
          </Field>
          <Field label="Brand" error={e.brand}>
            <input name="brand" value={f.brand} onChange={(ev) => set('brand', ev.target.value)} maxLength={80} aria-invalid={!!e.brand} />
          </Field>
          <Field label="Category">
            <Select label="Category" value={f.category} onChange={(val) => set('category', val)} options={GEAR_CATEGORIES.map((c) => [c, enumLabel(c)] as [GearCategory, string])} />
          </Field>
        </div>
        <Field label="Description" hint={`${f.description.length}/5000`} error={e.description}>
          <textarea name="description" value={f.description} onChange={(ev) => set('description', ev.target.value)} rows={6} maxLength={5000} aria-invalid={!!e.description} />
        </Field>
        <Field label="Highlights" hint="Short selling points, one at a time. Up to 12.">
          <ChipsInput label="Highlights" value={f.highlights} onChange={(val) => set('highlights', val)} max={12} maxLen={160} placeholder="e.g. ISI and DOT certified" />
        </Field>
      </Section>
      <Section id="pricing" title="Price, stock and delivery">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Price (₹)" error={e.price}>
            <input name="price" inputMode="decimal" value={f.price} onChange={(ev) => set('price', money(ev.target.value))} placeholder="4999" aria-invalid={!!e.price} />
          </Field>
          <Field label="MRP (₹), optional" hint={mrpIgnored ? 'Only shown when it is higher than the price.' : 'Shown struck through when higher than the price.'} error={e.mrp}>
            <input name="mrp" inputMode="decimal" value={f.mrp} onChange={(ev) => set('mrp', money(ev.target.value))} aria-invalid={!!e.mrp} />
          </Field>
          <Field label="In stock" hint="Goes down when an order is placed, back up if it is cancelled." error={e.stock}>
            <input name="stock" inputMode="numeric" value={f.stock} onChange={(ev) => set('stock', digits(ev.target.value))} maxLength={6} aria-invalid={!!e.stock} />
          </Field>
          <Field label="Delivery charge per order (₹)" hint="0 for free delivery." error={e.shipping}>
            <input name="shipping" inputMode="decimal" value={f.shipping} onChange={(ev) => set('shipping', money(ev.target.value))} aria-invalid={!!e.shipping} />
          </Field>
        </div>
      </Section>
    </FormShell>
  );
}

/* ───────────── Experience ───────────── */

function ExperienceForm({ ctx }: { ctx: Ctx }) {
  const x = ctx.existing as OwnExperience | undefined;
  const [f, setF] = useState({
    name: x?.name ?? '',
    category: (x?.category ?? 'trekking') as ExperienceCategory,
    city: x?.city ?? '',
    region: x?.region ?? '',
    locationName: x?.locationName ?? '',
    description: x?.description ?? '',
    price: minorToRupees(x?.priceMinor),
    hours: x ? String(Math.floor(x.durationMinutes / 60)) : '3',
    minutes: x ? String(x.durationMinutes % 60) : '0',
    capacity: x ? String(x.capacity) : '10',
    included: x?.included ?? [],
    requirements: x?.requirements ?? [],
    cancellationPolicy: x?.cancellationPolicy ?? '',
  });
  const [schedule, setSchedule] = useState<ScheduleDay[]>(x?.schedule ?? []);
  const [published, setPublished] = useState(x?.published ?? true);
  const photos = usePhotos(x?.images ?? []);
  const { save, busy, error } = useSave(ctx);
  const set = (k: keyof typeof f, v: unknown) => setF((y) => ({ ...y, [k]: v }));

  const p = price(f.price);
  const capacity = int(f.capacity, 1, 1000);
  const hours = Number.parseInt(f.hours || '0', 10);
  const minutes = Number.parseInt(f.minutes || '0', 10);
  const durationMinutes = hours * 60 + minutes;
  const errors = clean({
    name: len(f.name, 2, 120),
    ...placeErrors(f),
    description: len(f.description, 0, 5000),
    price: p.error,
    capacity: capacity.error,
    duration: minutes > 59 ? 'Minutes must be 0–59.' : durationMinutes < 15 ? 'At least 15 minutes.' : durationMinutes > 20_160 ? 'At most 14 days (336 hours).' : undefined,
    cancellationPolicy: len(f.cancellationPolicy, 0, 1000),
    schedule: scheduleProblem(schedule) ?? undefined,
    photos: photos.failed ? 'x' : undefined,
  });
  const v = useValidation(errors);
  const e = v.e;

  const submit = () => {
    if (!v.attempt()) return;
    void save({
      name: f.name.trim(),
      category: f.category,
      city: f.city.trim(),
      region: f.region.trim(),
      locationName: f.locationName.trim(),
      description: f.description.trim(),
      priceMinor: p.minor,
      durationMinutes,
      capacity: capacity.n,
      included: f.included,
      requirements: f.requirements,
      cancellationPolicy: f.cancellationPolicy.trim(),
      schedule,
      photos: photos.payload,
      published,
    });
  };

  const today = todayIst();
  const next = schedule.find((d) => d.date >= today && d.times.length);
  const preview: PreviewData = {
    name: f.name.trim(),
    priceText: priceText(f.price),
    unit: '/ person',
    place: place(f),
    tag: enumLabel(f.category),
    facts: [
      { icon: Clock, text: durationMinutes >= 15 ? fmtDuration(durationMinutes) : 'Duration —' },
      { icon: Users, text: `${capacity.n ?? '—'} seats per slot` },
      { icon: CalendarClock, text: next ? `Next: ${new Date(`${next.date}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' })}, ${next.times[0]}` : 'No dates yet', warn: !next },
    ],
  };

  return (
    <FormShell ctx={ctx} onSubmit={submit} busy={busy} error={error} photos={photos} published={published} setPublished={setPublished} v={v} preview={preview}>
      <Section id="about" title="About the experience" description="What guests will do, where, and what to bring.">
        <div className="grid gap-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Field label="Name" error={e.name}>
            <input name="name" value={f.name} onChange={(ev) => set('name', ev.target.value)} maxLength={120} autoFocus={!x} aria-invalid={!!e.name} placeholder="e.g. Sunrise trek to Hampta Pass" />
          </Field>
          <Field label="Category">
            <Select label="Category" value={f.category} onChange={(val) => set('category', val)} options={EXPERIENCE_CATEGORIES.map((c) => [c, enumLabel(c)] as [ExperienceCategory, string])} />
          </Field>
        </div>
        <PlaceFields f={f} set={set} errors={e} />
        <Field label="Description" hint={`${f.description.length}/5000`} error={e.description}>
          <textarea name="description" value={f.description} onChange={(ev) => set('description', ev.target.value)} rows={6} maxLength={5000} aria-invalid={!!e.description} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="What's included" hint="One at a time. Up to 20.">
            <ChipsInput label="What's included" value={f.included} onChange={(val) => set('included', val)} max={20} maxLen={160} placeholder="e.g. Trained guide, Lunch" />
          </Field>
          <Field label="What guests need" hint="One at a time. Up to 20.">
            <ChipsInput label="Requirements" value={f.requirements} onChange={(val) => set('requirements', val)} max={20} maxLen={160} placeholder="e.g. Trekking shoes, Age 12+" />
          </Field>
        </div>
        <Field label="Cancellation policy" hint={`Shown to guests. Guests always get a full refund up to 24 hours before the start, and you can always cancel with a full refund. ${f.cancellationPolicy.length}/1000`} error={e.cancellationPolicy}>
          <textarea name="cancellationPolicy" value={f.cancellationPolicy} onChange={(ev) => set('cancellationPolicy', ev.target.value)} rows={3} maxLength={1000} aria-invalid={!!e.cancellationPolicy} />
        </Field>
      </Section>
      <Section id="pricing" title="Price, duration and group size" description={`Guests pay online. You receive the total minus a 10% ${APP_NAME} commission.`}>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Price per person (₹)" error={e.price}>
            <input name="price" inputMode="decimal" value={f.price} onChange={(ev) => set('price', money(ev.target.value))} placeholder="1500" aria-invalid={!!e.price} />
          </Field>
          <Field label="Duration" error={e.duration}>
            <span className="flex items-center gap-2">
              <input name="hours" inputMode="numeric" value={f.hours} onChange={(ev) => set('hours', digits(ev.target.value))} maxLength={3} aria-label="Hours" className="!w-16" aria-invalid={!!e.duration} />
              <span className="text-ink-3">h</span>
              <input name="minutes" inputMode="numeric" value={f.minutes} onChange={(ev) => set('minutes', digits(ev.target.value))} maxLength={2} aria-label="Minutes" className="!w-16" aria-invalid={!!e.duration} />
              <span className="text-ink-3">min</span>
            </span>
          </Field>
          <Field label="Seats per time slot" error={e.capacity}>
            <input name="capacity" inputMode="numeric" value={f.capacity} onChange={(ev) => set('capacity', digits(ev.target.value))} maxLength={4} aria-invalid={!!e.capacity} />
          </Field>
        </div>
      </Section>
      <Section id="schedule" title="Dates and times" description="Guests can only book the slots you add. Each slot takes up to the seats you set above.">
        <ScheduleEditor value={schedule} onChange={setSchedule} />
        {v.tried && errors.schedule && <span className="sr-only">{errors.schedule}</span>}
      </Section>
    </FormShell>
  );
}

/* ───────────── Page ───────────── */

export function ListingEditPage() {
  const { kind, id } = useParams();
  const valid = isKind(kind);
  const q = useQuery({ queryKey: [`/partner/${kind}/${id}`], queryFn: () => get<AnyListing>(`/partner/${kind}/${id}`), enabled: valid && !!id });
  if (!valid) return <Navigate to="/listings" replace />;
  const meta = KINDS[kind];
  const back = <BackLink to={`/listings/${kind}`}>{meta.many}</BackLink>;

  if (id && !q.data) {
    return (
      <>
        <PageHeader title={`Edit ${meta.one}`} back={back} />
        <QueryState
          q={q}
          skeleton={
            <div className="grid gap-6">
              <Skeleton className="h-72 rounded-card" />
              <Skeleton className="h-48 rounded-card" />
            </div>
          }
        />
      </>
    );
  }
  const ctx: Ctx = { kind, existing: q.data };
  return (
    <>
      <PageHeader
        title={id ? `Edit ${q.data?.name ?? meta.one}` : `New ${meta.one}`}
        back={back}
        hint={id ? undefined : 'Fill in the details guests need to decide. You can change everything later.'}
      >
        {q.data && <StatusPill l={q.data} />}
      </PageHeader>
      {kind === 'stays' && <StayForm key={id ?? 'new'} ctx={ctx} />}
      {kind === 'gear' && <GearForm key={id ?? 'new'} ctx={ctx} />}
      {kind === 'experiences' && <ExperienceForm key={id ?? 'new'} ctx={ctx} />}
    </>
  );
}
