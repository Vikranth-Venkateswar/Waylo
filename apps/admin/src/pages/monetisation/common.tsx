import type { ReactNode } from 'react';
import { inr } from '../../money';
import { Badge, type Column, dateTime, Table } from '../../ui';

export interface UserRef {
  id: string;
  name: string;
  username: string;
  isVerified?: boolean;
}

export interface LedgerEntry {
  id: string;
  type: string;
  bucket: string;
  source: string;
  amountMinor: number;
  currency: string;
  grossMinor?: number;
  taxMinor?: number;
  commissionMinor?: number;
  commissionPercent?: number;
  description: string;
  availableAt?: string;
  createdAt: string;
}

export interface Payout {
  id: string;
  amountMinor: number;
  tdsMinor: number;
  netMinor: number;
  currency: string;
  status: string;
  financialYear: string;
  failureReason?: string;
  reviewNote?: string;
  utr?: string;
  requestedAt: string;
  reviewedAt?: string;
  processedAt?: string;
}

export interface Kyc {
  status: string;
  legalName?: string;
  panLast4?: string;
  bankAccountLast4?: string;
  bankIfsc?: string;
  bankAccountName?: string;
  bankVerified: boolean;
  gstin?: string;
  submittedAt?: string;
  reviewedAt?: string;
  rejectionReason?: string;
}

/** Section switcher used inside the larger monetisation pages. */
export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: [T, string][] }) {
  return (
    <div className="row" role="tablist">
      {tabs.map(([v, label]) => (
        <button key={v} type="button" role="tab" aria-selected={v === value} className={v === value ? 'btn btn-primary' : 'btn btn-default'} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function UserCell({ user }: { user?: UserRef | null }) {
  if (!user) return <span className="muted">—</span>;
  return (
    <>
      <div>{user.name}</div>
      <div className="muted small">@{user.username}</div>
    </>
  );
}

export const Money = ({ minor }: { minor: number | null | undefined }) => <span style={{ whiteSpace: 'nowrap' }}>{inr(minor)}</span>;

export const mask = (last4?: string) => (last4 ? `•••• ${last4}` : '—');

/** Masked KYC details. The API never sends more than the last four characters of a PAN or account number. */
export function KycDetails({ kyc }: { kyc: Kyc }) {
  return (
    <dl className="kv">
      <dt>KYC status</dt>
      <dd>
        <Badge value={kyc.status} /> {kyc.rejectionReason && <span className="muted">{kyc.rejectionReason}</span>}
      </dd>
      <dt>Legal name</dt>
      <dd>{kyc.legalName ?? '—'}</dd>
      <dt>PAN</dt>
      <dd className="mono">{mask(kyc.panLast4)}</dd>
      <dt>Bank account</dt>
      <dd>
        <span className="mono">{mask(kyc.bankAccountLast4)}</span> {kyc.bankIfsc && <span className="muted">· {kyc.bankIfsc}</span>} {kyc.bankAccountName && <span className="muted">· {kyc.bankAccountName}</span>}
      </dd>
      {kyc.gstin && (
        <>
          <dt>GSTIN</dt>
          <dd className="mono">{kyc.gstin}</dd>
        </>
      )}
      <dt>Submitted</dt>
      <dd>{dateTime(kyc.submittedAt)}</dd>
    </dl>
  );
}

export function LedgerTable({ rows, empty = 'No ledger entries.' }: { rows: LedgerEntry[]; empty?: string }) {
  const columns: Column<LedgerEntry>[] = [
    { head: 'When', cell: (e) => dateTime(e.createdAt) },
    { head: 'Type', cell: (e) => <Badge value={e.type} tone="neutral" /> },
    { head: 'Source', cell: (e) => e.source },
    { head: 'Balance', cell: (e) => <Badge value={e.bucket} tone="neutral" /> },
    { head: 'Gross', align: 'right', cell: (e) => (e.grossMinor !== undefined ? <Money minor={e.grossMinor} /> : '') },
    { head: 'Tax', align: 'right', cell: (e) => (e.taxMinor !== undefined ? <Money minor={e.taxMinor} /> : '') },
    { head: 'Commission', align: 'right', cell: (e) => (e.commissionMinor !== undefined ? <><Money minor={e.commissionMinor} />{e.commissionPercent !== undefined && <span className="muted small"> ({e.commissionPercent}%)</span>}</> : '') },
    { head: 'Change', align: 'right', cell: (e) => <strong><Money minor={e.amountMinor} /></strong> },
    { head: 'Note', cell: (e) => <span className="small">{e.description}{e.availableAt && e.bucket === 'pending' && e.type === 'earning' ? ` · available ${dateTime(e.availableAt)}` : ''}</span> },
  ];
  return <Table rows={rows} rowKey={(e) => e.id} empty={empty} columns={columns} />;
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="note">{children}</p>;
}

/** A random key so that a retried request never applies twice. */
export const newIdempotencyKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);
