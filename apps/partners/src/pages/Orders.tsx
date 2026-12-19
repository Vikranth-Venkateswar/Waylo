import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { get, post } from '../api';
import { dateTime, inr } from '../format';
import type { GearOrder, GearOrderStatus } from '../types';
import { Badge, Button, Card, Confirm, Field, ListState, Modal, PageHeader, QueryState, ReasonDialog, SearchBox, Select, Thumb, useAction, useDebounced, useList } from '../ui';

const STATUSES: [GearOrderStatus | '', string][] = [
  ['', 'Any status'],
  ['placed', 'New (placed)'],
  ['confirmed', 'Confirmed'],
  ['shipped', 'Shipped'],
  ['delivered', 'Delivered'],
  ['cancelled', 'Cancelled'],
];

const CodNote = () => (
  <p className="note">
    <strong>Cash on delivery.</strong> The buyer pays you the order total when the parcel arrives. No money for gear passes through the platform, and gear orders do not appear in Earnings.
  </p>
);

export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? '') as GearOrderStatus | '';
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useList<GearOrder>('/partner/orders', { status, q });
  return (
    <>
      <PageHeader title="Gear orders" hint="Confirm new orders, ship them and mark them delivered." />
      <CodNote />
      <div className="toolbar">
        <div className="filters">
          <Select
            label="Status"
            value={status}
            onChange={(v) => {
              const next = new URLSearchParams(params);
              if (v) next.set('status', v);
              else next.delete('status');
              setParams(next, { replace: true });
            }}
            options={STATUSES}
          />
        </div>
        <SearchBox value={search} onChange={setSearch} placeholder="Order number, buyer or product" />
      </div>
      <ul className="rows">
        {list.items.map((o) => (
          <li key={o.id}>
            <Link to={`/orders/${o.id}`} className="row-item">
              <Thumb src={o.product.image} />
              <div className="row-main">
                <div className="row between">
                  <strong className="clip">
                    {o.quantity} × {o.product.name}
                  </strong>
                  <Badge value={o.status} />
                </div>
                <div className="muted small">
                  {o.delivery.name} · {o.delivery.city}, {o.delivery.state} · {dateTime(o.createdAt)}
                </div>
                <div className="small mono">{o.code}</div>
              </div>
              <div className="row-amount">
                {inr(o.amountMinor)}
                <div className="muted small">cash on delivery</div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <ListState q={list} count={list.items.length} emptyText={status || q ? 'No orders match.' : 'No gear orders yet.'} />
    </>
  );
}

function ShipDialog({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (tracking: string) => void }) {
  const [tracking, setTracking] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(tracking.trim());
  };
  return (
    <Modal title="Mark as shipped" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="Tracking details (optional)" hint="Courier and tracking number, or a link. Sent to the buyer.">
          <input value={tracking} onChange={(e) => setTracking(e.target.value)} maxLength={300} autoFocus />
        </Field>
        <div className="row end">
          <Button kind="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" kind="primary" disabled={busy}>
            {busy ? 'Working…' : 'Mark shipped'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Steps({ o }: { o: GearOrder }) {
  const steps: [string, string | null][] = [
    ['Placed', o.createdAt],
    ['Confirmed', o.confirmedAt],
    ['Shipped', o.shippedAt],
    ['Delivered', o.deliveredAt],
  ];
  return (
    <ol className="timeline">
      {steps.map(([label, at]) =>
        o.status === 'cancelled' && !at ? null : (
          <li key={label} className={at ? 'done' : ''}>
            <div>{label}</div>
            <div className="muted small">{at ? dateTime(at) : 'Not yet'}</div>
          </li>
        ),
      )}
      {o.cancelledAt && (
        <li className="done">
          <div>Cancelled {o.cancelledBy === 'seller' ? 'by you' : o.cancelledBy === 'buyer' ? 'by the buyer' : ''}</div>
          <div className="muted small">{dateTime(o.cancelledAt)}</div>
          {o.cancelReason && <div className="small quote">“{o.cancelReason}”</div>}
        </li>
      )}
    </ol>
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
  const back = (
    <Link to="/orders" className="back">
      ← Gear orders
    </Link>
  );
  const o = q.data;
  if (!o) {
    return (
      <>
        <PageHeader title="Order" back={back} />
        <QueryState q={q} />
      </>
    );
  }
  const d = o.delivery;
  return (
    <>
      <PageHeader title={`Order ${o.code}`} back={back} hint={<Badge value={o.status} />}>
        {o.status === 'placed' && (
          <Button kind="primary" onClick={() => confirm.mutate()} disabled={confirm.isPending}>
            Confirm order
          </Button>
        )}
        {(o.status === 'placed' || o.status === 'confirmed') && (
          <Button kind={o.status === 'confirmed' ? 'primary' : 'default'} onClick={() => setDialog('ship')}>
            Mark shipped
          </Button>
        )}
        {o.status === 'shipped' && (
          <Button kind="primary" onClick={() => setDialog('deliver')}>
            Mark delivered
          </Button>
        )}
        {(o.status === 'placed' || o.status === 'confirmed') && (
          <Button kind="danger" onClick={() => setDialog('cancel')}>
            Cancel order
          </Button>
        )}
      </PageHeader>
      <CodNote />
      <div className="grid cols-2">
        <Card title="Product">
          <div className="row nowrap" style={{ alignItems: 'flex-start' }}>
            <Thumb src={o.product.image} size="lg" />
            <dl className="kv">
              <dt>Product</dt>
              <dd>
                {o.product.id ? <Link to={`/listings/gear/${o.product.id}`}>{o.product.name}</Link> : o.product.name}
                {o.product.brand && <span className="muted"> · {o.product.brand}</span>}
              </dd>
              <dt>Quantity</dt>
              <dd>{o.quantity}</dd>
              <dt>Price each</dt>
              <dd>{inr(o.unitPriceMinor)}</dd>
              <dt>Delivery</dt>
              <dd>{o.shippingMinor ? inr(o.shippingMinor) : 'Free'}</dd>
              <dt>To collect</dt>
              <dd>
                <strong>{inr(o.amountMinor)}</strong> in cash on delivery
              </dd>
            </dl>
          </div>
        </Card>
        <Card title="Deliver to">
          <address className="address">
            <strong>{d.name}</strong>
            <br />
            {d.addressLine}
            <br />
            {d.city}, {d.state} {d.pincode}
            <br />
            <a href={`tel:${d.phone.replace(/[^\d+]/g, '')}`}>{d.phone}</a>
          </address>
          {o.buyer && (
            <p className="muted small" style={{ marginTop: 8 }}>
              Ordered by {o.buyer.name} @{o.buyer.username}
            </p>
          )}
          {o.note && (
            <p className="small pre" style={{ marginTop: 8 }}>
              Note: {o.note}
            </p>
          )}
        </Card>
        <Card title="Progress">
          <Steps o={o} />
          {o.trackingInfo && (
            <p className="small" style={{ marginTop: 8 }}>
              Tracking: <span className="pre">{o.trackingInfo}</span>
            </p>
          )}
        </Card>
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
          extra={<p className="note">Nothing is due from the buyer, and the {o.quantity} item(s) go back into stock. This cannot be undone.</p>}
          onClose={close}
          onSubmit={(r) => cancel.mutate(r)}
        />
      )}
    </>
  );
}
