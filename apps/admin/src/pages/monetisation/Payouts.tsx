import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, get, post } from '../../api';
import { inr } from '../../money';
import { Badge, Button, Card, dateTime, Field, ListState, Modal, num, PageHeader, QueryState, ReasonDialog, Select, Table, useAction, useList, useToast } from '../../ui';
import { type Kyc, KycDetails, type LedgerEntry, LedgerTable, Money, Note, type Payout, Tabs, UserCell, type UserRef } from './common';

type PayoutRow = Payout & { creator: UserRef; provider?: string };
interface PayoutDetail extends PayoutRow {
  providerPayoutId?: string;
  kyc?: Kyc;
  transactions: { id: string; provider: string; providerRef?: string; status: string; utr?: string; createdAt: string }[];
  ledger: LedgerEntry[];
}
interface TaxReport {
  financialYear: string;
  currency: string;
  rows: { creatorId: string; username: string; name: string; legalName: string; panLast4: string; gstin: string; payouts: number; grossPaidOutMinor: number; tdsMinor: number; netPaidMinor: number }[];
}

const STATUSES: [string, string][] = [['', 'Any status'], ['requested', 'Requested'], ['approved', 'Approved'], ['processing', 'Processing'], ['paid', 'Paid'], ['failed', 'Failed'], ['rejected', 'Rejected'], ['cancelled', 'Cancelled']];

export function PayoutsPage({ isAdmin }: { isAdmin: boolean }) {
  const [tab, setTab] = useState<'queue' | 'report'>('queue');
  return (
    <>
      <PageHeader title="Payouts" hint="Withdrawal requests from creators. A payout becomes “paid” only when the payout provider confirms the bank transfer; it cannot be marked paid by hand.">
        {isAdmin && <Tabs value={tab} onChange={setTab} tabs={[['queue', 'Payout queue'], ['report', 'Tax report']]} />}
      </PageHeader>
      {tab === 'queue' ? <Queue isAdmin={isAdmin} /> : <Report />}
    </>
  );
}

function Queue({ isAdmin }: { isAdmin: boolean }) {
  const [status, setStatus] = useState('requested');
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useList<PayoutRow>('/admin/monetisation/payouts', { status });
  return (
    <>
      <Card actions={<Select label="Status" value={status} onChange={setStatus} options={STATUSES} />} title="Requests">
        <Table
          rows={list.items}
          rowKey={(p) => p.id}
          empty={list.isLoading ? '' : 'No payouts with this status.'}
          columns={[
            { head: 'Requested', cell: (p) => dateTime(p.requestedAt) },
            { head: 'Creator', cell: (p) => <UserCell user={p.creator} /> },
            { head: 'Amount', align: 'right', cell: (p) => <Money minor={p.amountMinor} /> },
            { head: 'TDS', align: 'right', cell: (p) => <Money minor={p.tdsMinor} /> },
            { head: 'Bank transfer', align: 'right', cell: (p) => <Money minor={p.netMinor} /> },
            { head: 'Status', cell: (p) => <Badge value={p.status} /> },
            { head: 'UTR', cell: (p) => <span className="mono">{p.utr ?? ''}</span> },
            { head: '', align: 'right', cell: (p) => <Button onClick={() => setOpenId(p.id)}>Open</Button> },
          ]}
        />
        <ListState q={list} />
      </Card>
      {openId && <PayoutDialog id={openId} isAdmin={isAdmin} onClose={() => setOpenId(null)} />}
    </>
  );
}

