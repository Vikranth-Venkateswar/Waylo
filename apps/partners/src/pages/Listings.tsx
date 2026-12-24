import { Bed, CalendarClock, Clock, Eye, EyeOff, ImageOff, LayoutGrid, List, MapPin, Mountain, Package, Pencil, ShoppingBag, Trash2, TriangleAlert, Users } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { del, patch } from '../api';
import { duration, inr, num, plural, todayIst } from '../format';
import { type AnyListing, enumLabel, type ListingKind, type OwnExperience, type OwnGear, type OwnStay } from '../types';
import { APP_NAME, Badge, Button, Callout, Confirm, Cover, cx, EmptyState, ListState, PageHeader, SearchBox, Skeleton, Tabs, Thumb, useAction, useDebounced, useList } from '../ui';

export const KINDS: Record<ListingKind, { one: string; many: string; add: string }> = {
  stays: { one: 'stay', many: 'Stays', add: 'Add a stay' },
  gear: { one: 'product', many: 'Gear', add: 'Add a product' },
  experiences: { one: 'experience', many: 'Experiences', add: 'Add an experience' },
};
const KIND_ICON = { stays: Bed, gear: ShoppingBag, experiences: Mountain } as const;

export const isKind = (k: string | undefined): k is ListingKind => k === 'stays' || k === 'gear' || k === 'experiences';

const VIEW_KEY = 'waylo.partners.listingsView';
type View = 'grid' | 'table';
type StatusFilter = 'all' | 'live' | 'draft' | 'hidden';

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'grid';
  } catch {
    return 'grid';
  }
}

export function StatusPill({ l }: { l: AnyListing }) {
  if (l.hidden) return <Badge value="hidden" label={`Hidden by ${APP_NAME}`} title={l.hiddenReason ?? undefined} />;
  return l.published ? <Badge value="live" label="Live" /> : <Badge value="draft" label="Draft" />;
}

function nextSlot(e: OwnExperience): string | null {
  const today = todayIst();
  const d = e.schedule.find((x) => x.date >= today && x.times.length);
  if (!d) return null;
  const dt = new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  return `${dt}, ${d.times[0]}`;
}

interface Facts {
  price: string;
  unit: string;
  sub: string;
  facts: { icon: typeof Bed; text: string; warn?: boolean }[];
}

function facts(kind: ListingKind, l: AnyListing): Facts {
  if (kind === 'stays') {
    const s = l as OwnStay;
    return {
      price: inr(s.priceFromMinor),
      unit: '/ night',
      sub: `${enumLabel(s.type)} · ${s.city}, ${s.region}`,
      facts: [
        { icon: Bed, text: plural(s.units, 'room') },
        { icon: Users, text: `${s.maxGuestsPerUnit} per room` },
      ],
    };
  }
  if (kind === 'gear') {
    const g = l as OwnGear;
    return {
      price: inr(g.priceMinor),
      unit: '',
      sub: `${g.brand} · ${enumLabel(g.category)}`,
      facts: [{ icon: g.stock <= 2 ? TriangleAlert : Package, text: g.stock === 0 ? 'Out of stock' : `${num(g.stock)} in stock${g.stock <= 2 ? ' · low' : ''}`, warn: g.stock <= 2 }],
    };
  }
  const e = l as OwnExperience;
  const next = nextSlot(e);
  return {
    price: inr(e.priceMinor),
    unit: '/ person',
    sub: `${enumLabel(e.category)} · ${e.city}, ${e.region}`,
    facts: [
      { icon: CalendarClock, text: next ? `Next: ${next}` : 'No upcoming slots', warn: !next },
      { icon: Clock, text: duration(e.durationMinutes) },
      { icon: Users, text: `${e.capacity} seats` },
    ],
  };
}

function useListingActions(kind: ListingKind, l: AnyListing) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const toggle = useAction(() => patch(`/partner/${kind}/${l.id}`, { published: !l.published }), l.published ? 'Unpublished: guests can no longer see it' : 'Published: it is on Explore now');
  const remove = useAction(() => del(`/partner/${kind}/${l.id}`), 'Deleted', () => setConfirmDelete(false));
  const dialog = confirmDelete && (
    <Confirm
      title={`Delete this ${KINDS[kind].one}?`}
      body={
        <div className="grid gap-2">
          <p>
            <strong>{l.name}</strong> will be removed for good. Past bookings and orders keep their details.
          </p>
          <p className="text-[13px] text-ink-3">It cannot be deleted while it has open bookings or orders. To take it off Explore for now, unpublish it instead.</p>
        </div>
      }
      confirm="Delete"
      danger
      busy={remove.isPending}
      onClose={() => setConfirmDelete(false)}
      onConfirm={() => remove.mutate()}
    />
  );
  return { toggle, askDelete: () => setConfirmDelete(true), dialog };
}

