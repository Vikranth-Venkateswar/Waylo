import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { get, hasSession, setSignedOutHandler, signOut } from './api';
import { AuthPage } from './pages/Auth';
import { BookingDetailPage, BookingsPage } from './pages/Bookings';
import { DashboardPage } from './pages/Dashboard';
import { EarningsPage } from './pages/Earnings';
import { ListingEditPage } from './pages/ListingEdit';
import { ListingsPage } from './pages/Listings';
import { OrderDetailPage, OrdersPage } from './pages/Orders';
import { OnboardingPage, ProfilePage } from './pages/Profile';
import type { PartnerProfile } from './types';
import { APP_NAME, Button, errorText, Toasts } from './ui';

const NAV: { to: string; label: string; end?: boolean }[] = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/listings', label: 'Listings' },
  { to: '/bookings', label: 'Bookings' },
  { to: '/orders', label: 'Gear orders' },
  { to: '/earnings', label: 'Earnings' },
  { to: '/profile', label: 'Business profile' },
];

export function TestModeNote() {
  return (
    <div className="test-mode" role="note">
      <strong>Test mode:</strong> payments are simulated. No real money is charged or refunded.
    </div>
  );
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">
        {APP_NAME.charAt(0).toUpperCase()}
      </span>
      <span>
        {APP_NAME} <span className="brand-sub">Partners</span>
      </span>
    </div>
  );
}

export function App() {
  const qc = useQueryClient();
  const [signedIn, setSignedIn] = useState(hasSession());
  useEffect(() => {
    setSignedOutHandler(() => {
      setSignedIn(false);
      qc.clear();
    });
  }, [qc]);

  const me = useQuery({ queryKey: ['/partner/me'], queryFn: () => get<{ profile: PartnerProfile | null }>('/partner/me'), enabled: signedIn });

  const leave = () => {
    void signOut().then(() => {
      qc.clear();
      setSignedIn(false);
    });
  };

  if (!signedIn) {
    return (
      <Frame>
        <AuthPage onDone={() => setSignedIn(true)} />
      </Frame>
    );
  }
  if (me.isLoading) return <div className="splash">Loading…</div>;
  if (me.error || !me.data) {
    return (
      <Frame>
        <div className="splash">
          <p className="error-box">{errorText(me.error, 'Could not load your account.')}</p>
          <div className="row">
            <Button onClick={() => void me.refetch()}>Try again</Button>
            <Button kind="ghost" onClick={leave}>
              Sign out
            </Button>
          </div>
        </div>
      </Frame>
    );
  }
  if (!me.data.profile) {
    return (
      <Frame onSignOut={leave}>
        <OnboardingPage />
      </Frame>
    );
  }
  return <Shell profile={me.data.profile} onSignOut={leave} />;
}

/** The plain layout used before the partner has a business profile. */
function Frame({ children, onSignOut }: { children: ReactNode; onSignOut?: () => void }) {
  return (
    <div className="frame">
      <header className="frame-top">
        <Brand />
        {onSignOut && (
          <button className="link" onClick={onSignOut}>
            Sign out
          </button>
        )}
      </header>
      <TestModeNote />
      <main className="frame-main">{children}</main>
      <Toasts />
    </div>
  );
}

function Shell({ profile, onSignOut }: { profile: PartnerProfile; onSignOut: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setMenuOpen(false), [location.pathname]);
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-top">
          <Brand />
          <button className="menu-btn" aria-expanded={menuOpen} aria-controls="main-nav" onClick={() => setMenuOpen((o) => !o)}>
            {menuOpen ? 'Close' : 'Menu'}
          </button>
        </div>
        <nav id="main-nav" className={menuOpen ? 'nav open' : 'nav'}>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
              {n.label}
            </NavLink>
          ))}
          <div className="whoami">
            <div className="whoami-name">{profile.businessName}</div>
            <div className="muted small clip">{profile.email}</div>
            <button className="link" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </nav>
      </aside>
      <div className="content">
        <TestModeNote />
        <main className="main">
          <Routes>
            <Route path="/" element={<DashboardPage profile={profile} />} />
            <Route path="/listings" element={<Navigate to="/listings/stays" replace />} />
            <Route path="/listings/:kind" element={<ListingsPage />} />
            <Route path="/listings/:kind/new" element={<ListingEditPage />} />
            <Route path="/listings/:kind/:id" element={<ListingEditPage />} />
            <Route path="/bookings" element={<BookingsPage />} />
            <Route path="/bookings/:id" element={<BookingDetailPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/orders/:id" element={<OrderDetailPage />} />
            <Route path="/earnings" element={<EarningsPage />} />
            <Route path="/profile" element={<ProfilePage profile={profile} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      <Toasts />
    </div>
  );
}