function PayoutDialog({ id, isAdmin, onClose }: { id: string; isAdmin: boolean; onClose: () => void }) {
  const base = `/admin/monetisation/payouts/${id}`;
  const toast = useToast();
  const detail = useQuery({ queryKey: [base], queryFn: () => get<PayoutDetail>(base) });
  const [dialog, setDialog] = useState<'approve' | 'reject' | 'send' | null>(null);
  const [note, setNote] = useState('');
  const told = (r: unknown) => {
    const m = (r as { message?: string; sent?: boolean } | undefined)?.message;
    if (m) toast(m, (r as { sent?: boolean }).sent ? 'ok' : 'error');
  };
  const approve = useAction(async () => told(await post(`${base}/approve`, { note: note.trim() || undefined })));
  const send = useAction(async () => told(await post(`${base}/send`)));
  const reject = useAction((reason: string) => post(`${base}/reject`, { reason }), 'Payout rejected; the money is back in the creator\'s available balance');
  const p = detail.data;

  return (
    <Modal title="Payout request" onClose={onClose} wide>
      <QueryState q={detail} />
      {p && (
        <div className="form">
          <dl className="kv">
            <dt>Creator</dt>
            <dd>{p.creator.name} <span className="muted">@{p.creator.username}</span></dd>
            <dt>Status</dt>
            <dd><Badge value={p.status} /> {p.failureReason && <span className="muted">{p.failureReason}</span>}</dd>
            <dt>Requested amount</dt>
            <dd>{inr(p.amountMinor)}</dd>
            <dt>TDS deducted</dt>
            <dd>{inr(p.tdsMinor)} {p.status === 'requested' && <span className="muted">(fixed at approval from the TDS setting)</span>}</dd>
            <dt>Bank transfer</dt>
            <dd><strong>{inr(p.netMinor)}</strong></dd>
            <dt>Financial year</dt>
            <dd>{p.financialYear}</dd>
            <dt>Requested</dt>
            <dd>{dateTime(p.requestedAt)}</dd>
            <dt>Reviewed</dt>
            <dd>{dateTime(p.reviewedAt)} {p.reviewNote && <span className="muted">· {p.reviewNote}</span>}</dd>
            <dt>Completed</dt>
            <dd>{dateTime(p.processedAt)} {p.utr && <span className="mono">· UTR {p.utr}</span>}</dd>
            <dt>Provider</dt>
            <dd>{p.provider ?? <span className="muted">not sent yet</span>} {p.providerPayoutId && <span className="mono muted">{p.providerPayoutId}</span>}</dd>
          </dl>

          {p.kyc && <KycDetails kyc={p.kyc} />}
          {p.kyc && p.kyc.status !== 'verified' && <Note>This creator's KYC is not verified. The payout cannot be approved until it is.</Note>}

          {isAdmin && (
            <div className="row">
              {p.status === 'requested' && <Button kind="primary" onClick={() => setDialog('approve')}>Approve and send…</Button>}
              {p.status === 'approved' && <Button kind="primary" onClick={() => setDialog('send')}>Send to payout provider…</Button>}
              {(p.status === 'requested' || p.status === 'approved') && <Button kind="danger" onClick={() => setDialog('reject')}>Reject…</Button>}
            </div>
          )}
          {p.status === 'processing' && <Note>The transfer is with the payout provider. This page updates to “paid” or “failed” when the provider reports the result.</Note>}

          {p.transactions.length > 0 && (
            <div>
              <div className="field-label">Transfer attempts</div>
              <Table
                rows={p.transactions}
                rowKey={(t) => t.id}
                columns={[
                  { head: 'When', cell: (t) => dateTime(t.createdAt) },
                  { head: 'Provider', cell: (t) => t.provider },
                  { head: 'Reference', cell: (t) => <span className="mono">{t.providerRef ?? ''}</span> },
                  { head: 'Status', cell: (t) => <Badge value={t.status} /> },
                  { head: 'UTR', cell: (t) => <span className="mono">{t.utr ?? ''}</span> },
                ]}
              />
            </div>
          )}
          <div>
            <div className="field-label">Ledger entries for this payout</div>
            <LedgerTable rows={p.ledger} />
          </div>
        </div>
      )}

      {dialog === 'approve' && p && (
        <Modal title="Approve this payout?" onClose={() => setDialog(null)}>
          <div className="form">
            <p>
              {inr(p.amountMinor)} to {p.creator.name}, bank account ending {p.kyc?.bankAccountLast4 ?? '—'}. TDS is deducted at the current setting and the rest is handed to the payout provider straight away.
            </p>
            <Field label="Note (optional)" hint="Kept with the request."><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
            <div className="row end">
              <Button kind="ghost" onClick={() => setDialog(null)}>Cancel</Button>
              <Button kind="primary" disabled={approve.isPending} onClick={() => { approve.mutate(); setDialog(null); }}>Approve and send</Button>
            </div>
          </div>
        </Modal>
      )}
      {dialog === 'send' && p && (
        <Modal title="Send to the payout provider?" onClose={() => setDialog(null)}>
          <div className="form">
            <p>Retries handing this approved payout ({inr(p.netMinor)}) to the payout provider. Nothing is sent twice: the provider is given the same reference each time.</p>
            <div className="row end">
              <Button kind="ghost" onClick={() => setDialog(null)}>Cancel</Button>
              <Button kind="primary" disabled={send.isPending} onClick={() => { send.mutate(); setDialog(null); }}>Send</Button>
            </div>
          </div>
        </Modal>
      )}
      {dialog === 'reject' && (
        <ReasonDialog title="Reject this payout" label="Reason (shown to the creator)" confirm="Reject" danger onClose={() => setDialog(null)} onSubmit={(reason) => { reject.mutate(reason); setDialog(null); }} />
      )}
    </Modal>
  );
}

function currentFinancialYear(): string {
  const now = new Date();
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

function Report() {
  const toast = useToast();
  const [input, setInput] = useState(currentFinancialYear());
  const [financialYear, setFinancialYear] = useState(input);
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['/admin/monetisation/reports/payouts', financialYear], queryFn: () => get<TaxReport>('/admin/monetisation/reports/payouts', { financialYear }) });
  const r = q.data;
  const sum = (k: 'grossPaidOutMinor' | 'tdsMinor' | 'netPaidMinor') => (r ? r.rows.reduce((s, x) => s + x[k], 0) : 0);

  const download = async () => {
    setBusy(true);
    try {
      // Fetched through the signed-in session, then saved from memory: the report never sits at a public address.
      const csv = await api<string>('GET', '/admin/monetisation/reports/payouts', undefined, { financialYear, format: 'csv' });
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `waylo-payouts-${financialYear}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not download the report', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={`Payouts and TDS, financial year ${financialYear}`}
      actions={
        <>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (/^\d{4}-\d{2}$/.test(input.trim())) setFinancialYear(input.trim());
              else toast('Write the financial year as 2026-27.', 'error');
            }}
          >
            <input value={input} onChange={(e) => setInput(e.target.value)} aria-label="Financial year" placeholder="2026-27" style={{ width: 110 }} />
            <Button type="submit">Show</Button>
          </form>
          <Button onClick={() => void download()} disabled={busy || !r || r.rows.length === 0}>{busy ? 'Preparing…' : 'Download CSV'}</Button>
        </>
      }
    >
      <QueryState q={q} />
      {r && (
        <>
          <Table
            rows={r.rows}
            rowKey={(x) => x.creatorId}
            empty="No payouts were completed in this financial year."
            columns={[
              { head: 'Creator', cell: (x) => (<><div>{x.name}</div><div className="muted small">@{x.username}</div></>) },
              { head: 'Legal name', cell: (x) => x.legalName || '—' },
              { head: 'PAN', cell: (x) => <span className="mono">{x.panLast4 ? `•••• ${x.panLast4}` : '—'}</span> },
              { head: 'GSTIN', cell: (x) => <span className="mono">{x.gstin || '—'}</span> },
              { head: 'Payouts', align: 'right', cell: (x) => num(x.payouts) },
              { head: 'Gross paid out', align: 'right', cell: (x) => <Money minor={x.grossPaidOutMinor} /> },
              { head: 'TDS', align: 'right', cell: (x) => <Money minor={x.tdsMinor} /> },
              { head: 'Net paid', align: 'right', cell: (x) => <Money minor={x.netPaidMinor} /> },
            ]}
          />
          {r.rows.length > 0 && <p className="muted small" style={{ marginTop: 10 }}>Totals: gross {inr(sum('grossPaidOutMinor'))} · TDS {inr(sum('tdsMinor'))} · net {inr(sum('netPaidMinor'))}. A payout counts in the financial year it was requested in. Downloading the CSV is recorded in the audit log.</p>}
        </>
      )}
    </Card>
  );
}
