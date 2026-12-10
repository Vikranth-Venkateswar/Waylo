import { type FormEvent, useState } from 'react';
import { del, type Media, patch, post } from '../api';
import { Badge, Button, Card, Confirm, date, Field, ListState, Modal, num, PageHeader, Select, Table, useAction, useList } from '../ui';
import { ImagePicker } from './shared';

export interface Sponsor {
  id: string;
  name: string;
  website?: string;
  contactName?: string;
  contactEmail?: string;
  logo?: Media;
  status: string;
  notes?: string;
  campaignCount: number;
  createdAt: string;
}

export function SponsorsPage() {
  const list = useList<Sponsor>('/admin/sponsors');
  const [editing, setEditing] = useState<Sponsor | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Sponsor | null>(null);
  const remove = useAction((id: string) => del(`/admin/sponsors/${id}`), 'Done');

  return (
    <>
      <PageHeader title="Sponsors" hint="Brands that advertise or sponsor journeys, rides, challenges and events. Creator earnings and payouts are under Monetisation.">
        <Button kind="primary" onClick={() => setEditing('new')}>New sponsor</Button>
      </PageHeader>
      <Card>
        <Table
          rows={list.items}
          rowKey={(s) => s.id}
          empty={list.isLoading ? '' : 'No sponsors yet.'}
          columns={[
            { head: '', width: '60px', cell: (s) => (s.logo ? <img className="thumb" src={s.logo.thumbnailUri ?? s.logo.uri} alt="" /> : <div className="thumb" />) },
            { head: 'Sponsor', cell: (s) => (<><div>{s.name}</div>{s.website && <a className="small" href={s.website} target="_blank" rel="noreferrer noopener">{s.website}</a>}</>) },
            { head: 'Contact', cell: (s) => (<><div>{s.contactName ?? '—'}</div><div className="muted small">{s.contactEmail}</div></>) },
            { head: 'Status', cell: (s) => <Badge value={s.status} tone={s.status === 'archived' ? 'neutral' : undefined} /> },
            { head: 'Campaigns', cell: (s) => num(s.campaignCount), align: 'right' },
            { head: 'Added', cell: (s) => date(s.createdAt) },
            { head: '', align: 'right', cell: (s) => (<div className="row end"><Button onClick={() => setEditing(s)}>Edit</Button><Button kind="danger" onClick={() => setDeleting(s)}>{s.campaignCount ? 'Archive' : 'Delete'}</Button></div>) },
          ]}
        />
        <ListState q={list} />
      </Card>
      {editing && <SponsorForm sponsor={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <Confirm
          title={deleting.campaignCount ? 'Archive this sponsor?' : 'Delete this sponsor?'}
          danger
          confirm={deleting.campaignCount ? 'Archive' : 'Delete'}
          body={deleting.campaignCount ? 'This sponsor has campaigns, so it is archived rather than deleted: its ads stop being shown and its reporting is kept.' : 'This sponsor has no campaigns and will be deleted.'}
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            remove.mutate(deleting.id);
            setDeleting(null);
          }}
        />
      )}
    </>
  );
}

function SponsorForm({ sponsor, onClose }: { sponsor: Sponsor | null; onClose: () => void }) {
  const [f, setF] = useState({ name: sponsor?.name ?? '', website: sponsor?.website ?? '', contactName: sponsor?.contactName ?? '', contactEmail: sponsor?.contactEmail ?? '', notes: sponsor?.notes ?? '', status: sponsor?.status ?? 'active' });
  const [logo, setLogo] = useState<Media | undefined>(sponsor?.logo);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(async () => {
    const body = { name: f.name, website: f.website || undefined, contactName: f.contactName || undefined, contactEmail: f.contactEmail || undefined, notes: f.notes || undefined, logoMediaId: logo?.id };
    if (sponsor) await patch(`/admin/sponsors/${sponsor.id}`, { ...body, status: f.status });
    else await post('/admin/sponsors', body);
    onClose();
  }, 'Sponsor saved');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Modal title={sponsor ? 'Edit sponsor' : 'New sponsor'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Name"><input value={f.name} onChange={set('name')} required maxLength={120} /></Field>
          <Field label="Website"><input type="url" value={f.website} onChange={set('website')} placeholder="https://" /></Field>
          <Field label="Contact name"><input value={f.contactName} onChange={set('contactName')} maxLength={120} /></Field>
          <Field label="Contact email"><input type="email" value={f.contactEmail} onChange={set('contactEmail')} /></Field>
        </div>
        {sponsor && (
          <Field label="Status" hint="Pausing or archiving a sponsor stops all of its ads and hides its events immediately.">
            <Select label="Status" value={f.status} onChange={(v) => setF({ ...f, status: v })} options={['active', 'paused', 'archived']} />
          </Field>
        )}
        <ImagePicker label="Logo" value={logo} onChange={setLogo} />
        <Field label="Internal notes"><textarea rows={3} value={f.notes} onChange={set('notes')} maxLength={2000} /></Field>
        <div className="row end">
          <Button kind="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary" disabled={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
