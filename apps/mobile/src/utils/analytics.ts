import type { Activity, ActivityType, AnalyticsBucket, AnalyticsPeriod, AnalyticsSummary } from '../types/models';

const DAY = 86_400_000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const startOfDay = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

interface Range {
  start: number;
  end: number;
  label: string;
}

function ranges(period: AnalyticsPeriod, now: number): { buckets: Range[]; rangeLabel: string } {
  const today = startOfDay(now);
  if (period === 'day') {
    const buckets = Array.from({ length: 7 }, (_, i) => {
      const start = today - (6 - i) * DAY;
      return { start, end: start + DAY, label: DAYS[new Date(start).getDay()] };
    });
    return { buckets, rangeLabel: 'Last 7 days' };
  }
  if (period === 'week') {
    const buckets = Array.from({ length: 8 }, (_, i) => {
      const end = today + DAY - (7 - i) * 7 * DAY;
      const start = end - 7 * DAY;
      const d = new Date(start);
      return { start, end, label: `${d.getDate()}/${d.getMonth() + 1}` };
    });
    return { buckets, rangeLabel: 'Last 8 weeks' };
  }
  const count = period === 'month' ? 6 : 12;
  const base = new Date(now);
  const buckets = Array.from({ length: count }, (_, i) => {
    const s = new Date(base.getFullYear(), base.getMonth() - (count - 1 - i), 1);
    const e = new Date(base.getFullYear(), base.getMonth() - (count - 1 - i) + 1, 1);
    return { start: s.getTime(), end: e.getTime(), label: MONTHS[s.getMonth()] };
  });
  return { buckets, rangeLabel: period === 'month' ? 'Last 6 months' : 'Last 12 months' };
}

function aggregate(list: Activity[], label: string): AnalyticsBucket {
  let distanceKm = 0;
  let movingSec = 0;
  let stoppedSec = 0;
  let elevationGainM = 0;
  for (const a of list) {
    distanceKm += a.stats.distanceKm;
    movingSec += a.stats.movingSec;
    stoppedSec += a.stats.stoppedSec;
    elevationGainM += a.stats.elevationGainM;
  }
  return {
    label,
    distanceKm: Math.round(distanceKm * 10) / 10,
    movingSec,
    stoppedSec,
    elevationGainM,
    activityCount: list.length,
    avgSpeedKmh: movingSec > 0 ? Math.round((distanceKm / movingSec) * 36000) / 10 : 0,
  };
}

/** Roll a list of activities up into chart-ready buckets. Pass `type` to filter to one activity type. */
export function summarise(
  activities: Activity[],
  period: AnalyticsPeriod,
  type: ActivityType | 'all' = 'all',
  now: number = Date.now(),
): AnalyticsSummary {
  const list = type === 'all' ? activities : activities.filter((a) => a.type === type);
  const { buckets: rs, rangeLabel } = ranges(period, now);
  const inRange = (a: Activity, r: { start: number; end: number }) => {
    const t = new Date(a.startedAt).getTime();
    return t >= r.start && t < r.end;
  };
  const buckets = rs.map((r) => aggregate(list.filter((a) => inRange(a, r)), r.label));
  const full = { start: rs[0].start, end: rs[rs.length - 1].end };
  const span = full.end - full.start;
  const current = list.filter((a) => inRange(a, full));
  const previous = list.filter((a) => inRange(a, { start: full.start - span, end: full.start }));
  const totalsBucket = aggregate(current, 'total');
  const prevKm = aggregate(previous, 'prev').distanceKm;
  const activeDays = new Set(current.map((a) => startOfDay(new Date(a.startedAt).getTime()))).size;

  const typeMap = new Map<ActivityType, { distanceKm: number; count: number }>();
  for (const a of current) {
    const e = typeMap.get(a.type) ?? { distanceKm: 0, count: 0 };
    e.distanceKm += a.stats.distanceKm;
    e.count += 1;
    typeMap.set(a.type, e);
  }

  return {
    period,
    rangeLabel,
    buckets,
    totals: {
      distanceKm: totalsBucket.distanceKm,
      movingSec: totalsBucket.movingSec,
      stoppedSec: totalsBucket.stoppedSec,
      elevationGainM: totalsBucket.elevationGainM,
      activityCount: totalsBucket.activityCount,
      avgSpeedKmh: totalsBucket.avgSpeedKmh,
      activeDays,
    },
    distanceDelta: prevKm > 0 ? (totalsBucket.distanceKm - prevKm) / prevKm : 0,
    byType: [...typeMap.entries()]
      .map(([t, v]) => ({ type: t, distanceKm: Math.round(v.distanceKm * 10) / 10, count: v.count }))
      .sort((a, b) => b.distanceKm - a.distanceKm),
  };
}

/** Totals per activity type across a list (used for the profile's activity identity). */
export function totalsByType(activities: Activity[]) {
  const map = new Map<ActivityType, { type: ActivityType; count: number; distanceKm: number }>();
  for (const a of activities) {
    const e = map.get(a.type) ?? { type: a.type, count: 0, distanceKm: 0 };
    e.count += 1;
    e.distanceKm += a.stats.distanceKm;
    map.set(a.type, e);
  }
  return [...map.values()].map((v) => ({ ...v, distanceKm: Math.round(v.distanceKm) })).sort((a, b) => b.distanceKm - a.distanceKm);
}
