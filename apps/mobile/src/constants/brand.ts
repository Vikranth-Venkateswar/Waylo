/**
 * Single source of truth for the product name and brand copy.
 * The name is provisional: set EXPO_PUBLIC_APP_NAME (see .env.example) to
 * rename both the launcher label (app.config.ts) and every in-app mention.
 */
export const BRAND = {
  name: process.env.EXPO_PUBLIC_APP_NAME ?? 'Waylo',
  tagline: 'Every journey is a story.',
  description: 'The social network for people who move — ride, drive, cycle, run and share the journey.',
  supportEmail: 'support@example.com',
  version: '0.1.0',
  // Mirrors `isLiveMode` in config/runtime.ts (this file has no imports so app.config.ts can load it).
  phase: (process.env.EXPO_PUBLIC_API_URL ?? '').trim() ? 'Development build · test server' : 'Frontend prototype · local demo data',
} as const;

/** Shown wherever GPS, map or participant data comes from the local simulator. */
export const SIMULATED_LABEL = 'Simulated';
export const SIMULATED_GPS_NOTE = 'Demo data — GPS points on this screen are simulated, not recorded from a device.';
export const EMERGENCY_DEMO_NOTE =
  'Demonstration only. No real emergency alert, call or message is sent from this prototype.';
