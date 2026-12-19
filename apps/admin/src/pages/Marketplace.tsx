import { useState } from 'react';
import { post } from '../api';
import { inr } from '../money';
import { Badge, Button, Card, date, ListState, PageHeader, ReasonDialog, Select, Table, useAction, useList } from '../ui';

type Kind = 'stays' | 'gear' | 'experiences';

interface Listing {
  id: string;
  kind: Kind;
  name: string;
  image: string | null;
  place: string;
  priceMinor: number;
  partner: { id: string; businessName: string | null; username: string } | null;
  isSample: boolean;
  published: boolean;
  hidden: boolean;
  hiddenReason: string | null;
  hiddenAt: string | null;
  createdAt: string;
}

/**
 * Partner listings go live without review; staff can take any of them off
 * Explore here (and put them back). Every change is in the audit log.
 */
export function MarketplacePage() {
  const [kind, setKind] = useState<Kind>('stays');
  const [owned, setOwned] = useState('true');
  const [hidden, setHidden] = useState('');
  const [q, setQ] = useState('');
  const list = useList<Listing>('/admin/marketplace/listings', { kind, owned: owned || undefined, hidden: hidden || undefined, q: q.trim() || undefined });
  const [hiding, setHiding] = useState<Listing | null>(null);
  const hide = useAction((a: { l: Listing; reason: string }) => post(`/admin/marketplace/${a.l.kind}/${a.l.id}/hide`, { reason: a.reason }), 'Listing hidden from Explore');
  const unhide = useAction((l: Listing) => post(`/admin/marketplace/${l.kind}/${l.id}/unhide`), 'Listing is visible again');

  return (
    <>
      <PageHeader title="Marketplace listings" hint="Stays, gear and experiences that partners list on the partner website. They go live without review; hide anything misleading or unsafe. Partners see the reason.">
        <Select label="Kind" value={kind} onChange={(v) => setKind(v as Kind)} options={[['stays', 'Stays'], ['gear', 'Gear'], ['experiences', 'Experiences']]} />
        <Select label="Owner" value={owned} onChange={setOwned} options={[['true', 'Partner listings'], ['false', 'Waylo samples'], ['', 'All']]} />
        <Select label="Visibility" value={hidden} onChange={setHidden} options={[['', 'Any visibility'], ['false', 'Visible'], ['true', 'Hidden']]} />
        <input type="search" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search listings" />
      </PageHeader>
      <Card>
        <Table
          rows={list.items}
          rowKey={(l) => l.id}
          empty={list.isLoading ? '' : 'No listings match.'}
          columns={[
            { head: '', width: '60px', cell: (l) => (l.image ? <img className="thumb" src={l.image} alt="" /> : <div className="thumb" />) },
            { head: 'Listing', cell: (l) => (<><div>{l.name}</div><div className="muted small">{l.place}</div></>) },
            { head: 'Partner', cell: (l) => (l.partner ? <><div>{l.partner.businessName ?? '—'}</div><div className="muted small">@{l.partner.username}</div></> : <span className="muted">Waylo sample</span>) },
            { head: 'Price', align: 'right', cell: (l) => inr(l.priceMinor) },
            {
              head: 'Status',
              cell: (l) => (
                <>
                  {l.hidden ? <Badge value="hidden" tone="bad" /> : l.published ? <Badge value="live" /> : <Badge value="draft" tone="neutral" />}
                  {l.hidden && l.hiddenReason && <div className="muted small">{l.hiddenReason}</div>}
                </>
              ),
            },
            { head: 'Added', cell: (l) => date(l.createdAt) },
            {
              head: '',
              align: 'right',
              cell: (l) =>
                l.hidden ? (
                  <Button onClick={() => unhide.mutate(l)} disabled={unhide.isPending}>Unhide</Button>
                ) : (
                  <Button kind="danger" onClick={() => setHiding(l)}>Hide</Button>
                ),
            },
          ]}
        />
        <ListState q={list} />
      </Card>
      {hiding && (
        <ReasonDialog
          title={`Hide "${hiding.name}"?`}
          label="Why is it being hidden? The partner sees this."
          confirm="Hide listing"
          danger
          onClose={() => setHiding(null)}
          onSubmit={(reason) => {
            hide.mutate({ l: hiding, reason });
            setHiding(null);
          }}
        />
      )}
    </>
  );
}
