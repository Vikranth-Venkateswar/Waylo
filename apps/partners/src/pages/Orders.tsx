import { useQuery } from '@tanstack/react-query';
import { Ban, Banknote, Check, CheckCircle2, ChevronRight, CircleDot, Download, Kanban, List, MapPin, MessageSquareText, Package, PackageCheck, Phone, Truck } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { get, post } from '../api';
import { dateTime, downloadCsv, inr, rupees, todayIst } from '../format';
import type { GearOrder, GearOrderStatus } from '../types';
import { APP_NAME, BackLink, Badge, Button, Callout, Card, Confirm, CopyButton, cx, EmptyState, Field, ListState, Modal, PageHeader, QueryState, ReasonDialog, SearchBox, Select, Skeleton, Spinner, Tabs, Thumb, useAction, useDebounced, useList } from '../ui';

const STATUSES: [GearOrderStatus | '', string][] = [
  ['', 'Any status'],
  ['placed', 'New (placed)'],
  ['confirmed', 'Confirmed'],
  ['shipped', 'Shipped'],
  ['delivered', 'Delivered'],
  ['cancelled', 'Cancelled'],
];

const COLUMNS: { status: GearOrderStatus; title: string; hint: string; icon: typeof Package; dot: string }[] = [
  { status: 'placed', title: 'Placed', hint: 'Confirm you can fulfil it', icon: Package, dot: 'bg-warn-dot' },
  { status: 'confirmed', title: 'Confirmed', hint: 'Pack and ship', icon: CheckCircle2, dot: 'bg-brand' },
  { status: 'shipped', title: 'Shipped', hint: 'On the way to the buyer', icon: Truck, dot: 'bg-[#8b6cff]' },
  { status: 'delivered', title: 'Delivered', hint: 'Cash collected', icon: PackageCheck, dot: 'bg-good' },
];

const CodNote = () => (
  <Callout icon={Banknote} title="Cash on delivery">
    The buyer pays you the order total when the parcel arrives. No money for gear passes through the platform, and gear orders do not appear in Earnings.
  </Callout>
);

function exportRows(items: GearOrder[]) {
  downloadCsv(
    `${APP_NAME.toLowerCase()}-gear-orders-${todayIst()}.csv`,
    ['Order', 'Status', 'Product', 'Quantity', 'Unit price (INR)', 'Delivery (INR)', 'Total (INR)', 'Buyer', 'Phone', 'Address', 'City', 'State', 'PIN code', 'Tracking', 'Placed at'],
    items.map((o) => [o.code, o.status, o.product.name, o.quantity, rupees(o.unitPriceMinor), rupees(o.shippingMinor), rupees(o.amountMinor), o.delivery.name, o.delivery.phone, o.delivery.addressLine, o.delivery.city, o.delivery.state, o.delivery.pincode, o.trackingInfo, o.createdAt]),
  );
}

