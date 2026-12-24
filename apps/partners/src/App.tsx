import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Building2,
  CalendarCheck,
  ChartColumn,
  CheckCheck,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  type LucideIcon,
  Menu as MenuIcon,
  Monitor,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Store,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import { lazy, type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { get, hasSession, type Page, post, setSignedOutHandler, signOut } from './api';
import { ago } from './format';
import { AuthPage } from './pages/Auth';
import { BookingDetailPage, BookingsPage } from './pages/Bookings';
import { DashboardPage } from './pages/Dashboard';
import { EarningsPage } from './pages/Earnings';
import { ListingsPage } from './pages/Listings';
import { OrderDetailPage, OrdersPage } from './pages/Orders';
import { OnboardingPage, ProfilePage } from './pages/Profile';
import { BrandMark, NewListingMenu, TestModeNote } from './brand';
import { setTheme, useTheme } from './theme';
import type { PartnerProfile, Summary } from './types';
import { APP_NAME, Button, cx, EmptyState, ErrorBox, errorText, Menu, Skeleton, SkeletonRows, Spinner, Toasts, useDismiss } from './ui';

const AnalyticsPage = lazy(() => import('./pages/Analytics').then((m) => ({ default: m.AnalyticsPage })));
const ListingEditPage = lazy(() => import('./pages/ListingEdit').then((m) => ({ default: m.ListingEditPage })));

const COLLAPSE_KEY = 'waylo.partners.sidebar';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  count?: (s: Summary) => number;
}
const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Insights',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/analytics', label: 'Analytics', icon: ChartColumn },
    ],
  },
  {
    group: 'Business',
    items: [
      { to: '/listings', label: 'Listings', icon: Store },
      { to: '/bookings', label: 'Bookings', icon: CalendarCheck, count: (s) => s.upcomingBookings },
      { to: '/orders', label: 'Gear orders', icon: Package, count: (s) => s.openOrders },
    ],
  },
  {
    group: 'Account',
    items: [
      { to: '/earnings', label: 'Earnings', icon: Wallet },
      { to: '/profile', label: 'Business profile', icon: Building2 },
    ],
  },
];

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link to="/" className="flex min-w-0 items-center gap-2.5 text-white no-underline" aria-label={`${APP_NAME} Partners home`}>
      <BrandMark className="size-8" />
      {!collapsed && (
        <span className="truncate font-display text-[17px] font-extrabold tracking-tight">
          {APP_NAME} <span className="font-medium text-[#8ea0c6]">Partners</span>
        </span>
      )}
    </Link>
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
      <>
        <AuthPage onDone={() => setSignedIn(true)} />
        <Toasts />
      </>
    );
  }
  if (me.isLoading)
    return (
      <div className="grid min-h-dvh place-items-center">
        <div className="grid justify-items-center gap-4 text-ink-2">
          <BrandMark className="size-12 animate-pulse" />
          <div className="flex items-center gap-2.5 text-[13.5px] font-medium">
            <Spinner className="text-brand" /> Loading your business…
          </div>
        </div>
      </div>
    );
  if (me.error || !me.data) {
    return (
      <Frame onSignOut={leave}>
        <div className="mx-auto grid w-full max-w-lg gap-4">
          <ErrorBox title="We couldn't load your account" onRetry={() => void me.refetch()}>{errorText(me.error, 'Could not load your account.')}</ErrorBox>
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
    <div className="flex min-h-dvh flex-col">
      <header className="relative flex items-center justify-between gap-3 overflow-hidden bg-navy px-4 py-3.5 sm:px-6">
        <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(600px_120px_at_0%_0%,rgba(47,123,255,0.35),transparent_70%),radial-gradient(500px_120px_at_100%_100%,rgba(106,92,255,0.3),transparent_70%)]" aria-hidden />
        <span className="relative">
          <Brand />
        </span>
        {onSignOut && (
          <button type="button" className="btn btn-sm relative border-white/15 bg-white/5 text-white shadow-none hover:!border-white/25 hover:!bg-white/10" onClick={onSignOut}>
            <LogOut className="size-3.5" aria-hidden /> Sign out
          </button>
        )}
      </header>
      <TestModeNote />
      <main className="flex-1 px-4 pt-8 pb-16 sm:pt-10">{children}</main>
      <Toasts />
    </div>
  );
}

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

