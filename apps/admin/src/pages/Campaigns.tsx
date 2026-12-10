import { type FormEvent, useState } from 'react';
import { del, patch, post } from '../api';
import { Badge, Button, Card, Confirm, date, Field, fromLocalInput, ListState, Modal, num, PageHeader, Select, Table, toLocalInput, useAction, useList } from '../ui';
import { ACTIVITY_TYPES } from './shared';
import type { Sponsor } from './Sponsors';

interface Campaign {
  id: string;
  sponsor: { id: string; name: string };
  type: string;
  name: string;
  status: string;
  startsAt: string;
  endsAt: string;
  targeting: { activityTypes?: string[]; regions?: string[] };
  impressionCap: number | null;
  notes?: string;
  adCount: number;
  eventCount: number;
  allowedStatuses: string[];
}

const TYPES: [string, string][] = [['advertising', 'Advertising'], ['sponsoredJourney', 'Sponsored journey'], ['sponsoredChallenge', 'Sponsored challenge'], ['sponsoredRide', 'Sponsored ride'], ['sponsoredEvent', 'Sponsored event']];
const VERB: Record<string, string> = { scheduled: 'Schedule', active: 'Activate', paused: 'Pause', ended: 'End', draft: 'Back to draft' };

export function CampaignsPage() {
  const [status, setStatus] = useState('');
  const list = useList<Campaign>('/admin/campaigns', { status });
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null);
  const [ending, setEnding] = useState<Campaign | null>(null);
  const setCampaignStatus = useAction(({ id, to }: { id: string; to: string }) => post(`/admin/campaigns/${id}/status`, { status: to }), 'Campaign updated');
  const remove = useAction((id: string) => del(`/admin/campaigns/${id}`), 'Draft deleted');

  return (
    <>
      <PageHeader title="Campaigns" hint="A campaign belongs to one sponsor and holds its ads or sponsored events. Nothing is delivered unless the campaign is active and inside its dates.">
        <Select label="Status" value={status} onChange={setStatus} options={[['', 'Any status'], 'draft', 'scheduled', 'active', 'paused', 'ended']} />
        <Button kind="primary" onClick={() => setEditing('new')}>New campaign</Button>
      </PageHeader>
      <Card>
        <Table
          rows={list.items}
          rowKey={(c) => c.id}
          empty={list.isLoading ? '' : 'No campaigns yet. Create a sponsor first, then a campaign.'}
          columns={[
            { head: 'Campaign', cell: (c) => (<><div>{c.name}</div><div className="muted small">{c.sponsor.name} · {TYPES.find((t) => t[0] === c.type)?.[1] ?? c.type}</div></>) },
            { head: 'Status', cell: (c) => <Badge value={c.status} /> },
            { head: 'Runs', cell: (c) => `${date(c.startsAt)} – ${date(c.endsAt)}` },
            { head: 'Targeting', cell: (c) => (c.targeting.activityTypes?.length ? c.targeting.activityTypes.join(', ') : <span className="muted">Everyone</span>) },
            { head: 'Cap', cell: (c) => (c.impressionCap ? num(c.impressionCap) : <span className="muted">None</span>), align: 'right' },
            { head: 'Ads', cell: (c) => num(c.adCount), align: 'right' },
            { head: 'Events', cell: (c) => num(c.eventCount), align: 'right' },
            {
              head: '',
              align: 'right',
              cell: (c) => (
                <div className="row end">
                  {c.allowedStatuses.map((to) => (
                    <Button key={to} kind={to === 'ended' ? 'danger' : 'default'} onClick={() => (to === 'ended' ? setEnding(c) : setCampaignStatus.mutate({ id: c.id, to }))}>
                      {VERB[to] ?? to}
                    </Button>
                  ))}
                  {c.status !== 'ended' && <Button onClick={() => setEditing(c)}>Edit</Button>}
                  {c.status === 'draft' && <Button kind="danger" onClick={() => remove.mutate(c.id)}>Delete</Button>}
                </div>
              ),
            },
          ]}
        />
        <ListState q={list} />
      </Card>
      {editing && <CampaignForm campaign={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {ending && (
        <Confirm
          title="End this campaign?"
          danger
          confirm="End campaign"
          body="Its ads stop immediately and its events are hidden. An ended campaign cannot be restarted or edited; its reporting is kept."
          onClose={() => setEnding(null)}
          onConfirm={() => {
            setCampaignStatus.mutate({ id: ending.id, to: 'ended' });
            setEnding(null);
          }}
        />
      )}
    </>
  );
}

function CampaignForm({ campaign, onClose }: { campaign: Campaign | null; onClose: () => void }) {
  const sponsors = useList<Sponsor>('/admin/sponsors');
  const [f, setF] = useState({
    sponsorId: campaign?.sponsor.id ?? '',
    type: campaign?.type ?? 'advertising',
    name: campaign?.name ?? '',
    startsAt: toLocalInput(campaign?.startsAt ?? new Date().toISOString()),
    endsAt: toLocalInput(campaign?.endsAt ?? new Date(Date.now() + 30 * 86_400_000).toISOString()),
    impressionCap: campaign?.impressionCap ? String(campaign.impressionCap) : '',
    notes: campaign?.notes ?? '',
  });
  const [types, setTypes] = useState<string[]>(campaign?.targeting.activityTypes ?? []);
  const save = useAction(async () => {
    const common = { name: f.name, startsAt: fromLocalInput(f.startsAt), endsAt: fromLocalInput(f.endsAt), targeting: { activityTypes: types }, impressionCap: f.impressionCap ? Number(f.impressionCap) : null, notes: f.notes || undefined };
    if (campaign) await patch(`/admin/campaigns/${campaign.id}`, common);
    else await post('/admin/campaigns', { ...common, sponsorId: f.sponsorId, type: f.type });
    onClose();
  }, 'Campaign saved');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Modal title={campaign ? 'Edit campaign' : 'New campaign'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        {!campaign && (
          <div className="form-grid">
            <Field label="Sponsor">
              <select value={f.sponsorId} onChange={(e) => setF({ ...f, sponsorId: e.target.value })} required>
                <option value="">Choose a sponsor</option>
                {sponsors.items.filter((s) => s.status !== 'archived').map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Type"><Select label="Type" value={f.type} onChange={(v) => setF({ ...f, type: v })} options={TYPES} /></Field>
          </div>
        )}
        <Field label="Name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={160} /></Field>
        <div className="form-grid">
          <Field label="Starts"><input type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} required /></Field>
          <Field label="Ends"><input type="datetime-local" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} required /></Field>
        </div>
        <Field label="Impression cap" hint="Total times this campaign's ads may be shown. Leave empty for no cap.">
          <input type="number" min={1} value={f.impressionCap} onChange={(e) => setF({ ...f, impressionCap: e.target.value })} />
        </Field>
        <div className="field">
          <span className="field-label">Show to people interested in</span>
          <div className="row">
            {ACTIVITY_TYPES.map((t) => (
              <label key={t} className="check">
                <input type="checkbox" checked={types.includes(t)} onChange={(e) => setTypes(e.target.checked ? [...types, t] : types.filter((x) => x !== t))} />
                {t}
              </label>
            ))}
          </div>
          <span className="field-hint">None ticked = everyone. Targeting uses only the interests people chose on their profile, never their location or routes.</span>
        </div>
        <Field label="Internal notes"><textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={2000} /></Field>
        <div className="row end">
          <Button kind="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary" disabled={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
