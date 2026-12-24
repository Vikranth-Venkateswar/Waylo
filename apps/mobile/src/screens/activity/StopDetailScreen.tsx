import React, { useMemo } from 'react';
import { View } from 'react-native';
import {
  Badge,
  Banner,
  Button,
  Card,
  EmptyState,
  Header,
  Icon,
  LoadingState,
  MapCanvas,
  STOP_COLORS,
  STOP_ICONS,
  Screen,
  StatTile,
  StopBadge,
  Text,
  type MapMarker,
} from '../../components';
import { SIMULATED_GPS_NOTE } from '../../constants/brand';
import { useActivity } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { useTheme } from '../../theme';
import type { ActivitySegment } from '../../types/models';
import { formatDistance, formatDuration, formatPace, formatSpeed, formatTime, stopCategoryLabels, usesPace } from '../../utils/format';

function SegmentCard({ title, segment, pace }: { title: string; segment: ActivitySegment; pace: boolean }) {
  const t = useTheme();
  return (
    <Card>
      <Text variant="micro" color="textMuted">
        {title}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, marginTop: 6 }}>
        <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
          {segment.fromName}
        </Text>
        <Icon name="arrow-forward" size={14} color="textMuted" />
        <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
          {segment.toName}
        </Text>
      </View>
      <Text variant="caption" color="textSecondary" style={{ marginTop: 2 }}>
        {formatTime(segment.startAt)} – {formatTime(segment.endAt)}
      </Text>
      <View style={{ flexDirection: 'row', marginTop: t.spacing.md, paddingTop: t.spacing.md, borderTopWidth: 1, borderTopColor: t.colors.border }}>
        <StatTile style={{ flex: 1 }} label="Distance" value={formatDistance(segment.distanceKm)} unit="km" />
        <StatTile style={{ flex: 1 }} label="Time taken" value={formatDuration(segment.durationSec)} />
        <StatTile
          style={{ flex: 1 }}
          label={pace ? 'Avg pace' : 'Avg speed'}
          value={pace ? formatPace(segment.avgSpeedKmh) : formatSpeed(segment.avgSpeedKmh)}
          unit={pace ? '/km' : 'km/h'}
        />
      </View>
    </Card>
  );
}