function ShipDialog({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (tracking: string) => void }) {
  const [tracking, setTracking] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(tracking.trim());
  };
  return (
    <Modal title="Mark as shipped" description="The buyer is told their order is on the way." onClose={onClose}>
      <form className="grid gap-4" onSubmit={submit}>
        <Field label="Tracking details (optional)" hint="Courier and tracking number, or a link. Sent to the buyer.">
          <input value={tracking} onChange={(e) => setTracking(e.target.value)} maxLength={300} autoFocus placeholder="e.g. Delhivery 1234567890" />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <Button kind="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" kind="primary" disabled={busy}>
            {busy && <Spinner />}
            {busy ? 'Working…' : 'Mark shipped'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Confirm / ship / deliver straight from a board card. */
function QuickAction({ o }: { o: GearOrder }) {
  const [dialog, setDialog] = useState<'ship' | 'deliver' | null>(null);
  const close = () => setDialog(null);
  const confirm = useAction(() => post(`/partner/orders/${o.id}/confirm`), `Order ${o.code} confirmed. The buyer has been told.`);
  const ship = useAction((trackingInfo: string) => post(`/partner/orders/${o.id}/ship`, { trackingInfo }), `Order ${o.code} marked as shipped`, close);
  const deliver = useAction(() => post(`/partner/orders/${o.id}/deliver`), `Order ${o.code} marked as delivered`, close);
  return (
    <>
      {o.status === 'placed' && (
        <Button small kind="primary" icon={Check} onClick={() => confirm.mutate()} disabled={confirm.isPending}>
          Confirm
        </Button>
      )}
      {o.status === 'confirmed' && (
        <Button small kind="primary" icon={Truck} onClick={() => setDialog('ship')}>
          Mark shipped
        </Button>
      )}
      {o.status === 'shipped' && (
        <Button small kind="primary" icon={PackageCheck} onClick={() => setDialog('deliver')}>
          Mark delivered
        </Button>
      )}
      {dialog === 'ship' && <ShipDialog busy={ship.isPending} onClose={close} onSubmit={(t) => ship.mutate(t)} />}
      {dialog === 'deliver' && <Confirm title="Mark as delivered?" body={<p>Confirm that the parcel reached the buyer and you collected {inr(o.amountMinor)} in cash.</p>} confirm="Mark delivered" busy={deliver.isPending} onClose={close} onConfirm={() => deliver.mutate()} />}
    </>
  );
}

function BoardCard({ o }: { o: GearOrder }) {
  return (
    <li className="card grid gap-2.5 p-3.5">
      <div className="flex items-start gap-2.5">
        <Thumb src={o.product.image} size="sm" />
        <div className="grid min-w-0 flex-1">
          <span className="truncate text-[13px] font-medium">
            {o.quantity} × {o.product.name}
          </span>
          <Link to={`/orders/${o.id}`} className="code-link w-fit">
            {o.code}
          </Link>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-ink-3">
        <span className="flex min-w-0 items-center gap-1 truncate">
          <MapPin className="size-3 shrink-0" aria-hidden />
          {o.delivery.name} · {o.delivery.city}
        </span>
        <span className="shrink-0 font-semibold text-ink tabular">{inr(o.amountMinor)}</span>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
        <span className="text-[11px] text-ink-3">{dateTime(o.createdAt)}</span>
        <QuickAction o={o} />
      </div>
    </li>
  );
}

function Column({ status, title, hint, icon: Icon, dot, q }: (typeof COLUMNS)[number] & { q: string }) {
  const list = useList<GearOrder>('/partner/orders', { status, q }, 20);
  return (
    <section className="flex min-w-[232px] flex-1 flex-col rounded-[22px] border border-line bg-surface-2/70 p-2.5" aria-label={`${title} orders`}>
      <header className="flex items-center justify-between gap-2 px-1.5 pt-1 pb-2.5">
        <div className="flex items-center gap-2">
          <span className={cx('size-2 rounded-full', dot)} aria-hidden />
          <h2 className="text-[14.5px] font-bold">{title}</h2>
          <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-bold text-ink-2 tabular shadow-[var(--shadow-sm)]">
            {list.items.length}
            {list.hasNextPage ? '+' : ''}
          </span>
        </div>
        <Icon className="size-4 text-ink-3" aria-hidden />
      </header>
      {list.isLoading ? (
        <div className="grid gap-2">
          <Skeleton className="h-28 rounded-card" />
          <Skeleton className="h-28 rounded-card" />
        </div>
      ) : list.items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong px-3 py-7 text-center text-xs text-ink-3">{q ? 'No matches' : hint}</p>
      ) : (
        <ul className="grid gap-2">
          {list.items.map((o) => (
            <BoardCard key={o.id} o={o} />
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
          {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </button>
      )}
    </section>
  );
}

function CancelledLane({ q }: { q: string }) {
  const [open, setOpen] = useState(false);
  const list = useList<GearOrder>('/partner/orders', { status: 'cancelled', q }, 20, open);
  return (
    <div className="card">
      <button type="button" className="flex min-h-12 w-full items-center justify-between gap-2 rounded-card px-5 py-3 text-left" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="flex items-center gap-2 text-[13.5px] font-semibold">
          <ChevronRight className={cx('size-4 transition-transform', open && 'rotate-90')} aria-hidden />
          <Ban className="size-4 text-ink-3" aria-hidden /> Cancelled orders
        </span>
        <span className="text-xs text-ink-3">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="border-t border-line p-3">
          {list.isLoading ? (
            <Skeleton className="h-16" />
          ) : list.items.length === 0 ? (
            <p className="p-3 text-center text-[13px] text-ink-3">No cancelled orders.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {list.items.map((o) => (
                <li key={o.id} className="flex items-center gap-3 rounded-lg border border-line p-2.5">
                  <Thumb src={o.product.image} size="sm" />
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate text-[13px]">
                      {o.quantity} × {o.product.name}
                    </span>
                    <span className="text-xs text-ink-3">
                      <Link to={`/orders/${o.id}`} className="code-link">
                        {o.code}
                      </Link>{' '}
                      · {o.cancelledBy === 'seller' ? 'by you' : o.cancelledBy === 'buyer' ? 'by the buyer' : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <div className="mt-2 flex justify-center">
              <Button small onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                Load more
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function OrdersTable({ status, q }: { status: GearOrderStatus | ''; q: string }) {
  const navigate = useNavigate();
  const list = useList<GearOrder>('/partner/orders', { status, q });
  const items = list.items;
  return (
    <>
      <div className="flex justify-end">
        <button type="button" className="btn btn-sm" onClick={() => exportRows(items)} disabled={items.length === 0}>
          <Download className="size-3.5" aria-hidden /> Export CSV
        </button>
      </div>
      {items.length > 0 && (
        <div className="card scroll-x hidden lg:block">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Product</th>
                <th scope="col">Deliver to</th>
                <th scope="col">Placed</th>
                <th scope="col" className="text-right">
                  To collect
                </th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((o) => (
                <tr key={o.id} className="cursor-pointer" onClick={(e) => !(e.target as HTMLElement).closest('a,button') && navigate(`/orders/${o.id}`)}>
                  <td>
                    <Link to={`/orders/${o.id}`} className="code-link">
                      {o.code}
                    </Link>
                  </td>
                  <td className="max-w-64">
                    <div className="flex items-center gap-3">
                      <Thumb src={o.product.image} size="sm" />
                      <span className="truncate">
                        {o.quantity} × {o.product.name}
                      </span>
                    </div>
                  </td>
                  <td>
                    <div className="font-medium">{o.delivery.name}</div>
                    <div className="text-xs text-ink-3">
                      {o.delivery.city}, {o.delivery.state}
                    </div>
                  </td>
                  <td className="text-[13px] whitespace-nowrap">{dateTime(o.createdAt)}</td>
                  <td className="text-right font-semibold whitespace-nowrap tabular">{inr(o.amountMinor)}</td>
                  <td>
                    <Badge value={o.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {items.length > 0 && (
        <ul className="grid gap-2.5 sm:grid-cols-2 lg:hidden">
          {items.map((o) => (
            <li key={o.id} className="card card-hover relative p-4">
              <div className="flex items-start gap-3">
                <Thumb src={o.product.image} />
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <div className="flex items-start justify-between gap-2">
                    <Link to={`/orders/${o.id}`} className="truncate font-semibold text-ink no-underline after:absolute after:inset-0 after:rounded-card after:content-['']">
                      {o.quantity} × {o.product.name}
                    </Link>
                    <Badge value={o.status} />
                  </div>
                  <div className="truncate text-xs text-ink-3">
                    {o.delivery.name} · {o.delivery.city}, {o.delivery.state}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[13px]">
                    <span className="font-mono text-[12.5px] font-semibold text-accent">{o.code}</span>
                    <span className="font-semibold tabular">{inr(o.amountMinor)}</span>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ListState q={list} count={items.length} empty={<EmptyState icon={Package} title={status || q ? 'No orders match' : 'No gear orders yet'} body={status || q ? 'Try another status or search.' : 'When a rider orders one of your gear products it shows up here.'} />} />
    </>
  );
}

export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? '') as GearOrderStatus | '';
  const view = params.get('view') === 'table' || status ? 'table' : 'board';
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  return (
    <>
      <PageHeader title="Gear orders" hint="Confirm new orders, ship them and mark them delivered." />
      <CodNote />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <SearchBox value={search} onChange={setSearch} placeholder="Order number, buyer or product" className="sm:w-72" />
          {view === 'table' && <Select label="Status" className="!w-auto" value={status} onChange={(v) => setParam('status', v)} options={STATUSES} />}
        </div>
        <Tabs
          label="View"
          value={view}
          onChange={(v) => {
            const next = new URLSearchParams(params);
            if (v === 'table') next.set('view', 'table');
            else {
              next.delete('view');
              next.delete('status');
            }
            setParams(next, { replace: true });
          }}
          tabs={[
            ['board', <><Kanban className="size-4" aria-hidden /> Board</>],
            ['table', <><List className="size-4" aria-hidden /> Table</>],
          ]}
        />
      </div>
      {view === 'board' ? (
        <>
          <div className="scroll-x -mx-4 px-4 pb-2 sm:mx-0 sm:px-0">
            <div className="flex gap-3">
              {COLUMNS.map((c) => (
                <Column key={c.status} {...c} q={q} />
              ))}
            </div>
          </div>
          <CancelledLane q={q} />
        </>
      ) : (
        <OrdersTable status={status} q={q} />
      )}
    </>
  );
}

function Steps({ o }: { o: GearOrder }) {
  const steps: [string, string | null][] = [
    ['Placed', o.createdAt],
    ['Confirmed', o.confirmedAt],
    ['Shipped', o.shippedAt],
    ['Delivered', o.deliveredAt],
  ];
  const shown = steps.filter(([, at]) => !(o.status === 'cancelled' && !at));
  const all: { label: string; at: string | null; tone: 'done' | 'todo' | 'bad'; extra?: string }[] = shown.map(([label, at]) => ({ label, at, tone: at ? 'done' : 'todo' }));
  if (o.cancelledAt) all.push({ label: `Cancelled ${o.cancelledBy === 'seller' ? 'by you' : o.cancelledBy === 'buyer' ? 'by the buyer' : ''}`, at: o.cancelledAt, tone: 'bad', extra: o.cancelReason ?? undefined });
  return (
    <ol className="grid">
      {all.map((s, i) => (
        <li key={s.label} className="relative flex gap-3 pb-5 last:pb-0">
          {i < all.length - 1 && <span className={cx('absolute top-6 bottom-0 left-[11px] w-px', s.tone === 'done' ? 'bg-good/40' : 'bg-line')} aria-hidden />}
          <span className={cx('relative grid size-6 shrink-0 place-items-center rounded-full', s.tone === 'done' ? 'bg-good-soft text-good' : s.tone === 'bad' ? 'bg-bad-soft text-bad' : 'bg-surface-2 text-ink-3')}>
            {s.tone === 'done' ? <CheckCircle2 className="size-4" aria-hidden /> : s.tone === 'bad' ? <Ban className="size-3.5" aria-hidden /> : <CircleDot className="size-3.5" aria-hidden />}
          </span>
          <div className="grid gap-0.5 pt-0.5">
            <div className="text-[13.5px] font-medium">{s.label}</div>
            <div className="text-xs text-ink-3">{s.at ? dateTime(s.at) : 'Not yet'}</div>
            {s.extra && <div className="mt-1 rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-ink-2 italic [overflow-wrap:anywhere]">“{s.extra}”</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Line({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-[13.5px]">
      <dt className="text-ink-3">{k}</dt>
      <dd className="m-0 text-right">{children}</dd>
    </div>
  );
}

export function OrderDetailPage() {
  const { id } = useParams();
  const q = useQuery({ queryKey: [`/partner/orders/${id}`], queryFn: () => get<GearOrder>(`/partner/orders/${id}`) });
  const [dialog, setDialog] = useState<'ship' | 'cancel' | 'deliver' | null>(null);
  const close = () => setDialog(null);
  const confirm = useAction(() => post(`/partner/orders/${id}/confirm`), 'Order confirmed. The buyer has been told.');
  const ship = useAction((trackingInfo: string) => post(`/partner/orders/${id}/ship`, { trackingInfo }), 'Marked as shipped', close);
  const deliver = useAction(() => post(`/partner/orders/${id}/deliver`), 'Marked as delivered', close);
  const cancel = useAction((reason: string) => post(`/partner/orders/${id}/cancel`, { reason }), 'Order cancelled. The stock was put back.', close);
  const back = <BackLink to="/orders">Gear orders</BackLink>;
  const o = q.data;
  if (!o) {
    return (
      <>
        <PageHeader title="Order" back={back} />
        <QueryState
          q={q}
          skeleton={
            <div className="grid gap-6 lg:grid-cols-2">
              <Skeleton className="h-56 rounded-card" />
              <Skeleton className="h-56 rounded-card" />
            </div>
          }
        />
      </>
    );
  }
  const d = o.delivery;
  const address = `${d.name}\n${d.addressLine}\n${d.city}, ${d.state} ${d.pincode}\n${d.phone}`;
  return (
    <>
      <PageHeader
        title={`Order ${o.code}`}
        back={back}
        hint={
          <span className="flex flex-wrap items-center gap-2">
            <Badge value={o.status} /> <span className="text-ink-3">Placed {dateTime(o.createdAt)}</span>
          </span>
        }
      >
        {o.status === 'placed' && (
          <Button kind="primary" icon={Check} onClick={() => confirm.mutate()} disabled={confirm.isPending}>
            Confirm order
          </Button>
        )}
        {(o.status === 'placed' || o.status === 'confirmed') && (
          <Button kind={o.status === 'confirmed' ? 'primary' : 'default'} icon={Truck} onClick={() => setDialog('ship')}>
            Mark shipped
          </Button>
        )}
        {o.status === 'shipped' && (
          <Button kind="primary" icon={PackageCheck} onClick={() => setDialog('deliver')}>
            Mark delivered
          </Button>
        )}
        {(o.status === 'placed' || o.status === 'confirmed') && (
          <Button kind="danger" icon={Ban} onClick={() => setDialog('cancel')}>
            Cancel order
          </Button>
        )}
      </PageHeader>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="grid gap-6">
          <Card title="Product">
            <div className="flex flex-col gap-4 sm:flex-row">
              <Thumb src={o.product.image} size="lg" className="w-full sm:w-36" />
              <dl className="flex-1 divide-y divide-line">
                <Line k="Product">
                  {o.product.id ? <Link to={`/listings/gear/${o.product.id}`}>{o.product.name}</Link> : o.product.name}
                  {o.product.brand && <span className="text-ink-3"> · {o.product.brand}</span>}
                </Line>
                <Line k="Quantity">{o.quantity}</Line>
                <Line k="Price each">{inr(o.unitPriceMinor)}</Line>
                <Line k="Delivery">{o.shippingMinor ? inr(o.shippingMinor) : 'Free'}</Line>
                <Line k="Order total">
                  <strong>{inr(o.amountMinor)}</strong>
                </Line>
              </dl>
            </div>
          </Card>
          <Card title="Progress">
            <Steps o={o} />
            {o.trackingInfo && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2.5 text-[13px]">
                <span className="min-w-0">
                  <span className="text-ink-3">Tracking: </span>
                  <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{o.trackingInfo}</span>
                </span>
                <CopyButton text={o.trackingInfo} />
              </div>
            )}
          </Card>
        </div>

        <div className="grid gap-6">
          <div className={cx('flex items-center gap-4 rounded-xl border p-4', o.status === 'cancelled' ? 'border-line bg-surface-2' : 'border-[color-mix(in_srgb,var(--good)_30%,transparent)] bg-good-soft')}>
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-surface text-good shadow-card">
              <Banknote className="size-5" aria-hidden />
            </span>
            <div className="grid">
              <span className="text-xs font-medium text-ink-2">{o.status === 'cancelled' ? 'Nothing to collect' : o.status === 'delivered' ? 'Collected on delivery' : 'Collect on delivery'}</span>
              <span className="figure text-[28px] leading-tight">{inr(o.amountMinor)}</span>
              <span className="text-xs text-ink-3">Cash on delivery. No money for gear passes through {APP_NAME}.</span>
            </div>
          </div>
          <Card title="Deliver to" actions={<CopyButton text={address} label="Copy address" />}>
            <address className="grid gap-1 text-[13.5px] leading-relaxed not-italic [overflow-wrap:anywhere]">
              <strong className="font-semibold">{d.name}</strong>
              <span>{d.addressLine}</span>
              <span>
                {d.city}, {d.state} <span className="font-mono">{d.pincode}</span>
              </span>
            </address>
            <a href={`tel:${d.phone.replace(/[^\d+]/g, '')}`} className="btn mt-4 w-full">
              <Phone className="size-4" aria-hidden /> Call {d.phone}
            </a>
            {o.buyer && (
              <p className="mt-3 text-xs text-ink-3">
                Ordered by {o.buyer.name} @{o.buyer.username}
              </p>
            )}
            {o.note && (
              <div className="mt-3 grid gap-1 rounded-lg bg-surface-2 px-3 py-2.5 text-[13px]">
                <span className="flex items-center gap-1.5 text-xs font-medium text-ink-3">
                  <MessageSquareText className="size-3.5" aria-hidden /> Note from the buyer
                </span>
                <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{o.note}</span>
              </div>
            )}
          </Card>
        </div>
      </div>
      {dialog === 'ship' && <ShipDialog busy={ship.isPending} onClose={close} onSubmit={(t) => ship.mutate(t)} />}
      {dialog === 'deliver' && <Confirm title="Mark as delivered?" body={<p>Confirm that the parcel reached the buyer and you collected {inr(o.amountMinor)} in cash.</p>} confirm="Mark delivered" busy={deliver.isPending} onClose={close} onConfirm={() => deliver.mutate()} />}
      {dialog === 'cancel' && (
        <ReasonDialog
          title="Cancel this order?"
          label="Reason (sent to the buyer)"
          confirm="Cancel order"
          danger
          busy={cancel.isPending}
          extra={<Callout tone="warn">Nothing is due from the buyer, and the {o.quantity} item(s) go back into stock. This cannot be undone.</Callout>}
          onClose={close}
          onSubmit={(r) => cancel.mutate(r)}
        />
      )}
    </>
  );
}
