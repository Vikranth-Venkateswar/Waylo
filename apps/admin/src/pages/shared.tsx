import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, get, type Media, type Page, uploadImage } from '../api';
import { Select } from '../ui';

export const ACTIVITY_TYPES = ['motorcycle', 'car', 'cycling', 'running', 'walking', 'hiking'] as const;

export interface CampaignRef {
  id: string;
  name: string;
  status: string;
  sponsor: { id: string; name: string };
}

/** Image upload for ad creative, sponsor logos and event covers. */
export function ImagePicker({ label, value, onChange }: { label: string; value?: Media; onChange: (m: Media | undefined) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await uploadImage(file));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="row">
        {value ? <img className="thumb" src={value.thumbnailUri ?? value.uri} alt="" /> : <div className="thumb" />}
        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} aria-label={label} />
        {busy && <span className="muted">Uploading…</span>}
      </div>
      <span className="field-hint">JPEG, PNG or WebP. Location data inside the file is removed automatically.</span>
      {error && <span className="error-box">{error}</span>}
    </div>
  );
}

/** Campaign chooser used by the ad and sponsored-event forms and by reporting. */
export function CampaignSelect({ value, onChange, allowAny }: { value: string; onChange: (id: string) => void; allowAny?: string }) {
  const q = useQuery({
    queryKey: ['/admin/campaigns', 'all'],
    queryFn: async () => {
      const out: (CampaignRef & { type: string })[] = [];
      let cursor: string | null | undefined;
      do {
        const page: Page<CampaignRef & { type: string }> = await get('/admin/campaigns', { limit: 50, cursor });
        out.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor && out.length < 500);
      return out;
    },
  });
  const options: [string, string][] = (q.data ?? []).map((c) => [c.id, `${c.sponsor.name} — ${c.name} (${c.status})`]);
  return <Select label="Campaign" value={value} onChange={onChange} options={[['', allowAny ?? (q.isLoading ? 'Loading…' : 'Choose a campaign')], ...options]} />;
}
