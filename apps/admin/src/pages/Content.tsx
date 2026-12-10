import { useState } from 'react';
import { post } from '../api';
import { Badge, Button, Card, dateTime, ListState, PageHeader, Person, ReasonDialog, Select, Table, useAction, useList } from '../ui';

interface Item {
  id: string;
  kind: string;
  owner: { name: string; username: string };
  text: string;
  detail?: string;
  removed: boolean;
  removedAt?: string;
  removedReason?: string;
  createdAt: string;
}

const KINDS: [string, string][] = [['posts', 'Posts'], ['comments', 'Comments'], ['stories', 'Stories'], ['groups', 'Group rides'], ['communities', 'Communities']];

export function ContentPage() {
  const [kind, setKind] = useState('posts');
  const [removed, setRemoved] = useState('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [removing, setRemoving] = useState<Item | null>(null);
  const list = useList<Item>(`/admin/content/${kind}`, { removed, q });
  const remove = useAction(({ id, reason }: { id: string; reason: string }) => post(`/admin/content/${kind}/${id}/remove`, { reason }), 'Removed');
  const restore = useAction((id: string) => post(`/admin/content/${kind}/${id}/restore`), 'Restored');

  return (
    <>
      <PageHeader title="Content" hint="Removed content is hidden from everyone but kept, so a decision can be reviewed or reversed. Private messages are not browsable here.">
        <Select label="Type" value={kind} onChange={setKind} options={KINDS} />
        <Select label="Show" value={removed} onChange={setRemoved} options={[['all', 'All'], ['false', 'Visible only'], ['true', 'Removed only']]} />
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(search.trim());
          }}
        >
          <input placeholder="Search text" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search content" />
          <Button type="submit">Search</Button>
        </form>
      </PageHeader>
      <Card>
        <Table
          rows={list.items}
          rowKey={(r) => r.id}
          empty={list.isLoading ? '' : 'Nothing matches.'}
          columns={[
            { head: 'Created', cell: (r) => dateTime(r.createdAt) },
            { head: 'By', cell: (r) => <Person user={r.owner} /> },
            { head: 'Content', cell: (r) => (<><div className="wrap">{r.text || <span className="muted">(no text)</span>}</div>{r.detail && <div className="muted small">{r.detail}</div>}</>) },
            { head: 'State', cell: (r) => (r.removed ? (<><Badge value="removed" /><div className="muted small">{dateTime(r.removedAt)}{r.removedReason ? ` · ${r.removedReason}` : ''}</div></>) : <Badge value="visible" tone="good" />) },
            {
              head: '',
              align: 'right',
              cell: (r) =>
                r.removed ? (
                  <Button onClick={() => restore.mutate(r.id)} disabled={restore.isPending}>Restore</Button>
                ) : (
                  <Button kind="danger" onClick={() => setRemoving(r)}>Remove…</Button>
                ),
            },
          ]}
        />
        <ListState q={list} />
      </Card>
      {removing && (
        <ReasonDialog
          title={`Remove this ${removing.kind}`}
          confirm="Remove"
          danger
          onClose={() => setRemoving(null)}
          onSubmit={(reason) => {
            remove.mutate({ id: removing.id, reason });
            setRemoving(null);
          }}
        />
      )}
    </>
  );
}
