import React, { useMemo, useState } from 'react';
import { isLiveMode } from '../../config/runtime';
import { View } from 'react-native';
import {
  ActivityBadge,
  ActivityIcon,
  Badge,
  Banner,
  BarChart,
  Card,
  Chip,
  ChipRow,
  Divider,
  EmptyState,
  Header,
  Icon,
  PressableScale,
  Screen,
  SectionHeader,
  SegmentedControl,
  Skeleton,
  SplitBar,
  StatGrid,
  StatTile,
  Text,
  type IconName,
} from '../../components';
import { useMyActivities, usePersonalRecords } from '../../hooks/queries';
import { useAppNavigation } from '../../navigation/types';
import { useTheme } from '../../theme';
import type { Activity, ActivityType, AnalyticsBucket, AnalyticsPeriod } from '../../types/models';
import { summarise } from '../../utils/analytics';
import {
  ACTIVITY_TYPES,
  activityLabels,
  formatDate,
  formatDistance,
  formatDuration,
  formatNumber,
  formatPace,
  formatSpeed,
  usesPace,
} from '../../utils/format';
import { SensorCard } from './components/shared';

type Metric = 'distance' | 'moving' | 'elevation' | 'count' | 'speed';

const METRICS: { key: Metric; label: string; icon: IconName; pick: (b: AnalyticsBucket) => number; format: (v: number) => string }[] = [
  { key: 'distance', label: 'Distance', icon: 'navigate-outline', pick: (b) => b.distanceKm, format: (v) => `${formatDistance(v, v >= 100 ? 0 : 1)} km` },
  { key: 'moving', label: 'Moving time', icon: 'time-outline', pick: (b) => b.movingSec / 3600, format: (v) => formatDuration(v * 3600) },
  { key: 'elevation', label: 'Elevation', icon: 'trending-up', pick: (b) => b.elevationGainM, format: (v) => `${formatNumber(v)} m` },
  { key: 'count', label: 'Frequency', icon: 'repeat-outline', pick: (b) => b.activityCount, format: (v) => `${Math.round(v)}` },
  { key: 'speed', label: 'Avg speed', icon: 'speedometer-outline', pick: (b) => b.avgSpeedKmh, format: (v) => `${formatSpeed(v)} km/h` },
];

