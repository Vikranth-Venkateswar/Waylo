import { CalendarCheck, CalendarClock, ChartColumn, Download, Eye, IndianRupee, Package, Percent, ShoppingBag, Table2, Trophy, Users, Wallet, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { type AnalyticsDto, type AnalyticsRange, change, isRange, RANGES, useAnalytics } from '../analytics';
import { BarList, Columns, StackBar } from '../bars';
import { dayShort, downloadCsv, inr, num, pct, plural, rupees } from '../format';
import { ColumnChart, TrendChart } from '../lazyCharts';
import { APP_NAME, Card, cx, Delta, EmptyState, ErrorBox, errorText, KpiTile, PageHeader, Skeleton, Tabs, Thumb } from '../ui';

const WEEKDAYS = [
  ['Mon', 'Monday'],
  ['Tue', 'Tuesday'],
  ['Wed', 'Wednesday'],
  ['Thu', 'Thursday'],
  ['Fri', 'Friday'],
  ['Sat', 'Saturday'],
  ['Sun', 'Sunday'],
] as const;

type Rows = Record<string, number | string>[];
const rowsOf = (a: AnalyticsDto) => a.series as unknown as Rows;

function exportSeries(a: AnalyticsDto) {
  downloadCsv(
    `${APP_NAME.toLowerCase()}-analytics-${a.range.key}-${a.range.from}-to-${a.range.to}.csv`,
    ['Period starting', 'Booking revenue (INR)', 'Net earnings (INR)', 'Bookings', 'Gear revenue (INR)', 'Gear orders', 'Listing views'],
    a.series.map((p) => [p.date, rupees(p.bookingRevenueMinor), rupees(p.netEarningsMinor), p.bookings, rupees(p.gearRevenueMinor), p.gearOrders, p.views]),
  );
}

function SeriesTable({ a }: { a: AnalyticsDto }) {
  return (
    <div className="scroll-x max-h-80 overflow-y-auto rounded-2xl border border-line">
      <table className="data-table">
        <caption className="sr-only">Figures per {a.range.bucket}</caption>
        <thead className="sticky top-0">
          <tr>
            <th scope="col">{a.range.bucket === 'day' ? 'Day' : a.range.bucket === 'week' ? 'Week of' : 'Month'}</th>
            <th scope="col" className="text-right">Booking revenue</th>
            <th scope="col" className="text-right">Net earnings</th>
            <th scope="col" className="text-right">Bookings</th>
            <th scope="col" className="text-right">Gear revenue</th>
            <th scope="col" className="text-right">Gear orders</th>
            <th scope="col" className="text-right">Views</th>
          </tr>
        </thead>
        <tbody className="tabular">
          {a.series.map((p) => (
            <tr key={p.date}>
              <th scope="row" className="px-4 py-2 text-left font-medium whitespace-nowrap">
                {dayShort(p.date, a.range.bucket)}
              </th>
              <td className="text-right">{inr(p.bookingRevenueMinor)}</td>
              <td className="text-right">{inr(p.netEarningsMinor)}</td>
              <td className="text-right">{num(p.bookings)}</td>
              <td className="text-right">{inr(p.gearRevenueMinor)}</td>
              <td className="text-right">{num(p.gearOrders)}</td>
              <td className="text-right">{num(p.views)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RevenueCard({ a }: { a: AnalyticsDto }) {
  const [mode, setMode] = useState<'revenue' | 'net'>('revenue');
  const [table, setTable] = useState(false);
  const empty = !a.series.some((p) => p.bookingRevenueMinor || p.gearRevenueMinor || p.netEarningsMinor);
  return (
    <Card
      title="Revenue over time"
      description={mode === 'revenue' ? 'What guests paid for bookings (after refunds) and gear sold, by when it happened' : `Your share from bookings after the ${APP_NAME} commission and reversals`}
      actions={
        <>
          <Tabs
            label="Revenue measure"
            value={mode}
            onChange={setMode}
            tabs={[
              ['revenue', 'Revenue'],
              ['net', 'Net earnings'],
            ]}
          />
          <button type="button" className={cx('btn btn-sm', table && 'bg-surface-2')} aria-pressed={table} onClick={() => setTable((t) => !t)}>
            <Table2 className="size-3.5" aria-hidden /> Table
          </button>
        </>
      }
    >
      {empty ? (
        <EmptyState compact icon={IndianRupee} title="No revenue in this period" body="Once guests pay for stays or experiences, or buy your gear, you'll see revenue by day, week or month here." />
      ) : table ? (
        <SeriesTable a={a} />
      ) : mode === 'revenue' ? (
        <TrendChart
          label={`Booking revenue and gear revenue per ${a.range.bucket}`}
          data={rowsOf(a)}
          bucket={a.range.bucket}
          height={300}
          series={[
            { key: 'bookingRevenueMinor', name: 'Bookings (stays and experiences)', color: 's1' },
            { key: 'gearRevenueMinor', name: 'Gear (cash on delivery)', color: 's2' },
          ]}
        />
      ) : (
        <TrendChart label={`Net earnings per ${a.range.bucket}`} data={rowsOf(a)} bucket={a.range.bucket} height={300} series={[{ key: 'netEarningsMinor', name: 'Net earnings', color: 's1' }]} />
      )}
    </Card>
  );
}

function Funnel({ a }: { a: AnalyticsDto }) {
  const t = a.totals;
  const sales = t.bookings + t.gearOrders;
  const max = Math.max(1, t.views, sales);
  const steps = [
    { label: 'Listing views', value: t.views, sub: 'Guests opening your listings in the app' },
    { label: 'Bookings + gear orders', value: sales, sub: `${plural(t.bookings, 'booking')} · ${plural(t.gearOrders, 'gear order')}` },
  ];
  return (
    <Card title="Conversion funnel" description="From a guest looking to a guest buying">
      {t.views === 0 && sales === 0 ? (
        <EmptyState compact icon={Eye} title="No views yet in this period" body="Every time a guest opens one of your listings it counts as a view. Bookings and orders are compared against views to give your conversion rate." />
      ) : (
        <div className="grid gap-5">
          <ol className="grid gap-4">
            {steps.map((s, i) => (
              <li key={s.label} className="grid gap-1.5">
                <div className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="font-medium text-ink">
                    <span className="mr-2 text-ink-3">{i + 1}</span>
                    {s.label}
                  </span>
                  <span className="text-base font-semibold tabular">{num(s.value)}</span>
                </div>
                <div className="h-7 overflow-hidden rounded-lg bg-surface-2" aria-hidden>
                  <div className="h-full rounded-r-[6px]" style={{ width: `${(s.value / max) * 100}%`, minWidth: s.value ? 4 : 0, background: i === 0 ? 'var(--grad)' : 'var(--s3)' }} />
                </div>
                <div className="text-xs text-ink-3">{s.sub}</div>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-grad-soft px-4 py-3.5">
            <span className="text-[13px] text-ink-2">Conversion rate</span>
            <span className="flex items-center gap-3">
              <span className="figure text-[24px]">{pct(t.conversionRate)}</span>
              <Delta value={change(t.conversionRate, a.previous.conversionRate)} label="" />
            </span>
          </div>
        </div>
      )}
    </Card>
  );
}

function TopListings({ a }: { a: AnalyticsDto }) {
  const rows = a.topListings;
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <Trophy className="size-4 text-accent" aria-hidden /> Top listings
        </span>
      }
      description="Ranked by revenue in this period"
      bodyClass="pb-2"
    >
      {rows.length === 0 ? (
        <EmptyState compact icon={Trophy} title="No sales or views yet" body="Your best-performing stays, gear and experiences will be ranked here by revenue, with their views and conversion." />
      ) : (
        <div className="scroll-x mt-3">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Listing</th>
                <th scope="col" className="text-right">
                  Revenue
                </th>
                <th scope="col" className="text-right">
                  Sales
                </th>
                <th scope="col" className="text-right">
                  Views
                </th>
                <th scope="col" className="text-right">
                  Conversion
                </th>
              </tr>
            </thead>
            <tbody className="tabular">
              {rows.map((r) => (
                <tr key={`${r.kind}${r.id}`}>
                  <td className="min-w-52">
                    <Link to={`/listings/${r.kind}/${r.id}`} className="flex items-center gap-3 text-inherit no-underline hover:text-accent">
                      <Thumb src={r.image} size="sm" />
                      <span className="grid min-w-0">
                        <span className="truncate font-medium">{r.name}</span>
                        <span className="text-xs text-ink-3">{r.kind === 'stays' ? 'Stay' : r.kind === 'gear' ? 'Gear' : 'Experience'}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="text-right font-semibold">{inr(r.revenueMinor)}</td>
                  <td className="text-right">{num(r.sales)}</td>
                  <td className="text-right">{num(r.views)}</td>
                  <td className="text-right">{pct(r.conversionRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Body({ a }: { a: AnalyticsDto }) {
  const t = a.totals;
  const p = a.previous;
  const up = a.upcoming;
  const weekday = a.bookingsByWeekday;
  const sb = a.statusBreakdown;
  const ob = a.orderStatusBreakdown;
  const anyBookings = sb.confirmed + sb.completed + sb.cancelled > 0;
  const anyOrders = ob.placed + ob.confirmed + ob.shipped + ob.delivered + ob.cancelled > 0;
  const rows = rowsOf(a);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiTile label="Booking revenue" icon={IndianRupee} value={inr(t.bookingRevenueMinor)} delta={change(t.bookingRevenueMinor, p.bookingRevenueMinor)} />
        <KpiTile label="Net earnings" icon={Wallet} value={inr(t.netEarningsMinor)} delta={change(t.netEarningsMinor, p.netEarningsMinor)} />
        <KpiTile label="Bookings" icon={CalendarCheck} value={num(t.bookings)} delta={change(t.bookings, p.bookings)} />
        <KpiTile label="Conversion" icon={Percent} value={pct(t.conversionRate)} delta={change(t.conversionRate, p.conversionRate)} />
        <KpiTile label="Gear revenue" icon={ShoppingBag} value={inr(t.gearRevenueMinor)} delta={change(t.gearRevenueMinor, p.gearRevenueMinor)} />
        <KpiTile label="Gear orders" icon={Package} value={num(t.gearOrders)} delta={change(t.gearOrders, p.gearOrders)} />
        <KpiTile label="Listing views" icon={Eye} value={num(t.views)} delta={change(t.views, p.views)} />
        <KpiTile label="Average booking value" icon={IndianRupee} value={t.avgBookingValueMinor === null ? '—' : inr(Math.round(t.avgBookingValueMinor / 100) * 100)} delta={change(t.avgBookingValueMinor, p.avgBookingValueMinor)} />
      </div>

      <RevenueCard a={a} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Bookings" description={`Confirmed per ${a.range.bucket}`}>
          {a.series.some((x) => x.bookings) ? <ColumnChart label={`Bookings per ${a.range.bucket}`} data={rows} dataKey="bookings" name="Bookings" bucket={a.range.bucket} /> : <EmptyState compact icon={CalendarCheck} title="No bookings in this period" body="Paid bookings for your stays and experiences will be counted here." />}
        </Card>
        <Card title="Listing views" description={`Guests opening your listings, per ${a.range.bucket}`}>
          {a.series.some((x) => x.views) ? <TrendChart label={`Listing views per ${a.range.bucket}`} data={rows} bucket={a.range.bucket} money={false} height={200} series={[{ key: 'views', name: 'Views', color: 's3' }]} /> : <EmptyState compact icon={Eye} title="No views in this period" body="Views appear when guests open your listings in the app (your own views are not counted)." />}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Funnel a={a} />
        <Card title="Booking habits" description="How guests book with you">
          <div className="grid gap-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-surface-2 p-3.5">
                <div className="flex items-center gap-1.5 text-xs text-ink-3">
                  <CalendarClock className="size-3.5" aria-hidden /> Average lead time
                </div>
                <div className="figure mt-1 text-[20px] leading-tight">{t.avgLeadTimeDays === null ? '—' : `${t.avgLeadTimeDays.toLocaleString('en-IN', { maximumFractionDigits: 1 })} days`}</div>
                <div className="text-[11px] text-ink-3">Booking to start date</div>
              </div>
              <div className="rounded-2xl bg-surface-2 p-3.5">
                <div className="flex items-center gap-1.5 text-xs text-ink-3">
                  <XCircle className="size-3.5" aria-hidden /> Cancellation rate
                </div>
                <div className="figure mt-1 text-[20px] leading-tight">{pct(t.cancellationRate)}</div>
                <div className="text-[11px] text-ink-3">{plural(t.cancelledBookings, 'paid booking')} cancelled</div>
              </div>
              <div className="rounded-2xl bg-surface-2 p-3.5">
                <div className="flex items-center gap-1.5 text-xs text-ink-3">
                  <Users className="size-3.5" aria-hidden /> Guests
                </div>
                <div className="figure mt-1 text-[20px] leading-tight">{num(t.guests)}</div>
              </div>
              <div className="rounded-2xl bg-surface-2 p-3.5">
                <div className="text-xs text-ink-3">Room-nights booked</div>
                <div className="figure mt-1 text-[20px] leading-tight">{num(t.nightsBooked)}</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <span className="text-ink-3">Cancellation rate</span>
              <Delta value={change(t.cancellationRate, p.cancellationRate)} invert />
            </div>
          </div>
        </Card>
        <Card title="Bookings by weekday" description="The day each booking starts">
          {weekday.some((n) => n > 0) ? (
            <Columns
              ariaLabel="Bookings by the weekday they start on"
              data={WEEKDAYS.map(([s, l], i) => ({ key: s, label: s, long: l, value: weekday[i] ?? 0, display: num(weekday[i] ?? 0) }))}
            />
          ) : (
            <EmptyState compact icon={ChartColumn} title="No bookings to chart" body="You'll see which days of the week guests like to start their stays and experiences." />
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Stay occupancy" description={`Next 30 days (${dayShort(up.from)} – ${dayShort(up.to)}) · overall ${pct(up.stayOccupancy)}`}>
          {up.stays.length ? (
            <BarList ariaLabel="Occupancy per stay, next 30 days" rows={up.stays.map((x) => ({ key: x.id, label: x.name, fraction: x.occupancy, display: pct(x.occupancy), hint: `${num(x.roomNightsBooked)} of ${num(x.roomNightsAvailable)} room-nights booked` }))} />
          ) : (
            <EmptyState compact icon={CalendarCheck} title="No published stays" body="Publish a stay to see what share of its rooms are booked over the next 30 days." />
          )}
        </Card>
        <Card title="Experience seat fill" description={`Next 30 days · overall ${pct(up.seatFill)}`}>
          {up.experiences.length ? (
            <BarList ariaLabel="Seats filled per experience, next 30 days" color="s3" rows={up.experiences.map((x) => ({ key: x.id, label: x.name, fraction: x.fill, display: pct(x.fill), hint: x.slots ? `${num(x.seatsBooked)} of ${num(x.seatsOffered)} seats across ${plural(x.slots, 'slot')}` : 'No time slots scheduled in the next 30 days' }))} />
          ) : (
            <EmptyState compact icon={CalendarClock} title="No published experiences" body="Publish an experience with scheduled slots to see how full they are." />
          )}
        </Card>
      </div>

      <TopListings a={a} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Booking status" description="Bookings confirmed in this period, by where they are now">
          {anyBookings ? (
            <StackBar
              ariaLabel="Booking status"
              parts={[
                { key: 'confirmed', label: 'Confirmed', value: sb.confirmed, color: 'var(--s1)' },
                { key: 'completed', label: 'Completed', value: sb.completed, color: 'var(--good)' },
                { key: 'cancelled', label: 'Cancelled', value: sb.cancelled, color: 'var(--ink-3)' },
              ]}
            />
          ) : (
            <EmptyState compact icon={CalendarCheck} title="No bookings in this period" />
          )}
        </Card>
        <Card title="Gear order status" description="Orders placed in this period, by where they are now">
          {anyOrders ? (
            <StackBar
              ariaLabel="Gear order status"
              parts={[
                { key: 'placed', label: 'Placed', value: ob.placed, color: 'var(--warn-dot)' },
                { key: 'confirmed', label: 'Confirmed', value: ob.confirmed, color: 'var(--s1)' },
                { key: 'shipped', label: 'Shipped', value: ob.shipped, color: '#8b6cff' },
                { key: 'delivered', label: 'Delivered', value: ob.delivered, color: 'var(--good)' },
                { key: 'cancelled', label: 'Cancelled', value: ob.cancelled, color: 'var(--ink-3)' },
              ]}
            />
          ) : (
            <EmptyState compact icon={Package} title="No gear orders in this period" />
          )}
        </Card>
      </div>
    </>
  );
}

function Loading() {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <KpiTile key={i} label="Loading" value="" loading />
        ))}
      </div>
      <Skeleton className="h-[380px] rounded-card" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-card" />
        <Skeleton className="h-64 rounded-card" />
      </div>
    </>
  );
}

export function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('range');
  const range: AnalyticsRange = isRange(raw) ? raw : '30d';
  const q = useAnalytics(range);
  const a = q.data;
  const setRange = (r: AnalyticsRange) => {
    const next = new URLSearchParams(params);
    next.set('range', r);
    setParams(next, { replace: true });
  };
  const stale = q.isFetching && a && a.range.key !== range;

  return (
    <>
      <PageHeader
        title="Analytics"
        hint={a ? `${dayShort(a.range.from)} ${a.range.from.slice(0, 4)} – ${dayShort(a.range.to)} ${a.range.to.slice(0, 4)}, compared with the ${RANGES.find(([k]) => k === a.range.key)?.[1]} before. Indian time.` : 'How your listings are performing.'}
      >
        <Tabs label="Date range" value={range} onChange={setRange} tabs={RANGES.map(([k]) => [k, k === '12m' ? '12 months' : k.replace('d', ' days')] as [AnalyticsRange, string])} />
        <button type="button" className="btn" onClick={() => a && exportSeries(a)} disabled={!a}>
          <Download className="size-4" aria-hidden /> Export CSV
        </button>
      </PageHeader>
      {q.error && !a ? (
        <ErrorBox onRetry={() => void q.refetch()}>{errorText(q.error, 'Could not load analytics.')}</ErrorBox>
      ) : !a ? (
        <Loading />
      ) : (
        <div className={cx('grid gap-6 transition-opacity', stale && 'pointer-events-none opacity-60')} aria-busy={stale || undefined}>
          <Body a={a} />
        </div>
      )}
    </>
  );
}
