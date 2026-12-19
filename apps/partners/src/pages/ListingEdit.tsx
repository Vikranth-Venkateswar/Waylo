import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { get, patch, post } from '../api';
import { minorToRupees, rupeesToMinor } from '../format';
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
  type ScheduleDay,
  STAY_TYPES,
  type StayType,
} from '../types';
import { APP_NAME, Button, Card, ChipsInput, errorText, Field, PageHeader, QueryState, Select, useToast } from '../ui';
import { isKind, KINDS } from './Listings';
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

function FormShell({ ctx, onSubmit, busy, error, photos, published, setPublished, children, problems }: { ctx: Ctx; onSubmit: () => void; busy: boolean; error: string | null; photos: PhotosState; published: boolean; setPublished: (v: boolean) => void; children: ReactNode; problems: boolean }) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <form className="form" onSubmit={submit} noValidate>
      {children}
      <Card title="Photos">
        <PhotosField photos={photos} />
      </Card>
      <Card>
        <label className="check">
          <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} />
          <span>
            <strong>Published</strong>
            <span className="muted small"> — shown on {APP_NAME} Explore and open for {ctx.kind === 'gear' ? 'orders' : 'bookings'}. Untick to keep it as a draft.</span>
          </span>
        </label>
        {ctx.existing?.hidden && (
          <p className="warn-box small" style={{ marginTop: 10 }}>
            <strong>Hidden by {APP_NAME}:</strong> {ctx.existing.hiddenReason || 'No reason given.'} It stays off Explore even when published.
          </p>
        )}
      </Card>
      {problems && <p className="error-box">Some fields need attention. Check the messages above.</p>}
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      <div className="row end sticky-actions">
        <Link className="btn btn-ghost" to={`/listings/${ctx.kind}`}>
          Cancel
        </Link>
        <Button type="submit" kind="primary" disabled={busy || photos.uploading}>
          {photos.uploading ? 'Uploading photos…' : busy ? 'Saving…' : ctx.existing ? 'Save changes' : 'Create listing'}
        </Button>
      </div>
    </form>
  );
}

/** City, region and place name, shared by stays and experiences. */
function PlaceFields({ f, set, errors }: { f: { city: string; region: string; locationName: string }; set: (k: 'city' | 'region' | 'locationName', v: string) => void; errors: Errors }) {
  return (
    <div className="form-grid three">
      <Field label="City or town" error={errors.city}>
        <input value={f.city} onChange={(e) => set('city', e.target.value)} maxLength={80} />
      </Field>
      <Field label="State or region" error={errors.region}>
        <input value={f.region} onChange={(e) => set('region', e.target.value)} maxLength={80} />
      </Field>
      <Field label="Location name" hint="Area, road or landmark guests will recognise." error={errors.locationName}>
        <input value={f.locationName} onChange={(e) => set('locationName', e.target.value)} maxLength={160} />
      </Field>
    </div>
  );
}

const placeErrors = (f: { city: string; region: string; locationName: string }): Errors => ({
  city: len(f.city, 2, 80),
  region: len(f.region, 2, 80),
  locationName: len(f.locationName, 2, 160),
});

