import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { get } from '../api';
import { inr, num } from '../format';
import type { PartnerProfile, Summary } from '../types';
import { APP_NAME, Card, PageHeader, QueryState, Stat } from '../ui';

export function DashboardPage({ profile }: { profile: PartnerProfile }) {
  const q = useQuery({ queryKey: ['/partner/summary'], queryFn: () => get<Summary>('/partner/summary') });
  const s = q.data;
  const totalListings = s ? s.listings.stays + s.listings.gear + s.listings.experiences : 0;

  return (
    <>
      <PageHeader title={`Hello, ${profile.businessName}`} hint="What needs your attention today." />
      <QueryState q={q} />
      {s && (
        <>
          {totalListings === 0 && (
            <Card title="Get started">
              <p className="muted">You have no listings yet. Add your first one and it appears on Explore straight away.</p>
              <div className="row" style={{ marginTop: 12 }}>
                <Link className="btn btn-primary" to="/listings/stays/new">
                  Add a stay
                </Link>
                <Link className="btn" to="/listings/gear/new">
                  Add gear
                </Link>
                <Link className="btn" to="/listings/experiences/new">
                  Add an experience
                </Link>
              </div>
            </Card>
          )}
          <div className="stats">
            <Link className="stat-link" to="/bookings?when=upcoming&status=confirmed">
              <Stat label="Upcoming bookings" value={num(s.upcomingBookings)} sub="Confirmed, from today" />
            </Link>
            <Link className="stat-link" to="/bookings">
              <Stat label="Bookings, last 30 days" value={num(s.bookingsLast30Days)} sub="Confirmed or completed" />
            </Link>
            <Link className="stat-link" to="/orders">
              <Stat label="Open gear orders" value={num(s.openOrders)} sub="Placed or confirmed, not yet shipped" tone={s.openOrders > 0 ? 'warn' : undefined} />
            </Link>
            <Link className="stat-link" to="/listings/gear">
              <Stat label="Low stock" value={num(s.lowStockProducts)} sub="Products with 2 or fewer left" tone={s.lowStockProducts > 0 ? 'warn' : undefined} />
            </Link>
          </div>
          <div className="grid cols-2">
            <Card title="Earnings" actions={<Link to="/earnings">View all</Link>}>
              <div className="stats compact">
                <Stat label="Pending" value={inr(s.earnings.pendingMinor)} sub="Held for 7 days after payment" />
                <Stat label="Available" value={inr(s.earnings.availableMinor)} sub="Ready for payout" />
              </div>
              <p className="muted small" style={{ marginTop: 10 }}>
                Total earned from bookings: {inr(s.earnings.marketplaceTotalMinor)}, after the 10% {APP_NAME} commission. Payouts are coming soon.
              </p>
            </Card>
            <Card title="Your listings" actions={<Link to="/listings">Manage</Link>}>
              <ul className="listing-counts">
                <li>
                  <Link to="/listings/stays">Stays</Link>
                  <span>{num(s.listings.stays)}</span>
                </li>
                <li>
                  <Link to="/listings/gear">Gear</Link>
                  <span>{num(s.listings.gear)}</span>
                </li>
                <li>
                  <Link to="/listings/experiences">Experiences</Link>
                  <span>{num(s.listings.experiences)}</span>
                </li>
              </ul>
            </Card>
          </div>
          <Card title="Quick links">
            <div className="row">
              <Link className="btn" to="/listings/stays/new">
                New stay
              </Link>
              <Link className="btn" to="/listings/gear/new">
                New gear product
              </Link>
              <Link className="btn" to="/listings/experiences/new">
                New experience
              </Link>
              <Link className="btn" to="/bookings">
                Bookings
              </Link>
              <Link className="btn" to="/orders">
                Gear orders
              </Link>
              <Link className="btn" to="/profile">
                Business profile
              </Link>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