function Sidebar({ collapsed, onToggle, summary, onNavigate, mobile }: { collapsed: boolean; onToggle?: () => void; summary?: Summary; onNavigate?: () => void; mobile?: boolean }) {
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-navy text-[#c9d3ea]">
      <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(420px_260px_at_0%_0%,rgba(47,123,255,0.22),transparent_70%),radial-gradient(380px_300px_at_100%_100%,rgba(106,92,255,0.18),transparent_70%)]" aria-hidden />
      <div className={cx('relative flex h-16 items-center gap-2 px-5', collapsed ? 'justify-center px-2' : 'justify-between')}>
        <Brand collapsed={collapsed} />
        {mobile && (
          <button type="button" className="grid size-9 place-items-center rounded-lg text-[#a9b5cf] hover:bg-white/10 hover:text-white" aria-label="Close menu" onClick={onNavigate}>
            <X className="size-5" aria-hidden />
          </button>
        )}
      </div>
      <nav aria-label="Main" className="relative flex-1 overflow-y-auto px-3 pb-4">
        {NAV.map((g) => (
          <div key={g.group} className="mt-4 first:mt-2">
            {!collapsed && <div className="px-3 pb-2 text-[11px] font-bold tracking-[0.12em] text-[#8494b9] uppercase">{g.group}</div>}
            {collapsed && <div className="mx-auto mb-2 h-px w-6 bg-white/10" aria-hidden />}
            <ul className="grid gap-0.5">
              {g.items.map((n) => {
                const count = summary && n.count ? n.count(summary) : 0;
                return (
                  <li key={n.to}>
                    <NavLink
                      to={n.to}
                      end={n.end}
                      onClick={onNavigate}
                      title={collapsed ? n.label : undefined}
                      aria-label={collapsed ? n.label : undefined}
                      className={({ isActive }) =>
                        cx(
                          'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-semibold no-underline transition-[background-color,color,box-shadow] focus-visible:!outline-white',
                          collapsed && 'justify-center px-0',
                          isActive ? 'bg-grad text-white shadow-[0_8px_20px_-8px_rgba(47,123,255,0.8)]' : 'text-[#aebad3] hover:bg-white/[0.07] hover:text-white',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <n.icon className={cx('size-[18px] shrink-0', isActive ? 'text-white' : 'text-[#8494b9] group-hover:text-white')} aria-hidden />
                          {!collapsed && <span className="flex-1 truncate">{n.label}</span>}
                          {count > 0 &&
                            (collapsed ? (
                              <span className="absolute top-1 right-1.5 size-2 rounded-full bg-[#6ea6ff] ring-2 ring-navy" aria-hidden />
                            ) : (
                              <span className={cx('min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 font-bold tabular', isActive ? 'bg-white/25 text-white' : 'bg-brand text-white')} aria-label={`${count} open`}>
                                {count > 99 ? '99+' : count}
                              </span>
                            ))}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      {onToggle && (
        <div className="relative border-t border-white/10 p-3">
          <button type="button" onClick={onToggle} className={cx('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium text-[#aebad3] hover:bg-white/[0.07] hover:text-white focus-visible:!outline-white', collapsed && 'justify-center px-0')} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <PanelLeftOpen className="size-[18px]" aria-hidden /> : <PanelLeftClose className="size-[18px]" aria-hidden />}
            {!collapsed && 'Collapse'}
          </button>
        </div>
      )}
    </div>
  );
}

const TITLES: [RegExp, string][] = [
  [/^\/$/, 'Overview'],
  [/^\/analytics/, 'Analytics'],
  [/^\/listings\/[^/]+\/new$/, 'New listing'],
  [/^\/listings\/[^/]+\/[^/]+$/, 'Edit listing'],
  [/^\/listings/, 'Listings'],
  [/^\/bookings\/[^/]+$/, 'Booking'],
  [/^\/bookings/, 'Bookings'],
  [/^\/orders\/[^/]+$/, 'Gear order'],
  [/^\/orders/, 'Gear orders'],
  [/^\/earnings/, 'Earnings'],
  [/^\/profile/, 'Business profile'],
];
const PARENTS: Record<string, [string, string]> = { 'New listing': ['/listings', 'Listings'], 'Edit listing': ['/listings', 'Listings'], Booking: ['/bookings', 'Bookings'], 'Gear order': ['/orders', 'Gear orders'] };

function Crumbs() {
  const { pathname } = useLocation();
  const title = TITLES.find(([re]) => re.test(pathname))?.[1] ?? '';
  const parent = PARENTS[title];
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 truncate text-[14px]">
      {parent ? (
        <>
          <Link to={parent[0]} className="text-ink-3 no-underline hover:text-ink">
            {parent[1]}
          </Link>
          <span className="mx-2 text-ink-3" aria-hidden>
            /
          </span>
          <span className="font-display text-[15px] font-bold text-ink" aria-current="page">
            {title}
          </span>
        </>
      ) : (
        <span className="font-display text-[15px] font-bold text-ink" aria-current="page">
          {title}
        </span>
      )}
    </nav>
  );
}

/* ───────────── Notifications ───────────── */

interface Notification {
  id: string;
  type: string;
  actor?: { name: string; username: string };
  text: string;
  createdAt: string;
  read: boolean;
  target: { kind: string; id?: string; bookingId?: string; orderId?: string };
}

const isPartnerNote = (n: Notification) => n.type === 'booking' || n.type === 'order';

function noteLink(n: Notification): string | null {
  if (n.target.kind === 'partnerBooking') return `/bookings/${n.target.bookingId ?? n.target.id}`;
  if (n.target.kind === 'partnerOrder') return `/orders/${n.target.orderId ?? n.target.id}`;
  return n.type === 'order' ? '/orders' : n.type === 'booking' ? '/bookings' : null;
}

function Notifications() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, wrap);
  const q = useQuery({ queryKey: ['/notifications', 20], queryFn: () => get<Page<Notification>>('/notifications', { limit: 20 }), refetchInterval: 60_000 });
  const items = (q.data?.items ?? []).filter(isPartnerNote);
  const unread = items.filter((n) => !n.read).length;
  const refresh = () => qc.invalidateQueries({ queryKey: ['/notifications'] });
  const readOne = useMutation({ mutationFn: (id: string) => post(`/notifications/${id}/read`), onSettled: refresh });
  const readAll = useMutation({ mutationFn: () => post('/notifications/read-all'), onSettled: refresh });

  const openNote = (n: Notification) => {
    if (!n.read) readOne.mutate(n.id);
    const to = noteLink(n);
    setOpen(false);
    if (to) navigate(to);
  };

  return (
    <div className="relative" ref={wrap}>
      <button type="button" className="icon-btn relative" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Bell className="size-[18px]" aria-hidden />
        {unread > 0 && <span className="absolute top-1 right-1 grid min-w-4 place-items-center rounded-full bg-bad px-1 text-[10px] leading-4 font-bold text-white ring-2 ring-surface">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="anim-in fixed inset-x-3 top-16 z-50 overflow-hidden rounded-2xl border border-line bg-elevated shadow-pop sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96">
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <div className="font-display text-[15px] font-bold">Notifications</div>
            <Button small kind="ghost" icon={CheckCheck} onClick={() => readAll.mutate()} disabled={unread === 0 || readAll.isPending}>
              Mark all read
            </Button>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {q.isLoading ? (
              <div className="grid gap-3 p-4">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-10" />
                ))}
              </div>
            ) : q.error ? (
              <p className="p-4 text-[13px] text-bad">{errorText(q.error, 'Could not load notifications.')}</p>
            ) : items.length === 0 ? (
              <EmptyState compact icon={Bell} title="You're all caught up" body="New bookings, cancellations and gear orders will show up here." />
            ) : (
              <ul>
                {items.map((n) => (
                  <li key={n.id}>
                    <button type="button" onClick={() => openNote(n)} className={cx('flex w-full gap-3 border-b border-line px-4 py-3 text-left last:border-b-0 hover:bg-surface-2', !n.read && 'bg-brand-soft/50')}>
                      <span className={cx('mt-0.5 grid size-8 shrink-0 place-items-center rounded-full', n.type === 'order' ? 'bg-[color-mix(in_srgb,var(--s2)_14%,transparent)] text-s2' : 'bg-brand-soft text-accent')}>
                        {n.type === 'order' ? <Package className="size-4" aria-hidden /> : <CalendarCheck className="size-4" aria-hidden />}
                      </span>
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="text-[13px] text-ink [overflow-wrap:anywhere]">
                          {n.actor && <strong className="font-semibold">{n.actor.name} </strong>}
                          {n.text}
                        </span>
                        <span className="text-xs text-ink-3">{ago(n.createdAt)}</span>
                      </span>
                      {!n.read && <span className="mt-2 size-2 shrink-0 rounded-full bg-brand" aria-label="Unread" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ThemeMenu() {
  const { pref, resolved } = useTheme();
  const Icon = resolved === 'dark' ? Moon : Sun;
  const mark = (p: string) => (pref === p ? ' ✓' : '');
  return (
    <Menu
      label="Theme"
      triggerClass="icon-btn"
      trigger={<Icon className="size-[18px]" aria-hidden />}
      items={[
        { label: `Light${mark('light')}`, icon: Sun, onSelect: () => setTheme('light') },
        { label: `Dark${mark('dark')}`, icon: Moon, onSelect: () => setTheme('dark') },
        { label: `Match system${mark('system')}`, icon: Monitor, onSelect: () => setTheme('system') },
      ]}
    />
  );
}

function AccountMenu({ profile, onSignOut }: { profile: PartnerProfile; onSignOut: () => void }) {
  const navigate = useNavigate();
  const initials = profile.businessName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <Menu
      label="Account"
      triggerClass="flex items-center gap-2 rounded-xl p-1 pr-1.5 hover:bg-surface-2"
      trigger={
        <>
          <span className="grid size-9 place-items-center rounded-full bg-grad text-xs font-bold text-white shadow-[var(--glow)]">{initials || 'P'}</span>
          <span className="hidden max-w-40 truncate text-[13px] font-medium text-ink lg:block">{profile.businessName}</span>
          <ChevronDown className="hidden size-3.5 text-ink-3 lg:block" aria-hidden />
        </>
      }
      items={[
        { label: profile.businessName, hint: profile.email, icon: Building2, onSelect: () => navigate('/profile') },
        { label: 'Earnings', icon: Wallet, onSelect: () => navigate('/earnings') },
        { label: 'Sign out', icon: LogOut, danger: true, onSelect: onSignOut },
      ]}
    />
  );
}

function Shell({ profile, onSignOut }: { profile: PartnerProfile; onSignOut: () => void }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const summary = useQuery({ queryKey: ['/partner/summary'], queryFn: () => get<Summary>('/partner/summary') });
  useEffect(() => setDrawer(false), [location.pathname]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  useEffect(() => {
    if (!drawer) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [drawer]);

  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* storage blocked */
      }
      return !c;
    });

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop">
        Skip to content
      </a>
      <aside className={cx('fixed inset-y-0 left-0 z-30 hidden transition-[width] duration-200 lg:block', collapsed ? 'w-[72px]' : 'w-64')}>
        <Sidebar collapsed={collapsed} onToggle={toggle} summary={summary.data} />
      </aside>
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-[rgba(3,8,20,0.55)]" onClick={() => setDrawer(false)} aria-hidden />
          <div className="absolute inset-y-0 left-0 w-[min(288px,85vw)] shadow-pop [animation:drawer-left-in_0.2s_ease-out]" role="dialog" aria-modal="true" aria-label="Menu">
            <Sidebar collapsed={false} summary={summary.data} onNavigate={() => setDrawer(false)} mobile />
          </div>
        </div>
      )}
      <div className={cx('flex min-h-dvh min-w-0 flex-col transition-[padding] duration-200', collapsed ? 'lg:pl-[72px]' : 'lg:pl-64')}>
        <TestModeNote />
        <header className="sticky top-0 z-20 flex h-16 items-center gap-1.5 border-b border-line bg-surface/80 px-3 backdrop-blur-xl sm:gap-2.5 sm:px-6">
          <button type="button" className="icon-btn lg:hidden" aria-label="Open menu" aria-expanded={drawer} onClick={() => setDrawer(true)}>
            <MenuIcon className="size-5" aria-hidden />
          </button>
          <div className="min-w-0 flex-1">
            <Crumbs />
          </div>
          <NewListingMenu compact />
          <Notifications />
          <ThemeMenu />
          <div className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden />
          <AccountMenu profile={profile} onSignOut={onSignOut} />
        </header>
        <main id="main" className="mx-auto grid w-full max-w-[1280px] min-w-0 2xl:max-w-[1480px] content-start gap-6 px-4 pt-6 pb-20 sm:px-6 lg:gap-7 lg:px-8 lg:pt-8">
          <Suspense fallback={<SkeletonRows rows={5} />}>
            <Routes>
              <Route path="/" element={<DashboardPage profile={profile} />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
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
          </Suspense>
        </main>
      </div>
      <Toasts />
    </div>
  );
}