function Actions({ kind, l, compact }: { kind: ListingKind; l: AnyListing; compact?: boolean }) {
  const navigate = useNavigate();
  const { toggle, askDelete, dialog } = useListingActions(kind, l);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button small icon={Pencil} onClick={() => navigate(`/listings/${kind}/${l.id}`)} aria-label={compact ? `Edit ${l.name}` : undefined}>
        {compact ? undefined : 'Edit'}
      </Button>
      <Button small icon={l.published ? EyeOff : Eye} onClick={() => toggle.mutate()} disabled={toggle.isPending}>
        {l.published ? 'Unpublish' : 'Publish'}
      </Button>
      <Button small kind="ghost" className="text-bad hover:!bg-bad-soft hover:!text-bad" icon={Trash2} onClick={askDelete} aria-label={`Delete ${l.name}`} />
      {dialog}
    </div>
  );
}

function ListingCard({ kind, l }: { kind: ListingKind; l: AnyListing }) {
  const f = facts(kind, l);
  return (
    <li className="card card-hover group flex flex-col overflow-hidden">
      <Link to={`/listings/${kind}/${l.id}`} className="relative block aspect-[16/10] overflow-hidden bg-surface-2" aria-label={`Edit ${l.name}`}>
        <Cover src={l.images[0]} className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]" />
        {!l.images[0] && (
          <span className="absolute inset-0 grid place-items-center text-ink-3">
            <span className="flex items-center gap-1.5 text-xs">
              <ImageOff className="size-4" aria-hidden /> No photos yet
            </span>
          </span>
        )}
        <span className="absolute top-3 left-3 rounded-full bg-surface/95 shadow-[0_4px_12px_-4px_rgba(11,21,48,0.35)] backdrop-blur">
          <StatusPill l={l} />
        </span>
        {l.images.length > 1 && <span className="absolute right-3 bottom-3 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">{l.images.length} photos</span>}
      </Link>
      <div className="flex flex-1 flex-col gap-2.5 p-5">
        <div className="flex items-start justify-between gap-3">
          <Link to={`/listings/${kind}/${l.id}`} className="min-w-0 font-display text-[16.5px] leading-snug font-bold text-ink no-underline hover:text-accent">
            {l.name}
          </Link>
          <span className="shrink-0 text-right">
            <span className="figure text-[17px]">{f.price}</span>
            {f.unit && <span className="block text-[11px] text-ink-3">{f.unit}</span>}
          </span>
        </div>
        <div className="flex items-center gap-1 text-[12.5px] text-ink-3">
          {kind !== 'gear' && <MapPin className="size-3.5 shrink-0" aria-hidden />}
          <span className="truncate">{f.sub}</span>
        </div>
        <ul className="flex flex-wrap gap-1.5">
          {f.facts.map((x) => (
            <li key={x.text} className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium', x.warn ? 'bg-warn-soft text-warn' : 'bg-surface-2 text-ink-2')}>
              <x.icon className="size-3.5" aria-hidden /> {x.text}
            </li>
          ))}
        </ul>
        {l.hidden && (
          <Callout tone="bad" className="!px-3 !py-2 text-xs">
            <strong>Hidden by {APP_NAME}:</strong> {l.hiddenReason || 'No reason given.'} Guests cannot see it until it is restored. Contact support if you think this is a mistake.
          </Callout>
        )}
        <div className="mt-auto border-t border-line pt-3.5">
          <Actions kind={kind} l={l} />
        </div>
      </div>
    </li>
  );
}

