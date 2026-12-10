import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { del, get, patch, post } from '../api';
import { Badge, Button, Card, Confirm, date, dateTime, Field, ListState, Modal, num, PageHeader, QueryState, ReasonDialog, Select, Table, useAction, useList } from '../ui';

interface AdminUser {
  id: string;
  email: string;
  username: string;
  name: string;
  role: string;
  status: string;
  isVerified: boolean;
  isPrivate: boolean;
  emailVerified: boolean;
  followers: number;
  following: number;
  postCount: number;
  suspendedUntil?: string;
  suspensionReason?: string;
  lastSeenAt?: string;
  createdAt: string;
}
interface UserDetail extends AdminUser {
  counts: { activities: number; groups: number; devices: number; reportsAgainst: number; openReportsAgainst: number; reportsFiled: number };
  recentActions: { id: string; action: string; createdAt: string }[];
}

export function UsersPage({ isAdmin }: { isAdmin: boolean }) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useList<AdminUser>('/admin/users', { q, status, role });

  return (
    <>
      <PageHeader title="Users" hint="Search accounts, suspend for policy violations, and sign people out of every device.">
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(search.trim());
          }}
        >
          <input placeholder="Name, username or email" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search users" />
          <Button type="submit">Search</Button>
        </form>
        <Select label="Status" value={status} onChange={setStatus} options={[['', 'Any status'], 'active', 'suspended', 'deactivated', 'deleted']} />
        <Select label="Role" value={role} onChange={setRole} options={[['', 'Any role'], 'user', 'moderator', 'admin']} />
      </PageHeader>
      <Card>
        <Table
          rows={list.items}
          rowKey={(u) => u.id}
          empty={list.isLoading ? '' : 'No users match.'}
          columns={[
            { head: 'User', cell: (u) => (<><div>{u.name} {u.isVerified && <span title="Verified">✓</span>}</div><div className="muted small">@{u.username} · {u.email}</div></>) },
            { head: 'Role', cell: (u) => <Badge value={u.role} tone={u.role === 'user' ? 'neutral' : 'accent'} /> },
            { head: 'Status', cell: (u) => <Badge value={u.status} /> },
            { head: 'Followers', cell: (u) => num(u.followers), align: 'right' },
            { head: 'Posts', cell: (u) => num(u.postCount), align: 'right' },
            { head: 'Joined', cell: (u) => date(u.createdAt) },
            { head: 'Last seen', cell: (u) => dateTime(u.lastSeenAt) },
            { head: '', cell: (u) => <Button onClick={() => setOpenId(u.id)}>Manage</Button>, align: 'right' },
          ]}
        />
        <ListState q={list} />
      </Card>
      {openId && <UserDialog id={openId} isAdmin={isAdmin} onClose={() => setOpenId(null)} />}
    </>
  );
}