const PERIODS: { value: AnalyticsPeriod; label: string }[] = [
  { value: 'day', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
  { value: 'year', label: 'Yearly' },
];

interface Best {
  label: string;
  value: string;
  activity: Activity;
  icon: IconName;
}

export function AnalyticsScreen() {
  const t = useTheme();
  const nav = useAppNavigation();
  const { activities, isLoading } = useMyActivities();
  const { records } = usePersonalRecords();
  const [period, setPeriod] = useState<AnalyticsPeriod>('week');
  const [type, setType] = useState<ActivityType | 'all'>('all');
  const [metric, setMetric] = useState<Metric>('distance');
  const [selected, setSelected] = useState<number | undefined>(undefined);

  const summary = useMemo(() => summarise(activities, period, type), [activities, period, type]);
  const meta = METRICS.find((m) => m.key === metric) ?? METRICS[0];
  const typesPresent = useMemo(() => ACTIVITY_TYPES.filter((a) => activities.some((x) => x.type === a)), [activities]);
  const filtered = useMemo(() => (type === 'all' ? activities : activities.filter((a) => a.type === type)), [activities, type]);

  // Default to the most recent bucket whenever the view changes.
  const viewKey = `${period}|${type}|${summary.buckets.length}`;
  const [selectedFor, setSelectedFor] = useState<string | null>(null);
  if (selectedFor !== viewKey) {
    setSelectedFor(viewKey);
    setSelected(summary.buckets.length - 1);
  }

  const bucket = selected !== undefined ? summary.buckets[selected] : undefined;
  const mainColor = type === 'all' ? undefined : t.activityColors[type];

  const bests = useMemo<Best[]>(() => {
    if (filtered.length === 0) return [];
    const max = (fn: (a: Activity) => number) => filtered.reduce((best, a) => (fn(a) > fn(best) ? a : best), filtered[0]);
    const longest = max((a) => a.stats.distanceKm);
    const longestTime = max((a) => a.stats.movingSec);
    const climb = max((a) => a.stats.elevationGainM);
    const fastest = max((a) => a.stats.movingAvgSpeedKmh);
    const out: Best[] = [
      { label: 'Longest journey', value: `${formatDistance(longest.stats.distanceKm)} km`, activity: longest, icon: 'navigate' },
      { label: 'Longest moving time', value: formatDuration(longestTime.stats.movingSec), activity: longestTime, icon: 'time' },
      { label: 'Most elevation gained', value: `${formatNumber(climb.stats.elevationGainM)} m`, activity: climb, icon: 'trending-up' },
    ];
    if (type !== 'all') {
      out.push({
        label: usesPace(type) ? 'Fastest average pace' : 'Best average speed',
        value: usesPace(type) ? `${formatPace(fastest.stats.movingAvgSpeedKmh)} /km` : `${formatSpeed(fastest.stats.movingAvgSpeedKmh)} km/h`,
        activity: fastest,
        icon: 'flash',
      });
    }
    return out;
  }, [filtered, type]);

  const runs = useMemo(() => activities.filter((a) => a.type === 'running').slice(0, 7).reverse(), [activities]);
  const runStats = useMemo(() => {
    if (runs.length === 0) return null;
    const km = runs.reduce((s, a) => s + a.stats.distanceKm, 0);
    const sec = runs.reduce((s, a) => s + a.stats.movingSec, 0);
    const best = runs.reduce((b, a) => (a.stats.movingAvgSpeedKmh > b.stats.movingAvgSpeedKmh ? a : b), runs[0]);
    return { avgKmh: sec > 0 ? (km / sec) * 3600 : 0, best };
  }, [runs]);

  const typeRecords = type === 'all' ? records : records.filter((r) => r.type === type);
  const delta = summary.distanceDelta;
  const showPace = type === 'all' || type === 'running';
  const sensorType: ActivityType | null = type === 'running' || type === 'cycling' ? type : type === 'all' ? 'running' : null;

  return (
    <Screen scroll contentStyle={{ paddingBottom: t.spacing.huge }}>
      <Header title="Analytics" subtitle={summary.rangeLabel} />
      <SegmentedControl style={{ marginHorizontal: t.spacing.lg }} options={PERIODS} value={period} onChange={setPeriod} />

      <ChipRow style={{ marginTop: t.spacing.md }}>
        <Chip label="All" selected={type === 'all'} onPress={() => setType('all')} />
        {typesPresent.map((a) => (
          <Chip
            key={a}
            label={activityLabels[a]}
            selected={type === a}
            color={t.activityColors[a]}
            leading={<ActivityIcon type={a} size={15} color={type === a ? t.colors.onPrimary : undefined} />}
            onPress={() => setType(a)}
          />
        ))}
      </ChipRow>

      <View style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.lg, gap: t.spacing.xl }}>
        {isLoading ? (
          <View style={{ gap: t.spacing.md }}>
            <Skeleton height={240} radius={t.radius.lg} />
            <Skeleton height={140} radius={t.radius.lg} />
          </View>
        ) : filtered.length === 0 ? (
          <Card>
            <EmptyState icon="stats-chart-outline" title="No data yet" message="Record an activity to see your trends here." action="Start an activity" onAction={() => nav.navigate('ActivitySetup')} style={{ paddingVertical: t.spacing.xl }} />
          </Card>
        ) : (
          <>
            {/* Main chart */}
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: t.spacing.sm }}>
                <View style={{ flex: 1 }}>
                  <Text variant="micro" color="textMuted" numberOfLines={1}>
                    {meta.label} · {bucket ? bucket.label : summary.rangeLabel}
                  </Text>
                  <Text variant="statLg" tabular numberOfLines={1} adjustsFontSizeToFit style={{ marginTop: t.spacing.xs }}>
                    {bucket ? meta.format(meta.pick(bucket)) : '–'}
                  </Text>
                </View>
                {delta !== 0 ? (
                  <View style={{ alignItems: 'flex-end', gap: 3 }}>
                    <Badge label={`${delta > 0 ? '+' : ''}${Math.round(delta * 100)}%`} tone={delta > 0 ? 'success' : 'neutral'} icon={delta > 0 ? 'trending-up' : 'trending-down'} />
                    <Text variant="caption" color="textMuted">
                      distance vs previous
                    </Text>
                  </View>
                ) : null}
              </View>
              <BarChart
                style={{ marginTop: t.spacing.lg }}
                height={170}
                color={mainColor}
                data={summary.buckets.map((b) => ({ label: b.label, value: meta.pick(b) }))}
                selected={selected}
                onSelect={setSelected}
                formatValue={meta.format}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm, marginTop: t.spacing.lg }}>
                {METRICS.map((m) => (
                  <Chip key={m.key} size="sm" label={m.label} icon={m.icon} selected={metric === m.key} onPress={() => setMetric(m.key)} />
                ))}
              </View>
              {bucket ? (
                <View style={{ marginTop: t.spacing.lg, paddingTop: t.spacing.md, borderTopWidth: 1, borderTopColor: t.colors.border }}>
                  <Text variant="label" color="textSecondary" style={{ marginBottom: t.spacing.sm }}>
                    {bucket.label} in detail
                  </Text>
                  {bucket.activityCount === 0 ? (
                    <Text variant="bodySm" color="textMuted">
                      No activities in this period.
                    </Text>
                  ) : (
                    <StatGrid
                      items={[
                        { label: 'Distance', value: formatDistance(bucket.distanceKm), unit: 'km' },
                        { label: 'Moving', value: formatDuration(bucket.movingSec) },
                        { label: 'Stopped', value: formatDuration(bucket.stoppedSec) },
                        { label: 'Activities', value: String(bucket.activityCount) },
                        { label: 'Elevation', value: formatNumber(bucket.elevationGainM), unit: 'm' },
                        { label: 'Avg speed', value: formatSpeed(bucket.avgSpeedKmh), unit: 'km/h' },
                      ]}
                    />
                  )}
                </View>
              ) : null}
            </Card>

            {/* Totals */}
            <View>
              <SectionHeader title="Totals" subtitle={summary.rangeLabel} />
              <Card>
                <StatGrid
                  items={[
                    { label: 'Distance', value: formatDistance(summary.totals.distanceKm, summary.totals.distanceKm >= 100 ? 0 : 1), unit: 'km', icon: 'navigate-outline' },
                    { label: 'Activities', value: String(summary.totals.activityCount), icon: 'repeat-outline' },
                    { label: 'Active days', value: String(summary.totals.activeDays), icon: 'calendar-outline' },
                    { label: 'Moving time', value: formatDuration(summary.totals.movingSec), icon: 'play-outline' },
                    { label: 'Stopped time', value: formatDuration(summary.totals.stoppedSec), icon: 'pause-outline' },
                    { label: 'Elevation', value: formatNumber(summary.totals.elevationGainM), unit: 'm', icon: 'trending-up' },
                  ]}
                />
                {type !== 'all' ? (
                  <View style={{ marginTop: t.spacing.lg, paddingTop: t.spacing.md, borderTopWidth: 1, borderTopColor: t.colors.border }}>
                    <StatTile
                      label={usesPace(type) ? 'Average pace' : 'Average speed'}
                      value={usesPace(type) ? formatPace(summary.totals.avgSpeedKmh) : formatSpeed(summary.totals.avgSpeedKmh)}
                      unit={usesPace(type) ? '/km' : 'km/h'}
                      icon="speedometer-outline"
                    />
                  </View>
                ) : null}
              </Card>
            </View>

            {/* Moving vs stopped */}
            <View>
              <SectionHeader title="Moving vs stopped time" subtitle="Hours per period" />
              <Card>
                <BarChart
                  height={140}
                  color={mainColor}
                  data={summary.buckets.map((b) => ({ label: b.label, value: b.movingSec / 3600, secondary: b.stoppedSec / 3600 }))}
                />
                <SplitBar
                  style={{ marginTop: t.spacing.lg }}
                  parts={[
                    { label: 'Moving', value: summary.totals.movingSec, color: mainColor ?? t.colors.accent, display: formatDuration(summary.totals.movingSec) },
                    { label: 'Stopped', value: summary.totals.stoppedSec, color: t.colors.borderStrong, display: formatDuration(summary.totals.stoppedSec) },
                  ]}
                />
              </Card>
            </View>

            {/* By type */}
            {type === 'all' && summary.byType.length > 0 ? (
              <View>
                <SectionHeader title="Distance by activity type" />
                <Card>
                  <SplitBar parts={summary.byType.map((b) => ({ label: activityLabels[b.type], value: b.distanceKm, color: t.activityColors[b.type], display: `${formatDistance(b.distanceKm, 0)} km` }))} />
                  <Divider style={{ marginVertical: t.spacing.md }} />
                  {summary.byType.map((b) => (
                    <PressableScale key={b.type} onPress={() => setType(b.type)} scaleTo={0.99} accessibilityLabel={`Filter to ${activityLabels[b.type]}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, minHeight: 44, paddingVertical: t.spacing.xs }}>
                      <ActivityBadge type={b.type} size={32} />
                      <Text variant="bodyMedium" style={{ flex: 1 }} numberOfLines={1}>
                        {activityLabels[b.type]}
                      </Text>
                      <Text variant="caption" color="textSecondary">
                        {b.count} {b.count === 1 ? 'activity' : 'activities'}
                      </Text>
                      <Icon name="chevron-forward" size={14} color="textMuted" />
                    </PressableScale>
                  ))}
                </Card>
              </View>
            ) : null}

            {/* Bests */}
            {bests.length > 0 ? (
              <View>
                <SectionHeader title="Best performances" subtitle={type === 'all' ? 'Across all activities' : activityLabels[type]} action="Records" onAction={() => nav.navigate('PersonalRecords')} />
                <Card padded={false}>
                  {bests.map((b, i) => (
                    <View key={b.label}>
                      {i > 0 ? <Divider inset={66} /> : null}
                      <PressableScale onPress={() => nav.navigate('ActivityDetail', { activityId: b.activity.id })} scaleTo={0.99} accessibilityLabel={`${b.label}: ${b.value}. Open the activity`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: t.spacing.lg }}>
                        <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: t.colors.warningSoft, alignItems: 'center', justifyContent: 'center' }}>
                          <Icon name={b.icon} size={17} color="warning" />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text variant="bodyMedium" numberOfLines={1}>
                            {b.label}
                          </Text>
                          <Text variant="caption" color="textSecondary" numberOfLines={1}>
                            {b.activity.title} · {formatDate(b.activity.startedAt)}
                          </Text>
                        </View>
                        <Text variant="statSm" tabular>
                          {b.value}
                        </Text>
                      </PressableScale>
                    </View>
                  ))}
                </Card>
                {typeRecords.length > 0 ? (
                  <Text variant="caption" color="textMuted" style={{ marginTop: t.spacing.sm }}>
                    {typeRecords.length} personal record{typeRecords.length === 1 ? '' : 's'} on file{type === 'all' ? '' : ` for ${activityLabels[type].toLowerCase()}`}.
                  </Text>
                ) : null}
              </View>
            ) : null}

            {/* Pace */}
            {showPace && runStats ? (
              <View>
                <SectionHeader title="Running pace" subtitle={`Last ${runs.length} runs`} />
                <Card>
                  <View style={{ flexDirection: 'row' }}>
                    <StatTile style={{ flex: 1 }} label="Average pace" value={formatPace(runStats.avgKmh)} unit="/km" />
                    <StatTile style={{ flex: 1 }} label="Best pace" value={formatPace(runStats.best.stats.movingAvgSpeedKmh)} unit="/km" color={t.activityColors.running} />
                  </View>
                  <BarChart
                    style={{ marginTop: t.spacing.lg }}
                    height={120}
                    color={t.activityColors.running}
                    data={runs.map((r) => {
                      const d = new Date(r.startedAt);
                      return { label: `${d.getDate()}/${d.getMonth() + 1}`, value: r.stats.movingAvgSpeedKmh };
                    })}
                    formatValue={(v) => formatPace(v)}
                  />
                  <Text variant="caption" color="textMuted" style={{ marginTop: t.spacing.sm }}>
                    Taller bars are faster runs. Pace is derived from distance and moving time.
                  </Text>
                </Card>
              </View>
            ) : null}

            {sensorType ? <SensorCard type={sensorType} /> : null}

            {isLiveMode ? null : <Banner tone="warning" icon="flask-outline" text="Analytics are calculated from demo activities whose GPS data is simulated." />}
          </>
        )}
      </View>
    </Screen>
  );
}
