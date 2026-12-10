import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { get, post, type Page } from '../../api';
import { Badge, Button, Card, Confirm, dateTime, ListState, Modal, num, PageHeader, QueryState, ReasonDialog, Select, Table, useAction, useList } from '../../ui';
import { UserCell, type UserRef } from './common';

interface Session {
  id: string;
  host: UserRef;
  title: string;
  description?: string;
  category?: string;
  status: string;
  isLive: boolean;
  subscribersOnly: boolean;
  commentsEnabled: boolean;
  viewerCount: number;
  peakViewers: number;
  totalViewers: number;
  likeCount: number;
  startedAt?: string;
  endedAt?: string;
  endReason?: string;
  createdAt: string;
  video: { available: boolean; provider: string };
  recording: { consented: boolean; active: boolean; url?: string };
  hostStatus: string;
  openReports: number;
}
interface SessionDetail extends Session {
  commentCount: number;
}
interface LiveComment {
  id: string;
  kind: string;
  text: string;
  user: UserRef;
  isHost: boolean;
  createdAt: string;
}

const STATUSES: [string, string][] = [['', 'Any status'], ['live', 'Live now'], ['interrupted', 'Interrupted'], ['created', 'Not started'], ['ended', 'Ended'], ['terminated', 'Terminated by staff']];
const CAN_TERMINATE = ['created', 'live', 'interrupted'];

export function LivePage() {
  return (
    <>
      <PageHeader title="Live" hint="Live sessions: status, viewers, reports and moderation." />
      <Sessions />
    </>
  );
}