function ListingTable({ kind, items }: { kind: ListingKind; items: AnyListing[] }) {
  return (
    <div className="card scroll-x">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Listing</th>
            <th scope="col">Status</th>
            <th scope="col" className="text-right">
              Price
            </th>
            <th scope="col">Details</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((l) => {
            const f = facts(kind, l);
            return (
              <tr key={l.id}>
                <td className="min-w-60">
                  <Link to={`/listings/${kind}/${l.id}`} className="flex items-center gap-3 text-inherit no-underline hover:text-accent">
                    <Thumb src={l.images[0]} />
                    <span className="grid min-w-0">
                      <span className="truncate font-medium">{l.name}</span>
                      <span className="truncate text-xs text-ink-3">{f.sub}</span>
                    </span>
                  </Link>
                </td>
                <td>
                  <StatusPill l={l} />
                </td>
                <td className="text-right whitespace-nowrap tabular">
                  <span className="font-semibold">{f.price}</span> <span className="text-xs text-ink-3">{f.unit}</span>
                </td>
                <td className="min-w-48 text-[12.5px]">
                  {f.facts.map((x) => (
                    <div key={x.text} className={cx('flex items-center gap-1', x.warn ? 'text-warn' : 'text-ink-2')}>
                      <x.icon className="size-3.5" aria-hidden /> {x.text}
                    </div>
                  ))}
                </td>
                <td className="text-right">
                  <Actions kind={kind} l={l} compact />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function GridSkeleton() {
  return (
    <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading">
      {[0, 1, 2].map((i) => (
        <li key={i} className="card overflow-hidden">
          <Skeleton className="aspect-[16/10] rounded-none" />
          <div className="grid gap-2 p-4">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="mt-3 h-7 w-full" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ListingsPage() {
  const { kind } = useParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [view, setViewState] = useState<View>(readView);
  const [status, setStatus] = useState<StatusFilter>('all');
  const q = useDebounced(search.trim());
  const list = useList<AnyListing>(`/partner/${isKind(kind) ? kind : 'stays'}`, { q });
  if (!isKind(kind)) return <Navigate to="/listings/stays" replace />;
  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* storage blocked */
    }
  };
  const items = list.items.filter((l) => (status === 'all' ? true : status === 'hidden' ? l.hidden : status === 'live' ? l.published && !l.hidden : !l.published && !l.hidden));
  const Icon = KIND_ICON[kind];
  const counts = {
    live: list.items.filter((l) => l.published && !l.hidden).length,
    draft: list.items.filter((l) => !l.published && !l.hidden).length,
    hidden: list.items.filter((l) => l.hidden).length,
  };

  let empty: ReactNode;
  if (q || status !== 'all') empty = <EmptyState icon={Icon} title={`No ${KINDS[kind].many.toLowerCase()} match`} body={q ? `Nothing matches “${q}”${status !== 'all' ? ' with this status' : ''}.` : 'Nothing with this status yet.'} action={<Button onClick={() => { setSearch(''); setStatus('all'); }}>Clear filters</Button>} />;
  else
    empty = (
      <EmptyState
        icon={Icon}
        title={`No ${KINDS[kind].many.toLowerCase()} yet`}
        body={kind === 'gear' ? 'List riding gear and accessories. Buyers order and pay you cash on delivery.' : kind === 'stays' ? 'List your hotel, homestay or campsite. Guests book and pay online.' : 'List treks, tours and activities with dates and time slots guests can book.'}
        action={
          <Link className="btn btn-primary" to={`/listings/${kind}/new`}>
            {KINDS[kind].add}
          </Link>
        }
      />
    );

  return (
    <>
      <PageHeader title="Listings" hint="Published listings appear on Explore straight away. Unpublish to take one off without deleting it.">
        <Link className="btn btn-primary" to={`/listings/${kind}/new`}>
          {KINDS[kind].add}
        </Link>
      </PageHeader>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label="Listing type"
          value={kind}
          onChange={(k) => {
            setSearch('');
            setStatus('all');
            navigate(`/listings/${k}`);
          }}
          tabs={[
            ['stays', <><Bed className="size-4" aria-hidden /> Stays</>],
            ['gear', <><ShoppingBag className="size-4" aria-hidden /> Gear</>],
            ['experiences', <><Mountain className="size-4" aria-hidden /> Experiences</>],
          ]}
        />
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <SearchBox value={search} onChange={setSearch} placeholder={`Search ${KINDS[kind].many.toLowerCase()} by name`} className="basis-full sm:w-64 sm:basis-auto sm:flex-none" />
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className="flex-1 sm:!w-auto sm:flex-none">
            <option value="all">All statuses</option>
            <option value="live">Live ({counts.live})</option>
            <option value="draft">Draft ({counts.draft})</option>
            <option value="hidden">Hidden by {APP_NAME} ({counts.hidden})</option>
          </select>
          <Tabs
            label="View"
            className="max-md:hidden"
            value={view}
            onChange={setView}
            tabs={[
              ['grid', <><LayoutGrid className="size-4" aria-hidden /><span className="sr-only">Cards</span></>],
              ['table', <><List className="size-4" aria-hidden /><span className="sr-only">Table</span></>],
            ]}
          />
        </div>
      </div>
      {!list.isLoading && !list.error && items.length > 0 &&
        (view === 'grid' ? (
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {items.map((l) => (
              <ListingCard key={l.id} kind={kind} l={l} />
            ))}
          </ul>
        ) : (
          <>
            {/* The table needs room; phones get the cards instead. */}
            <ul className="grid gap-5 sm:grid-cols-2 md:hidden">
              {items.map((l) => (
                <ListingCard key={l.id} kind={kind} l={l} />
              ))}
            </ul>
            <div className="hidden md:block">
              <ListingTable kind={kind} items={items} />
            </div>
          </>
        ))}
      <ListState q={list} count={items.length} empty={empty} skeleton={<GridSkeleton />} />
    </>
  );
}
