import { type FormEvent, useState } from 'react';
import { del, type Media, patch, post } from '../api';
import { Badge, Button, Card, dateTime, Field, fromLocalInput, ListState, Modal, num, PageHeader, Select, Table, toLocalInput, useAction, useList } from '../ui';
import { ACTIVITY_TYPES, type CampaignRef, CampaignSelect, ImagePicker } from './shared';

interface SponsoredEvent {
  id: string;
  campaign: Omit<CampaignRef, 'sponsor'>;
  sponsor: { id: string; name: string };
  kind: string;
  title: string;
  description: string;
  activityType?: string;
  startsAt: string;
  endsAt: string;
  locationName?: string;
  lat?: number;
  lng?: number;
  goalType: string;
  goalValue?: number;
  cover?: Media;
  participantCount: number;
  published: boolean;
}

const KINDS: [string, string][] = [['challenge', 'Activity challenge'], ['ride', 'Riding event'], ['journey', 'Sponsored journey'], ['event', 'Event']];
const GOALS: [string, string][] = [['none', 'No goal'], ['distanceKm', 'Distance (km)'], ['activityCount', 'Number of activities'], ['movingHours', 'Moving time (hours)'], ['elevationM', 'Elevation gain (m)']];

export function SponsoredEventsPage() {
  const [campaignId, setCampaignId] = useState('');
  const list = useList<SponsoredEvent>('/admin/sponsored-events', { campaignId });
  const [editing, setEditing] = useState<SponsoredEvent | 'new' | null>(null);
  const publish = useAction(({ id, on }: { id: string; on: boolean }) => post(`/admin/sponsored-events/${id}/${on ? 'publish' : 'unpublish'}`), 'Event updated');
  const remove = useAction((id: string) => del(`/admin/sponsored-events/${id}`), 'Event deleted');

  return (
    <>
      <PageHeader title="Sponsored events" hint="Brand-sponsored journeys, riding events and activity challenges. Users see an event only when it is published and its campaign is active or scheduled.">
        <CampaignSelect value={campaignId} onChange={setCampaignId} allowAny="All campaigns" />
        <Button kind="primary" onClick={() => setEditing('new')}>New event</Button>
      </PageHeader>
      <Card>
        <Table
          rows={list.items}
          rowKey={(e) => e.id}
          empty={list.isLoading ? '' : 'No sponsored events yet.'}
          columns={[
            { head: '', width: '60px', cell: (e) => (e.cover ? <img className="thumb" src={e.cover.thumbnailUri ?? e.cover.uri} alt="" /> : <div className="thumb" />) },
            { head: 'Event', cell: (e) => (<><div>{e.title}</div><div className="muted small">{e.sponsor.name} · {e.campaign.name}</div></>) },
            { head: 'Kind', cell: (e) => KINDS.find((k) => k[0] === e.kind)?.[1] ?? e.kind },
            { head: 'Runs', cell: (e) => (<><div>{dateTime(e.startsAt)}</div><div className="muted small">to {dateTime(e.endsAt)}</div></>) },
            { head: 'Goal', cell: (e) => (e.goalType === 'none' ? <span className="muted">—</span> : `${num(e.goalValue)} · ${GOALS.find((g) => g[0] === e.goalType)?.[1] ?? e.goalType}`) },
            { head: 'Joined', cell: (e) => num(e.participantCount), align: 'right' },
            { head: 'State', cell: (e) => (<><Badge value={e.published ? 'published' : 'draft'} />{e.published && !['active', 'scheduled'].includes(e.campaign.status) && <div className="muted small">hidden: campaign is {e.campaign.status}</div>}</>) },
            {
              head: '',
              align: 'right',
              cell: (e) => (
                <div className="row end">
                  <Button kind={e.published ? 'default' : 'primary'} onClick={() => publish.mutate({ id: e.id, on: !e.published })}>{e.published ? 'Unpublish' : 'Publish'}</Button>
                  <Button onClick={() => setEditing(e)}>Edit</Button>
                  {e.participantCount === 0 && <Button kind="danger" onClick={() => remove.mutate(e.id)}>Delete</Button>}
                </div>
              ),
            },
          ]}
        />
        <ListState q={list} />
      </Card>
      {editing && <EventForm event={editing === 'new' ? null : editing} defaultCampaignId={campaignId} onClose={() => setEditing(null)} />}
    </>
  );
}

