import { useQuery } from '@tanstack/react-query';
import { Ban, Bed, CalendarCheck, CalendarDays, CheckCircle2, CircleDot, Download, ExternalLink, MessageSquareText, Mountain, Phone, User, Users, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { get, post } from '../api';
import { dateTime, day, downloadCsv, inr, plural, rupees, todayIst } from '../format';
import type { Booking, BookingStatus } from '../types';
import { APP_NAME, BackLink, Badge, Button, Callout, Card, CopyButton, cx, EmptyState, ListState, PageHeader, QueryState, ReasonDialog, SearchBox, Select, Skeleton, Thumb, useAction, useDebounced, useList } from '../ui';

const COMMISSION = 0.1;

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

function exportRows(items: Booking[]) {
  downloadCsv(
    `${APP_NAME.toLowerCase()}-bookings-${todayIst()}.csv`,
    ['Reference', 'Status', 'Type', 'Listing', 'Guest', 'Phone', 'Start date', 'End date', 'Time', 'Nights', 'Rooms', 'Guests', 'Amount (INR)', 'Refunded (INR)', 'Booked at', 'Confirmed at', 'Cancelled at'],
    items.map((b) => [b.code, b.status, b.kind, b.listing.name, b.contactName, b.contactPhone, b.startDate, b.endDate ?? '', b.startTime ?? '', b.nights, b.rooms, b.guests, rupees(b.amountMinor), rupees(b.refundMinor), b.createdAt, b.confirmedAt ?? '', b.cancelledAt ?? '']),
  );
}

function TableSkeleton() {
  return (
    <div className="card grid gap-0 overflow-hidden" aria-busy="true" aria-label="Loading">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-line px-4 py-3.5 last:border-b-0">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="size-9 rounded-md" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="hidden h-4 w-24 sm:block" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function BookingsPage() {
  const navigate = useNavigate();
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
  const items = list.items;

  return (
    <>
      <PageHeader title="Bookings" hint="Stays and experiences booked and paid online. Bookings still waiting for the guest's payment are hidden unless you filter for them.">
        <button type="button" className="btn" onClick={() => exportRows(items)} disabled={items.length === 0} title="Exports the rows loaded below">
          <Download className="size-4" aria-hidden /> Export CSV
        </button>
      </PageHeader>
      <div className="card flex flex-wrap items-center gap-2 p-3 sm:p-4">
        <SearchBox value={search} onChange={setSearch} placeholder="Reference, guest or listing" className="sm:w-72" />
        <div className="flex flex-1 flex-wrap gap-2">
          <Select label="Status" className="!w-auto flex-1 sm:flex-none" value={status} onChange={(v) => setParam('status', v)} options={STATUSES} />
          <Select
            label="Type"
            className="!w-auto flex-1 sm:flex-none"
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
            className="!w-auto flex-1 sm:flex-none"
            value={whenF}
            onChange={(v) => setParam('when', v)}
            options={[
              ['', 'Any date'],
              ['upcoming', 'Upcoming'],
              ['past', 'Past'],
            ]}
          />
        </div>
        {filtered && (
          <Button
            small
            kind="ghost"
            icon={X}
            onClick={() => {
              setSearch('');
              setParams(new URLSearchParams(), { replace: true });
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {items.length > 0 && (
        <>
          {/* Wide screens: table */}
          <div className="card scroll-x hidden lg:block">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Reference</th>
                  <th scope="col">Listing</th>
                  <th scope="col">Guest</th>
                  <th scope="col">Dates</th>
                  <th scope="col" className="text-right">
                    Amount
                  </th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((b) => (
                  <tr key={b.id} className="cursor-pointer" onClick={(e) => !(e.target as HTMLElement).closest('a,button') && navigate(`/bookings/${b.id}`)}>
                    <td>
                      <Link to={`/bookings/${b.id}`} className="code-link">
                        {b.code}
                      </Link>
                    </td>
                    <td className="max-w-64">
                      <div className="flex items-center gap-3">
                        <Thumb src={b.listing.image} size="sm" />
                        <span className="grid min-w-0">
                          <span className="truncate font-medium">{b.listing.name}</span>
                          <span className="flex items-center gap-1 text-xs text-ink-3">
                            {b.kind === 'stay' ? <Bed className="size-3" aria-hidden /> : <Mountain className="size-3" aria-hidden />}
                            {b.kind === 'stay' ? 'Stay' : 'Experience'}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="font-medium">{b.contactName}</div>
                      <div className="text-xs text-ink-3">{who(b)}</div>
                    </td>
                    <td className="text-[13px] whitespace-nowrap">{when(b)}</td>
                    <td className="text-right whitespace-nowrap tabular">
                      <div className="font-semibold">{inr(b.amountMinor)}</div>
                      {b.refundMinor > 0 && <div className="text-xs text-ink-3">refunded {inr(b.refundMinor)}</div>}
                    </td>
                    <td>
                      <Badge value={b.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Phones: cards */}
          <ul className="grid gap-2.5 sm:grid-cols-2 lg:hidden">
            {items.map((b) => (
              <li key={b.id} className="card card-hover relative p-4">
                <div className="flex items-start gap-3">
                  <Thumb src={b.listing.image} />
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <Link to={`/bookings/${b.id}`} className="truncate font-semibold text-ink no-underline after:absolute after:inset-0 after:rounded-card after:content-['']">
                        {b.listing.name}
                      </Link>
                      <Badge value={b.status} />
                    </div>
                    <div className="text-xs text-ink-3">
                      {when(b)} · {who(b)}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[13px]">
                      <span className="min-w-0 truncate">
                        {b.contactName} · <span className="font-mono text-[12.5px] font-semibold text-accent">{b.code}</span>
                      </span>
                      <span className="font-semibold tabular">{inr(b.amountMinor)}</span>
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <ListState
        q={list}
        count={items.length}
        skeleton={<TableSkeleton />}
        empty={
          filtered ? (
            <EmptyState icon={CalendarCheck} title="No bookings match these filters" body="Try a different status, type or date, or clear the search." />
          ) : (
            <EmptyState icon={CalendarCheck} title="No bookings yet" body="Bookings appear here as soon as a guest pays for one of your stays or experiences." action={<Link to="/listings" className="btn">Manage listings</Link>} />
          )
        }
      />
    </>
  );
}

function Timeline({ b }: { b: Booking }) {
  type Step = { label: string; at: string | null; extra?: string; tone: 'done' | 'todo' | 'bad' };
  const steps: Step[] = [
    { label: 'Requested', at: b.createdAt, tone: 'done' },
    { label: 'Paid and confirmed', at: b.confirmedAt, tone: b.confirmedAt ? 'done' : 'todo' },
  ];
  if (b.completedAt) steps.push({ label: 'Completed', at: b.completedAt, tone: 'done' });
  else if (b.status === 'confirmed') steps.push({ label: b.kind === 'stay' ? `Check-in ${day(b.startDate)}` : `Starts ${day(b.startDate)}${b.startTime ? `, ${b.startTime}` : ''}`, at: null, tone: 'todo' });
  if (b.cancelledAt) steps.push({ label: `Cancelled${b.cancelledBy ? ` by ${b.cancelledBy === 'partner' ? 'you' : b.cancelledBy}` : ''}`, at: b.cancelledAt, extra: b.cancelReason ?? undefined, tone: 'bad' });
  if (b.status === 'expired') steps.push({ label: 'Expired: the guest did not pay in time', at: null, tone: 'bad' });
  return (
    <ol className="grid gap-0">
      {steps.map((s, i) => (
        <li key={s.label} className="relative flex gap-3 pb-5 last:pb-0">
          {i < steps.length - 1 && <span className="absolute top-6 bottom-0 left-[11px] w-px bg-line" aria-hidden />}
          <span className={cx('relative grid size-6 shrink-0 place-items-center rounded-full', s.tone === 'done' ? 'bg-good-soft text-good' : s.tone === 'bad' ? 'bg-bad-soft text-bad' : 'bg-surface-2 text-ink-3')}>
            {s.tone === 'done' ? <CheckCircle2 className="size-4" aria-hidden /> : s.tone === 'bad' ? <Ban className="size-3.5" aria-hidden /> : <CircleDot className="size-3.5" aria-hidden />}
          </span>
          <div className="grid gap-0.5 pt-0.5">
            <div className="text-[13.5px] font-medium">{s.label}</div>
            <div className="text-xs text-ink-3">{s.at ? dateTime(s.at) : b.status === 'pendingPayment' ? 'Waiting' : s.tone === 'todo' ? 'Upcoming' : '—'}</div>
            {s.extra && <div className="mt-1 rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-ink-2 italic [overflow-wrap:anywhere]">“{s.extra}”</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-[13.5px]">
      <dt className="text-ink-3">{k}</dt>
      <dd className="m-0 text-right [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function BookingDetailPage() {
  const { id } = useParams();
  const q = useQuery({ queryKey: [`/partner/bookings/${id}`], queryFn: () => get<Booking>(`/partner/bookings/${id}`) });
  const [cancelling, setCancelling] = useState(false);
  const cancel = useAction((reason: string) => post<Booking>(`/partner/bookings/${id}/cancel`, { reason }), 'Booking cancelled. The guest gets a full refund.', () => setCancelling(false));
  const complete = useAction(() => post<Booking>(`/partner/bookings/${id}/complete`), 'Marked as completed');
  const back = <BackLink to="/bookings">Bookings</BackLink>;
  const b = q.data;
  if (!b) {
    return (
      <>
        <PageHeader title="Booking" back={back} />
        <QueryState
          q={q}
          skeleton={
            <div className="grid gap-6 lg:grid-cols-3">
              <Skeleton className="h-64 rounded-card lg:col-span-2" />
              <Skeleton className="h-64 rounded-card" />
            </div>
          }
        />
      </>
    );
  }
  const canCancel = b.status === 'confirmed' || b.status === 'pendingPayment';
  const started = b.startDate <= todayIst();
  const canComplete = b.status === 'confirmed';
  const paid = Boolean(b.confirmedAt);
  const commission = Math.round(b.amountMinor * COMMISSION);
  const earning = b.amountMinor - commission;
  const phone = b.contactPhone.replace(/[^\d+]/g, '');

  return (
    <>
      <PageHeader
        title={b.listing.name}
        back={back}
        hint={
          <span className="flex flex-wrap items-center gap-2">
            <span>Reference</span>
            <span className="font-mono text-[13px] font-medium text-ink">{b.code}</span>
            <Badge value={b.status} />
            <span className="text-ink-3">· booked {dateTime(b.createdAt)}</span>
          </span>
        }
      >
        {canComplete && (
          <Button kind="primary" icon={CheckCircle2} onClick={() => complete.mutate()} disabled={!started || complete.isPending} title={started ? undefined : 'You can mark it completed once it has started'}>
            Mark completed
          </Button>
        )}
        {canCancel && (
          <Button kind="danger" icon={Ban} onClick={() => setCancelling(true)}>
            Cancel booking
          </Button>
        )}
      </PageHeader>
      {canComplete && !started && (
        <Callout>
          You can mark this booking completed once it has started ({day(b.startDate)}). Bookings are also completed automatically after their dates pass.
        </Callout>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid gap-6">
          <Card title={b.kind === 'stay' ? 'Stay details' : 'Experience details'}>
            <div className="flex flex-col gap-4 sm:flex-row">
              <Thumb src={b.listing.image} size="lg" className="w-full sm:w-40" />
              <div className="grid flex-1 grid-cols-2 gap-x-6 gap-y-3 text-[13.5px]">
                {b.kind === 'stay' ? (
                  <>
                    <div>
                      <div className="text-xs text-ink-3">Check-in</div>
                      <div className="font-medium">
                        {day(b.startDate, true)}
                        {b.startTime ? ` from ${b.startTime}` : ''}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-ink-3">Check-out</div>
                      <div className="font-medium">
                        {day(b.endDate, true)}
                        {b.endTime ? ` by ${b.endTime}` : ''}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-ink-3">Nights</div>
                      <div className="font-medium">{b.nights}</div>
                    </div>
                    <div>
                      <div className="text-xs text-ink-3">Rooms · guests</div>
                      <div className="font-medium">
                        {b.rooms} · {b.guests}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <div className="text-xs text-ink-3">Date</div>
                      <div className="font-medium">{day(b.startDate, true)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-ink-3">Time slot</div>
                      <div className="font-medium">{b.startTime ?? '—'}</div>
                    </div>
                    <div>
                      <div className="text-xs text-ink-3">People</div>
                      <div className="font-medium">{b.guests}</div>
                    </div>
                  </>
                )}
                {(b.listing.locationName || b.listing.city) && (
                  <div className="col-span-2">
                    <div className="text-xs text-ink-3">Place</div>
                    <div className="font-medium">{[b.listing.locationName, b.listing.city].filter(Boolean).join(', ')}</div>
                  </div>
                )}
              </div>
            </div>
            {b.listing.id && (
              <Link to={`/listings/${b.kind === 'stay' ? 'stays' : 'experiences'}/${b.listing.id}`} className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium no-underline hover:underline">
                Open listing <ExternalLink className="size-3.5" aria-hidden />
              </Link>
            )}
          </Card>

          <Card title="Timeline">
            <Timeline b={b} />
            {b.status === 'confirmed' && <p className="mt-4 text-[13px] text-ink-3">{b.freeCancellation ? 'The guest can still cancel for a full refund (until 24 hours before the start).' : 'Free cancellation for the guest has ended.'}</p>}
          </Card>
        </div>

        <div className="grid gap-6">
          <Card title="Guest">
            <div className="grid gap-4">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-accent">
                  <User className="size-5" aria-hidden />
                </span>
                <div className="grid min-w-0">
                  <span className="truncate font-semibold">{b.contactName}</span>
                  {b.guest && (
                    <span className="truncate text-xs text-ink-3">
                      {b.guest.name} · @{b.guest.username}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <a href={`tel:${phone}`} className="btn btn-primary flex-1">
                  <Phone className="size-4" aria-hidden /> Call {b.contactPhone}
                </a>
                <CopyButton text={b.contactPhone} label="Copy number" />
              </div>
              <div className="flex items-center gap-2 text-[13px] text-ink-2">
                <Users className="size-4 text-ink-3" aria-hidden /> {who(b)}
              </div>
              {b.note && (
                <div className="grid gap-1 rounded-lg bg-surface-2 px-3 py-2.5 text-[13px]">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-ink-3">
                    <MessageSquareText className="size-3.5" aria-hidden /> Note from the guest
                  </span>
                  <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{b.note}</span>
                </div>
              )}
            </div>
          </Card>

          <Card title="Payment">
            <dl className="divide-y divide-line">
              <Row k={b.kind === 'stay' ? 'Per room per night' : 'Per person'}>{inr(b.unitPriceMinor)}</Row>
              <Row k="Guest paid (gross)">
                <strong>{inr(b.amountMinor)}</strong>
              </Row>
              <Row k={`${APP_NAME} commission (10%)`}>− {inr(commission)}</Row>
              <Row k="Your earning">
                <strong className={cx(b.refundMinor > 0 ? 'text-ink-3 line-through' : 'text-good')}>{inr(earning)}</strong>
              </Row>
              {b.refundMinor > 0 && <Row k="Refunded to guest">{inr(b.refundMinor)}</Row>}
              <Row k="Payment">{paid ? 'Paid online (test mode: simulated)' : b.status === 'pendingPayment' ? 'Waiting for the guest to pay' : 'Not paid'}</Row>
            </dl>
            <p className="mt-3 flex items-start gap-1.5 text-xs text-ink-3">
              <CalendarDays className="mt-px size-3.5 shrink-0" aria-hidden />
              {b.refundMinor > 0 ? 'This booking was refunded, so its earning was reversed.' : 'Your earning is held for 7 days after payment, then becomes available. See Earnings.'}
            </p>
          </Card>
        </div>
      </div>
      {cancelling && (
        <ReasonDialog
          title="Cancel this booking?"
          label="Reason (sent to the guest)"
          confirm="Cancel booking"
          danger
          busy={cancel.isPending}
          extra={
            <Callout tone="warn">
              {b.status === 'confirmed' ? (
                <>
                  The guest gets a <strong>full refund of {inr(b.amountMinor)}</strong> automatically, and this earning is taken off your balance.
                </>
              ) : (
                'The guest has not paid yet; the hold is released.'
              )}{' '}
              This cannot be undone.
            </Callout>
          }
          onClose={() => setCancelling(false)}
          onSubmit={(reason) => cancel.mutate(reason)}
        />
      )}
    </>
  );
}
