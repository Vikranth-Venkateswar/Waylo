import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { get, post } from '../../api';
import { inr, rupeesToMinor } from '../../money';
import { Badge, Button, Card, Confirm, date, dateTime, Field, ListState, Modal, PageHeader, QueryState, ReasonDialog, Select, Table, useAction, useList, useToast } from '../../ui';
import { type Kyc, KycDetails, type LedgerEntry, LedgerTable, Money, newIdempotencyKey, Note, type Payout, UserCell, type UserRef } from './common';
import type { Programme } from './Programmes';

interface CreatorRow {
  user: UserRef;
  eligibility: string;
  eligibilityNote?: string;
  programme?: { id: string; key: string; name: string; isFounding: boolean };
  joinedProgrammeAt?: string;
  approvedAt?: string;
  kycStatus: string;
  pendingMinor: number;
  availableMinor: number;
  paidOutMinor: number;
  appliedAt: string;
}

interface Share {
  platform: number;
  creator: number;
}
interface CreatorDetail {
  user: UserRef;
  eligibility: string;
  eligibilityNote?: string;
  approvedAt?: string;
  commission: { programmeKey: string; programmeName: string; isFounding: boolean; joinedAt?: string; subscriptions: Share };
  commissionConfirmed: boolean;
  kyc: Kyc;
  balances: { pendingMinor: number; availableMinor: number; paidOutMinor: number; totalEarnedMinor: number; bySource: Record<string, number> };
  openPayout?: Payout;
}

const SOURCES: [string, string][] = [['subscriptions', 'Subscriptions'], ['ads', 'Ads'], ['adjustments', 'Adjustments']];

export function CreatorsPage({ isAdmin }: { isAdmin: boolean }) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [eligibility, setEligibility] = useState('');
  const [kyc, setKyc] = useState('');
  const [programmeId, setProgrammeId] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const programmes = useQuery({ queryKey: ['/admin/monetisation/programmes'], queryFn: () => get<Programme[]>('/admin/monetisation/programmes') });
  const list = useList<CreatorRow>('/admin/monetisation/creators', { q, eligibility, kyc, programmeId });

  return (
    <>
      <PageHeader title="Creators" hint="Who may earn, on which commission programme, their KYC and their balances. Balances are sums of the ledger and cannot be edited.">
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(search.trim());
          }}
        >
          <input placeholder="Name or username" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search creators" />
          <Button type="submit">Search</Button>
        </form>
        <Select label="Eligibility" value={eligibility} onChange={setEligibility} options={[['', 'Any eligibility'], ['pending', 'Awaiting approval'], ['approved', 'Approved'], ['suspended', 'Suspended']]} />
        <Select label="KYC" value={kyc} onChange={setKyc} options={[['', 'Any KYC'], ['notSubmitted', 'Not submitted'], ['pending', 'Awaiting review'], ['verified', 'Verified'], ['rejected', 'Rejected']]} />
        <Select label="Programme" value={programmeId} onChange={setProgrammeId} options={[['', 'Any programme'], ...(programmes.data ?? []).map((p): [string, string] => [p.id, p.name])]} />
      </PageHeader>
      <Card>
        <Table
          rows={list.items}
          rowKey={(c) => c.user.id}
          empty={list.isLoading ? '' : 'No creators match.'}
          columns={[
            { head: 'Creator', cell: (c) => <UserCell user={c.user} /> },
            { head: 'Eligibility', cell: (c) => <Badge value={c.eligibility} /> },
            { head: 'Programme', cell: (c) => (c.programme ? <>{c.programme.name} {c.programme.isFounding && <Badge value="founding" tone="accent" />}</> : <span className="muted">—</span>) },
            { head: 'KYC', cell: (c) => <Badge value={c.kycStatus} /> },
            { head: 'Pending', align: 'right', cell: (c) => <Money minor={c.pendingMinor} /> },
            { head: 'Available', align: 'right', cell: (c) => <Money minor={c.availableMinor} /> },
            { head: 'Paid out', align: 'right', cell: (c) => <Money minor={c.paidOutMinor} /> },
            { head: 'Applied', cell: (c) => date(c.appliedAt) },
            { head: '', align: 'right', cell: (c) => <Button onClick={() => setOpenId(c.user.id)}>Open</Button> },
          ]}
        />
        <ListState q={list} />
      </Card>
      {openId && <CreatorDialog userId={openId} isAdmin={isAdmin} programmes={programmes.data ?? []} onClose={() => setOpenId(null)} />}
    </>
  );
}

type Dialog = 'approve' | 'suspend' | 'programme' | 'kycVerify' | 'kycReject' | 'adjust' | null;