function EventForm({ event, defaultCampaignId, onClose }: { event: SponsoredEvent | null; defaultCampaignId: string; onClose: () => void }) {
  const [f, setF] = useState({
    campaignId: event?.campaign.id ?? defaultCampaignId,
    kind: event?.kind ?? 'challenge',
    title: event?.title ?? '',
    description: event?.description ?? '',
    activityType: event?.activityType ?? '',
    startsAt: toLocalInput(event?.startsAt ?? new Date().toISOString()),
    endsAt: toLocalInput(event?.endsAt ?? new Date(Date.now() + 14 * 86_400_000).toISOString()),
    locationName: event?.locationName ?? '',
    lat: event?.lat !== undefined ? String(event.lat) : '',
    lng: event?.lng !== undefined ? String(event.lng) : '',
    goalType: event?.goalType ?? 'distanceKm',
    goalValue: event?.goalValue !== undefined ? String(event.goalValue) : '',
  });
  const [cover, setCover] = useState<Media | undefined>(event?.cover);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(async () => {
    const body = {
      kind: f.kind,
      title: f.title,
      description: f.description,
      activityType: f.activityType || null,
      startsAt: fromLocalInput(f.startsAt),
      endsAt: fromLocalInput(f.endsAt),
      locationName: f.locationName || undefined,
      lat: f.lat ? Number(f.lat) : undefined,
      lng: f.lng ? Number(f.lng) : undefined,
      goalType: f.goalType,
      goalValue: f.goalType === 'none' ? null : Number(f.goalValue),
      coverMediaId: cover?.id,
    };
    if (event) await patch(`/admin/sponsored-events/${event.id}`, body);
    else await post('/admin/sponsored-events', { ...body, campaignId: f.campaignId });
    onClose();
  }, 'Event saved');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Modal title={event ? 'Edit sponsored event' : 'New sponsored event'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        {!event && <Field label="Campaign"><CampaignSelect value={f.campaignId} onChange={(v) => setF({ ...f, campaignId: v })} /></Field>}
        <div className="form-grid">
          <Field label="Kind"><Select label="Kind" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={KINDS} /></Field>
          <Field label="Activity type"><Select label="Activity type" value={f.activityType} onChange={(v) => setF({ ...f, activityType: v })} options={[['', 'Any activity'], ...ACTIVITY_TYPES]} /></Field>
        </div>
        <Field label="Title"><input value={f.title} onChange={set('title')} required maxLength={160} /></Field>
        <Field label="Description"><textarea rows={3} value={f.description} onChange={set('description')} maxLength={4000} /></Field>
        <div className="form-grid">
          <Field label="Starts"><input type="datetime-local" value={f.startsAt} onChange={set('startsAt')} required /></Field>
          <Field label="Ends"><input type="datetime-local" value={f.endsAt} onChange={set('endsAt')} required /></Field>
          <Field label="Goal" hint="Progress is counted from each participant's own recorded activities inside these dates.">
            <Select label="Goal" value={f.goalType} onChange={(v) => setF({ ...f, goalType: v })} options={GOALS} />
          </Field>
          {f.goalType !== 'none' && <Field label="Target"><input type="number" min={0.1} step="any" value={f.goalValue} onChange={set('goalValue')} required /></Field>}
        </div>
        <div className="form-grid">
          <Field label="Meeting place (optional)"><input value={f.locationName} onChange={set('locationName')} maxLength={160} /></Field>
          <div className="form-grid">
            <Field label="Latitude"><input type="number" step="any" min={-90} max={90} value={f.lat} onChange={set('lat')} /></Field>
            <Field label="Longitude"><input type="number" step="any" min={-180} max={180} value={f.lng} onChange={set('lng')} /></Field>
          </div>
        </div>
        <ImagePicker label="Cover image" value={cover} onChange={setCover} />
        <div className="row end">
          <Button kind="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary" disabled={save.isPending || (!event && !f.campaignId)}>Save{event ? '' : ' as draft'}</Button>
        </div>
      </form>
    </Modal>
  );
}
