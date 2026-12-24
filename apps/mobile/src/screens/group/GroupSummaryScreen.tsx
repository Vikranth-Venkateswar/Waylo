import React, { useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import {
  ActivityIcon,
  Avatar,
  Button,
  Card,
  Divider,
  EmptyState,
  Header,
  Icon,
  LoadingState,
  MapCanvas,
  MediaView,
  PressableScale,
  Screen,
  SectionHeader,
  ShareSheet,
  SimulatedBadge,
  StatGrid,
  StatTile,
  Text,
  UserName,
  type IconName,
} from '../../components';
import { BRAND } from '../../constants/brand';
import { isLiveMode } from '../../config/runtime';
import { useGroup } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { toGroupPreview } from '../../services/mock';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { GroupTimelineEvent } from '../../types/models';
import { activityLabels, formatDate, formatDistance, formatDuration, formatSpeed, formatTime } from '../../utils/format';
import { myParticipantId, groupRoute, groupStaticMarkers } from './components/liveHelpers';

const TIMELINE_META: Record<GroupTimelineEvent['kind'], { icon: IconName; tone: 'success' | 'info' | 'warning' | 'danger' | 'accent' }> = {
  start: { icon: 'play', tone: 'success' },
  checkpoint: { icon: 'flag', tone: 'info' },
  stop: { icon: 'pause', tone: 'warning' },
  alert: { icon: 'git-branch', tone: 'danger' },
  photo: { icon: 'camera', tone: 'accent' },
  finish: { icon: 'checkmark', tone: 'success' },
};

export function GroupSummaryScreen({ route, navigation }: ScreenProps<'GroupSummary'>) {
  const { groupId } = route.params;
  const t = useTheme();
  const { width } = useWindowDimensions();
  const { group, isLoading } = useGroup(groupId);
  const [share, setShare] = useState(false);

  const routes = useMemo(() => (group ? [groupRoute(group, t)] : []), [group, t]);
  const markers = useMemo(() => (group ? groupStaticMarkers(group) : []), [group]);

  if (isLoading && !group) {
    return (
      <Screen>
        <Header title="Ride summary" />
        <LoadingState />
      </Screen>
    );
  }
  if (!group) {
    return (
      <Screen>
        <Header title="Ride summary" />
        <EmptyState icon="flag-outline" title="Group not found" action="Browse groups" onAction={() => navigation.replace('GroupList')} />
      </Screen>
    );
  }
  const done = group.completion;
  if (!done) {
    return (
      <Screen>
        <Header title="Ride summary" subtitle={group.name} />
        <EmptyState
          icon="time-outline"
          title={group.status === 'cancelled' ? 'This ride was cancelled' : group.status === 'completed' ? 'Preparing the summary…' : 'This ride is not finished yet'}
          message={group.status === 'cancelled' ? 'This ride was cancelled, so there is no summary.' : 'The summary, individual records and timeline appear once the organiser ends the ride.'}
          action="Open group"
          onAction={() => navigation.replace('GroupDashboard', { groupId })}
        />
      </Screen>
    );
  }

  const mine = done.participantSummaries.find((s) => s.participantId === myParticipantId(group));
  const tile = (width - t.spacing.lg * 2 - 8 * 2) / 3;
  const toneColor = (tone: (typeof TIMELINE_META)[keyof typeof TIMELINE_META]['tone']) => t.colors[tone];
  const avgMoving = done.movingSec > 0 ? (done.distanceKm / done.movingSec) * 3600 : 0;

  return (
    <Screen scroll safeBottom>
      <Header title="Ride summary" subtitle={group.name} actions={[{ icon: 'share-outline', label: 'Share summary', onPress: () => setShare(true) }]} />

      <MapCanvas style={{ height: 260 }} routes={routes} markers={markers} fitTo={group.route} padding={36} />

      <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ActivityIcon type={group.activityType} size={18} />
          <Text variant="caption" color="textSecondary" style={{ flex: 1 }}>
            {activityLabels[group.activityType]} group activity · {formatDate(done.endedAt)}
          </Text>
          {isLiveMode ? null : <SimulatedBadge />}
        </View>
        <Text variant="h1" style={{ marginTop: 4 }}>
          {group.name}
        </Text>
        <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
          {group.startName} → {group.destinationName}
        </Text>

        <Card style={{ marginTop: 16 }}>
          <View style={{ flexDirection: 'row' }}>
            <StatTile size="lg" style={{ flex: 1 }} label="Total distance" value={formatDistance(done.distanceKm)} unit="km" />
            <StatTile size="lg" style={{ flex: 1 }} label="Duration" value={formatDuration(done.durationSec)} />
          </View>
          <Divider style={{ marginVertical: 14 }} />
          <StatGrid
            columns={3}
            items={[
              { label: 'Moving time', value: formatDuration(done.movingSec) },
              { label: 'Participants', value: String(group.participants.length) },
              { label: 'Moving avg', value: formatSpeed(avgMoving), unit: 'km/h' },
            ]}
          />
        </Card>

        {/* My record */}
        {mine ? (
          <PressableScale
            onPress={() => navigation.push('ActivityDetail', { activityId: mine.activityId })}
            scaleTo={0.985}
            accessibilityLabel="Open your activity record"
            style={{ marginTop: 14, padding: t.spacing.lg, borderRadius: t.radius.lg, backgroundColor: t.colors.accentSoft, borderWidth: 1, borderColor: t.colors.accent }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Icon name="ribbon-outline" size={22} color="accent" />
              <View style={{ flex: 1 }}>
                <Text variant="title">Your activity record</Text>
                <Text variant="caption" color="textSecondary">
                  Saved to your profile as its own activity
                </Text>
              </View>
              <Icon name="chevron-forward" size={18} color="accent" />
            </View>
            <View style={{ flexDirection: 'row', marginTop: 12 }}>
              <StatTile size="sm" style={{ flex: 1 }} label="Distance" value={formatDistance(mine.distanceKm)} unit="km" />
              <StatTile size="sm" style={{ flex: 1 }} label="Moving" value={formatDuration(mine.movingSec)} />
              <StatTile size="sm" style={{ flex: 1 }} label="Avg speed" value={formatSpeed(mine.avgSpeedKmh)} unit="km/h" />
            </View>
          </PressableScale>
        ) : null}

        {/* Participants */}
        <SectionHeader title="Participants" subtitle="Everyone has an individual activity record" style={{ marginTop: 24 }} />
        <Card padded={false}>
          {group.participants.map((p, i) => {
            const s = done.participantSummaries.find((x) => x.participantId === p.id);
            const activityId = s?.activityId ?? p.activityId;
            return (
              <View key={p.id}>
                {i > 0 ? <Divider /> : null}
                <PressableScale
                  onPress={() => (activityId ? navigation.push('ActivityDetail', { activityId }) : toast('No activity record was saved for this rider', 'info'))}
                  scaleTo={0.99}
                  accessibilityLabel={`Open ${p.user.name}'s activity`}
                  style={{ paddingHorizontal: 14, paddingVertical: 12 }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Avatar user={p.user} size={40} />
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <UserName user={p.user} variant="title" />
                        {p.id === myParticipantId(group) ? (
                          <Text variant="caption" color="textMuted">
                            (you)
                          </Text>
                        ) : null}
                      </View>
                      <Text variant="caption" color="textSecondary" numberOfLines={1}>
                        {p.role === 'organiser' ? 'Organiser' : 'Member'}
                        {p.vehicle ? ` · ${p.vehicle}` : ''}
                      </Text>
                    </View>
                    <Icon name="chevron-forward" size={16} color="textMuted" />
                  </View>
                  {s ? (
                    <View style={{ flexDirection: 'row', marginTop: 10, marginLeft: 52 }}>
                      <StatTile size="sm" style={{ flex: 1 }} label="Distance" value={formatDistance(s.distanceKm)} unit="km" />
                      <StatTile size="sm" style={{ flex: 1 }} label="Moving" value={formatDuration(s.movingSec)} />
                      <StatTile size="sm" style={{ flex: 1 }} label="Avg" value={formatSpeed(s.avgSpeedKmh)} unit="km/h" />
                      <StatTile size="sm" style={{ flex: 1 }} label="Max" value={formatSpeed(s.maxSpeedKmh)} unit="km/h" />
                    </View>
                  ) : null}
                </PressableScale>
              </View>
            );
          })}
        </Card>

        {/* Photos */}
        <SectionHeader title="Photos" subtitle={done.photos.length > 0 ? `${done.photos.length} shared by the group` : undefined} style={{ marginTop: 24 }} />
        {done.photos.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {done.photos.map((m) => (
              <MediaView key={m.id} media={m} style={{ width: tile, height: tile }} radius={t.radius.sm} />
            ))}
          </View>
        ) : (
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Icon name="images-outline" size={22} color="textMuted" />
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium">No photos yet</Text>
                <Text variant="caption" color="textSecondary">
                  Share a post from this ride to add photos.
                </Text>
              </View>
              <Button label="Post" size="sm" variant="secondary" onPress={() => navigation.push('CreatePost', mine ? { activityId: mine.activityId } : undefined)} />
            </View>
          </Card>
        )}

        {/* Checkpoints */}
        {group.checkpoints.length > 0 ? (
          <>
            <SectionHeader title="Checkpoints" style={{ marginTop: 24 }} />
            <Card>
              {group.checkpoints.map((c, i) => (
                <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}>
                  <View style={{ width: 28, height: 28, borderRadius: t.radius.xs, backgroundColor: t.colors.infoSoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Text variant="label" color="info">
                      {i + 1}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyMedium">{c.name}</Text>
                    <Text variant="caption" color="textMuted">
                      {formatDistance(c.distanceKm)} km from start{c.plannedStopMin ? ` · ${c.plannedStopMin} min planned stop` : ''}
                    </Text>
                  </View>
                  <Icon name="checkmark-circle" size={18} color="success" />
                </View>
              ))}
            </Card>
          </>
        ) : null}

        {/* Timeline */}
        <SectionHeader title="Journey timeline" style={{ marginTop: 24 }} />
        <Card>
          {done.timeline.map((e, i) => {
            const meta = TIMELINE_META[e.kind];
            const color = toneColor(meta.tone);
            const last = i === done.timeline.length - 1;
            return (
              <View key={e.id} style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ alignItems: 'center', width: 30 }}>
                  <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: color + '26', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={meta.icon} size={14} color={color} />
                  </View>
                  {!last ? <View style={{ flex: 1, width: 2, backgroundColor: t.colors.border, marginVertical: 2 }} /> : null}
                </View>
                <View style={{ flex: 1, paddingBottom: last ? 0 : 16, paddingTop: 2 }}>
                  <Text variant="caption" color="textMuted" tabular>
                    {formatTime(e.time)}
                  </Text>
                  <Text variant="bodyMedium">{e.label}</Text>
                </View>
              </View>
            );
          })}
        </Card>

        <View style={{ gap: 8, marginTop: 22 }}>
          <Button label="Share summary" icon="share-outline" full onPress={() => setShare(true)} />
          <Button label="Open group" icon="people-outline" variant="secondary" full onPress={() => navigation.push('GroupDashboard', { groupId })} />
        </View>
      </View>

      <ShareSheet
        visible={share}
        onClose={() => setShare(false)}
        title="Share ride summary"
        attachment={{ kind: 'group', group: toGroupPreview(group) }}
        shareText={`${group.name} on ${BRAND.name}: ${formatDistance(done.distanceKm)} km, ${formatDuration(done.durationSec)}, ${group.participants.length} riders.`}
      />
    </Screen>
  );
}
