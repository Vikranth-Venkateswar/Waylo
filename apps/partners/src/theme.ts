import { useEffect, useState } from 'react';

/**
 * Light / dark / follow-the-system. The choice is kept in localStorage (wrapped:
 * storage can be blocked) and stamped on <html data-theme>, which the tokens in
 * styles.css key off. Without a stored choice the OS setting applies, also
 * before this script runs (the CSS has a prefers-color-scheme fallback).
 */
export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'waylo.partners.theme';

function read(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

const media = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null);

function apply(pref: ThemePref): 'light' | 'dark' {
  const resolved = pref === 'system' ? (media()?.matches ? 'dark' : 'light') : pref;
  document.documentElement.dataset.theme = resolved;
  return resolved;
}

const listeners = new Set<() => void>();
let current: ThemePref = read();

export function initTheme(): void {
  apply(current);
  media()?.addEventListener('change', () => {
    if (current === 'system') {
      apply('system');
      for (const l of listeners) l();
    }
  });
}

export function setTheme(pref: ThemePref): void {
  current = pref;
  try {
    if (pref === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    /* storage blocked: the choice lasts for this page view */
  }
  apply(pref);
  for (const l of listeners) l();
}

/** The stored preference and the theme actually showing. */
export function useTheme(): { pref: ThemePref; resolved: 'light' | 'dark' } {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  const resolved = current === 'system' ? (media()?.matches ? 'dark' : 'light') : current;
  return { pref: current, resolved };
}
