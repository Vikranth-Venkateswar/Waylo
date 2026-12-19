import { useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Building2, Mail, MapPin, Phone, Star } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { put } from '../api';
import type { PartnerProfile } from '../types';
import { APP_NAME, Button, Callout, ErrorBox, errorText, Field, PageHeader, Spinner, useToast } from '../ui';

const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;

interface Form {
  businessName: string;
  phone: string;
  email: string;
  city: string;
  about: string;
}

function validate(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  if (f.businessName.trim().length < 2) e.businessName = 'At least 2 characters.';
  if (!PHONE_RE.test(f.phone.trim())) e.phone = 'Enter a valid phone number, e.g. +91 98450 00000.';
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = 'Enter a valid email address.';
  return e;
}

/** How the business name shows on a listing card in the app. */
function ListingPreview({ f }: { f: Form }) {
  const name = f.businessName.trim() || 'Your business name';
  return (
    <div className="grid gap-3">
      <div className="text-xs font-semibold tracking-wide text-ink-3 uppercase">How guests see you</div>
      <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        <div className="relative h-32 bg-[linear-gradient(135deg,#1c2d54,#2f7bff)]">
          <span className="absolute top-3 left-3 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-navy">Homestay</span>
        </div>
        <div className="grid gap-1.5 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="font-semibold">Riverside cottage</div>
            <span className="flex items-center gap-1 text-[12.5px] text-ink-2">
              <Star className="size-3.5 fill-current text-warn-dot" aria-hidden /> New
            </span>
          </div>
          <div className="flex items-center gap-1 text-[12.5px] text-ink-3">
            <MapPin className="size-3.5" aria-hidden /> {f.city.trim() || 'Your city'}
          </div>
          <div className="mt-1 flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-2 text-[13px]">
            <span className="grid size-7 place-items-center rounded-full bg-brand text-[11px] font-semibold text-white">{name.charAt(0).toUpperCase()}</span>
            <span className="min-w-0">
              <span className="block text-[11px] text-ink-3">Hosted by</span>
              <span className="block truncate font-medium">{name}</span>
            </span>
          </div>
        </div>
      </div>
      <div className="grid gap-2 rounded-xl border border-dashed border-line-strong p-4 text-[13px] text-ink-2">
        <div className="text-xs font-semibold text-ink-3">Shared once a booking is confirmed</div>
        <div className="flex items-center gap-2 [overflow-wrap:anywhere]">
          <Phone className="size-3.5 shrink-0 text-ink-3" aria-hidden /> {f.phone.trim() || '—'}
        </div>
        <div className="flex items-center gap-2 [overflow-wrap:anywhere]">
          <Mail className="size-3.5 shrink-0 text-ink-3" aria-hidden /> {f.email.trim() || '—'}
        </div>
      </div>
    </div>
  );
}

function ProfileForm({ initial, submitLabel, onSaved }: { initial?: PartnerProfile; submitLabel: string; onSaved?: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState<Form>({ businessName: initial?.businessName ?? '', phone: initial?.phone ?? '', email: initial?.email ?? '', city: initial?.city ?? '', about: initial?.about ?? '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errors = validate(f);
  const set = (k: keyof Form) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const renaming = initial && initial.businessName.trim() !== f.businessName.trim();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (Object.keys(errors).length) return;
    setBusy(true);
    try {
      const res = await put<{ profile: PartnerProfile }>('/partner/profile', { businessName: f.businessName.trim(), phone: f.phone.trim(), email: f.email.trim(), city: f.city.trim(), about: f.about.trim() });
      qc.setQueryData(['/partner/me'], res);
      await qc.invalidateQueries();
      toast(initial ? 'Business profile saved' : 'Welcome aboard! Your business profile is ready.', 'ok');
      onSaved?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const err = (k: keyof Form) => (tried ? errors[k] : undefined);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <form className="card grid gap-5 p-5 sm:p-6" onSubmit={submit} noValidate>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Business name" hint="Shown to guests on every listing." error={err('businessName')}>
            <input value={f.businessName} onChange={(e) => set('businessName')(e.target.value)} maxLength={120} required aria-invalid={!!err('businessName')} />
          </Field>
          <Field label="City" hint="Optional.">
            <input value={f.city} onChange={(e) => set('city')(e.target.value)} maxLength={80} />
          </Field>
          <Field label="Business phone" hint="Guests see it once their booking is confirmed." error={err('phone')}>
            <input type="tel" value={f.phone} onChange={(e) => set('phone')(e.target.value)} maxLength={20} required autoComplete="tel" aria-invalid={!!err('phone')} />
          </Field>
          <Field label="Business email" hint="Guests see it once their booking is confirmed." error={err('email')}>
            <input type="email" value={f.email} onChange={(e) => set('email')(e.target.value)} maxLength={200} required autoComplete="email" aria-invalid={!!err('email')} />
          </Field>
        </div>
        <Field label="About your business" hint={`Optional. ${f.about.length}/2000`}>
          <textarea value={f.about} onChange={(e) => set('about')(e.target.value)} rows={5} maxLength={2000} placeholder="What makes your place or service special?" />
        </Field>
        {renaming && <Callout>Renaming your business also updates the host name on every one of your listings.</Callout>}
        {error && <ErrorBox>{error}</ErrorBox>}
        <div className="flex justify-end border-t border-line pt-5">
          <Button type="submit" kind="primary" disabled={busy}>
            {busy && <Spinner />}
            {busy ? 'Saving…' : submitLabel}
          </Button>
        </div>
      </form>
      <aside className="lg:sticky lg:top-24">
        <ListingPreview f={f} />
      </aside>
    </div>
  );
}

/** First sign-in: the business profile has to exist before anything can be listed. */
export function OnboardingPage() {
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6">
      <PageHeader eyebrow="Step 1 of 2" title="Set up your business" hint={`Tell guests who they are booking with. You can change this at any time. Once it is saved you can list stays, gear and experiences on ${APP_NAME}.`} />
      <ProfileForm submitLabel="Save and continue" />
    </div>
  );
}

export function ProfilePage({ profile }: { profile: PartnerProfile }) {
  return (
    <>
      <PageHeader title="Business profile" hint="Your business name appears on every listing; your phone and email are shared with guests once a booking is confirmed." />
      <div className="flex flex-wrap items-center gap-3 text-[13px] text-ink-3">
        <span className="inline-flex items-center gap-1.5">
          <Building2 className="size-4" aria-hidden /> Partner since {new Date(profile.createdAt).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <BadgeCheck className="size-4 text-good" aria-hidden /> Profile active
        </span>
      </div>
      <ProfileForm key={profile.businessName + profile.phone + profile.email} initial={profile} submitLabel="Save changes" />
    </>
  );
}