function UserDialog({ id, isAdmin, onClose }: { id: string; isAdmin: boolean; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['/admin/users', id], queryFn: () => get<UserDetail>(`/admin/users/${id}`) });
  const [dialog, setDialog] = useState<'suspend' | 'delete' | 'purge' | null>(null);
  const [until, setUntil] = useState('');
  const suspend = useAction((reason: string) => post(`/admin/users/${id}/suspend`, { reason, until: until ? new Date(until).toISOString() : undefined }), 'Account suspended');
  const unsuspend = useAction(() => post(`/admin/users/${id}/unsuspend`), 'Suspension lifted');
  const signOutAll = useAction(() => post(`/admin/users/${id}/sign-out`), 'Signed out of every device');
  const setRole = useAction((role: string) => patch(`/admin/users/${id}/role`, { role }), 'Role updated');
  const setVerified = useAction((isVerified: boolean) => patch(`/admin/users/${id}/verified`, { isVerified }), 'Verification updated');
  const remove = useAction((purge: boolean) => del(`/admin/users/${id}`, { purge }), 'Account deleted');
  const u = detail.data;

  return (
    <Modal title={u ? `${u.name} (@${u.username})` : 'User'} onClose={onClose} wide>
      <QueryState q={detail} />
      {u && (
        <div className="form">
          <dl className="kv">
            <dt>Email</dt>
            <dd>{u.email} {u.emailVerified ? <Badge value="verified" tone="good" /> : <Badge value="unverified" />}</dd>
            <dt>Status</dt>
            <dd>
              <Badge value={u.status} />
              {u.status === 'suspended' && <span className="muted"> {u.suspendedUntil ? `until ${dateTime(u.suspendedUntil)}` : 'until lifted'} · {u.suspensionReason}</span>}
            </dd>
            <dt>Role</dt>
            <dd><Badge value={u.role} tone={u.role === 'user' ? 'neutral' : 'accent'} /></dd>
            <dt>Activity</dt>
            <dd>{num(u.postCount)} posts · {num(u.counts.activities)} activities · {num(u.counts.groups)} group rides · {num(u.followers)} followers</dd>
            <dt>Reports</dt>
            <dd>{num(u.counts.reportsAgainst)} against this account ({num(u.counts.openReportsAgainst)} open) · {num(u.counts.reportsFiled)} filed by them</dd>
            <dt>Devices signed in</dt>
            <dd>{num(u.counts.devices)}</dd>
            <dt>Joined</dt>
            <dd>{dateTime(u.createdAt)}</dd>
          </dl>

          {u.recentActions.length > 0 && (
            <div>
              <div className="field-label">Recent staff actions</div>
              {u.recentActions.map((a) => (
                <div key={a.id} className="small muted">{dateTime(a.createdAt)} · {a.action}</div>
              ))}
            </div>
          )}

          <div className="row">
            {u.status === 'suspended' ? (
              <Button onClick={() => unsuspend.mutate()} disabled={unsuspend.isPending}>Lift suspension</Button>
            ) : (
              u.status !== 'deleted' && <Button kind="danger" onClick={() => setDialog('suspend')}>Suspend…</Button>
            )}
            <Button onClick={() => signOutAll.mutate()} disabled={signOutAll.isPending}>Sign out everywhere</Button>
            {isAdmin && (
              <>
                <Button onClick={() => setVerified.mutate(!u.isVerified)} disabled={setVerified.isPending}>{u.isVerified ? 'Remove verified badge' : 'Mark verified'}</Button>
                <Select label="Role" value={u.role} onChange={(r) => setRole.mutate(r)} options={[['user', 'Role: user'], ['moderator', 'Role: moderator'], ['admin', 'Role: admin']]} />
                {u.status !== 'deleted' && <Button kind="danger" onClick={() => setDialog('delete')}>Delete account…</Button>}
                <Button kind="danger" onClick={() => setDialog('purge')}>Erase permanently…</Button>
              </>
            )}
          </div>
        </div>
      )}

      {dialog === 'suspend' && (
        <ReasonDialog
          title="Suspend this account"
          confirm="Suspend"
          danger
          extra={
            <Field label="Until (optional)" hint="Leave empty to suspend until a staff member lifts it.">
              <input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} />
            </Field>
          }
          onClose={() => setDialog(null)}
          onSubmit={(reason) => {
            suspend.mutate(reason);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'delete' && (
        <Confirm
          title="Delete this account?"
          danger
          confirm="Delete account"
          body="The account is hidden and signed out now, and erased after the normal grace period. Use this for a deletion request from the account owner."
          onClose={() => setDialog(null)}
          onConfirm={() => {
            remove.mutate(false);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'purge' && (
        <Confirm
          title="Erase this account permanently?"
          danger
          confirm="Erase everything now"
          body="All of this person's data, including posts, activities, routes, messages and uploaded media, is erased immediately. This cannot be undone."
          onClose={() => setDialog(null)}
          onConfirm={() => {
            remove.mutate(true);
            setDialog(null);
            onClose();
          }}
        />
      )}
    </Modal>
  );
}
