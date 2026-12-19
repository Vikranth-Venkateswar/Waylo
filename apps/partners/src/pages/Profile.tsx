import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { put } from '../api';
import type { PartnerProfile } from '../types';
import { APP_NAME, Button, Card, errorText, Field, PageHeader, useToast } from '../ui';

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
    <form className="form" onSubmit={submit} noValidate>
      <div className="form-grid">
        <Field label="Business name" hint="Shown to guests on every listing." error={err('businessName')}>
          <input value={f.businessName} onChange={(e) => set('businessName')(e.target.value)} maxLength={120} required />
        </Field>
        <Field label="City" hint="Optional.">
          <input value={f.city} onChange={(e) => set('city')(e.target.value)} maxLength={80} />
        </Field>
        <Field label="Business phone" hint="Guests see it once their booking is confirmed." error={err('phone')}>
          <input type="tel" value={f.phone} onChange={(e) => set('phone')(e.target.value)} maxLength={20} required autoComplete="tel" />
        </Field>
        <Field label="Business email" hint="Guests see it once their booking is confirmed." error={err('email')}>
          <input type="email" value={f.email} onChange={(e) => set('email')(e.target.value)} maxLength={200} required autoComplete="email" />
        </Field>
      </div>
      <Field label="About your business" hint={`Optional. ${f.about.length}/2000`}>
        <textarea value={f.about} onChange={(e) => set('about')(e.target.value)} rows={5} maxLength={2000} />
      </Field>
      {renaming && <p className="note">Renaming your business also updates the host name on every one of your listings.</p>}
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      <div className="row end">
        <Button type="submit" kind="primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** First sign-in: the business profile has to exist before anything can be listed. */
export function OnboardingPage() {
  return (
    <div className="onboarding">
      <PageHeader title="Set up your business" hint={`Tell guests who they are booking with. You can change this at any time. Once it is saved you can list stays, gear and experiences on ${APP_NAME}.`} />
      <Card>
        <ProfileForm submitLabel="Save and continue" />
      </Card>
    </div>
  );
}

export function ProfilePage({ profile }: { profile: PartnerProfile }) {
  return (
    <>
      <PageHeader title="Business profile" hint="Your business name appears on every listing; your phone and email are shared with guests once a booking is confirmed." />
      <Card>
        <ProfileForm key={profile.businessName + profile.phone + profile.email} initial={profile} submitLabel="Save changes" />
      </Card>
    </>
  );
}
