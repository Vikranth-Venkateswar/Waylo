import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { ApiError, get, hasSession, setSignedOutHandler, signIn, signOut, type Staff } from './api';
import { AdsPage } from './pages/Ads';
import { AuditLogPage } from './pages/AuditLog';
import { CampaignsPage } from './pages/Campaigns';
import { ContentPage } from './pages/Content';
import { CostsPage } from './pages/Costs';
import { MarketplacePage } from './pages/Marketplace';
import { CreatorsPage } from './pages/monetisation/Creators';
import { LivePage } from './pages/monetisation/Live';
import { MonetisationOverviewPage } from './pages/monetisation/Overview';
import { PaymentsPage } from './pages/monetisation/Payments';
import { PayoutsPage } from './pages/monetisation/Payouts';
import { ProgrammesPage } from './pages/monetisation/Programmes';
import { SubscriptionsPage } from './pages/monetisation/Subscriptions';
import { OverviewPage } from './pages/Overview';
import { ReportingPage } from './pages/Reporting';
import { ReportsPage } from './pages/Reports';
import { SponsoredEventsPage } from './pages/SponsoredEvents';
import { SponsorsPage } from './pages/Sponsors';
import { UsersPage } from './pages/Users';
import { Badge, Button, Field, Toasts } from './ui';

const NAV: { to: string; label: string; adminOnly?: boolean; group: string }[] = [
  { to: '/', label: 'Overview', group: 'Platform' },
  { to: '/users', label: 'Users', group: 'Platform' },
  { to: '/costs', label: 'Costs', adminOnly: true, group: 'Platform' },
  { to: '/reports', label: 'Reports', group: 'Moderation' },
  { to: '/content', label: 'Content', group: 'Moderation' },
  { to: '/marketplace', label: 'Marketplace listings', group: 'Moderation' },
  { to: '/sponsors', label: 'Sponsors', adminOnly: true, group: 'Sponsorship' },
  { to: '/campaigns', label: 'Campaigns', adminOnly: true, group: 'Sponsorship' },
  { to: '/ads', label: 'Ads', adminOnly: true, group: 'Sponsorship' },
  { to: '/sponsored-events', label: 'Sponsored events', adminOnly: true, group: 'Sponsorship' },
  { to: '/reporting', label: 'Reporting', adminOnly: true, group: 'Sponsorship' },
  { to: '/monetisation', label: 'Overview', group: 'Monetisation' },
  { to: '/monetisation/programmes', label: 'Programmes and settings', group: 'Monetisation' },
  { to: '/monetisation/creators', label: 'Creators', group: 'Monetisation' },
  { to: '/monetisation/payouts', label: 'Payouts', group: 'Monetisation' },
  { to: '/monetisation/payments', label: 'Payments', group: 'Monetisation' },
  { to: '/monetisation/subscriptions', label: 'Subscriptions', group: 'Monetisation' },
  { to: '/monetisation/live', label: 'Live', group: 'Monetisation' },
  { to: '/audit-log', label: 'Audit log', adminOnly: true, group: 'Security' },
];

export function App() {
  const qc = useQueryClient();
  const [signedIn, setSignedIn] = useState(hasSession());
  useEffect(() => {
    setSignedOutHandler(() => {
      setSignedIn(false);
      qc.clear();
    });
  }, [qc]);
  const me = useQuery({ queryKey: ['/admin/me'], queryFn: () => get<Staff>('/admin/me'), enabled: signedIn });

  if (!signedIn) return <SignIn onDone={() => setSignedIn(true)} />;
  if (me.isLoading) return <div className="splash">Loading…</div>;
  if (me.error || !me.data) {
    const denied = me.error instanceof ApiError && me.error.status === 403;
    return (
      <div className="splash">
        <p className="error-box">{denied ? 'This account does not have staff access.' : me.error instanceof Error ? me.error.message : 'Could not load your account.'}</p>
        <Button
          onClick={() => {
            void signOut().then(() => setSignedIn(false));
          }}
        >
          Sign out
        </Button>
      </div>
    );
  }

  const staff = me.data;
  const isAdmin = staff.role === 'admin';
  const nav = NAV.filter((n) => isAdmin || !n.adminOnly);
  const groups = [...new Set(nav.map((n) => n.group))];
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">W</span> Waylo <span className="muted">Admin</span>
        </div>
        <nav>
          {groups.map((g) => (
            <div key={g} className="nav-group">
              <div className="nav-title">{g}</div>
              {nav
                .filter((n) => n.group === g)
                .map((n) => (
                  <NavLink key={n.to} to={n.to} end={n.to === '/' || n.to === '/monetisation'} className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                    {n.label}
                  </NavLink>
                ))}
            </div>
          ))}
        </nav>
        <div className="whoami">
          <div>{staff.name}</div>
          <div className="row between">
            <Badge value={staff.role} />
            <button
              className="link"
              onClick={() => {
                void signOut().then(() => {
                  qc.clear();
                  setSignedIn(false);
                });
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <main className="main">
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/users" element={<UsersPage isAdmin={isAdmin} />} />
          {isAdmin && <Route path="/costs" element={<CostsPage />} />}
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/content" element={<ContentPage />} />
          <Route path="/marketplace" element={<MarketplacePage />} />
          <Route path="/monetisation" element={<MonetisationOverviewPage />} />
          <Route path="/monetisation/programmes" element={<ProgrammesPage isAdmin={isAdmin} />} />
          <Route path="/monetisation/creators" element={<CreatorsPage isAdmin={isAdmin} />} />
          <Route path="/monetisation/payouts" element={<PayoutsPage isAdmin={isAdmin} />} />
          <Route path="/monetisation/payments" element={<PaymentsPage isAdmin={isAdmin} />} />
          <Route path="/monetisation/subscriptions" element={<SubscriptionsPage isAdmin={isAdmin} />} />
          <Route path="/monetisation/live" element={<LivePage />} />
          {isAdmin && (
            <>
              <Route path="/sponsors" element={<SponsorsPage />} />
              <Route path="/campaigns" element={<CampaignsPage />} />
              <Route path="/ads" element={<AdsPage />} />
              <Route path="/sponsored-events" element={<SponsoredEventsPage />} />
              <Route path="/reporting" element={<ReportingPage />} />
              <Route path="/audit-log" element={<AuditLogPage />} />
            </>
          )}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <Toasts />
    </div>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="splash">
      <form className="signin card form" onSubmit={(e) => void submit(e)}>
        <div className="brand">
          <span className="brand-mark">W</span> Waylo <span className="muted">Admin</span>
        </div>
        <p className="muted">Staff sign-in. Use your Waylo administrator or moderator account.</p>
        <Field label="Email">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus />
        </Field>
        <Field label="Password">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </Field>
        {error && <p className="error-box">{error}</p>}
        <Button type="submit" kind="primary" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </div>
  );
}