function CreatorDialog({ userId, isAdmin, programmes, onClose }: { userId: string; isAdmin: boolean; programmes: Programme[]; onClose: () => void }) {
  const base = `/admin/monetisation/creators/${userId}`;
  const detail = useQuery({ queryKey: [base], queryFn: () => get<CreatorDetail>(base) });
  const ledger = useList<LedgerEntry>(`${base}/ledger`);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [programmeId, setProgrammeId] = useState('');
  const approve = useAction(() => post(`${base}/approve`), 'Creator approved');
  const suspend = useAction((reason: string) => post(`${base}/suspend`, { reason }), 'Creator suspended');
  const move = useAction((reason: string) => post(`${base}/programme`, { programmeId, reason }), 'Programme changed');
  const kycVerify = useAction(() => post(`${base}/kyc/verify`), 'KYC verified');
  const kycReject = useAction((reason: string) => post(`${base}/kyc/reject`, { reason }), 'KYC rejected');
  const c = detail.data;
  const rate = (s: Share) => `platform ${s.platform}% · creator ${s.creator}%`;

  return (
    <Modal title={c ? `${c.user.name} (@${c.user.username})` : 'Creator'} onClose={onClose} wide>
      <QueryState q={detail} />
      {c && (
        <div className="form">
          <dl className="kv">
            <dt>Eligibility</dt>
            <dd>
              <Badge value={c.eligibility} /> {c.eligibilityNote && <span className="muted">{c.eligibilityNote}</span>} {c.approvedAt && <span className="muted">· approved {date(c.approvedAt)}</span>}
            </dd>
            <dt>Programme</dt>
            <dd>
              {c.commission.programmeName} {c.commission.isFounding && <Badge value="founding" tone="accent" />} {!c.commissionConfirmed && <span className="muted">(default rates; a programme is attached at approval)</span>}
              {c.commission.joinedAt && <span className="muted"> · joined {date(c.commission.joinedAt)}</span>}
            </dd>
            <dt>Subscriptions</dt>
            <dd>{rate(c.commission.subscriptions)}</dd>
          </dl>

          <div className="stats">
            <div className="stat"><div className="stat-label">Pending</div><div className="stat-value">{inr(c.balances.pendingMinor)}</div></div>
            <div className="stat"><div className="stat-label">Available</div><div className="stat-value">{inr(c.balances.availableMinor)}</div></div>
            <div className="stat"><div className="stat-label">Paid out</div><div className="stat-value">{inr(c.balances.paidOutMinor)}</div></div>
            <div className="stat"><div className="stat-label">Total earned</div><div className="stat-value">{inr(c.balances.totalEarnedMinor)}</div></div>
          </div>
          <p className="muted small">{SOURCES.map(([k, label]) => `${label}: ${inr(c.balances.bySource[k])}`).join(' · ')}</p>
          {c.openPayout && <Note>Open withdrawal: {inr(c.openPayout.amountMinor)} — {c.openPayout.status} since {dateTime(c.openPayout.requestedAt)}. Manage it on the Payouts page.</Note>}

          <KycDetails kyc={c.kyc} />
          <p className="muted small">PAN and bank account numbers are stored encrypted and never shown in full, here or anywhere else.</p>

          {isAdmin && (
            <div className="row">
              {c.eligibility !== 'approved' && <Button kind="primary" onClick={() => setDialog('approve')}>{c.eligibility === 'suspended' ? 'Reinstate…' : 'Approve…'}</Button>}
              {c.eligibility !== 'suspended' && <Button kind="danger" onClick={() => setDialog('suspend')}>Suspend…</Button>}
              <Button onClick={() => setDialog('programme')}>Move programme…</Button>
              {c.kyc.status === 'pending' && <Button kind="primary" onClick={() => setDialog('kycVerify')}>Verify KYC…</Button>}
              {(c.kyc.status === 'pending' || c.kyc.status === 'verified') && <Button kind="danger" onClick={() => setDialog('kycReject')}>Reject KYC…</Button>}
              <Button onClick={() => setDialog('adjust')}>Ledger adjustment…</Button>
            </div>
          )}

          <div>
            <div className="field-label">Ledger (newest first)</div>
            <LedgerTable rows={ledger.items} empty={ledger.isLoading ? '' : 'No ledger entries.'} />
            <ListState q={ledger} />
          </div>
        </div>
      )}

      {dialog === 'approve' && c && (
        <Confirm
          title={c.eligibility === 'suspended' ? 'Reinstate this creator?' : 'Approve this creator?'}
          confirm={c.eligibility === 'suspended' ? 'Reinstate' : 'Approve'}
          body={c.commissionConfirmed ? `They keep their programme (${c.commission.programmeName}) and its rates.` : 'They will be able to earn. The commission programme whose enrolment is open right now is attached to the account and stays with it.'}
          onClose={() => setDialog(null)}
          onConfirm={() => {
            approve.mutate();
            setDialog(null);
          }}
        />
      )}
      {dialog === 'suspend' && (
        <ReasonDialog title="Suspend creator monetisation" confirm="Suspend" danger onClose={() => setDialog(null)} onSubmit={(reason) => { suspend.mutate(reason); setDialog(null); }} />
      )}
      {dialog === 'programme' && c && (
        <ReasonDialog
          title="Move to another commission programme"
          confirm="Move"
          danger
          extra={
            <Field label="New programme" hint={`Currently: ${c.commission.programmeName}. The new rates apply to earnings from now on.`}>
              <Select label="New programme" value={programmeId} onChange={setProgrammeId} options={[['', 'Choose a programme'], ...programmes.filter((p) => p.active).map((p): [string, string] => [p.id, `${p.name} (${p.key})`])]} />
            </Field>
          }
          onClose={() => setDialog(null)}
          onSubmit={(reason) => {
            if (!programmeId) return;
            move.mutate(reason);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'kycVerify' && c && (
        <Confirm
          title="Mark this KYC as verified?"
          confirm="Verify"
          body={<>Confirm that you checked the legal name <strong>{c.kyc.legalName}</strong>, the PAN ending {c.kyc.panLast4} and the bank account ending {c.kyc.bankAccountLast4} through your verification process. After this the creator can request payouts.</>}
          onClose={() => setDialog(null)}
          onConfirm={() => {
            kycVerify.mutate();
            setDialog(null);
          }}
        />
      )}
      {dialog === 'kycReject' && (
        <ReasonDialog title="Reject KYC" label="Reason (shown to the creator)" confirm="Reject" danger onClose={() => setDialog(null)} onSubmit={(reason) => { kycReject.mutate(reason); setDialog(null); }} />
      )}
      {dialog === 'adjust' && <AdjustmentForm base={base} onClose={() => setDialog(null)} />}
    </Modal>
  );
}

function AdjustmentForm({ base, onClose }: { base: string; onClose: () => void }) {
  const toast = useToast();
  // One key per opened form: pressing Save twice, or retrying after a network error, cannot write two entries.
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [direction, setDirection] = useState('credit');
  const [amount, setAmount] = useState('');
  const [bucket, setBucket] = useState('available');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState<number | null>(null);
  const save = useAction(async (amountMinor: number) => {
    await post(`${base}/adjustments`, { amountMinor, bucket, reason: reason.trim(), idempotencyKey });
    onClose();
  }, 'Adjustment recorded');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const minor = rupeesToMinor(amount);
    if (minor === null || minor <= 0) return toast('Enter an amount in rupees greater than zero.', 'error');
    setConfirming(direction === 'credit' ? minor : -minor);
  };
  return (
    <Modal title="Manual ledger adjustment" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Note>This adds a new ledger entry; nothing existing is edited. Use it only to correct a documented error.</Note>
        <div className="form-grid">
          <Field label="Direction"><Select label="Direction" value={direction} onChange={setDirection} options={[['credit', 'Credit the creator'], ['debit', 'Debit the creator']]} /></Field>
          <Field label="Amount (₹)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
        </div>
        <Field label="Balance"><Select label="Balance" value={bucket} onChange={setBucket} options={[['available', 'Available'], ['pending', 'Pending']]} /></Field>
        <Field label="Reason" hint="Recorded in the ledger and the audit log with your name.">
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={5} maxLength={500} />
        </Field>
        <div className="row end">
          <Button kind="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="danger" disabled={save.isPending || reason.trim().length < 5}>Review</Button>
        </div>
      </form>
      {confirming !== null && (
        <Confirm
          title="Record this adjustment?"
          danger
          confirm={confirming > 0 ? `Credit ${inr(confirming)}` : `Debit ${inr(-confirming)}`}
          body={`${confirming > 0 ? 'Credit' : 'Debit'} ${inr(Math.abs(confirming))} ${confirming > 0 ? 'to' : 'from'} the creator's ${bucket} balance. It cannot be deleted afterwards, only countered by another adjustment.`}
          onClose={() => setConfirming(null)}
          onConfirm={() => {
            save.mutate(confirming);
            setConfirming(null);
          }}
        />
      )}
    </Modal>
  );
}
