import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  Avatar,
  Banner,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Header,
  Icon,
  LoadingState,
  MapCanvas,
  ProgressBar,
  Screen,
  SimulatedBadge,
  StatGrid,
  Text,
  UserName,
} from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useConversations, useGroup, useGroupLive } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { myRoleIn, useGroupStore } from '../../stores/groupStore';
import { useMessageStore } from '../../stores/messageStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { formatDistance, formatDuration, formatSpeed } from '../../utils/format';
import { sliceRoute } from '../../utils/geo';
import { myParticipantId, StatusPill, findLive, firstName, groupStaticMarkers, lastUpdateLabel, nextCheckpoint, statusColor } from './components/liveHelpers';

export function ParticipantDetailScreen({ route, navigation }: ScreenProps<'ParticipantDetail'>) {
  const { groupId, participantId } = route.params;
  const t = useTheme();
  const { group, isLoading } = useGroup(groupId);
  const live = useGroupLive(group);
  const membership = useGroupStore((s) => s.membership);
  const { requestRegroup, removeParticipant } = useGroupStore.getState();
  const startDirect = useMessageStore((s) => s.startDirect);
  const { all: conversations } = useConversations();
  const [removing, setRemoving] = useState(false);

  const participant = group?.participants.find((p) => p.id === participantId);
  const lp = findLive(live, participantId);

  const travelled = useMemo(() => (group && lp ? sliceRoute(group.route, lp.progress) : []), [group, lp]);

  if (isLoading && !group) {
    return (
      <Screen>
        <Header title="Participant" />
        <LoadingState />
      </Screen>
    );
  }
  if (!group || !participant) {
    return (
      <Screen>
        <Header title="Participant" />
        <EmptyState
          icon="person-outline"
          title="Participant not found"
          message="This rider is no longer part of the group."
          action="Back to group"
          onAction={() => (group ? navigation.replace('GroupDashboard', { groupId }) : navigation.goBack())}
        />
      </Screen>
    );
  }

  const mine = participant.id === myParticipantId(group);
  const isOrganiser = myRoleIn(group, membership) === 'organiser';
  const isLive = group.status === 'live';
  const status = (isLive ? lp?.status : undefined) ?? participant.status;
  const color = statusColor(t, status);
  const separated = isLive && live?.separatedId === participant.id;
  const summary = group.completion?.participantSummaries.find((s) => s.participantId === participant.id);
  const next = lp ? nextCheckpoint(group, lp.progress) : null;

  return (
    <Screen scroll safeBottom>
      <Header title={mine ? 'You' : firstName(participant.user.name)} subtitle={group.name} />

      <View style={{ paddingHorizontal: t.spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Avatar user={participant.user} size={64} dot={color} />
          <View style={{ flex: 1 }}>
            <UserName user={participant.user} variant="h3" />
            <Text variant="bodySm" color="textSecondary" numberOfLines={1}>
              {participant.role === 'organiser' ? 'Organiser' : 'Member'}
              {participant.vehicle ? ` · ${participant.vehicle}` : ''}
            </Text>
            <StatusPill status={status} style={{ marginTop: 6 }} />
          </View>
        </View>

        {isLive ? (
          <>
            <Card padded={false} style={{ marginTop: 16 }}>
              <MapCanvas
                style={{ height: 250 }}
                routes={[
                  { id: 'plan', coords: group.route, color: t.colors.textMuted, width: 3.5, opacity: 0.6, casing: false },
                  { id: 'done', coords: travelled, color: t.activityColors[group.activityType] },
                ]}
                markers={[
                  ...groupStaticMarkers(group, { labels: false }),
                  ...(lp ? [{ id: participant.id, coord: lp.coord, kind: 'participant' as const, name: participant.user.name, color, selected: true, label: mine ? 'You' : firstName(participant.user.name) }] : []),
                ]}
                fitTo={group.route}
                follow={lp?.coord ?? null}
                followZoom={4}
              />
            </Card>

            {separated && lp ? (
              <Card style={{ marginTop: 14, borderColor: t.colors.danger }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: t.colors.dangerSoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="git-branch-outline" size={18} color="danger" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="title" color="danger">
                      Separated from the group
                    </Text>
                    <Text variant="caption" color="textSecondary">
                      {formatDistance(lp.gapKm, 1)} km behind · last known location {lastUpdateLabel(lp.lastUpdateSec)}
                    </Text>
                  </View>
                </View>
                <Text variant="bodySm" color="textSecondary" style={{ marginTop: 10 }}>
                  {live?.regroupRequested
                    ? `The group is holding position while ${firstName(participant.user.name)} catches up at a normal pace.`
                    : 'Ask the group to hold at a safe spot so nobody needs to rush to catch up.'}
                </Text>
                {live?.regroupRequested ? (
                  <View style={{ marginTop: 10, padding: 10, borderRadius: t.radius.sm, backgroundColor: t.colors.warningSoft, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Icon name="hand-left-outline" size={16} color="warning" />
                    <Text variant="label" color="warning">
                      Regroup in progress
                    </Text>
                  </View>
                ) : (
                  <Button
                    label="Ask group to hold position"
                    icon="people"
                    variant="danger"
                    full
                    style={{ marginTop: 12 }}
                    onPress={() => {
                      requestRegroup(groupId);
                      if (!isLiveMode) toast('Hold request shared with the group (simulated)', 'info');
                    }}
                  />
                )}
              </Card>
            ) : null}

            <Card style={{ marginTop: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <Text variant="title">Live status</Text>
                {isLiveMode ? null : <SimulatedBadge />}
              </View>
              <StatGrid
                columns={3}
                items={[
                  { label: 'Speed', value: isLiveMode && (lp?.speedKmh ?? null) === null ? '–' : String(lp?.speedKmh ?? 0), unit: 'km/h' },
                  { label: 'Travelled', value: isLiveMode && !lp ? '–' : formatDistance(lp?.distanceKm ?? 0, 1), unit: 'km' },
                  { label: 'Gap to group', value: isLiveMode && !lp ? '–' : formatDistance(lp?.gapKm ?? 0, 1), unit: 'km' },
                  { label: 'Progress', value: isLiveMode && !lp ? '–' : String(Math.round((lp?.progress ?? 0) * 100)), unit: '%' },
                  { label: 'Last update', value: isLiveMode && !lp ? 'Not sharing' : lastUpdateLabel(lp?.lastUpdateSec ?? 0) },
                  { label: 'Remaining', value: isLiveMode && !lp ? '–' : formatDistance(Math.max(0, group.distanceKm - (lp?.distanceKm ?? 0)), 1), unit: 'km' },
                ]}
              />
              <ProgressBar progress={lp?.progress ?? 0} color={t.activityColors[group.activityType]} style={{ marginTop: 16 }} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                <Text variant="caption" color="textMuted" numberOfLines={1} style={{ flex: 1 }}>
                  {group.startName}
                </Text>
                <Text variant="caption" color="textMuted" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>
                  {group.destinationName}
                </Text>
              </View>
              {next ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }}>
                  <Icon name="flag-outline" size={15} color="info" />
                  <Text variant="bodySm" color="textSecondary">
                    Next: {next.name} in {formatDistance(next.distanceKm, 1)} km
                  </Text>
                </View>
              ) : null}
            </Card>
          </>
        ) : null}

        {group.status === 'upcoming' ? (
          <Banner style={{ marginTop: 16 }} tone="info" text="Live position, speed and distance appear here once the ride starts." />
        ) : null}

        {group.status === 'completed' ? (
          <Card style={{ marginTop: 16 }} onPress={participant.activityId ? () => navigation.push('ActivityDetail', { activityId: participant.activityId! }) : undefined}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Icon name="stats-chart" size={20} color="accent" />
              <View style={{ flex: 1 }}>
                <Text variant="title">Individual activity record</Text>
                <Text variant="caption" color="textSecondary">
                  {participant.activityId ? 'Open the full route, stops and statistics' : 'No record was saved for this rider'}
                </Text>
              </View>
              {participant.activityId ? <Icon name="chevron-forward" size={16} color="textMuted" /> : null}
            </View>
            {summary ? (
              <StatGrid
                style={{ marginTop: 14 }}
                columns={2}
                items={[
                  { label: 'Distance', value: formatDistance(summary.distanceKm), unit: 'km' },
                  { label: 'Moving time', value: formatDuration(summary.movingSec) },
                  { label: 'Avg speed', value: formatSpeed(summary.avgSpeedKmh), unit: 'km/h' },
                  { label: 'Max speed', value: formatSpeed(summary.maxSpeedKmh), unit: 'km/h' },
                ]}
              />
            ) : null}
          </Card>
        ) : null}

        <View style={{ gap: 8, marginTop: 18 }}>
          {!mine ? (
            <Button
              label={`Message ${firstName(participant.user.name)}`}
              icon="chatbubble-outline"
              full
              onPress={() => navigation.push('Chat', { conversationId: startDirect(participant.user, conversations) })}
            />
          ) : null}
          <Button label="View profile" icon="person-outline" variant="secondary" full onPress={() => navigation.push('UserProfile', { userId: participant.user.id })} />
          {isLive ? <Button label="Open live map" icon="map-outline" variant="secondary" full onPress={() => navigation.push('GroupLiveMap', { groupId })} /> : null}
          {isOrganiser && !mine && group.status !== 'completed' ? (
            <Button label="Remove from group" icon="person-remove-outline" variant="dangerSoft" full onPress={() => setRemoving(true)} />
          ) : null}
        </View>
      </View>

      <ConfirmDialog
        visible={removing}
        title={`Remove ${participant.user.name}?`}
        message="They will no longer see this group, its chat or the live map."
        confirmLabel="Remove"
        danger
        icon="person-remove-outline"
        onCancel={() => setRemoving(false)}
        onConfirm={() => {
          setRemoving(false);
          removeParticipant(groupId, participant.id);
          toast(`${participant.user.name} was removed from the group`);
          navigation.goBack();
        }}
      />
    </Screen>
  );
}
