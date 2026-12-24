import React from 'react';
import { View } from 'react-native';
import { Badge, Icon, PressableScale, StopBadge, Text } from '../../../components';
import { useTheme } from '../../../theme';
import type { Activity, ActivitySegment, ActivityStop } from '../../../types/models';
import { formatDistance, formatDuration, formatPace, formatSpeed, formatTime, stopCategoryLabels, usesPace } from '../../../utils/format';

const RAIL = 44;

function Rail({ children, line = true, lineTop = true }: { children: React.ReactNode; line?: boolean; lineTop?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ width: RAIL, alignItems: 'center' }}>
      {lineTop ? <View style={{ position: 'absolute', top: 0, height: 12, width: 2, backgroundColor: t.colors.borderStrong }} /> : null}
      {line ? <View style={{ position: 'absolute', top: 12, bottom: 0, width: 2, backgroundColor: t.colors.borderStrong }} /> : null}
      {children}
    </View>
  );
}

function SegmentRow({ segment, pace }: { segment: ActivitySegment; pace: boolean }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row' }}>
      <View style={{ width: RAIL, alignItems: 'center' }}>
        <View style={{ position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: t.colors.borderStrong }} />
      </View>
      <View style={{ flex: 1, paddingVertical: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt, paddingVertical: t.spacing.md, paddingHorizontal: t.spacing.md }}>
          <View style={{ flex: 1 }}>
            <Text variant="statSm" tabular>
              {formatDistance(segment.distanceKm)} km
            </Text>
            <Text variant="micro" color="textMuted">
              Distance
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="statSm" tabular>
              {formatDuration(segment.durationSec)}
            </Text>
            <Text variant="micro" color="textMuted">
              Time taken
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="statSm" tabular>
              {pace ? formatPace(segment.avgSpeedKmh) : formatSpeed(segment.avgSpeedKmh)}
            </Text>
            <Text variant="micro" color="textMuted">
              {pace ? 'Avg /km' : 'Avg km/h'}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

/**
 * The stop-by-stop journey timeline: start → segment → stop → segment → … → destination.
 * Segment `i` runs from place `i` to place `i + 1`, where places are start, each stop, destination.
 */
export function JourneyTimeline({ activity, onStopPress }: { activity: Activity; onStopPress: (stop: ActivityStop) => void }) {
  const t = useTheme();
  const pace = usesPace(activity.type);
  const { segments, stops } = activity;

  return (
    <View>
      {/* Start */}
      <View style={{ flexDirection: 'row' }}>
        <Rail lineTop={false}>
          <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: t.colors.success, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="play" size={12} color="onPrimary" />
          </View>
        </Rail>
        <View style={{ flex: 1, paddingBottom: 4 }}>
          <Text variant="title" numberOfLines={1}>
            {activity.startName}
          </Text>
          <Text variant="caption" color="textSecondary">
            Started {formatTime(activity.startedAt)}
          </Text>
        </View>
      </View>

      {segments.map((seg, i) => {
        const stop: ActivityStop | undefined = stops[i];
        return (
          <View key={seg.id}>
            <SegmentRow segment={seg} pace={pace} />
            {stop ? (
              <PressableScale onPress={() => onStopPress(stop)} scaleTo={0.985} accessibilityLabel={`Open stop ${stop.name}`} style={{ flexDirection: 'row' }}>
                <Rail>
                  <View style={{ borderRadius: 20, backgroundColor: t.colors.surface }}>
                    <StopBadge category={stop.category} size={36} />
                  </View>
                </Rail>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 4 }}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text variant="micro" color="textMuted">
                        Stop {i + 1} · {stopCategoryLabels[stop.category]}
                      </Text>
                    </View>
                    <Text variant="title" numberOfLines={1}>
                      {stop.name}
                    </Text>
                    <Text variant="caption" color="textSecondary" numberOfLines={1}>
                      Arrived {formatTime(stop.arrivedAt)} · {formatDistance(stop.distanceFromStartKm)} km from start
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Badge label={formatDuration(stop.durationSec)} tone="warning" icon="time-outline" />
                    <Text variant="micro" color="textMuted">
                      stopped
                    </Text>
                  </View>
                  <Icon name="chevron-forward" size={16} color="textMuted" />
                </View>
              </PressableScale>
            ) : null}
          </View>
        );
      })}

      {/* Destination */}
      <View style={{ flexDirection: 'row' }}>
        <Rail line={false}>
          <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: t.colors.danger, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="flag" size={12} color="onPrimary" />
          </View>
        </Rail>
        <View style={{ flex: 1 }}>
          <Text variant="title" numberOfLines={1}>
            {activity.endName}
          </Text>
          <Text variant="caption" color="textSecondary">
            Arrived {formatTime(activity.endedAt)} · total journey {formatDuration(activity.stats.elapsedSec)}
          </Text>
        </View>
      </View>
    </View>
  );
}

/** Compact table of every leg of the journey. */
export function SegmentsTable({ activity }: { activity: Activity }) {
  const t = useTheme();
  const pace = usesPace(activity.type);
  return (
    <View>
      <View style={{ flexDirection: 'row', paddingBottom: t.spacing.sm, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
        <Text variant="micro" color="textMuted" style={{ flex: 2.4 }}>Segment</Text>
        <Text variant="micro" color="textMuted" style={{ flex: 1, textAlign: 'right' }}>Km</Text>
        <Text variant="micro" color="textMuted" style={{ flex: 1.2, textAlign: 'right' }}>Time</Text>
        <Text variant="micro" color="textMuted" style={{ flex: 1, textAlign: 'right' }}>
          {pace ? '/km' : 'km/h'}
        </Text>
      </View>
      {activity.segments.map((s) => (
        <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
          <View style={{ flex: 2.4, paddingRight: 6 }}>
            <Text variant="bodySm" numberOfLines={1}>
              {s.fromName}
            </Text>
            <Text variant="caption" color="textMuted" numberOfLines={1}>
              → {s.toName}
            </Text>
          </View>
          <Text variant="label" tabular style={{ flex: 1, textAlign: 'right' }}>
            {formatDistance(s.distanceKm)}
          </Text>
          <Text variant="label" tabular style={{ flex: 1.2, textAlign: 'right' }}>
            {formatDuration(s.durationSec)}
          </Text>
          <Text variant="label" tabular style={{ flex: 1, textAlign: 'right' }}>
            {pace ? formatPace(s.avgSpeedKmh) : formatSpeed(s.avgSpeedKmh)}
          </Text>
        </View>
      ))}
    </View>
  );
}
