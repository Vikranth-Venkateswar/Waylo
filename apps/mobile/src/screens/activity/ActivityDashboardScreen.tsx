import React, { useMemo } from 'react';
import { View } from 'react-native';
import {
  ActivityBadge,
  ActivityCard,
  ActivityIcon,
  Badge,
  BarChart,
  Button,
  Card,
  Divider,
  EmptyState,
  Header,
  Icon,
  MapCanvas,
  PressableScale,
  ProgressBar,
  Screen,
  SectionHeader,
  SimulatedBadge,
  Skeleton,
  StatTile,
  Text,
  routeLabel,
} from '../../components';
import { useActivity, useMyActivities, usePersonalRecords } from '../../hooks/queries';
import { useAppNavigation } from '../../navigation/types';
import { CHENNAI_KODAI_ID } from '../../services/mock';
import { useActivityStore } from '../../stores/activityStore';
import { useTheme } from '../../theme';
import { summarise, totalsByType } from '../../utils/analytics';
import {
  ACTIVITY_TYPES,
  activityLabels,
  formatClock,
  formatDistance,
  formatDuration,
  formatNumber,
  formatSpeed,
} from '../../utils/format';
import { downsample } from '../../utils/geo';

export function ActivityDashboardScreen() {
  const t = useTheme();
  const nav = useAppNavigation();
  const session = useActivityStore((s) => s.session);
  const { activities, isLoading } = useMyActivities();
  const { records } = usePersonalRecords();
  const { activity: showcase } = useActivity(CHENNAI_KODAI_ID);

  const week = useMemo(() => summarise(activities, 'day'), [activities]);
  const months = useMemo(() => summarise(activities, 'month'), [activities]);
  const byType = useMemo(() => totalsByType(activities), [activities]);
  const allTimeKm = useMemo(() => activities.reduce((s, a) => s + a.stats.distanceKm, 0), [activities]);
  const allTimeSec = useMemo(() => activities.reduce((s, a) => s + a.stats.movingSec, 0), [activities]);
  const thisMonth = months.buckets[months.buckets.length - 1];
  const lastMonth = months.buckets[months.buckets.length - 2];
  const monthDelta = lastMonth && lastMonth.distanceKm > 0 ? (thisMonth.distanceKm - lastMonth.distanceKm) / lastMonth.distanceKm : 0;
  const todayIndex = week.buckets.length - 1;
  const showcaseRoute = useMemo(() => (showcase ? downsample(showcase.route, 90) : []), [showcase]);

  const delta = (v: number) => {
    if (!v) return null;
    const up = v >= 0;
    return <Badge label={`${up ? '+' : ''}${Math.round(v * 100)}%`} tone={up ? 'success' : 'neutral'} icon={up ? 'trending-up' : 'trending-down'} />;
  };

  return (
    <Screen scroll contentStyle={{ paddingBottom: t.spacing.xxxl }}>
      <Header
        large
        back={false}
        title="Journey"
        actions={[
          { icon: 'map-outline', label: 'Live Map', onPress: () => nav.navigate('LiveMap') },
          { icon: 'stats-chart-outline', label: 'Detailed analytics', onPress: () => nav.navigate('Analytics') },
          { icon: 'time-outline', label: 'Activity history', onPress: () => nav.navigate('ActivityHistory') },
        ]}
      />

      <View style={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.xl }}>
        {/* Recording in progress */}
        {session ? (
          <PressableScale
            onPress={() => nav.navigate('LiveTracking')}
            scaleTo={0.985}
            accessibilityLabel="Open the recording in progress"
            style={{ borderRadius: t.radius.lg, padding: t.spacing.lg, backgroundColor: t.colors.dangerSoft, borderWidth: 1.5, borderColor: t.colors.danger }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: session.status === 'recording' ? t.colors.danger : t.colors.warning }} />
              <Text variant="micro" color={session.status === 'recording' ? 'danger' : 'warning'} style={{ flex: 1 }}>
                {session.status === 'recording' ? 'Recording in progress' : 'Recording paused'}
              </Text>
              {session.live ? null : <SimulatedBadge />}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 }}>
              <ActivityBadge type={session.type} size={46} />
              <View style={{ flex: 1 }}>
                <Text variant="title" numberOfLines={1}>
                  {session.title}
                </Text>
                <Text variant="caption" color="textSecondary" numberOfLines={1}>
                  {session.startName}
                  {session.hasDestination && session.destinationName ? ` → ${session.destinationName}` : ''}
                </Text>
              </View>
              <Icon name="chevron-forward" size={18} color="textSecondary" />
            </View>
            <View style={{ flexDirection: 'row', marginTop: 14 }}>
              <StatTile style={{ flex: 1 }} size="lg" label="Time" value={formatClock(session.elapsedSec)} />
              <StatTile style={{ flex: 1 }} size="lg" label="Distance" value={formatDistance(session.distanceKm)} unit="km" />
            </View>
          </PressableScale>
        ) : null}

        {/* Start an activity */}
        <Card style={{ backgroundColor: t.colors.heroWash, borderColor: t.colors.accentSoft }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text variant="h2">{session ? 'Start another later' : 'Start an activity'}</Text>
              <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
                Pick a type to set up tracking
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: t.spacing.md, rowGap: t.spacing.sm }}>
            {ACTIVITY_TYPES.map((type) => (
              <View key={type} style={{ width: '33.33%', alignItems: 'center' }}>
                <PressableScale
                  onPress={() => nav.navigate('ActivitySetup', { type, mode: 'solo' })}
                  haptic
                  accessibilityLabel={`Start ${activityLabels[type]}`}
                  style={{ alignItems: 'center', gap: t.spacing.xs, paddingVertical: t.spacing.xs, paddingHorizontal: t.spacing.xs }}
                >
                  <View style={{ width: 58, height: 58, borderRadius: t.radius.lg, backgroundColor: t.activityColors[type] + '26', alignItems: 'center', justifyContent: 'center' }}>
                    <ActivityIcon type={type} size={28} />
                  </View>
                  <Text variant="label" color="textSecondary" numberOfLines={1}>
                    {activityLabels[type]}
                  </Text>
                </PressableScale>
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.lg }}>
            <Button
              label={session ? 'Resume recording' : 'Start'}
              icon={session ? 'radio-button-on' : 'play'}
              style={{ flex: 1 }}
              onPress={() => (session ? nav.navigate('LiveTracking') : nav.navigate('ActivitySetup', { mode: 'solo' }))}
            />
            <Button label="Group activity" icon="people" variant="secondary" style={{ flex: 1 }} onPress={() => nav.navigate('ActivitySetup', { mode: 'group' })} />
          </View>
        </Card>

        {/* This week */}
        <View>
          <SectionHeader title="This week" subtitle={week.rangeLabel} action="Analytics" onAction={() => nav.navigate('Analytics')} />
          <Card>
            {isLoading ? (
              <View style={{ gap: 12 }}>
                <Skeleton height={36} width="50%" />
                <Skeleton height={120} />
              </View>
            ) : (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                  <StatTile size="lg" label="Distance" value={formatDistance(week.totals.distanceKm, 1)} unit="km" />
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    {delta(week.distanceDelta)}
                    <Text variant="caption" color="textMuted">
                      vs previous 7 days
                    </Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', marginTop: 14 }}>
                  <StatTile style={{ flex: 1 }} label="Moving time" value={formatDuration(week.totals.movingSec)} />
                  <StatTile style={{ flex: 1 }} label="Activities" value={String(week.totals.activityCount)} />
                  <StatTile style={{ flex: 1 }} label="Active days" value={`${week.totals.activeDays}/7`} />
                </View>
                <BarChart
                  style={{ marginTop: 18 }}
                  height={130}
                  data={week.buckets.map((b) => ({ label: b.label, value: b.distanceKm }))}
                  selected={todayIndex}
                  formatValue={(v) => `${formatDistance(v, v >= 100 ? 0 : 1)} km`}
                />
              </>
            )}
          </Card>
        </View>

        {/* Month + all time */}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Card style={{ flex: 1 }} onPress={() => nav.navigate('Analytics')}>
            <Text variant="micro" color="textMuted">
              This month
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4, marginTop: 6 }}>
              <Text variant="statLg" tabular numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1 }}>
                {formatDistance(thisMonth?.distanceKm ?? 0, 0)}
              </Text>
              <Text variant="caption" color="textSecondary">
                km
              </Text>
            </View>
            <Text variant="caption" color="textSecondary" numberOfLines={2} style={{ marginTop: t.spacing.xs }}>
              {thisMonth?.activityCount ?? 0} activities · {formatDuration(thisMonth?.movingSec ?? 0)}
            </Text>
            <View style={{ marginTop: 10 }}>{delta(monthDelta) ?? <Badge label="First month" />}</View>
          </Card>
          <Card style={{ flex: 1 }} onPress={() => nav.navigate('ActivityHistory')}>
            <Text variant="micro" color="textMuted">
              Total distance
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4, marginTop: 6 }}>
              <Text variant="statLg" tabular numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1 }}>
                {formatNumber(allTimeKm)}
              </Text>
              <Text variant="caption" color="textSecondary">
                km
              </Text>
            </View>
            <Text variant="caption" color="textSecondary" numberOfLines={2} style={{ marginTop: t.spacing.xs }}>
              {activities.length} activities · {formatDuration(allTimeSec)}
            </Text>
            <View style={{ marginTop: 10 }}>
              <Badge label="All time" icon="infinite" tone="accent" />
            </View>
          </Card>
        </View>

        {/* By type */}
        {byType.length > 0 ? (
          <View>
            <SectionHeader title="By activity type" />
            <Card>
              {byType.map((b, i) => (
                <View key={b.type}>
                  {i > 0 ? <Divider style={{ marginVertical: 12 }} /> : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <ActivityBadge type={b.type} size={38} />
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.spacing.sm }}>
                        <Text variant="bodyMedium" numberOfLines={1} style={{ flexShrink: 1 }}>
                          {activityLabels[b.type]}
                        </Text>
                        <Text variant="label" tabular>
                          {formatNumber(b.distanceKm)} km
                        </Text>
                      </View>
                      <ProgressBar progress={b.distanceKm / Math.max(1, byType[0].distanceKm)} color={t.activityColors[b.type]} style={{ marginTop: 6 }} />
                      <Text variant="caption" color="textMuted" style={{ marginTop: 4 }}>
                        {b.count} {b.count === 1 ? 'activity' : 'activities'}
                      </Text>
                    </View>
                  </View>
                </View>
              ))}
            </Card>
          </View>
        ) : null}

        {/* Showcase journey */}
        {showcase ? (
          <View>
            <SectionHeader title="Featured journey" subtitle="Stop-by-stop tracking in action" />
            <Card padded={false} onPress={() => nav.navigate('ActivityDetail', { activityId: showcase.id })}>
              <MapCanvas
                style={{ height: 170 }}
                interactive={false}
                padding={28}
                routes={[{ id: 'r', coords: showcaseRoute, color: t.activityColors[showcase.type] }]}
                markers={[
                  { id: 's', coord: showcase.route[0], kind: 'start' },
                  ...showcase.stops.map((s, i) => ({ id: s.id, coord: s.coord, kind: 'stop' as const, index: i + 1 })),
                  { id: 'e', coord: showcase.route[showcase.route.length - 1], kind: 'end' as const },
                ]}
              />
              <View style={{ padding: t.spacing.lg }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ActivityIcon type={showcase.type} size={18} />
                  <Text variant="title" style={{ flex: 1 }} numberOfLines={1}>
                    {routeLabel(showcase.startName, showcase.endName) || showcase.title}
                  </Text>
                  <Icon name="chevron-forward" size={16} color="textMuted" />
                </View>
                <View style={{ flexDirection: 'row', marginTop: 12 }}>
                  <StatTile style={{ flex: 1 }} label="Distance" value={formatDistance(showcase.stats.distanceKm, 0)} unit="km" />
                  <StatTile style={{ flex: 1 }} label="Journey" value={formatDuration(showcase.stats.elapsedSec)} />
                  <StatTile style={{ flex: 1 }} label="Stops" value={String(showcase.stats.stopCount)} />
                  <StatTile style={{ flex: 1 }} label="Avg" value={formatSpeed(showcase.stats.movingAvgSpeedKmh)} unit="km/h" />
                </View>
              </View>
            </Card>
          </View>
        ) : null}

        {/* Recent */}
        <View>
          <SectionHeader title="Recent activities" action="See all" onAction={() => nav.navigate('ActivityHistory')} />
          {isLoading ? (
            <View style={{ gap: 12 }}>
              <Skeleton height={170} radius={t.radius.lg} />
              <Skeleton height={170} radius={t.radius.lg} />
            </View>
          ) : activities.length === 0 ? (
            <Card>
              <EmptyState icon="navigate-outline" title="No activities yet" message="Record your first ride, run or walk and it will show up here." action="Start an activity" onAction={() => nav.navigate('ActivitySetup')} style={{ paddingVertical: t.spacing.xl }} />
            </Card>
          ) : (
            <View style={{ gap: 12 }}>
              {activities.slice(0, 4).map((a) => (
                <ActivityCard key={a.id} activity={a} showVisibility />
              ))}
            </View>
          )}
        </View>

        {/* Personal records */}
        {records.length > 0 ? (
          <View>
            <SectionHeader title="Personal records" action="All records" onAction={() => nav.navigate('PersonalRecords')} />
            <Card padded={false}>
              {records.slice(0, 3).map((r, i) => (
                <View key={r.id}>
                  {i > 0 ? <Divider inset={66} /> : null}
                  <PressableScale
                    onPress={() => nav.navigate('ActivityDetail', { activityId: r.activityId })}
                    scaleTo={0.99}
                    accessibilityLabel={`${r.label}: ${r.value} ${r.unit}. Open the activity`}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: t.spacing.lg }}
                  >
                    <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: t.colors.warningSoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="trophy" size={17} color="warning" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyMedium" numberOfLines={1}>
                        {r.label}
                      </Text>
                      <Text variant="caption" color="textSecondary">
                        {activityLabels[r.type]}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
                      <Text variant="stat" tabular>
                        {r.value}
                      </Text>
                      <Text variant="caption" color="textSecondary">
                        {r.unit}
                      </Text>
                    </View>
                  </PressableScale>
                </View>
              ))}
            </Card>
          </View>
        ) : null}

        <Card onPress={() => nav.navigate('Analytics')}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 46, height: 46, borderRadius: t.radius.md, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="analytics" size={22} color="accent" />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="title">Detailed analytics</Text>
              <Text variant="bodySm" color="textSecondary">
                Daily, weekly, monthly and yearly trends
              </Text>
            </View>
            <Icon name="chevron-forward" size={18} color="textMuted" />
          </View>
        </Card>
      </View>
    </Screen>
  );
}
