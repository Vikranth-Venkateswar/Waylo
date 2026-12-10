import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { get, post } from '../api';
import { Badge, Button, Card, dateTime, ListState, Modal, PageHeader, Person, QueryState, ReasonDialog, Select, Table, useAction, useList } from '../ui';

interface Summary {
  name: string;
  username: string;
}
interface Report {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  details?: string;
  status: string;
  reporter: Summary;
  resolvedBy?: Summary;
  resolution?: string;
  createdAt: string;
  resolvedAt?: string;
}
interface ReportDetail extends Report {
  target: { exists: boolean; owner?: Summary; text?: string; removed?: boolean };
  otherReportsOnTarget: number;
  canRemoveContent: boolean;
}

export function ReportsPage() {
  const [status, setStatus] = useState('open');
  const [targetType, setTargetType] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useList<Report>('/admin/reports', { status, targetType });

  return (
    <>
      <PageHeader title="Reports" hint="Reports filed by users. Every decision is recorded with your name and the reason you give.">
        <Select label="Status" value={status} onChange={setStatus} options={[['', 'Any status'], 'open', 'reviewing', 'actioned', 'dismissed']} />
        <Select label="Reported item" value={targetType} onChange={setTargetType} options={[['', 'Any item'], 'user', 'post', 'comment', 'story', 'message', 'group', 'activity', 'community']} />
      </PageHeader>
      <Card>
        <Table
          rows={list.items}
          rowKey={(r) => r.id}
          empty={list.isLoading ? '' : 'No reports in this view.'}
          columns={[
            { head: 'Filed', cell: (r) => dateTime(r.createdAt) },
            { head: 'Item', cell: (r) => r.targetType },
            { head: 'Reason', cell: (r) => (<><div>{r.reason}</div>{r.details && <div className="muted small clip">{r.details}</div>}</>) },
            { head: 'Reported by', cell: (r) => <Person user={r.reporter} /> },
            { head: 'Status', cell: (r) => <Badge value={r.status} /> },
            { head: 'Handled by', cell: (r) => <Person user={r.resolvedBy} /> },
            { head: '', cell: (r) => <Button onClick={() => setOpenId(r.id)}>Open</Button>, align: 'right' },
          ]}
        />
        <ListState q={list} />
      </Card>
      {openId && <ReportDialog id={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}

function ReportDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['/admin/reports', id], queryFn: () => get<ReportDetail>(`/admin/reports/${id}`) });
  const [dialog, setDialog] = useState<'action' | 'dismiss' | null>(null);
  const [removeContent, setRemoveContent] = useState(true);
  const review = useAction(() => post(`/admin/reports/${id}/review`), 'Marked as under review');
  const action = useAction((resolution: string) => post(`/admin/reports/${id}/action`, { resolution, removeContent: removeContent && (detail.data?.canRemoveContent ?? false) }), 'Report actioned');
  const dismiss = useAction((resolution: string) => post(`/admin/reports/${id}/dismiss`, { resolution }), 'Report dismissed');
  const r = detail.data;
  const openState = r && (r.status === 'open' || r.status === 'reviewing');

  return (
    <Modal title="Report" onClose={onClose} wide>
      <QueryState q={detail} />
      {r && (
        <div className="form">
          <dl className="kv">
            <dt>Status</dt>
            <dd><Badge value={r.status} /></dd>
            <dt>Reason</dt>
            <dd>{r.reason}</dd>
            {r.details && (<><dt>Reporter's note</dt><dd className="wrap">{r.details}</dd></>)}
            <dt>Reported by</dt>
            <dd><Person user={r.reporter} /> · {dateTime(r.createdAt)}</dd>
            <dt>Reported {r.targetType}</dt>
            <dd>
              {r.target.exists ? (
                <>
                  <div><Person user={r.target.owner} /> {r.target.removed && <Badge value="removed" />}</div>
                  {r.target.text && <div className="note wrap" style={{ marginTop: 6 }}>{r.target.text}</div>}
                </>
              ) : (
                <span className="muted">No longer exists</span>
              )}
              <div className="muted small mono" style={{ marginTop: 4 }}>{r.targetId}</div>
            </dd>
            <dt>Other reports on it</dt>
            <dd>{r.otherReportsOnTarget}</dd>
            {r.resolution && (<><dt>Decision</dt><dd><div className="wrap">{r.resolution}</div><div className="muted small"><Person user={r.resolvedBy} /> · {dateTime(r.resolvedAt)}</div></dd></>)}
          </dl>
          {r.targetType === 'message' && <p className="note">Private message content is never shown to staff. Decide from the reporter's note and the sender's history; suspend the sender from the Users page if needed.</p>}
          {r.targetType === 'user' && <p className="note">To act on an account, suspend it from the Users page, then mark this report as actioned.</p>}
          {openState && (
            <div className="row end">
              {r.status === 'open' && <Button onClick={() => review.mutate()} disabled={review.isPending}>Start review</Button>}
              <Button onClick={() => setDialog('dismiss')}>Dismiss…</Button>
              <Button kind="danger" onClick={() => setDialog('action')}>Take action…</Button>
            </div>
          )}
        </div>
      )}
      {dialog === 'action' && r && (
        <ReasonDialog
          title="Take action on this report"
          label="Decision"
          confirm="Confirm action"
          danger
          extra={
            r.canRemoveContent && (
              <label className="check">
                <input type="checkbox" checked={removeContent} onChange={(e) => setRemoveContent(e.target.checked)} />
                Also remove the reported {r.targetType}
              </label>
            )
          }
          onClose={() => setDialog(null)}
          onSubmit={(text) => {
            action.mutate(text);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'dismiss' && (
        <ReasonDialog
          title="Dismiss this report"
          label="Why no action is needed"
          confirm="Dismiss report"
          onClose={() => setDialog(null)}
          onSubmit={(text) => {
            dismiss.mutate(text);
            setDialog(null);
          }}
        />
      )}
    </Modal>
  );
}
