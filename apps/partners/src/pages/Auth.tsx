import { CalendarCheck, Globe, LayoutDashboard, Wallet } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { ApiError, register, signIn } from '../api';
import { BrandMark, TestModeNote } from '../brand';
import { APP_NAME, Button, ErrorBox, Field, Spinner, Tabs } from '../ui';

const USERNAME_RE = /^[a-z0-9._]{3,30}$/;

function checkNew(f: { name: string; username: string; email: string; password: string }): string | null {
  if (!f.name.trim()) return 'Enter your name.';
  const u = f.username.trim().toLowerCase();
  if (!USERNAME_RE.test(u) || u.startsWith('.') || u.endsWith('.') || u.includes('..')) return 'Usernames are 3–30 characters: letters, numbers, dots and underscores (not starting or ending with a dot).';
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) return 'Enter a valid email address.';
  if (f.password.length < 8 || !/[a-zA-Z]/.test(f.password) || !/\d/.test(f.password)) return 'Passwords need at least 8 characters, with a letter and a number.';
  return null;
}

const PROPS = [
  { icon: Globe, title: 'Reach riders across India', body: `Your stays, gear and experiences appear on ${APP_NAME} Explore the moment you publish them.` },
  { icon: Wallet, title: 'Get paid online', body: 'Guests pay for stays and experiences up front. Your earnings are tracked here, after a simple 10% commission.' },
  { icon: LayoutDashboard, title: 'Manage everything in one place', body: 'Listings, bookings, gear orders, analytics and earnings, from any device.' },
];

/** Sign in, or create a {APP_NAME} account to use as a partner. */
export function AuthPage({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [form, setForm] = useState({ name: '', username: '', email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'register') {
      const problem = checkNew(form);
      if (problem) return setError(problem);
    }
    setBusy(true);
    try {
      if (mode === 'signin') await signIn(form.email.trim(), form.password);
      else await register({ name: form.name.trim(), username: form.username.trim().toLowerCase(), email: form.email.trim(), password: form.password });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <TestModeNote />
      <div className="grid flex-1 lg:grid-cols-[1.05fr_1fr]">
        {/* Brand panel */}
        <section className="relative overflow-hidden bg-navy px-6 py-8 text-white sm:px-10 sm:py-10 lg:px-14 lg:py-14" aria-label={`About ${APP_NAME} Partners`}>
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(900px_520px_at_-10%_-10%,rgba(47,123,255,0.5),transparent_60%),radial-gradient(760px_560px_at_110%_110%,rgba(106,92,255,0.42),transparent_60%)]" aria-hidden />
          <div className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:linear-gradient(rgba(255,255,255,.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.6)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_30%_30%,#000_30%,transparent_75%)]" aria-hidden />
          <div className="relative flex h-full max-w-xl flex-col gap-6 lg:gap-10">
            <div className="flex items-center gap-2.5">
              <BrandMark className="size-10" />
              <span className="font-display text-xl font-extrabold tracking-tight">
                {APP_NAME} <span className="font-medium text-[#8ea0c6]">Partners</span>
              </span>
            </div>
            <div className="grid gap-4">
              <h1 className="text-[30px] leading-[1.08] font-extrabold tracking-tight text-white sm:text-[40px] lg:text-[52px]">
                List your business where <span className="bg-[linear-gradient(135deg,#7fb0ff,#a99dff)] bg-clip-text text-transparent">India's riders</span> plan their trips.
              </h1>
              <p className="hidden max-w-[52ch] text-[16px] leading-relaxed text-[#b8c4de] sm:block">Hotels and homestays, riding gear sellers and experience operators: list what you offer, take bookings and orders, and watch your business grow.</p>
            </div>
            <ul className="hidden gap-5 lg:grid">
              {PROPS.map((p) => (
                <li key={p.title} className="flex gap-4">
                  <span className="grad-tile size-11 rounded-2xl">
                    <p.icon className="size-5" aria-hidden />
                  </span>
                  <div>
                    <div className="font-display text-[16px] font-bold text-white">{p.title}</div>
                    <div className="text-[13.5px] text-[#a9b5cf]">{p.body}</div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-auto hidden items-center gap-3 rounded-2xl bg-white/[0.06] p-4 text-[13px] text-[#c3cde4] ring-1 ring-white/10 backdrop-blur lg:flex">
              <CalendarCheck className="size-5 shrink-0 text-[#8fb8ff]" aria-hidden />
              Gear orders are cash on delivery. Stays and experiences are paid online and land in your earnings after a 7-day hold.
            </div>
          </div>
        </section>

        {/* Form */}
        <section className="relative flex flex-col items-center justify-start overflow-hidden bg-canvas px-4 py-8 sm:px-8 sm:py-10 lg:justify-center">
          <div className="pointer-events-none absolute -top-32 -right-32 size-96 rounded-full bg-grad opacity-[0.08] blur-3xl" aria-hidden />
          <form className="card relative grid w-full max-w-[440px] gap-5 p-6 shadow-pop sm:p-9" onSubmit={submit} noValidate>
            <div className="grid gap-1.5">
              <h2 className="text-[26px] leading-tight font-extrabold">{mode === 'signin' ? 'Welcome back' : 'Create your partner account'}</h2>
              <p className="text-[13.5px] text-ink-2">{mode === 'signin' ? `Sign in with your ${APP_NAME} account.` : `Partner accounts are ordinary ${APP_NAME} accounts. Already use the app? Sign in instead.`}</p>
            </div>
            <Tabs
              label="Account"
              className="w-full"
              value={mode}
              onChange={(m) => {
                setMode(m);
                setError(null);
              }}
              tabs={[
                ['signin', 'Sign in'],
                ['register', 'Create account'],
              ]}
            />
            {mode === 'register' && (
              <>
                <Field label="Your name">
                  <input value={form.name} onChange={(e) => set('name')(e.target.value)} autoComplete="name" maxLength={60} required />
                </Field>
                <Field label="Username" hint="Letters, numbers, dots and underscores.">
                  <input value={form.username} onChange={(e) => set('username')(e.target.value)} autoComplete="username" maxLength={30} required autoCapitalize="none" spellCheck={false} />
                </Field>
              </>
            )}
            <Field label="Email">
              <input type="email" value={form.email} onChange={(e) => set('email')(e.target.value)} autoComplete="email" maxLength={254} required autoFocus placeholder="you@business.in" />
            </Field>
            <Field label="Password" hint={mode === 'register' ? 'At least 8 characters, with a letter and a number.' : undefined}>
              <input type="password" value={form.password} onChange={(e) => set('password')(e.target.value)} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} maxLength={200} required />
            </Field>
            {error && <ErrorBox>{error}</ErrorBox>}
            <Button type="submit" kind="primary" className="mt-1 min-h-12 w-full text-[15px]" disabled={busy || !form.email || !form.password}>
              {busy && <Spinner />}
              {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
            </Button>
            {mode === 'signin' && <p className="text-center text-[13px] text-ink-3">Forgot your password? Reset it from the {APP_NAME} app.</p>}
          </form>
          <ul className="relative mt-8 grid w-full max-w-[440px] gap-4 lg:hidden">
            {PROPS.map((p) => (
              <li key={p.title} className="flex gap-3">
                <span className="grad-tile size-10 rounded-xl">
                  <p.icon className="size-4" aria-hidden />
                </span>
                <div>
                  <div className="text-[13.5px] font-semibold">{p.title}</div>
                  <div className="text-[13px] text-ink-2">{p.body}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
