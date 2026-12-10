import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useAppNavigation } from '../../navigation/types';
import { useTheme } from '../../theme';
import type { Activity, ActivityPreview, Group, GroupPreview, GroupStatus } from '../../types/models';
import {
  activityLabels,
  formatDate,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatPace,
  formatSpeed,
  timeAgo,
  usesPace,
} from '../../utils/format';
import { downsample } from '../../utils/geo';
import { RouteThumb } from '../map/MapCanvas';
import { MediaView } from '../media/MediaView';
import { AvatarStack } from '../ui/Avatar';
import { PressableScale } from '../ui/Buttons';
import { Badge, SimulatedBadge, StatTile, VisibilityPill } from '../ui/Controls';
import { ActivityBadge, ActivityIcon, Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/** "Start → End", just one name when the other is missing or the same, or '' when neither is known. */
export function routeLabel(start?: string, end?: string): string {
  const a = start?.trim() ?? '';
  const b = end?.trim() ?? '';
  if (a && b && a !== b) return `${a} → ${b}`;
  return a || b;
}

/** Speed for vehicles and cycling, pace for running / walking / hiking. */
export function speedOrPace(type: Activity['type'], kmh: number): { label: string; value: string; unit: string } {
  return usesPace(type)
    ? { label: 'Avg pace', value: formatPace(kmh), unit: '/km' }
    : { label: 'Avg speed', value: formatSpeed(kmh), unit: 'km/h' };
}

/**
 * Compact activity summary embedded in posts, messages and stories.
 * Tapping opens the full activity detail.
 */
export function ActivityEmbed({
  activity,
  style,
  onPress,
  heroWidth,
}: {
  activity: ActivityPreview;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  /** Draw a large route map on top (posts without photos), this wide. */
  heroWidth?: number;
}) {
  const t = useTheme();
  const nav = useAppNavigation();
  const sp = speedOrPace(activity.type, activity.avgSpeedKmh);
  const route = routeLabel(activity.startName, activity.endName);
  const third =
    activity.stopCount > 0
      ? { label: 'Stops', value: String(activity.stopCount), unit: undefined }
      : { label: sp.label, value: sp.value, unit: sp.unit };

  if (heroWidth && activity.routePreview.length > 1) {
    const inner = heroWidth - 2;
    return (
      <PressableScale
        onPress={onPress ?? (() => nav.push('ActivityDetail', { activityId: activity.id }))}
        scaleTo={0.99}
        accessibilityLabel={`Open activity ${activity.title}`}
        style={[{ borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, overflow: 'hidden' }, style]}
      >
        <RouteThumb coords={activity.routePreview} color={t.activityColors[activity.type]} width={inner} height={Math.round(inner * 0.56)} strokeWidth={4} radius={0} />
        <View style={{ padding: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ActivityIcon type={activity.type} size={17} />
            <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
              {activity.title}
            </Text>
            <Icon name="chevron-forward" size={16} color="textMuted" />
          </View>
          {route || activity.finishedAt ? (
            <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: 2 }}>
              {[route, activity.finishedAt ? `Completed ${formatDate(activity.finishedAt)}` : ''].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', marginTop: 12 }}>
            <StatTile style={{ flex: 1 }} label="Distance" value={formatDistance(activity.distanceKm)} unit="km" />
            <StatTile style={{ flex: 1 }} label="Time" value={formatDuration(activity.elapsedSec)} />
            <StatTile style={{ flex: 1 }} label={third.label} value={third.value} unit={third.unit} />
          </View>
        </View>
      </PressableScale>
    );
  }

  return (
    <PressableScale
      onPress={onPress ?? (() => nav.push('ActivityDetail', { activityId: activity.id }))}
      scaleTo={0.985}
      accessibilityLabel={`Open activity ${activity.title}`}
      style={[{ flexDirection: 'row', gap: 12, padding: 12, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt, alignItems: 'center' }, style]}
    >
      <RouteThumb coords={activity.routePreview} color={t.activityColors[activity.type]} width={64} height={64} style={{ backgroundColor: t.colors.surface }} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <ActivityIcon type={activity.type} size={15} />
          <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
            {activity.title}
          </Text>
        </View>
        {route ? (
          <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: 1 }}>
            {route}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 14, marginTop: 6 }}>
          <StatTile size="sm" label="Distance" value={formatDistance(activity.distanceKm)} unit="km" />
          <StatTile size="sm" label="Time" value={formatDuration(activity.elapsedSec)} />
          <StatTile size="sm" label={third.label} value={third.value} unit={third.unit} />
        </View>
      </View>
      <Icon name="chevron-forward" size={16} color="textMuted" />
    </PressableScale>
  );
}

interface ActivityCardProps {
  activity: Activity;
  /** Show the owner's visibility pill (own activities). */
  showVisibility?: boolean;
  onVisibilityPress?: () => void;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}

/** Activity list card: type, title, route outline and headline stats. */
export function ActivityCard({ activity: a, showVisibility, onVisibilityPress, style, compact }: ActivityCardProps) {
  const t = useTheme();
  const nav = useAppNavigation();
  const sp = speedOrPace(a.type, a.stats.movingAvgSpeedKmh);
  const open = () => nav.push('ActivityDetail', { activityId: a.id });

  if (compact) {
    return (
      <PressableScale onPress={open} scaleTo={0.985} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }, style]}>
        <ActivityBadge type={a.type} size={44} />
        <View style={{ flex: 1 }}>
          <Text variant="title" numberOfLines={1}>
            {a.title}
          </Text>
          <Text variant="caption" color="textSecondary" numberOfLines={1}>
            {timeAgo(a.startedAt)} ago · {formatDistance(a.stats.distanceKm)} km · {formatDuration(a.stats.movingSec)}
          </Text>
        </View>
        <RouteThumb coords={downsample(a.route, 40)} color={t.activityColors[a.type]} width={52} height={44} radius={10} strokeWidth={2} />
      </PressableScale>
    );
  }

  return (
    <PressableScale
      onPress={open}
      scaleTo={0.985}
      accessibilityLabel={`Open activity ${a.title}`}
      style={[{ backgroundColor: t.colors.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.colors.border, padding: t.spacing.lg }, style]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <ActivityBadge type={a.type} size={44} />
        <View style={{ flex: 1 }}>
          <Text variant="title" numberOfLines={1}>
            {a.title}
          </Text>
          <Text variant="caption" color="textSecondary" numberOfLines={1}>
            {activityLabels[a.type]} · {formatDateTime(a.startedAt)}
          </Text>
        </View>
        {showVisibility ? <VisibilityPill visibility={a.visibility} onPress={onVisibilityPress} /> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 14 }}>
        <RouteThumb coords={downsample(a.route, 60)} color={t.activityColors[a.type]} width={92} height={76} />
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 }}>
          <StatTile style={{ width: '50%' }} label="Distance" value={formatDistance(a.stats.distanceKm)} unit="km" />
          <StatTile style={{ width: '50%' }} label="Moving" value={formatDuration(a.stats.movingSec)} />
          <StatTile style={{ width: '50%' }} size="sm" label={sp.label} value={sp.value} unit={sp.unit} />
          <StatTile style={{ width: '50%' }} size="sm" label="Stops" value={String(a.stats.stopCount)} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }}>
        <Icon name="navigate-outline" size={13} color="textMuted" />
        <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ flex: 1 }}>
          {routeLabel(a.startName, a.endName) || activityLabels[a.type]}
        </Text>
        {a.simulated ? <SimulatedBadge /> : null}
      </View>
    </PressableScale>
  );
}

