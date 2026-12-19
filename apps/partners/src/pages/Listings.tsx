import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { del, patch } from '../api';
import { duration, inr, num, plural, todayIst } from '../format';
import { type AnyListing, enumLabel, type ListingKind, type OwnExperience, type OwnGear, type OwnStay } from '../types';
import { APP_NAME, Badge, Button, Confirm, ListState, PageHeader, SearchBox, Tabs, Thumb, useAction, useDebounced, useList } from '../ui';

export const KINDS: Record<ListingKind, { one: string; many: string; add: string }> = {
  stays: { one: 'stay', many: 'Stays', add: 'Add a stay' },
  gear: { one: 'product', many: 'Gear', add: 'Add a product' },
  experiences: { one: 'experience', many: 'Experiences', add: 'Add an experience' },
};

export const isKind = (k: string | undefined): k is ListingKind => k === 'stays' || k === 'gear' || k === 'experiences';

function StateBadges({ l }: { l: AnyListing }) {
  return (
    <span className="row">
      {l.published ? <Badge value="published" /> : <Badge value="draft" label="unpublished" />}
      {l.hidden && <Badge value="hidden" label={`hidden by ${APP_NAME}`} />}
    </span>
  );
}

function details(kind: ListingKind, l: AnyListing): { price: string; lines: string[] } {
  if (kind === 'stays') {
    const s = l as OwnStay;
    return { price: `${inr(s.priceFromMinor)} / night`, lines: [`${enumLabel(s.type)} · ${s.city}, ${s.region}`, `${plural(s.units, 'room')} · up to ${plural(s.maxGuestsPerUnit, 'guest')} per room`] };
  }
  if (kind === 'gear') {
    const g = l as OwnGear;
    return { price: inr(g.priceMinor), lines: [`${g.brand} · ${enumLabel(g.category)}`, g.stock === 0 ? 'Out of stock' : `${num(g.stock)} in stock${g.stock <= 2 ? ' (low)' : ''}`] };
  }
  const e = l as OwnExperience;
  const upcoming = e.schedule.filter((d) => d.date >= todayIst()).length;
  return { price: `${inr(e.priceMinor)} / person`, lines: [`${enumLabel(e.category)} · ${e.city}, ${e.region} · ${duration(e.durationMinutes)}`, upcoming ? `${plural(upcoming, 'upcoming date')} · ${plural(e.capacity, 'seat')} per slot` : 'No upcoming dates scheduled'] };
}

function ListingRow({ kind, l }: { kind: ListingKind; l: AnyListing }) {
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const toggle = useAction(() => patch(`/partner/${kind}/${l.id}`, { published: !l.published }), l.published ? 'Unpublished: guests can no longer see it' : 'Published: it is on Explore now');
  const remove = useAction(() => del(`/partner/${kind}/${l.id}`), 'Deleted', () => setConfirmDelete(false));
  const d = details(kind, l);
  return (
    <li className="listing">
      <Link to={`/listings/${kind}/${l.id}`} className="listing-photo" aria-label={`Edit ${l.name}`}>
        <Thumb src={l.images[0]} size="lg" />
      </Link>
      <div className="listing-body">
        <div className="row between">
          <Link to={`/listings/${kind}/${l.id}`} className="listing-name">
            {l.name}
          </Link>
          <StateBadges l={l} />
        </div>
        <div className="listing-price">{d.price}</div>
        {d.lines.map((t) => (
          <div key={t} className="muted small">
            {t}
          </div>
        ))}
        {l.hidden && (
          <p className="warn-box small">
            <strong>Hidden by {APP_NAME}:</strong> {l.hiddenReason || 'No reason given.'} Guests cannot see it until it is restored. Contact support if you think this is a mistake.
          </p>
        )}
        <div className="row listing-actions">
          <Button small onClick={() => navigate(`/listings/${kind}/${l.id}`)}>
            Edit
          </Button>
          <Button small onClick={() => toggle.mutate()} disabled={toggle.isPending}>
            {l.published ? 'Unpublish' : 'Publish'}
          </Button>
          <Button small kind="danger" onClick={() => setConfirmDelete(true)}>
            Delete
          </Button>
        </div>
      </div>
      {confirmDelete && (
        <Confirm
          title={`Delete this ${KINDS[kind].one}?`}
          body={
            <>
              <p>
                <strong>{l.name}</strong> will be removed for good. Past bookings and orders keep their details.
              </p>
              <p className="muted small" style={{ marginTop: 8 }}>
                It cannot be deleted while it has open bookings or orders. To take it off Explore for now, unpublish it instead.
              </p>
            </>
          }
          confirm="Delete"
          danger
          busy={remove.isPending}
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => remove.mutate()}
        />
      )}
    </li>
  );
}

export function ListingsPage() {
  const { kind } = useParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useList<AnyListing>(`/partner/${isKind(kind) ? kind : 'stays'}`, { q });
  if (!isKind(kind)) return <Navigate to="/listings/stays" replace />;

  return (
    <>
      <PageHeader title="Listings" hint="Published listings appear on Explore straight away. Unpublish to take one off without deleting it.">
        <Link className="btn btn-primary" to={`/listings/${kind}/new`}>
          {KINDS[kind].add}
        </Link>
      </PageHeader>
      <div className="toolbar">
        <Tabs
          label="Listing type"
          value={kind}
          onChange={(k) => {
            setSearch('');
            navigate(`/listings/${k}`);
          }}
          tabs={[
            ['stays', 'Stays'],
            ['gear', 'Gear'],
            ['experiences', 'Experiences'],
          ]}
        />
        <SearchBox value={search} onChange={setSearch} placeholder={`Search ${KINDS[kind].many.toLowerCase()} by name`} />
      </div>
      <ul className="listings">
        {list.items.map((l) => (
          <ListingRow key={l.id} kind={kind} l={l} />
        ))}
      </ul>
      <ListState
        q={list}
        count={list.items.length}
        emptyText={
          q ? (
            `No ${KINDS[kind].many.toLowerCase()} match “${q}”.`
          ) : (
            <>
              <p>No {KINDS[kind].many.toLowerCase()} yet.</p>
              <Link className="btn btn-primary" to={`/listings/${kind}/new`} style={{ marginTop: 10 }}>
                {KINDS[kind].add}
              </Link>
            </>
          )
        }
      />
    </>
  );
}
