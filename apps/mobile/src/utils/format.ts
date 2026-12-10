import type { ActivityType, StopCategory, Visibility, EmergencyType, ParticipantStatus } from '../types/models';

export function formatDistance(km: number, digits?: number): string {
  if (!isFinite(km)) return '0';
  const d = digits ?? (km >= 100 ? 0 : km >= 10 ? 1 : 2);
  return km.toFixed(d);
}

/** 3725 → "1:02:05", 185 → "03:05" */
export function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** 3725 → "1h 02m", 185 → "3m", 45 → "45s" */
export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

export function formatSpeed(kmh: number): string {
  if (!isFinite(kmh)) return '0';
  return kmh >= 100 ? kmh.toFixed(0) : kmh.toFixed(1);
}

/** Pace in min/km from speed. Returns "–" when not moving. */
export function formatPace(kmh: number): string {
  if (!kmh || kmh < 0.5) return '–';
  const secPerKm = 3600 / kmh;
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (n >= 10_000) return `${(n / 1000).toFixed(0)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

export function timeAgo(iso: string, now: number = Date.now()): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  const w = Math.floor(d / 7);
  if (w < 5) return `${w}w`;
  return formatDate(iso);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatDayDate(iso: string): string {
  const d = new Date(iso);
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

export function formatDateTime(iso: string): string {
  return `${formatDayDate(iso)} · ${formatTime(iso)}`;
}

export const activityLabels: Record<ActivityType, string> = {
  motorcycle: 'Motorcycle',
  car: 'Car',
  cycling: 'Cycling',
  running: 'Running',
  walking: 'Walking',
  hiking: 'Hiking',
};

export const activityVerbs: Record<ActivityType, string> = {
  motorcycle: 'Ride',
  car: 'Drive',
  cycling: 'Ride',
  running: 'Run',
  walking: 'Walk',
  hiking: 'Hike',
};

/** Running / walking / hiking are shown as pace; the rest as speed. */
export const usesPace = (t: ActivityType) => t === 'running' || t === 'walking' || t === 'hiking';

export const ACTIVITY_TYPES: ActivityType[] = ['motorcycle', 'car', 'cycling', 'running', 'walking', 'hiking'];

export const stopCategoryLabels: Record<StopCategory, string> = {
  food: 'Food',
  fuel: 'Fuel',
  rest: 'Rest',
  photo: 'Photo',
  mechanical: 'Mechanical issue',
  traffic: 'Traffic',
  other: 'Other',
};

export const STOP_CATEGORIES: StopCategory[] = ['food', 'fuel', 'rest', 'photo', 'mechanical', 'traffic', 'other'];

export const visibilityLabels: Record<Visibility, string> = {
  public: 'Public',
  followers: 'Followers',
  private: 'Only me',
};

export const emergencyLabels: Record<EmergencyType, string> = {
  accident: 'Accident',
  medical: 'Medical emergency',
  breakdown: 'Vehicle breakdown',
  puncture: 'Puncture',
  mechanical: 'Mechanical issue',
  other: 'Other',
};

export const EMERGENCY_TYPES: EmergencyType[] = ['accident', 'medical', 'breakdown', 'puncture', 'mechanical', 'other'];

export const participantStatusLabels: Record<ParticipantStatus, string> = {
  ready: 'Ready',
  riding: 'Moving',
  stopped: 'Stopped',
  separated: 'Separated',
  arrived: 'Arrived',
  offline: 'Offline',
  emergency: 'Needs help',
};

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

let idCounter = 0;
export function uid(prefix = 'id'): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}
