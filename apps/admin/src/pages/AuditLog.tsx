import { useState } from 'react';
import { Card, dateTime, ListState, PageHeader, Person, Select, Table, useList } from '../ui';

interface Entry {
  id: string;
  actor?: { name: string; username: string };
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: unknown;
  ip?: string;
  createdAt: string;
}

const AREAS: [string, string][] = [['', 'All actions'], ['user.', 'Users'], ['report.', 'Reports'], ['post.', 'Posts'], ['comment.', 'Comments'], ['story.', 'Stories'], ['group.', 'Group rides'], ['community.', 'Communities'], ['sponsor.', 'Sponsors'], ['campaign.', 'Campaigns'], ['ad.', 'Ads'], ['sponsored_event.', 'Sponsored events'], ['monetisation.', 'Monetisation (programmes, creators, payouts, payments)'], ['subscription.', 'Subscriptions'], ['live.', 'Live']];

export function AuditLogPage() {
  const [action, setAction] = useState('');
  const [targetId, setTargetId] = useState('');
  const [search, setSearch] = useState('');
  const list = useList<Entry>('/admin/audit-logs', { action, targetId });

  return (
    <>
      <PageHeader title="Audit log" hint="Every change made by staff, newest first. Entries cannot be edited or deleted from the dashboard.">
        <Select label="Area" value={action} onChange={setAction} options={AREAS} />
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            setTargetId(search.trim());
          }}
        >
          <input placeholder="Target id" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Filter by target id" />
        </form>
      </PageHeader>
      <Card>
        <Table
          rows={list.items}
          rowKey={(e) => e.id}
          empty={list.isLoading ? '' : 'No entries.'}
          columns={[
            { head: 'When', cell: (e) => dateTime(e.createdAt) },
            { head: 'Who', cell: (e) => (e.actor ? <Person user={e.actor} /> : <span className="muted">deleted account</span>) },
            { head: 'Action', cell: (e) => <span className="mono">{e.action}</span> },
            { head: 'Target', cell: (e) => (e.targetId ? <span className="mono muted">{e.targetType} {e.targetId}</span> : '—') },
            { head: 'Details', cell: (e) => (e.metadata ? <span className="mono wrap" style={{ display: 'block' }}>{JSON.stringify(e.metadata)}</span> : '') },
            { head: 'IP', cell: (e) => <span className="mono muted">{e.ip ?? ''}</span> },
          ]}
        />
        <ListState q={list} />
      </Card>
    </>
  );
}
