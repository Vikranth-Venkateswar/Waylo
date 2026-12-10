import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { get, patch, post, put } from '../../api';
import { bpsToPercent, inr, minorToRupees, percentToBps, rupeesToMinor } from '../../money';
import { Badge, Button, Card, Confirm, dateTime, Field, fromLocalInput, Modal, num, PageHeader, QueryState, Select, Table, toLocalInput, useAction, useToast } from '../../ui';
import { Note } from './common';

export interface Programme {
  id: string;
  key: string;
  name: string;
  description: string;
  opensAt?: string;
  closesAt?: string;
  isFounding: boolean;
  isDefault: boolean;
  active: boolean;
  enrolmentOpen: boolean;
  subscriptionPlatformBps: number;
  adsPlatformBps: number;
  creatorCount: number;
}

interface Setting {
  key: string;
  value: number | boolean | string;
  default: number | boolean | string;
  isDefault: boolean;
  type: string;
  updatedAt?: string;
}

const SETTING_LABEL: Record<string, [string, string]> = {
  'payout.minWithdrawalMinor': ['Minimum withdrawal', 'The smallest payout a creator may request.'],
  'payout.tdsBps': ['TDS on payouts', 'Tax deducted at source from each payout. Set this with your accountant.'],
  'earnings.holdDays': ['Earnings hold period (days)', 'How long an earning stays pending (the refund window) before it can be withdrawn.'],
  'tax.gstBps': ['GST included in prices', 'Tax carved out of what users pay before commission is calculated. Set this with your accountant.'],
  'subscription.minPriceMinor': ['Subscription: lowest monthly price', ''],
  'subscription.maxPriceMinor': ['Subscription: highest monthly price', ''],
  'monetisation.subscriptionsEnabled': ['Creator subscriptions', 'Master switch.'],
  'monetisation.liveEnabled': ['Live streaming', 'Master switch.'],
  'monetisation.requireCreatorApproval': ['Creators need staff approval', 'When on, a creator earns only after an administrator approves them.'],
};

const kindOf = (s: Setting): 'money' | 'percent' | 'boolean' | 'number' => (typeof s.default === 'boolean' ? 'boolean' : s.key.endsWith('Minor') ? 'money' : s.key.endsWith('Bps') ? 'percent' : 'number');
const show = (s: Setting, v: number | boolean | string) => {
  const k = kindOf(s);
  return k === 'boolean' ? (v ? 'On' : 'Off') : k === 'money' ? inr(v as number) : k === 'percent' ? `${(v as number) / 100}%` : String(v);
};
const share = (bps: number) => `${bps / 100}% / ${(10_000 - bps) / 100}%`;