export const GROUP_STATUS_META: Record<GroupStatus, { label: string; tone: 'danger' | 'info' | 'neutral' }> = {
  live: { label: 'Live now', tone: 'danger' },
  upcoming: { label: 'Upcoming', tone: 'info' },
  completed: { label: 'Completed', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

/** Small group summary embedded in posts and messages. */
export function GroupEmbed({ group, style }: { group: GroupPreview; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const nav = useAppNavigation();
  const meta = GROUP_STATUS_META[group.status];
  return (
    <PressableScale
      onPress={() => nav.push('GroupDashboard', { groupId: group.id })}
      scaleTo={0.985}
      accessibilityLabel={`Open group ${group.name}`}
      style={[{ flexDirection: 'row', gap: 12, padding: 12, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt, alignItems: 'center' }, style]}
    >
      <RouteThumb coords={group.routePreview} color={t.activityColors[group.activityType]} width={64} height={64} style={{ backgroundColor: t.colors.surface }} />
      <View style={{ flex: 1 }}>
        <Badge label={meta.label} tone={meta.tone} icon={group.status === 'live' ? 'radio' : undefined} />
        <Text variant="label" numberOfLines={1} style={{ marginTop: 5 }}>
          {group.name}
        </Text>
        <Text variant="caption" color="textSecondary" numberOfLines={1}>
          {group.startName} → {group.destinationName} · {formatDistance(group.distanceKm, 0)} km · {group.participantCount} going
        </Text>
      </View>
      <Icon name="chevron-forward" size={16} color="textMuted" />
    </PressableScale>
  );
}

/** Group ride card with cover, status, route and participants. */
export function GroupCard({ group, style, width }: { group: Group; style?: StyleProp<ViewStyle>; width?: number }) {
  const t = useTheme();
  const nav = useAppNavigation();
  const meta = GROUP_STATUS_META[group.status];
  return (
    <PressableScale
      onPress={() => nav.push('GroupDashboard', { groupId: group.id })}
      scaleTo={0.985}
      accessibilityLabel={`Open group ${group.name}`}
      style={[{ width, backgroundColor: t.colors.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden' }, style]}
    >
      <View>
        <MediaView media={group.cover} style={{ width: '100%', height: 116 }} />
        <View style={{ position: 'absolute', top: 10, left: 10, flexDirection: 'row', gap: 6 }}>
          <View style={{ backgroundColor: t.colors.scrim, borderRadius: 11 }}>
            <Badge label={meta.label} tone={meta.tone} icon={group.status === 'live' ? 'radio' : undefined} />
          </View>
          <View style={{ backgroundColor: t.colors.scrim, borderRadius: 11 }}>
            <Badge label={group.visibility === 'public' ? 'Public' : 'Private'} icon={group.visibility === 'public' ? 'earth' : 'lock-closed'} />
          </View>
        </View>
        <RouteThumb coords={downsample(group.route, 40)} color="#FFFFFF" width={64} height={56} bare style={{ position: 'absolute', right: 8, bottom: 6 }} />
      </View>
      <View style={{ padding: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ActivityIcon type={group.activityType} size={17} />
          <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
            {group.name}
          </Text>
        </View>
        <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: 3 }}>
          {group.startName} → {group.destinationName} · {formatDistance(group.distanceKm, 0)} km
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <AvatarStack users={group.participants.map((p) => p.user)} size={24} max={4} />
            <Text variant="caption" color="textSecondary">
              {group.participants.length}/{group.participantLimit}
            </Text>
          </View>
          <Text variant="caption" color="textMuted" numberOfLines={1}>
            {group.status === 'completed' ? `Ended ${timeAgo(group.completion?.endedAt ?? group.scheduledAt)} ago` : formatDateTime(group.scheduledAt)}
          </Text>
        </View>
      </View>
    </PressableScale>
  );
}
