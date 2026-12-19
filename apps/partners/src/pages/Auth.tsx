import { type FormEvent, useState } from 'react';
import { ApiError, register, signIn } from '../api';
import { APP_NAME, Button, Field, Tabs } from '../ui';

const USERNAME_RE = /^[a-z0-9._]{3,30}$/;

function checkNew(f: { name: string; username: string; email: string; password: string }): string | null {
  if (!f.name.trim()) return 'Enter your name.';
  const u = f.username.trim().toLowerCase();
  if (!USERNAME_RE.test(u) || u.startsWith('.') || u.endsWith('.') || u.includes('..')) return 'Usernames are 3–30 characters: letters, numbers, dots and underscores (not starting or ending with a dot).';
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) return 'Enter a valid email address.';
  if (f.password.length < 8 || !/[a-zA-Z]/.test(f.password) || !/\d/.test(f.password)) return 'Passwords need at least 8 characters, with a letter and a number.';
  return null;
}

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
    <div className="auth">
      <div className="auth-intro">
        <h1>List your business on {APP_NAME}</h1>
        <p className="muted">Hotels and homestays, riding gear sellers and experience operators: list what you offer, take bookings and orders from riders and travellers, and track your earnings.</p>
        <ul className="ticks">
          <li>Stays and experiences are booked and paid online.</li>
          <li>Gear orders are paid in cash on delivery.</li>
          <li>Partner accounts are ordinary {APP_NAME} accounts. Already use the app? Sign in with the same email.</li>
        </ul>
      </div>
      <form className="card auth-card form" onSubmit={submit} noValidate>
        <Tabs
          label="Account"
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
          <input type="email" value={form.email} onChange={(e) => set('email')(e.target.value)} autoComplete="email" maxLength={254} required autoFocus />
        </Field>
        <Field label="Password" hint={mode === 'register' ? 'At least 8 characters, with a letter and a number.' : undefined}>
          <input type="password" value={form.password} onChange={(e) => set('password')(e.target.value)} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} maxLength={200} required />
        </Field>
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" kind="primary" disabled={busy || !form.email || !form.password}>
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
        </Button>
        {mode === 'signin' && <p className="muted small">Forgot your password? Reset it from the {APP_NAME} app.</p>}
      </form>
    </div>
  );
}