export function ProgrammesPage({ isAdmin }: { isAdmin: boolean }) {
  const programmes = useQuery({ queryKey: ['/admin/monetisation/programmes'], queryFn: () => get<Programme[]>('/admin/monetisation/programmes') });
  const settings = useQuery({ queryKey: ['/admin/monetisation/settings'], queryFn: () => get<Setting[]>('/admin/monetisation/settings') });
  const [editing, setEditing] = useState<Programme | 'new' | null>(null);
  const [setting, setSetting] = useState<Setting | null>(null);
  const founding = programmes.data?.find((p) => p.isFounding);

  return (
    <>
      <PageHeader title="Programme configuration" hint="Commission programmes and the platform's monetisation settings. Every change here is recorded in the audit log.">
        {isAdmin && <Button kind="primary" onClick={() => setEditing('new')}>New programme</Button>}
      </PageHeader>

      {founding && (
        <Card title="Founding creator programme" actions={isAdmin ? <Button onClick={() => setEditing(founding)}>Edit dates and rates</Button> : undefined}>
          <dl className="kv">
            <dt>Enrolment opens</dt>
            <dd>{founding.opensAt ? dateTime(founding.opensAt) : <span className="muted">Not set. Set this at launch.</span>}</dd>
            <dt>Enrolment closes</dt>
            <dd>{founding.closesAt ? dateTime(founding.closesAt) : <span className="muted">Not set</span>}</dd>
            <dt>Enrolment now</dt>
            <dd>{founding.enrolmentOpen ? <Badge value="open" tone="good" /> : <Badge value="closed" tone="neutral" />}</dd>
            <dt>Founding creators</dt>
            <dd>{num(founding.creatorCount)}</dd>
          </dl>
          <p className="muted small" style={{ marginTop: 10 }}>
            A creator approved while enrolment is open joins this programme and keeps its rates after it closes. Until both dates are set, nobody can join it.
          </p>
        </Card>
      )}

      <Card title="Commission programmes">
        <QueryState q={programmes} />
        {programmes.data && (
          <Table
            rows={programmes.data}
            rowKey={(p) => p.id}
            columns={[
              { head: 'Programme', cell: (p) => (<><div>{p.name} {p.isFounding && <Badge value="founding" tone="accent" />} {p.isDefault && <Badge value="default" tone="neutral" />}</div><div className="muted small mono">{p.key}</div></>) },
              { head: 'Status', cell: (p) => <Badge value={p.active ? 'active' : 'inactive'} tone={p.active ? 'good' : 'neutral'} /> },
              { head: 'Enrolment window', cell: (p) => (p.isDefault ? <span className="muted">Everyone outside a window</span> : p.opensAt || p.closesAt ? <span className="small">{dateTime(p.opensAt)} → {dateTime(p.closesAt)}</span> : <span className="muted">Not set</span>) },
              { head: 'Subscriptions', cell: (p) => share(p.subscriptionPlatformBps) },
              { head: 'Creators', align: 'right', cell: (p) => num(p.creatorCount) },
              { head: '', align: 'right', cell: (p) => (isAdmin ? <Button onClick={() => setEditing(p)}>Edit</Button> : null) },
            ]}
          />
        )}
        <p className="muted small" style={{ marginTop: 10 }}>Rates are shown as platform share / creator share. Changing a programme's rates applies to earnings from now on: entries already in the ledger keep their rate. For a new future programme, create a new one rather than editing an existing one.</p>
      </Card>

      <Card title="Settings">
        <QueryState q={settings} />
        {settings.data && (
          <Table
            rows={settings.data}
            rowKey={(s) => s.key}
            columns={[
              { head: 'Setting', cell: (s) => (<><div>{SETTING_LABEL[s.key]?.[0] ?? s.key}</div><div className="muted small">{SETTING_LABEL[s.key]?.[1] || <span className="mono">{s.key}</span>}</div></>) },
              { head: 'Current value', cell: (s) => <strong>{show(s, s.value)}</strong> },
              { head: 'Default', cell: (s) => <span className="muted">{show(s, s.default)}</span> },
              { head: 'Changed', cell: (s) => (s.isDefault ? <span className="muted">never</span> : dateTime(s.updatedAt)) },
              { head: '', align: 'right', cell: (s) => (isAdmin ? <Button onClick={() => setSetting(s)}>Change</Button> : null) },
            ]}
          />
        )}
      </Card>

      {editing && <ProgrammeForm programme={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {setting && <SettingForm setting={setting} onClose={() => setSetting(null)} />}
    </>
  );
}

function ProgrammeForm({ programme, onClose }: { programme: Programme | null; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    key: programme?.key ?? '',
    name: programme?.name ?? '',
    description: programme?.description ?? '',
    opensAt: toLocalInput(programme?.opensAt),
    closesAt: toLocalInput(programme?.closesAt),
    isFounding: programme?.isFounding ?? false,
    isDefault: programme?.isDefault ?? false,
    active: programme?.active ?? true,
    subscription: bpsToPercent(programme?.subscriptionPlatformBps ?? 3000),
  });
  const [confirming, setConfirming] = useState<Record<string, unknown> | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(async (body: Record<string, unknown>) => {
    if (programme) await patch(`/admin/monetisation/programmes/${programme.id}`, body);
    else await post('/admin/monetisation/programmes', body);
    onClose();
  }, 'Programme saved');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const rates = { subscriptionPlatformBps: percentToBps(f.subscription) };
    if (Object.values(rates).some((v) => v === null)) return toast('Rates must be percentages between 0 and 100.', 'error');
    if (f.opensAt && f.closesAt && new Date(f.closesAt) <= new Date(f.opensAt)) return toast('Enrolment must close after it opens.', 'error');
    const common = { name: f.name.trim(), description: f.description.trim(), opensAt: f.opensAt ? fromLocalInput(f.opensAt) : null, closesAt: f.closesAt ? fromLocalInput(f.closesAt) : null, isFounding: f.isFounding, ...rates };
    if (!programme) return setConfirming({ ...common, key: f.key.trim(), isDefault: f.isDefault, active: f.active });
    const body: Record<string, unknown> = { ...common };
    if (!programme.isDefault) body.active = f.active;
    if (f.isDefault && !programme.isDefault) body.isDefault = true;
    setConfirming(body);
  };
  const ratesChanged = programme && percentToBps(f.subscription) !== programme.subscriptionPlatformBps;

  return (
    <Modal title={programme ? `Edit programme: ${programme.name}` : 'New commission programme'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Name"><input value={f.name} onChange={set('name')} required minLength={2} maxLength={80} /></Field>
          <Field label="Key" hint={programme ? 'Cannot be changed.' : 'Lower-case letters, digits and dashes. Cannot be changed later.'}>
            <input value={f.key} onChange={set('key')} required pattern="[a-z][a-z0-9-]{1,39}" disabled={!!programme} />
          </Field>
        </div>
        <Field label="Description"><textarea rows={2} value={f.description} onChange={set('description')} maxLength={500} /></Field>
        <div className="form-grid">
          <Field label="Enrolment opens" hint="Creators approved from this moment join the programme.">
            <input type="datetime-local" value={f.opensAt} onChange={set('opensAt')} />
          </Field>
          <Field label="Enrolment closes" hint="Leave both empty for no enrolment window.">
            <input type="datetime-local" value={f.closesAt} onChange={set('closesAt')} />
          </Field>
        </div>
        <div className="form-grid">
          <Field label="Platform share: subscriptions (%)" hint={`Creator keeps ${100 - (Number(f.subscription) || 0)}%`}><input inputMode="decimal" value={f.subscription} onChange={set('subscription')} required /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={f.isFounding} onChange={(e) => setF({ ...f, isFounding: e.target.checked })} /> Founding programme (members are shown as founding creators)</label>
        <label className="check"><input type="checkbox" checked={f.active} disabled={programme?.isDefault} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active {programme?.isDefault && <span className="muted">(the default programme is always active)</span>}</label>
        <label className="check"><input type="checkbox" checked={f.isDefault} disabled={programme?.isDefault} onChange={(e) => setF({ ...f, isDefault: e.target.checked })} /> Default programme for creators approved outside every enrolment window</label>
        {programme && programme.creatorCount > 0 && <Note>{num(programme.creatorCount)} creator(s) are in this programme. A rate change applies to their earnings from now on.</Note>}
        <div className="row end">
          <Button kind="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary" disabled={save.isPending}>Review and save</Button>
        </div>
      </form>
      {confirming && (
        <Confirm
          title={programme ? 'Save these changes?' : 'Create this programme?'}
          confirm="Save"
          danger={!!ratesChanged}
          body={
            <>
              <p>Subscriptions: platform {f.subscription}%.</p>
              {ratesChanged && <p style={{ marginTop: 8 }}>The commission rates are changing. This affects what {num(programme!.creatorCount)} creator(s) earn on every payment from now on.</p>}
              {confirming.isDefault === true && <p style={{ marginTop: 8 }}>This becomes the default programme; the current default stops being the default.</p>}
            </>
          }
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

function SettingForm({ setting, onClose }: { setting: Setting; onClose: () => void }) {
  const kind = kindOf(setting);
  const initial = kind === 'boolean' ? String(setting.value) : kind === 'money' ? minorToRupees(setting.value as number) : kind === 'percent' ? bpsToPercent(setting.value as number) : String(setting.value);
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const label = SETTING_LABEL[setting.key]?.[0] ?? setting.key;
  const save = useAction(async (value: number | boolean) => {
    try {
      await put(`/admin/monetisation/settings/${encodeURIComponent(setting.key)}`, { value });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The value was not accepted.');
      throw e;
    }
  }, 'Setting updated');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    let value: number | boolean | null;
    if (kind === 'boolean') value = text === 'true';
    else if (kind === 'money') value = rupeesToMinor(text);
    else if (kind === 'percent') value = percentToBps(text);
    else value = /^\d+$/.test(text.trim()) ? Number(text.trim()) : null;
    if (value === null || (typeof value === 'number' && value < 0)) return setError(kind === 'money' ? 'Enter an amount in rupees, for example 500 or 499.50.' : kind === 'percent' ? 'Enter a percentage between 0 and 100.' : 'Enter a whole number.');
    save.mutate(value);
  };

  return (
    <Modal title={`Change: ${label}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label={kind === 'money' ? `${label} (₹)` : kind === 'percent' ? `${label} (%)` : label} hint={`Default: ${show(setting, setting.default)}. ${SETTING_LABEL[setting.key]?.[1] ?? ''}`}>
          {kind === 'boolean' ? <Select label={label} value={text} onChange={setText} options={[['true', 'On'], ['false', 'Off']]} /> : <input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} autoFocus required />}
        </Field>
        {error && <p className="error-box">{error}</p>}
        <p className="muted small">Takes effect immediately for new requests. The previous and new value are written to the audit log.</p>
        <div className="row end">
          <Button kind="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary" disabled={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