const clean = (e: Errors) => Object.fromEntries(Object.entries(e).filter(([, v]) => v)) as Errors;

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
  const [tried, setTried] = useState(false);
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
  const e = tried ? errors : {};

  const submit = () => {
    setTried(true);
    if (Object.keys(errors).length) return;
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

  return (
    <FormShell ctx={ctx} onSubmit={submit} busy={busy} error={error} photos={photos} published={published} setPublished={setPublished} problems={tried && Object.keys(errors).length > 0}>
      <Card title="About the stay">
        <div className="form">
          <div className="form-grid">
            <Field label="Name" error={e.name}>
              <input value={f.name} onChange={(ev) => set('name', ev.target.value)} maxLength={120} autoFocus={!s} />
            </Field>
            <Field label="Type">
              <Select label="Type" value={f.type} onChange={(v) => set('type', v)} options={STAY_TYPES.map((t) => [t, enumLabel(t)] as [StayType, string])} />
            </Field>
          </div>
          <PlaceFields f={f} set={set} errors={e} />
          <Field label="Description" hint={`${f.description.length}/5000`} error={e.description}>
            <textarea value={f.description} onChange={(ev) => set('description', ev.target.value)} rows={6} maxLength={5000} />
          </Field>
          <Field label="Amenities" hint="Press Enter after each one. Up to 30.">
            <ChipsInput label="Amenities" value={f.amenities} onChange={(v) => set('amenities', v)} max={30} maxLen={60} placeholder="e.g. Breakfast, Parking, Wi-Fi" />
          </Field>
        </div>
      </Card>
      <Card title="Rooms and pricing">
        <div className="form-grid three">
          <Field label="Price per room per night (₹)" error={e.price}>
            <input inputMode="decimal" value={f.price} onChange={(ev) => set('price', money(ev.target.value))} placeholder="2500" />
          </Field>
          <Field label="Rooms" hint="How many identical rooms you offer." error={e.units}>
            <input inputMode="numeric" value={f.units} onChange={(ev) => set('units', digits(ev.target.value))} maxLength={3} />
          </Field>
          <Field label="Guests per room" error={e.maxGuests}>
            <input inputMode="numeric" value={f.maxGuests} onChange={(ev) => set('maxGuests', digits(ev.target.value))} maxLength={2} />
          </Field>
          <Field label="Check-in from" error={e.checkIn}>
            <input type="time" value={f.checkIn} onChange={(ev) => set('checkIn', ev.target.value)} />
          </Field>
          <Field label="Check-out by" error={e.checkOut}>
            <input type="time" value={f.checkOut} onChange={(ev) => set('checkOut', ev.target.value)} />
          </Field>
        </div>
      </Card>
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
  const [tried, setTried] = useState(false);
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
  const e = tried ? errors : {};
  const mrpIgnored = mrp.minor !== null && p.minor !== null && !mrp.error && mrp.minor <= p.minor;

  const submit = () => {
    setTried(true);
    if (Object.keys(errors).length) return;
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

  return (
    <FormShell ctx={ctx} onSubmit={submit} busy={busy} error={error} photos={photos} published={published} setPublished={setPublished} problems={tried && Object.keys(errors).length > 0}>
      <p className="note">Gear orders are paid in <strong>cash on delivery</strong>: the buyer pays you when the parcel arrives. {APP_NAME} does not collect money for gear.</p>
      <Card title="About the product">
        <div className="form">
          <div className="form-grid three">
            <Field label="Name" error={e.name}>
              <input value={f.name} onChange={(ev) => set('name', ev.target.value)} maxLength={120} autoFocus={!g} />
            </Field>
            <Field label="Brand" error={e.brand}>
              <input value={f.brand} onChange={(ev) => set('brand', ev.target.value)} maxLength={80} />
            </Field>
            <Field label="Category">
              <Select label="Category" value={f.category} onChange={(v) => set('category', v)} options={GEAR_CATEGORIES.map((c) => [c, enumLabel(c)] as [GearCategory, string])} />
            </Field>
          </div>
          <Field label="Description" hint={`${f.description.length}/5000`} error={e.description}>
            <textarea value={f.description} onChange={(ev) => set('description', ev.target.value)} rows={6} maxLength={5000} />
          </Field>
          <Field label="Highlights" hint="Short selling points, one at a time. Up to 12.">
            <ChipsInput label="Highlights" value={f.highlights} onChange={(v) => set('highlights', v)} max={12} maxLen={160} placeholder="e.g. ISI and DOT certified" />
          </Field>
        </div>
      </Card>
      <Card title="Price, stock and delivery">
        <div className="form-grid">
          <Field label="Price (₹)" error={e.price}>
            <input inputMode="decimal" value={f.price} onChange={(ev) => set('price', money(ev.target.value))} placeholder="4999" />
          </Field>
          <Field label="MRP (₹), optional" hint={mrpIgnored ? 'Only shown when it is higher than the price.' : 'Shown struck through when higher than the price.'} error={e.mrp}>
            <input inputMode="decimal" value={f.mrp} onChange={(ev) => set('mrp', money(ev.target.value))} />
          </Field>
          <Field label="In stock" hint="Goes down when an order is placed, back up if it is cancelled." error={e.stock}>
            <input inputMode="numeric" value={f.stock} onChange={(ev) => set('stock', digits(ev.target.value))} maxLength={6} />
          </Field>
          <Field label="Delivery charge per order (₹)" hint="0 for free delivery." error={e.shipping}>
            <input inputMode="decimal" value={f.shipping} onChange={(ev) => set('shipping', money(ev.target.value))} />
          </Field>
        </div>
      </Card>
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
  const [tried, setTried] = useState(false);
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
  const e = tried ? errors : {};

  const submit = () => {
    setTried(true);
    if (Object.keys(errors).length) return;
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

  return (
    <FormShell ctx={ctx} onSubmit={submit} busy={busy} error={error} photos={photos} published={published} setPublished={setPublished} problems={tried && Object.keys(errors).length > 0}>
      <Card title="About the experience">
        <div className="form">
          <div className="form-grid">
            <Field label="Name" error={e.name}>
              <input value={f.name} onChange={(ev) => set('name', ev.target.value)} maxLength={120} autoFocus={!x} />
            </Field>
            <Field label="Category">
              <Select label="Category" value={f.category} onChange={(v) => set('category', v)} options={EXPERIENCE_CATEGORIES.map((c) => [c, enumLabel(c)] as [ExperienceCategory, string])} />
            </Field>
          </div>
          <PlaceFields f={f} set={set} errors={e} />
          <Field label="Description" hint={`${f.description.length}/5000`} error={e.description}>
            <textarea value={f.description} onChange={(ev) => set('description', ev.target.value)} rows={6} maxLength={5000} />
          </Field>
          <div className="form-grid">
            <Field label="What's included" hint="One at a time. Up to 20.">
              <ChipsInput label="What's included" value={f.included} onChange={(v) => set('included', v)} max={20} maxLen={160} placeholder="e.g. Trained guide, Lunch" />
            </Field>
            <Field label="What guests need" hint="One at a time. Up to 20.">
              <ChipsInput label="Requirements" value={f.requirements} onChange={(v) => set('requirements', v)} max={20} maxLen={160} placeholder="e.g. Trekking shoes, Age 12+" />
            </Field>
          </div>
          <Field label="Cancellation policy" hint={`Shown to guests. Guests always get a full refund up to 24 hours before the start, and you can always cancel with a full refund. ${f.cancellationPolicy.length}/1000`} error={e.cancellationPolicy}>
            <textarea value={f.cancellationPolicy} onChange={(ev) => set('cancellationPolicy', ev.target.value)} rows={3} maxLength={1000} />
          </Field>
        </div>
      </Card>
      <Card title="Price, duration and group size">
        <div className="form-grid three">
          <Field label="Price per person (₹)" error={e.price}>
            <input inputMode="decimal" value={f.price} onChange={(ev) => set('price', money(ev.target.value))} placeholder="1500" />
          </Field>
          <Field label="Duration" error={e.duration}>
            <span className="row nowrap">
              <input inputMode="numeric" value={f.hours} onChange={(ev) => set('hours', digits(ev.target.value))} maxLength={3} aria-label="Hours" className="short" />
              <span className="muted">h</span>
              <input inputMode="numeric" value={f.minutes} onChange={(ev) => set('minutes', digits(ev.target.value))} maxLength={2} aria-label="Minutes" className="short" />
              <span className="muted">min</span>
            </span>
          </Field>
          <Field label="Seats per time slot" error={e.capacity}>
            <input inputMode="numeric" value={f.capacity} onChange={(ev) => set('capacity', digits(ev.target.value))} maxLength={4} />
          </Field>
        </div>
      </Card>
      <Card title="Dates and times">
        <ScheduleEditor value={schedule} onChange={setSchedule} />
      </Card>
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
  const back = (
    <Link to={`/listings/${kind}`} className="back">
      ← {meta.many}
    </Link>
  );

  if (id && !q.data) {
    return (
      <>
        <PageHeader title={`Edit ${meta.one}`} back={back} />
        <QueryState q={q} />
      </>
    );
  }
  const ctx: Ctx = { kind, existing: q.data };
  return (
    <>
      <PageHeader title={id ? `Edit ${q.data?.name ?? meta.one}` : `New ${meta.one}`} back={back} hint={id ? undefined : 'Fill in the details guests need to decide. You can change everything later.'} />
      {kind === 'stays' && <StayForm key={id ?? 'new'} ctx={ctx} />}
      {kind === 'gear' && <GearForm key={id ?? 'new'} ctx={ctx} />}
      {kind === 'experiences' && <ExperienceForm key={id ?? 'new'} ctx={ctx} />}
    </>
  );
}