export function StopDetailScreen({ navigation, route }: ScreenProps<'StopDetail'>) {
  const t = useTheme();
  const { activityId, stopId } = route.params;
  const { activity, isLoading } = useActivity(activityId);
  const index = activity ? activity.stops.findIndex((s) => s.id === stopId) : -1;
  const stop = activity && index >= 0 ? activity.stops[index] : undefined;

  const nearby = useMemo(() => {
    if (!activity || !stop) return [];
    const span = Math.max(4, Math.round(activity.route.length * 0.07));
    return activity.route.slice(Math.max(0, stop.routeIndex - span), Math.min(activity.route.length, stop.routeIndex + span + 1));
  }, [activity, stop]);

  if (isLoading) {
    return (
      <Screen>
        <Header title="Stop" />
        <LoadingState />
      </Screen>
    );
  }
  if (!activity || !stop) {
    return (
      <Screen>
        <Header title="Stop" />
        <EmptyState icon="location-outline" title="Stop not found" message="This stop is no longer part of the activity." action="Go back" onAction={() => navigation.goBack()} />
      </Screen>
    );
  }

  const pace = usesPace(activity.type);
  const before = activity.segments[index];
  const after = activity.segments[index + 1];
  const prev = activity.stops[index - 1];
  const next = activity.stops[index + 1];
  const markers: MapMarker[] = activity.stops.map((s, i) => ({
    id: s.id,
    coord: s.coord,
    kind: 'stop',
    index: i + 1,
    color: STOP_COLORS[s.category],
    icon: STOP_ICONS[s.category],
    selected: s.id === stop.id,
    faded: s.id !== stop.id,
    label: s.id === stop.id ? s.name : undefined,
  }));
  const remainingKm = Math.max(0, activity.stats.distanceKm - stop.distanceFromStartKm);

  return (
    <Screen scroll contentStyle={{ paddingBottom: t.spacing.huge }}>
      <Header title={`Stop ${index + 1} of ${activity.stops.length}`} subtitle={activity.title} />
      <View style={{ marginHorizontal: t.spacing.lg }}>
        <MapCanvas
          style={{ height: 220 }}
          radius={t.radius.lg}
          interactive={false}
          padding={40}
          fitTo={nearby}
          routes={[{ id: 'r', coords: activity.route, color: t.activityColors[activity.type] }]}
          markers={markers}
          onMarkerPress={(m) => {
            if (m.id !== stop.id) navigation.replace('StopDetail', { activityId, stopId: m.id });
          }}
        />
      </View>

      <View style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.lg, gap: t.spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <StopBadge category={stop.category} size={56} />
          <View style={{ flex: 1 }}>
            <Text variant="micro" color="textMuted">
              {stopCategoryLabels[stop.category]}
            </Text>
            <Text variant="h2" numberOfLines={2}>
              {stop.name}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: t.spacing.sm, flexWrap: 'wrap' }}>
          <Badge label={stop.source === 'auto' ? 'Detected automatically' : 'Added manually'} icon={stop.source === 'auto' ? 'sparkles' : 'hand-left-outline'} tone={stop.source === 'auto' ? 'accent' : 'info'} />
          {activity.simulated ? <Badge label="Simulated" icon="flask-outline" tone="warning" /> : null}
        </View>

        <Card>
          <View style={{ flexDirection: 'row' }}>
            <StatTile style={{ flex: 1 }} size="lg" label="Time spent" value={formatDuration(stop.durationSec)} />
            <StatTile style={{ flex: 1 }} size="lg" label="From start" value={formatDistance(stop.distanceFromStartKm)} unit="km" />
          </View>
          <View style={{ flexDirection: 'row', marginTop: t.spacing.lg, paddingTop: t.spacing.lg, borderTopWidth: 1, borderTopColor: t.colors.border }}>
            <StatTile style={{ flex: 1 }} label="Arrived" value={formatTime(stop.arrivedAt)} icon="enter-outline" />
            <StatTile style={{ flex: 1 }} label="Departed" value={formatTime(stop.departedAt)} icon="exit-outline" />
            <StatTile style={{ flex: 1 }} label="Remaining" value={formatDistance(remainingKm)} unit="km" icon="flag-outline" />
          </View>
        </Card>

        {stop.note ? (
          <Card>
            <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
              <Icon name="document-text-outline" size={18} color="textSecondary" />
              <View style={{ flex: 1 }}>
                <Text variant="label" color="textSecondary">
                  Note
                </Text>
                <Text variant="body" style={{ marginTop: 2 }}>
                  {stop.note}
                </Text>
              </View>
            </View>
          </Card>
        ) : null}

        {before ? <SegmentCard title="Getting here" segment={before} pace={pace} /> : null}
        {after ? <SegmentCard title="After this stop" segment={after} pace={pace} /> : null}

        <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
          <Button
            label="Previous stop"
            icon="chevron-back"
            variant="secondary"
            style={{ flex: 1 }}
            disabled={!prev}
            onPress={() => prev && navigation.replace('StopDetail', { activityId, stopId: prev.id })}
          />
          <Button
            label="Next stop"
            iconRight="chevron-forward"
            variant="secondary"
            style={{ flex: 1 }}
            disabled={!next}
            onPress={() => next && navigation.replace('StopDetail', { activityId, stopId: next.id })}
          />
        </View>
        <Button label="View on journey replay" icon="play" variant="outline" full onPress={() => navigation.navigate('JourneyReplay', { activityId })} />
        {activity.simulated ? <Banner tone="warning" icon="flask-outline" text={SIMULATED_GPS_NOTE} /> : null}
      </View>
    </Screen>
  );
}
