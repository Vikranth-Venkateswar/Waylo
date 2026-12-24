import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bed,
  CalendarCheck,
  ChartColumn,
  CircleCheck,
  Circle,
  EyeOff,
  ImagePlus,
  IndianRupee,
  type LucideIcon,
  Package,
  PackageOpen,
  Percent,
  Sparkles,
  TriangleAlert,
  Truck,
  Wallet,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { change, useAnalytics } from '../analytics';
import { get } from '../api';
import { BarList, Meter } from '../bars';
import { NewListingMenu } from '../brand';
import { daysFromToday, day, inr, num, pct, plural, todayIst } from '../format';
import { TrendChart } from '../lazyCharts';
import type { Booking, GearOrder, OwnExperience, OwnGear, OwnStay, PartnerProfile, Summary } from '../types';
import { APP_NAME, Card, cx, EmptyState, ErrorBox, errorText, KpiTile, Skeleton, Thumb, useList } from '../ui';

function greeting(): string {
  const h = Number(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

interface Todo {
  key: string;
  icon: LucideIcon;
  tone: 'warn' | 'info' | 'bad';
  title: ReactNode;
  sub: ReactNode;
  to: string;
  cta: string;
}

function AttentionItem({ t }: { t: Todo }) {
  const tone = { warn: 'bg-warn-soft text-warn', info: 'bg-brand-soft text-accent', bad: 'bg-bad-soft text-bad' }[t.tone];
  return (
    <li>
      <Link to={t.to} className="group flex items-center gap-3 rounded-xl px-2.5 py-2.5 text-inherit no-underline hover:bg-surface-2">
        <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', tone)}>
          <t.icon className="size-4" aria-hidden />
        </span>
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-[13.5px] font-medium text-ink">{t.title}</span>
          <span className="truncate text-xs text-ink-3">{t.sub}</span>
        </span>
        <span className="hidden shrink-0 items-center gap-1 text-xs font-medium text-accent sm:flex">
          {t.cta} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </span>
      </Link>
    </li>
  );
}

export function DashboardPage({ profile }: { profile: PartnerProfile }) {
  const summary = useQuery({ queryKey: ['/partner/summary'], queryFn: () => get<Summary>('/partner/summary') });
  const a = useAnalytics('30d');
  const placed = useList<GearOrder>('/partner/orders', { status: 'placed' }, 10);
  const confirmed = useList<GearOrder>('/partner/orders', { status: 'confirmed' }, 10);
  const upcoming = useList<Booking>('/partner/bookings', { when: 'upcoming', status: 'confirmed' }, 20);
  const stays = useList<OwnStay>('/partner/stays', {}, 50);
  const gear = useList<OwnGear>('/partner/gear', {}, 50);
  const exps = useList<OwnExperience>('/partner/experiences', {}, 50);

  const s = summary.data;
  const t = a.data?.totals;
  const p = a.data?.previous;
  const totalListings = s ? s.listings.stays + s.listings.gear + s.listings.experiences : 0;

  /* Needs your attention */
  const today = todayIst();
  const soon = upcoming.items.filter((b) => daysFromToday(b.startDate) <= 7);
  const lowStock = gear.items.filter((g) => g.stock <= 2);
  const hidden = [...stays.items.map((l) => ['stays', l] as const), ...gear.items.map((l) => ['gear', l] as const), ...exps.items.map((l) => ['experiences', l] as const)].filter(([, l]) => l.hidden);
  const todos: Todo[] = [
    ...placed.items.map((o): Todo => ({ key: `o${o.id}`, icon: Package, tone: 'warn', title: `Confirm order ${o.code}`, sub: `${o.quantity} × ${o.product.name} · ${o.delivery.city}`, to: `/orders/${o.id}`, cta: 'Confirm' })),
    ...confirmed.items.map((o): Todo => ({ key: `c${o.id}`, icon: Truck, tone: 'info', title: `Ship order ${o.code}`, sub: `${o.quantity} × ${o.product.name} · ${inr(o.amountMinor)} on delivery`, to: `/orders/${o.id}`, cta: 'Ship' })),
    ...soon.map((b): Todo => {
      const d = daysFromToday(b.startDate);
      return { key: `b${b.id}`, icon: CalendarCheck, tone: 'info', title: `${b.contactName} · ${b.listing.name}`, sub: `${d <= 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`} · ${day(b.startDate)}${b.startTime ? `, ${b.startTime}` : ''} · ${plural(b.guests, 'guest')}`, to: `/bookings/${b.id}`, cta: 'View' };
    }),
    ...lowStock.map((g): Todo => ({ key: `g${g.id}`, icon: PackageOpen, tone: g.stock === 0 ? 'bad' : 'warn', title: `${g.name}: ${g.stock === 0 ? 'out of stock' : `only ${g.stock} left`}`, sub: 'Restock so buyers can keep ordering', to: `/listings/gear/${g.id}`, cta: 'Restock' })),
    ...hidden.map(([k, l]): Todo => ({ key: `h${l.id}`, icon: EyeOff, tone: 'bad', title: `${l.name} is hidden by ${APP_NAME}`, sub: l.hiddenReason || 'No reason given', to: `/listings/${k}/${l.id}`, cta: 'Review' })),
  ];
  const todosLoading = placed.isLoading || confirmed.isLoading || upcoming.isLoading || gear.isLoading;

  /* Getting started */
  const all = [...stays.items, ...gear.items, ...exps.items];
  const listsReady = !stays.isLoading && !gear.isLoading && !exps.isLoading;
  const steps: { done: boolean; label: string; sub: string; to: string }[] = [
    { done: Boolean(profile.businessName && profile.phone && profile.about.trim()), label: 'Complete your business profile', sub: 'Add a short “about” so guests know who they are booking with.', to: '/profile' },
    { done: totalListings > 0, label: 'Create your first listing', sub: 'A stay, gear product or experience.', to: '/listings/stays/new' },
    { done: all.length > 0 && all.every((l) => l.images.length > 0), label: 'Add photos to every listing', sub: 'Listings with photos get far more bookings.', to: '/listings' },
    { done: exps.items.some((e) => e.schedule.some((d) => d.date >= today)), label: 'Schedule experience dates', sub: 'Guests can only book the dates and times you add.', to: exps.items[0] ? `/listings/experiences/${exps.items[0].id}` : '/listings/experiences/new' },
  ];
  // Only show the schedule step to partners who run (or have not decided on) experiences.
  const visibleSteps = exps.items.length === 0 && totalListings > 0 ? steps.slice(0, 3) : steps;
  const doneCount = visibleSteps.filter((x) => x.done).length;
  const showChecklist = listsReady && s && doneCount < visibleSteps.length;

  const up = a.data?.upcoming;

  return (
    <>
      <section className="relative overflow-hidden rounded-[24px] bg-navy p-6 text-white shadow-pop sm:p-8" aria-label="Overview">
        <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(700px_320px_at_0%_0%,rgba(47,123,255,0.55),transparent_65%),radial-gradient(620px_340px_at_100%_100%,rgba(106,92,255,0.5),transparent_65%)]" aria-hidden />
        <span className="pointer-events-none absolute -top-16 -right-10 size-64 rounded-full border-[28px] border-white/[0.04]" aria-hidden />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="grid min-w-0 gap-2">
            <div className="text-[12px] font-bold tracking-[0.14em] text-[#a9c4ff] uppercase">{new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' })}</div>
            <h1 className="text-[26px] leading-[1.1] font-extrabold text-white [overflow-wrap:anywhere] sm:text-[34px]">
              {greeting()}, {profile.businessName}
            </h1>
            <p className="max-w-[60ch] text-[14.5px] text-[#c3cde4]">Here's how your business is doing over the last 30 days.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/analytics" className="btn border-white/20 bg-white/10 text-white shadow-none backdrop-blur hover:!border-white/30 hover:!bg-white/20">
              <ChartColumn className="size-4" aria-hidden /> View analytics
            </Link>
          </div>
        </div>
        <dl className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              ['Upcoming bookings', s ? num(s.upcomingBookings) : null, '/bookings?when=upcoming'],
              ['Open gear orders', s ? num(s.openOrders) : null, '/orders'],
              ['Listings', s ? num(totalListings) : null, '/listings'],
              ['Available earnings', s ? inr(s.earnings.availableMinor) : null, '/earnings'],
            ] as const
          ).map(([label, value, to]) => (
            <Link key={label} to={to} className="grid gap-1 rounded-2xl bg-white/[0.07] px-4 py-3 text-white no-underline ring-1 ring-white/10 transition-colors hover:bg-white/[0.12] focus-visible:!outline-white">
              <dt className="text-[12px] font-medium text-[#b8c4de]">{label}</dt>
              <dd className="figure m-0 text-[22px] leading-tight sm:text-[24px]">{value ?? (summary.isLoading ? <span className="inline-block h-6 w-14 animate-pulse rounded-md bg-white/15 align-middle" /> : '—')}</dd>
            </Link>
          ))}
        </dl>
      </section>

      {showChecklist && (
        <Card
          className="overflow-hidden !border-[color-mix(in_srgb,var(--brand)_30%,var(--line))]"
          title={
            <span className="flex items-center gap-2">
              <Sparkles className="size-4 text-accent" aria-hidden /> Get set up to take bookings
            </span>
          }
          description={`${doneCount} of ${visibleSteps.length} done`}
          actions={<Meter fraction={doneCount / visibleSteps.length} label="Setup progress" className="w-32" />}
        >
          <ol className="grid gap-2 sm:grid-cols-2">
            {visibleSteps.map((st) => (
              <li key={st.label}>
                <Link to={st.to} className={cx('flex min-h-full items-start gap-3 rounded-2xl border border-line p-3.5 text-inherit no-underline transition-colors hover:border-[color-mix(in_srgb,var(--brand)_35%,var(--line))] hover:bg-surface-2', st.done && 'opacity-70')}>
                  {st.done ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-good" aria-label="Done" /> : <Circle className="mt-0.5 size-5 shrink-0 text-ink-3" aria-label="To do" />}
                  <span className="grid">
                    <span className={cx('text-[13.5px] font-medium', st.done ? 'text-ink-2 line-through' : 'text-ink')}>{st.label}</span>
                    <span className="text-xs text-ink-3">{st.sub}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {/* KPIs */}
      {a.error && !a.data ? (
        <ErrorBox onRetry={() => void a.refetch()}>Analytics are not available right now ({errorText(a.error)}). Your bookings, orders and earnings below are up to date.</ErrorBox>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <KpiTile label="Booking revenue" icon={IndianRupee} loading={a.isLoading} value={inr(t?.bookingRevenueMinor)} delta={change(t?.bookingRevenueMinor, p?.bookingRevenueMinor)} to="/analytics" />
          <KpiTile label="Net earnings" icon={Wallet} loading={a.isLoading} value={inr(t?.netEarningsMinor)} delta={change(t?.netEarningsMinor, p?.netEarningsMinor)} to="/earnings" />
          <KpiTile label="Bookings" icon={CalendarCheck} loading={a.isLoading} value={num(t?.bookings)} delta={change(t?.bookings, p?.bookings)} to="/bookings" />
          <KpiTile label="Conversion" icon={Percent} loading={a.isLoading} value={pct(t?.conversionRate)} delta={change(t?.conversionRate, p?.conversionRate)} to="/analytics" />
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card
          title="Revenue"
          description="Last 30 days · stays and experiences paid online, gear sold cash on delivery"
          actions={
            <Link to="/analytics" className="text-[13px] font-medium no-underline hover:underline">
              Full report
            </Link>
          }
        >
          {a.isLoading ? (
            <Skeleton className="h-[260px]" />
          ) : a.data && a.data.series.some((x) => x.bookingRevenueMinor || x.gearRevenueMinor) ? (
            <TrendChart
              label="Revenue over the last 30 days"
              data={a.data.series as unknown as Record<string, number | string>[]}
              bucket={a.data.range.bucket}
              series={[
                { key: 'bookingRevenueMinor', name: 'Bookings', color: 's1' },
                { key: 'gearRevenueMinor', name: 'Gear', color: 's2' },
              ]}
            />
          ) : (
            <EmptyState compact icon={ChartColumn} title="No revenue in the last 30 days yet" body="When guests pay for bookings or buy your gear, daily revenue will be charted here." />
          )}
        </Card>

        <Card title="Needs your attention" description={todosLoading ? 'Checking…' : todos.length ? plural(todos.length, 'thing') + ' to look at' : 'Nothing waiting on you'} bodyClass="px-3 pb-3 pt-2">
          {todosLoading ? (
            <div className="grid gap-2 p-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-11" />
              ))}
            </div>
          ) : todos.length === 0 ? (
            <EmptyState compact icon={CircleCheck} title="All clear" body="No orders to confirm or ship, no bookings in the next 7 days, and stock looks healthy." />
          ) : (
            <ul className="grid max-h-[372px] gap-0.5 overflow-y-auto">
              {todos.slice(0, 12).map((x) => (
                <AttentionItem key={x.key} t={x} />
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Next 30 days" description="Confirmed bookings ahead">
          {a.isLoading ? (
            <Skeleton className="h-40" />
          ) : up ? (
            <div className="grid gap-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-xs text-ink-3">Confirmed bookings</div>
                  <div className="figure text-[24px] leading-tight">{num(up.confirmedBookings)}</div>
                </div>
                <div>
                  <div className="text-xs text-ink-3">Expected revenue</div>
                  <div className="figure text-[24px] leading-tight">{inr(up.expectedRevenueMinor)}</div>
                </div>
              </div>
              <div className="grid gap-1.5">
                <div className="flex justify-between text-[13px]">
                  <span className="flex items-center gap-1.5 text-ink-2">
                    <Bed className="size-3.5" aria-hidden /> Stay occupancy
                  </span>
                  <span className="font-semibold">{pct(up.stayOccupancy)}</span>
                </div>
                <Meter fraction={up.stayOccupancy} label="Stay occupancy, next 30 days" />
              </div>
              <div className="grid gap-1.5">
                <div className="flex justify-between text-[13px]">
                  <span className="flex items-center gap-1.5 text-ink-2">
                    <CalendarCheck className="size-3.5" aria-hidden /> Experience seats filled
                  </span>
                  <span className="font-semibold">{pct(up.seatFill)}</span>
                </div>
                <Meter fraction={up.seatFill} label="Experience seats filled, next 30 days" />
              </div>
            </div>
          ) : (
            <p className="text-[13px] text-ink-3">Occupancy appears once analytics are available.</p>
          )}
        </Card>

        <Card title="Occupancy by stay" description="Room-nights booked, next 30 days">
          {a.isLoading ? (
            <Skeleton className="h-40" />
          ) : up && up.stays.length ? (
            <BarList
              ariaLabel="Occupancy by stay"
              rows={up.stays.slice(0, 5).map((x) => ({ key: x.id, label: x.name, fraction: x.occupancy, display: pct(x.occupancy), hint: `${num(x.roomNightsBooked)} of ${num(x.roomNightsAvailable)} room-nights` }))}
            />
          ) : (
            <EmptyState compact icon={Bed} title="No published stays" body="Publish a stay to see how full it is over the next month." />
          )}
        </Card>

        <Card
          title="Earnings"
          description={`After the 10% ${APP_NAME} commission`}
          actions={
            <Link to="/earnings" className="text-[13px] font-medium no-underline hover:underline">
              View all
            </Link>
          }
        >
          {summary.isLoading ? (
            <Skeleton className="h-40" />
          ) : s ? (
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-surface-2 p-3.5">
                  <div className="text-xs text-ink-3">Pending</div>
                  <div className="figure text-[20px] leading-tight">{inr(s.earnings.pendingMinor)}</div>
                  <div className="text-[11px] text-ink-3">7-day hold</div>
                </div>
                <div className="rounded-2xl bg-good-soft p-3.5">
                  <div className="text-xs text-ink-3">Available</div>
                  <div className="figure text-[20px] leading-tight">{inr(s.earnings.availableMinor)}</div>
                  <div className="text-[11px] text-ink-3">Ready for payout</div>
                </div>
              </div>
              <div className="text-[13px] text-ink-2">
                Total earned from bookings: <strong className="text-ink">{inr(s.earnings.marketplaceTotalMinor)}</strong>
              </div>
              <ul className="grid gap-1 border-t border-line pt-3 text-[13px]">
                {(
                  [
                    ['Stays', s.listings.stays, '/listings/stays'],
                    ['Gear', s.listings.gear, '/listings/gear'],
                    ['Experiences', s.listings.experiences, '/listings/experiences'],
                  ] as const
                ).map(([label, n, to]) => (
                  <li key={label} className="flex justify-between">
                    <Link to={to} className="no-underline hover:underline">
                      {label}
                    </Link>
                    <span className="text-ink-2 tabular">{plural(n, 'listing')}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ErrorBox>{errorText(summary.error, 'Could not load your summary.')}</ErrorBox>
          )}
        </Card>
      </div>

      {soon.length === 0 && upcoming.items.length > 0 && (
        <Card title="Coming up later" description="Your next confirmed bookings" bodyClass="px-3 pb-3 pt-2">
          <ul className="grid gap-0.5">
            {upcoming.items.slice(0, 4).map((b) => (
              <li key={b.id}>
                <Link to={`/bookings/${b.id}`} className="flex items-center gap-3 rounded-xl px-2.5 py-2 text-inherit no-underline hover:bg-surface-2">
                  <Thumb src={b.listing.image} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-[13.5px]">
                    <strong className="font-medium">{b.contactName}</strong> · {b.listing.name}
                  </span>
                  <span className="text-xs text-ink-3">{day(b.startDate)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {totalListings === 0 && s && !showChecklist && (
        <Card>
          <EmptyState icon={ImagePlus} title="Add your first listing" body="It appears on Explore straight away." action={<NewListingMenu />} />
        </Card>
      )}
      {s && s.lowStockProducts > 0 && lowStock.length === 0 && (
        <p className="flex items-center gap-2 text-[13px] text-ink-3">
          <TriangleAlert className="size-4 text-warn" aria-hidden /> {plural(s.lowStockProducts, 'product')} low on stock.
        </p>
      )}
    </>
  );
}
