import { type FormEvent, useState } from 'react';
import { del, type Media, patch, post } from '../api';
import { Badge, Button, Card, Field, ListState, Modal, num, PageHeader, Select, Table, useAction, useList } from '../ui';
import { type CampaignRef, CampaignSelect, ImagePicker } from './shared';

interface Ad {
  id: string;
  campaign: Omit<CampaignRef, 'sponsor'>;
  sponsor: { id: string; name: string };
  placement: string;
  headline: string;
  body: string;
  media?: Media;
  ctaLabel: string;
  ctaUrl: string;
  status: string;
  weight: number;
  impressions: number;
  clicks: number;
  ctr: number;
}

/** The only two places an advertisement can appear. The API has no other placement to offer. */
const PLACEMENTS: [string, string][] = [['homeFeed', 'Home feed'], ['story', 'Stories']];

export function AdsPage() {
  const [campaignId, setCampaignId] = useState('');
  const [status, setStatus] = useState('');
  const list = useList<Ad>('/admin/ads', { campaignId, status });
  const [editing, setEditing] = useState<Ad | 'new' | null>(null);
  const act = useAction(({ id, action }: { id: string; action: 'approve' | 'pause' | 'reject' }) => post(`/admin/ads/${id}/${action}`), 'Ad updated');
  const remove = useAction((id: string) => del(`/admin/ads/${id}`), 'Ad deleted');

  return (
    <>
      <PageHeader title="Ads" hint="Ads appear only in the home feed and in stories, always labelled “Sponsored”. They are never shown on tracking, map, live ride or emergency screens. A new ad is a draft until you approve it.">
        <CampaignSelect value={campaignId} onChange={setCampaignId} allowAny="All campaigns" />
        <Select label="Status" value={status} onChange={setStatus} options={[['', 'Any status'], 'draft', 'active', 'paused', 'rejected']} />
        <Button kind="primary" onClick={() => setEditing('new')}>New ad</Button>
      </PageHeader>
      <Card>
        <Table
          rows={list.items}
          rowKey={(a) => a.id}
          empty={list.isLoading ? '' : 'No ads yet.'}
          columns={[
            { head: '', width: '60px', cell: (a) => (a.media ? <img className="thumb" src={a.media.thumbnailUri ?? a.media.uri} alt="" /> : <div className="thumb" />) },
            { head: 'Ad', cell: (a) => (<><div>{a.headline}</div><div className="muted small clip">{a.body}</div><div className="muted small">{a.sponsor.name} · {a.campaign.name}</div></>) },
            { head: 'Placement', cell: (a) => PLACEMENTS.find((p) => p[0] === a.placement)?.[1] ?? a.placement },
            { head: 'Status', cell: (a) => (<><Badge value={a.status} />{a.status === 'active' && a.campaign.status !== 'active' && <div className="muted small">campaign is {a.campaign.status}</div>}</>) },
            { head: 'Impressions', cell: (a) => num(a.impressions), align: 'right' },
            { head: 'Clicks', cell: (a) => num(a.clicks), align: 'right' },
            { head: 'CTR', cell: (a) => `${a.ctr}%`, align: 'right' },
            {
              head: '',
              align: 'right',
              cell: (a) => (
                <div className="row end">
                  {a.status !== 'active' && <Button kind="primary" onClick={() => act.mutate({ id: a.id, action: 'approve' })}>{a.status === 'paused' ? 'Resume' : 'Approve'}</Button>}
                  {a.status === 'active' && <Button onClick={() => act.mutate({ id: a.id, action: 'pause' })}>Pause</Button>}
                  {a.status === 'draft' && <Button kind="danger" onClick={() => act.mutate({ id: a.id, action: 'reject' })}>Reject</Button>}
                  <Button onClick={() => setEditing(a)}>Edit</Button>
                  {a.impressions === 0 && <Button kind="danger" onClick={() => remove.mutate(a.id)}>Delete</Button>}
                </div>
              ),
            },
          ]}
        />
        <ListState q={list} />
      </Card>
      {editing && <AdForm ad={editing === 'new' ? null : editing} defaultCampaignId={campaignId} onClose={() => setEditing(null)} />}
    </>
  );
}

function AdForm({ ad, defaultCampaignId, onClose }: { ad: Ad | null; defaultCampaignId: string; onClose: () => void }) {
  const [f, setF] = useState({ campaignId: ad?.campaign.id ?? defaultCampaignId, placement: ad?.placement ?? 'homeFeed', headline: ad?.headline ?? '', body: ad?.body ?? '', ctaLabel: ad?.ctaLabel ?? 'Learn more', ctaUrl: ad?.ctaUrl ?? '', weight: String(ad?.weight ?? 1) });
  const [media, setMedia] = useState<Media | undefined>(ad?.media);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(async () => {
    const body = { placement: f.placement, headline: f.headline, body: f.body, ctaLabel: f.ctaLabel, ctaUrl: f.ctaUrl, weight: Number(f.weight), mediaId: media?.id };
    if (ad) await patch(`/admin/ads/${ad.id}`, body);
    else await post('/admin/ads', { ...body, campaignId: f.campaignId });
    onClose();
  }, 'Ad saved');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Modal title={ad ? 'Edit ad' : 'New ad'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        {!ad && <Field label="Campaign"><CampaignSelect value={f.campaignId} onChange={(v) => setF({ ...f, campaignId: v })} /></Field>}
        <div className="form-grid">
          <Field label="Placement"><Select label="Placement" value={f.placement} onChange={(v) => setF({ ...f, placement: v })} options={PLACEMENTS} /></Field>
          <Field label="Weight" hint="Relative share of delivery among eligible ads (1–100).">
            <input type="number" min={1} max={100} value={f.weight} onChange={set('weight')} required />
          </Field>
        </div>
        <Field label="Headline"><input value={f.headline} onChange={set('headline')} required maxLength={90} /></Field>
        <Field label="Text"><textarea rows={2} value={f.body} onChange={set('body')} maxLength={300} /></Field>
        <div className="form-grid">
          <Field label="Button label"><input value={f.ctaLabel} onChange={set('ctaLabel')} required maxLength={30} /></Field>
          <Field label="Opens (web address)"><input type="url" value={f.ctaUrl} onChange={set('ctaUrl')} required placeholder="https://" /></Field>
        </div>
        <ImagePicker label="Image" value={media} onChange={setMedia} />
        <div className="row end">
          <Button kind="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary" disabled={save.isPending || (!ad && !f.campaignId)}>Save{ad ? '' : ' as draft'}</Button>
        </div>
      </form>
    </Modal>
  );
}