function Sessions() {
  const [status, setStatus] = useState('');
  const [reported, setReported] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useList<Session>('/admin/live/sessions', { status, reported });
  return (
    <>
      <Card
        actions={
          <>
            <Select label="Status" value={status} onChange={setStatus} options={STATUSES} />
            <Select label="Reports" value={reported} onChange={setReported} options={[['', 'All sessions'], ['true', 'With open reports']]} />
          </>
        }
      >
        <Table
          rows={list.items}
          rowKey={(s) => s.id}
          empty={list.isLoading ? '' : 'No live sessions match.'}
          columns={[
            { head: 'Session', cell: (s) => (<><div>{s.title}</div><div className="muted small">{s.category}{s.subscribersOnly ? ' · subscribers only' : ''}</div></>) },
            { head: 'Host', cell: (s) => (<><UserCell user={s.host} />{s.hostStatus !== 'active' && <Badge value={s.hostStatus} />}</>) },
            { head: 'Status', cell: (s) => <Badge value={s.status} tone={s.status === 'live' ? 'good' : undefined} /> },
            { head: 'Viewers', align: 'right', cell: (s) => (<>{num(s.viewerCount)} <span className="muted small">peak {num(s.peakViewers)}</span></>) },
            { head: 'Open reports', align: 'right', cell: (s) => (s.openReports ? <Badge value={String(s.openReports)} tone="bad" /> : '0') },
            { head: 'Started', cell: (s) => dateTime(s.startedAt ?? s.createdAt) },
            { head: '', align: 'right', cell: (s) => <Button onClick={() => setOpenId(s.id)}>Open</Button> },
          ]}
        />
        <ListState q={list} />
      </Card>
      {openId && <SessionDialog id={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}

function SessionDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const base = `/admin/live/sessions/${id}`;
  const detail = useQuery({ queryKey: [base], queryFn: () => get<SessionDetail>(base) });
  // Staff have no comment listing of their own; this is the viewer listing, which the API may refuse for some sessions.
  const comments = useQuery({ queryKey: [`/live/sessions/${id}/comments`], queryFn: () => get<Page<LiveComment>>(`/live/sessions/${id}/comments`, { limit: 50 }), retry: false });
  const [terminating, setTerminating] = useState(false);
  const [hiding, setHiding] = useState<string | null>(null);
  const [commentId, setCommentId] = useState('');
  const terminate = useAction((reason: string) => post(`${base}/terminate`, { reason }), 'Live session terminated');
  const hide = useAction((cid: string) => post(`${base}/comments/${cid}/hide`), 'Comment hidden');
  const s = detail.data;
  return (
    <Modal title={s ? s.title : 'Live session'} onClose={onClose} wide>
      <QueryState q={detail} />
      {s && (
        <div className="form">
          <dl className="kv">
            <dt>Host</dt>
            <dd>{s.host.name} <span className="muted">@{s.host.username}</span> {s.hostStatus !== 'active' && <Badge value={s.hostStatus} />}</dd>
            <dt>Status</dt>
            <dd><Badge value={s.status} tone={s.status === 'live' ? 'good' : undefined} /> {s.endReason && <span className="muted">{s.endReason}</span>}</dd>
            <dt>Description</dt>
            <dd className="wrap">{s.description || '—'}</dd>
            <dt>Audience</dt>
            <dd>{s.subscribersOnly ? 'Subscribers only' : 'Everyone'} · comments {s.commentsEnabled ? 'on' : 'off'}</dd>
            <dt>Viewers</dt>
            <dd>{num(s.viewerCount)} now · peak {num(s.peakViewers)} · total {num(s.totalViewers)} · {num(s.likeCount)} likes</dd>
            <dt>Started</dt>
            <dd>{dateTime(s.startedAt)}</dd>
            <dt>Ended</dt>
            <dd>{dateTime(s.endedAt)}</dd>
            <dt>Video</dt>
            <dd>{s.video.provider}{s.video.available ? '' : ' (not available)'} · recording {s.recording.consented ? (s.recording.active ? 'on' : 'consented') : 'off'}</dd>
            <dt>Open reports</dt>
            <dd>{s.openReports ? <Badge value={String(s.openReports)} tone="bad" /> : '0'} <span className="muted">handle them on the Reports page</span></dd>
            <dt>Comments</dt>
            <dd>{num(s.commentCount)}</dd>
          </dl>
          {CAN_TERMINATE.includes(s.status) && (
            <div className="row">
              <Button kind="danger" onClick={() => setTerminating(true)}>Terminate session…</Button>
            </div>
          )}

          <div>
            <div className="field-label">Recent comments</div>
            {comments.data ? (
              <Table
                rows={comments.data.items}
                rowKey={(c) => c.id}
                empty="No visible comments."
                columns={[
                  { head: 'When', cell: (c) => dateTime(c.createdAt) },
                  { head: 'From', cell: (c) => (<>{c.user.name} <span className="muted small">@{c.user.username}{c.isHost ? ' · host' : ''}</span></>) },
                  { head: 'Kind', cell: (c) => <Badge value={c.kind} tone="neutral" /> },
                  { head: 'Text', cell: (c) => <span className="wrap">{c.text}</span> },
                  { head: '', align: 'right', cell: (c) => (c.kind === 'system' ? null : <Button kind="danger" onClick={() => setHiding(c.id)}>Hide…</Button>) },
                ]}
              />
            ) : (
              <p className="muted small">{comments.isLoading ? 'Loading…' : 'Comments for this session cannot be listed here. Hide one by its id (from a report) below.'}</p>
            )}
            <form
              className="row"
              style={{ marginTop: 10 }}
              onSubmit={(e) => {
                e.preventDefault();
                if (commentId.trim()) setHiding(commentId.trim());
              }}
            >
              <input placeholder="Comment id" value={commentId} onChange={(e) => setCommentId(e.target.value)} aria-label="Comment id" />
              <Button type="submit" disabled={!commentId.trim()}>Hide comment by id…</Button>
            </form>
          </div>
        </div>
      )}
      {terminating && (
        <ReasonDialog
          title="Terminate this live session"
          confirm="Terminate"
          danger
          extra={<p className="note">The broadcast stops for the host and every viewer straight away.</p>}
          onClose={() => setTerminating(false)}
          onSubmit={(reason) => {
            terminate.mutate(reason);
            setTerminating(false);
          }}
        />
      )}
      {hiding && (
        <Confirm
          title="Hide this comment?"
          danger
          confirm="Hide"
          body="It disappears for every viewer."
          onClose={() => setHiding(null)}
          onConfirm={() => {
            hide.mutate(hiding);
            setHiding(null);
            setCommentId('');
          }}
        />
      )}
    </Modal>
  );
}
