import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { get, post } from '../api';
import { dateTime, day, inr, plural, todayIst } from '../format';
import type { Booking, BookingStatus } from '../types';
import { Badge, Button, Card, ListState, PageHeader, QueryState, ReasonDialog, SearchBox, Select, Thumb, useAction, useDebounced, useList } from '../ui';

const STATUSES: [BookingStatus | '', string][] = [
  ['', 'Any status'],
  ['confirmed', 'Confirmed'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
  ['pendingPayment', 'Awaiting payment'],
  ['expired', 'Expired'],
];

export function when(b: Booking): string {
  if (b.kind === 'stay') return `${day(b.startDate)} → ${day(b.endDate)} · ${plural(b.nights, 'night')}`;
  return `${day(b.startDate, true)}${b.startTime ? `, ${b.startTime}` : ''}`;
}

function who(b: Booking): string {
  return b.kind === 'stay' ? `${plural(b.rooms, 'room')} · ${plural(b.guests, 'guest')}` : plural(b.guests, 'person', 'people');
}

export function BookingsPage() {
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? '') as BookingStatus | '';
  const kind = (params.get('kind') ?? '') as 'stay' | 'experience' | '';
  const whenF = (params.get('when') ?? '') as 'upcoming' | 'past' | '';
  const [search, setSearch] = useState(params.get('q') ?? '');
  const q = useDebounced(search.trim());
  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const list = useList<Booking>('/partner/bookings', { status, kind, when: whenF, q });
  const filtered = Boolean(status || kind || whenF || q);

  return (
    <>
      <PageHeader title="Bookings" hint="Stays and experiences booked and paid online. Bookings still waiting for the guest's payment are hidden unless you filter for them." />
      <div className="toolbar">
        <div className="filters">
          <Select label="Status" value={status} onChange={(v) => setParam('status', v)} options={STATUSES} />
          <Select
            label="Type"
            value={kind}
            onChange={(v) => setParam('kind', v)}
            options={[
              ['', 'Stays and experiences'],
              ['stay', 'Stays'],
              ['experience', 'Experiences'],
            ]}
          />
          <Select
            label="When"
            value={whenF}
            onChange={(v) => setParam('when', v)}
            options={[
              ['', 'Any date'],
              ['upcoming', 'Upcoming'],
              ['past', 'Past'],
            ]}
          />
        </div>
        <SearchBox value={search} onChange={setSearch} placeholder="Reference, guest or listing" />
      </div>
      <ul className="rows">
        {list.items.map((b) => (
          <li key={b.id}>
            <Link to={`/bookings/${b.id}`} className="row-item">
              <Thumb src={b.listing.image} />
              <div className="row-main">
                <div className="row between">
                  <strong className="clip">{b.listing.name}</strong>
                  <Badge value={b.status} />
                </div>
                <div className="muted small">
                  {when(b)} · {who(b)}
                </div>
                <div className="small">
                  {b.contactName} · <span className="mono">{b.code}</span>
                </div>
              </div>
              <div className="row-amount">
                {inr(b.amountMinor)}
                {b.refundMinor > 0 && <div className="muted small">refunded {inr(b.refundMinor)}</div>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <ListState q={list} count={list.items.length} emptyText={filtered ? 'No bookings match these filters.' : 'No bookings yet. They appear here as soon as a guest pays.'} />
    </>
  );
}

function Timeline({ b }: { b: Booking }) {
  const steps: [string, string | null, string?][] = [
    ['Requested', b.createdAt],
    ['Paid and confirmed', b.confirmedAt],
    ...(b.completedAt ? [['Completed', b.completedAt] as [string, string]] : []),
    ...(b.cancelledAt ? [[`Cancelled${b.cancelledBy ? ` by ${b.cancelledBy === 'partner' ? 'you' : b.cancelledBy}` : ''}`, b.cancelledAt, b.cancelReason ?? undefined] as [string, string, string?]] : []),
  ];
  if (b.status === 'expired') steps.push(['Expired: the guest did not pay in time', null]);
  return (
    <ol className="timeline">
      {steps.map(([label, at, extra]) => (
        <li key={label} className={at ? 'done' : ''}>
          <div>{label}</div>
          <div className="muted small">{at ? dateTime(at) : b.status === 'pendingPayment' ? 'Waiting' : '—'}</div>
          {extra && <div className="small quote">“{extra}”</div>}
        </li>
      ))}
    </ol>
  );
}

export function BookingDetailPage() {
  const { id } = useParams();
  const q = useQuery({ queryKey: [`/partner/bookings/${id}`], queryFn: () => get<Booking>(`/partner/bookings/${id}`) });
  const [cancelling, setCancelling] = useState(false);
  const cancel = useAction((reason: string) => post<Booking>(`/partner/bookings/${id}/cancel`, { reason }), 'Booking cancelled. The guest gets a full refund.', () => setCancelling(false));
  const complete = useAction(() => post<Booking>(`/partner/bookings/${id}/complete`), 'Marked as completed');
  const back = (
    <Link to="/bookings" className="back">
      ← Bookings
    </Link>
  );
  const b = q.data;
  if (!b) {
    return (
      <>
        <PageHeader title="Booking" back={back} />
        <QueryState q={q} />
      </>
    );
  }
  const canCancel = b.status === 'confirmed' || b.status === 'pendingPayment';
  const started = b.startDate <= todayIst();
  const canComplete = b.status === 'confirmed';

  return (
    <>
      <PageHeader title={b.listing.name} back={back} hint={<span className="row">Reference <span className="mono">{b.code}</span> <Badge value={b.status} /></span>}>
        {canComplete && (
          <Button kind="primary" onClick={() => complete.mutate()} disabled={!started || complete.isPending} title={started ? undefined : 'You can mark it completed once it has started'}>
            Mark completed
          </Button>
        )}
        {canCancel && (
          <Button kind="danger" onClick={() => setCancelling(true)}>
            Cancel booking
          </Button>
        )}
      </PageHeader>
      {canComplete && !started && <p className="note">You can mark this booking completed once it has started ({day(b.startDate)}). Bookings are also completed automatically after their dates pass.</p>}
      <div className="grid cols-2">
        <Card title="Guest">
          <dl className="kv">
            <dt>Name</dt>
            <dd>{b.contactName}</dd>
            <dt>Phone</dt>
            <dd>
              <a href={`tel:${b.contactPhone.replace(/[^\d+]/g, '')}`}>{b.contactPhone}</a>
            </dd>
            {b.guest && (
              <>
                <dt>Account</dt>
                <dd>
                  {b.guest.name} <span className="muted">@{b.guest.username}</span>
                </dd>
              </>
            )}
            {b.note && (
              <>
                <dt>Note</dt>
                <dd className="pre">{b.note}</dd>
              </>
            )}
          </dl>
        </Card>
        <Card title={b.kind === 'stay' ? 'Stay' : 'Experience'}>
          <dl className="kv">
            {b.kind === 'stay' ? (
              <>
                <dt>Check-in</dt>
                <dd>
                  {day(b.startDate, true)}
                  {b.startTime ? ` from ${b.startTime}` : ''}
                </dd>
                <dt>Check-out</dt>
                <dd>
                  {day(b.endDate, true)}
                  {b.endTime ? ` by ${b.endTime}` : ''}
                </dd>
                <dt>Nights</dt>
                <dd>{b.nights}</dd>
                <dt>Rooms</dt>
                <dd>{b.rooms}</dd>
                <dt>Guests</dt>
                <dd>{b.guests}</dd>
              </>
            ) : (
              <>
                <dt>Date</dt>
                <dd>{day(b.startDate, true)}</dd>
                <dt>Time slot</dt>
                <dd>{b.startTime ?? '—'}</dd>
                <dt>People</dt>
                <dd>{b.guests}</dd>
              </>
            )}
            {(b.listing.locationName || b.listing.city) && (
              <>
                <dt>Place</dt>
                <dd>{[b.listing.locationName, b.listing.city].filter(Boolean).join(', ')}</dd>
              </>
            )}
          </dl>
          {b.listing.id && (
            <p className="small" style={{ marginTop: 10 }}>
              <Link to={`/listings/${b.kind === 'stay' ? 'stays' : 'experiences'}/${b.listing.id}`}>Open listing</Link>
            </p>
          )}
        </Card>
        <Card title="Payment">
          <dl className="kv">
            <dt>{b.kind === 'stay' ? 'Per room per night' : 'Per person'}</dt>
            <dd>{inr(b.unitPriceMinor)}</dd>
            <dt>Total</dt>
            <dd>
              <strong>{inr(b.amountMinor)}</strong>
            </dd>
            <dt>Payment</dt>
            <dd>{b.confirmedAt ? 'Paid online (test mode: simulated)' : b.status === 'pendingPayment' ? 'Waiting for the guest to pay' : 'Not paid'}</dd>
            <dt>Refunded</dt>
            <dd>{b.refundMinor > 0 ? inr(b.refundMinor) : '—'}</dd>
          </dl>
          <p className="muted small" style={{ marginTop: 10 }}>
            Your earning is the total minus the 10% commission. It is held for 7 days, then becomes available. See Earnings.
          </p>
        </Card>
        <Card title="Status">
          <Timeline b={b} />
          {b.status === 'confirmed' && <p className="muted small">{b.freeCancellation ? 'The guest can still cancel for a full refund (until 24 hours before the start).' : 'Free cancellation for the guest has ended.'}</p>}
        </Card>
      </div>
      {cancelling && (
        <ReasonDialog
          title="Cancel this booking?"
          label="Reason (sent to the guest)"
          confirm="Cancel booking"
          danger
          busy={cancel.isPending}
          extra={
            <p className="note">
              {b.status === 'confirmed' ? (
                <>
                  The guest gets a <strong>full refund of {inr(b.amountMinor)}</strong> automatically, and this earning is taken off your balance.
                </>
              ) : (
                'The guest has not paid yet; the hold is released.'
              )}{' '}
              This cannot be undone.
            </p>
          }
          onClose={() => setCancelling(false)}
          onSubmit={(reason) => cancel.mutate(reason)}
        />
      )}
    </>
  );
}
