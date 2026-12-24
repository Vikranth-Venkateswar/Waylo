import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActivityIcon,
  Avatar,
  Badge,
  Banner,
  Button,
  Card,
  ConfirmDialog,
  DestinationSheet,
  Divider,
  EmptyState,
  GROUP_STATUS_META,
  Header,
  Icon,
  IconButton,
  LoadingState,
  MapCanvas,
  MediaView,
  OfflineMapsCard,
  PressableScale,
  ProgressBar,
  Screen,
  SectionHeader,
  ShareSheet,
  Text,
  UserName,
} from '../../components';
import { BRAND } from '../../constants/brand';
import { isLiveMode } from '../../config/runtime';
import { useGroup, useGroupLive } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { toGroupPreview } from '../../services/mock';
import { myRoleIn, useGroupStore } from '../../stores/groupStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { Participant } from '../../types/models';
import { activityLabels, formatDateTime, formatDistance, formatDuration } from '../../utils/format';
import { InfoLine, JoinRequestRow, LivePill, myParticipantId, StatusPill, findLive, groupRoute, groupStaticMarkers, participantMarkers } from './components/liveHelpers';

type Confirm = { kind: 'leave' } | { kind: 'end' } | { kind: 'remove'; participant: Participant } | { kind: 'delete' } | null;

export function GroupDashboardScreen({ route, navigation }: ScreenProps<'GroupDashboard'>) {
  const { groupId } = route.params;
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { group, isLoading } = useGroup(groupId);
  const live = useGroupLive(group);
  const membership = useGroupStore((s) => s.membership);
  const invitedList = useGroupStore((s) => s.invited[groupId]);
  // Demo: only rides made on this device can be deleted. Live: the organiser can delete any ride that has not started.
  const isLocal = useGroupStore((s) => isLiveMode || s.created.some((g) => g.id === groupId));
  const { requestToJoin, cancelRequest, leaveGroup, answerRequest, removeParticipant, startRide, completeRide, deleteGroup } = useGroupStore.getState();
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [share, setShare] = useState(false);
  const [destOpen, setDestOpen] = useState(false);

  const routes = useMemo(() => (group ? [groupRoute(group, t)] : []), [group, t]);
  const markers = useMemo(
    () => (group ? [...groupStaticMarkers(group, { labels: false }), ...participantMarkers(group, group.status === 'live' ? live : undefined, t, null, false)] : []),
    [group, live, t],
  );

  if (isLoading && !group) {
    return (
      <Screen>
        <Header title="Group ride" />
        <LoadingState />
      </Screen>
    );
  }
  if (!group) {
    return (
      <Screen>
        <Header title="Group ride" />
        <EmptyState icon="people-outline" title="Group not found" message="This group ride may have been removed." action="Browse groups" onAction={() => navigation.replace('GroupList')} />
      </Screen>
    );
  }

  const role = myRoleIn(group, membership);
  const isOrganiser = role === 'organiser';
  const isMember = role === 'member' || isOrganiser;
  const meta = GROUP_STATUS_META[group.status];
  const isLive = group.status === 'live';
  const isCompleted = group.status === 'completed';
  const full = group.participants.length >= group.participantLimit;
  const invited = [...(invitedList ?? []), ...(group.invited ?? []).filter((u) => !(invitedList ?? []).some((x) => x.id === u.id))].filter((u) => !group.participants.some((p) => p.user.id === u.id));

  const openParticipant = (p: Participant) =>
    isLive ? navigation.push('ParticipantDetail', { groupId, participantId: p.id }) : navigation.push('UserProfile', { userId: p.user.id });

  const runConfirm = () => {
    const c = confirm;
    setConfirm(null);
    if (!c) return;
    if (c.kind === 'leave') {
      leaveGroup(groupId);
      toast(`You left ${group.name}`);
    } else if (c.kind === 'remove') {
      removeParticipant(groupId, c.participant.id);
      toast(`${c.participant.user.name} was removed from the group`);
    } else if (c.kind === 'end') {
      completeRide(group);
      toast('Ride completed. Summary is ready.', 'success');
      navigation.push('GroupSummary', { groupId });
    } else if (c.kind === 'delete') {
      deleteGroup(groupId);
      toast('Group deleted');
      navigation.goBack();
    }
  };

  const confirmCopy: Record<NonNullable<Confirm>['kind'], { title: string; message: string; label: string }> = {
    leave: { title: 'Leave this group?', message: 'You will stop seeing the group chat and live map. You can ask to join again later.', label: 'Leave group' },
    end: { title: 'End the ride for everyone?', message: isLiveMode ? 'Live location sharing stops for everyone and the ride summary becomes available.' : 'Live tracking stops and each participant gets their own activity record and the group summary.', label: 'End ride' },
    remove: { title: `Remove ${confirm?.kind === 'remove' ? confirm.participant.user.name : 'participant'}?`, message: 'They will no longer see this group, its chat or the live map.', label: 'Remove' },
    delete: { title: 'Delete this group?', message: isLiveMode ? 'This deletes the ride for everyone who joined or was invited.' : 'This removes the group you created from your device.', label: 'Delete' },
  };

  /* Primary action bar */
  let footer: React.ReactNode = null;
  const invitedMe = group.myMembership?.status === 'invited';
  if (group.status === 'cancelled') {
    footer = null;
  } else if (isCompleted) {
    footer = <Button label="View ride summary" icon="stats-chart" full size="lg" onPress={() => navigation.push('GroupSummary', { groupId })} />;
  } else if (isLive && isMember) {
    footer = (
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Open live map" icon="map" size="lg" onPress={() => navigation.push('GroupLiveMap', { groupId })} style={{ flex: 1 }} />
        <IconButton icon="chatbubbles-outline" size={54} filled onPress={() => navigation.push('Chat', { conversationId: group.conversationId })} accessibilityLabel="Open group chat" />
      </View>
    );
  } else if (isOrganiser) {
    footer = (
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button
          label="Start ride"
          icon="play"
          size="lg"
          onPress={() => {
            startRide(groupId);
            toast(isLiveMode ? 'Ride started. Riders appear on the map once they share their location.' : 'Ride started — live tracking is simulated', 'success');
            navigation.push('GroupLiveMap', { groupId });
          }}
          style={{ flex: 1 }}
        />
        <Button label="Invite" icon="person-add-outline" size="lg" variant="secondary" onPress={() => navigation.push('GroupInvite', { groupId })} />
      </View>
    );
  } else if (role === 'member') {
    footer = (
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Group chat" icon="chatbubbles-outline" size="lg" onPress={() => navigation.push('Chat', { conversationId: group.conversationId })} style={{ flex: 1 }} />
        <Button label="Leave" size="lg" variant="dangerSoft" onPress={() => setConfirm({ kind: 'leave' })} />
      </View>
    );
  } else if (role === 'requested') {
    footer = (
      <Button
        label="Request sent · Cancel"
        icon="time-outline"
        variant="secondary"
        full
        size="lg"
        onPress={() => {
          cancelRequest(groupId);
          toast('Join request cancelled');
        }}
      />
    );
  } else {
    footer = (
      <Button
        label={full ? 'Group is full' : invitedMe ? 'Accept invitation' : group.visibility === 'public' && !isLiveMode ? 'Join group' : 'Request to join'}
        icon={invitedMe || (group.visibility === 'public' && !isLiveMode) ? 'add' : 'lock-closed-outline'}
        full
        size="lg"
        disabled={full}
        onPress={() => {
          requestToJoin(group);
          toast(invitedMe || (group.visibility === 'public' && !isLiveMode) ? `You joined ${group.name}` : 'Join request sent to the organiser', 'success');
        }}
      />
    );
  }

  return (
    <Screen scroll footer={footer} contentStyle={{ paddingBottom: 24 }}>
      {/* Cover */}
      <View>
        <MediaView media={group.cover} style={{ width: '100%', height: 210 + insets.top * 0.5 }} />
        <View style={{ position: 'absolute', top: insets.top + 6, left: 10, right: 10, flexDirection: 'row', justifyContent: 'space-between' }}>
          <IconButton icon="chevron-back" onPress={() => navigation.goBack()} accessibilityLabel="Go back" background={t.colors.scrim} size={42} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {isMember && !isCompleted ? (
              <IconButton icon="person-add-outline" onPress={() => navigation.push('GroupInvite', { groupId })} accessibilityLabel="Invite people" background={t.colors.scrim} size={42} />
            ) : null}
            <IconButton icon="share-outline" onPress={() => setShare(true)} accessibilityLabel="Share group" background={t.colors.scrim} size={42} />
          </View>
        </View>
        <View style={{ position: 'absolute', left: t.spacing.lg, bottom: 12, flexDirection: 'row', gap: 6 }}>
          {isLive ? (
            <LivePill label="LIVE NOW" />
          ) : (
            <View style={{ backgroundColor: t.colors.scrim, borderRadius: t.radius.pill }}>
              <Badge label={meta.label} tone={meta.tone} />
            </View>
          )}
          <View style={{ backgroundColor: t.colors.scrim, borderRadius: t.radius.pill }}>
            <Badge label={group.visibility === 'public' ? 'Public' : 'Private'} icon={group.visibility === 'public' ? 'earth' : 'lock-closed'} />
          </View>
        </View>
      </View>

      <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ActivityIcon type={group.activityType} size={18} />
          <Text variant="caption" color="textSecondary">
            {activityLabels[group.activityType]} group activity
          </Text>
        </View>
        <Text variant="h1" style={{ marginTop: 4 }}>
          {group.name}
        </Text>
        {group.description ? (
          <Text variant="body" color="textSecondary" style={{ marginTop: 8 }}>
            {group.description}
          </Text>
        ) : null}

        {/* Organiser */}
        <PressableScale
          onPress={() => navigation.push('UserProfile', { userId: group.organiser.id })}
          scaleTo={0.99}
          accessibilityLabel={`Open organiser ${group.organiser.name}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16, padding: 12, borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.dark ? t.colors.border : t.colors.cardBorder, ...(t.dark ? null : t.shadow.card) }}
        >
          <Avatar user={group.organiser} size={42} />
          <View style={{ flex: 1 }}>
            <Text variant="micro" color="textMuted">
              Organiser
            </Text>
            <UserName user={group.organiser} variant="title" />
          </View>
          <Icon name="chevron-forward" size={16} color="textMuted" />
        </PressableScale>

        {/* Live CTA */}
        {isLive ? (
          <Card style={{ marginTop: 14, borderColor: t.colors.danger }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Icon name="radio" size={22} color="danger" />
              <View style={{ flex: 1 }}>
                <Text variant="title">Ride in progress</Text>
                <Text variant="caption" color="textSecondary">
                  {group.participants.length} riders are on the live map{live?.separatedId ? ' · 1 rider separated' : ''}
                </Text>
              </View>
            </View>
            {isMember ? (
              <View style={{ gap: 8, marginTop: 12 }}>
                <Button label="Open live map" icon="map" full onPress={() => navigation.push('GroupLiveMap', { groupId })} />
                <Button label="Record my activity" icon="radio-button-on" variant="secondary" full onPress={() => navigation.push('ActivitySetup', { mode: 'group', groupId })} />
                {isOrganiser ? <Button label="End ride" icon="flag-outline" variant="dangerSoft" full onPress={() => setConfirm({ kind: 'end' })} /> : null}
              </View>
            ) : (
              <Text variant="bodySm" color="textSecondary" style={{ marginTop: 10 }}>
                Join the group to follow riders on the live map.
              </Text>
            )}
          </Card>
        ) : null}

        {isCompleted && group.completion ? (
          <Card style={{ marginTop: 14 }} onPress={() => navigation.push('GroupSummary', { groupId })}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Icon name="flag" size={20} color="accent" />
              <View style={{ flex: 1 }}>
                <Text variant="title">Ride completed</Text>
                <Text variant="caption" color="textSecondary">
                  {formatDistance(group.completion.distanceKm)} km · {formatDuration(group.completion.durationSec)} · {group.participants.length} participants
                </Text>
              </View>
              <Icon name="chevron-forward" size={16} color="textMuted" />
            </View>
          </Card>
        ) : null}

        {/* Join requests (organiser) */}
        {isOrganiser && group.joinRequests.length > 0 ? (
          <Card style={{ marginTop: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 }}>
              <Text variant="title" style={{ flex: 1 }}>
                Join requests
              </Text>
              <View style={{ minWidth: 22, height: 22, borderRadius: t.radius.pill, paddingHorizontal: 6, backgroundColor: t.colors.danger, alignItems: 'center', justifyContent: 'center' }}>
                <Text variant="caption" color="onPrimary" tabular style={{ fontFamily: t.fonts.bodyBold }}>
                  {group.joinRequests.length}
                </Text>
              </View>
            </View>
            {group.joinRequests.map((r, i) => (
              <View key={r.id}>
                {i > 0 ? <Divider /> : null}
                <JoinRequestRow
                  request={r}
                  onOpenProfile={() => navigation.push('UserProfile', { userId: r.user.id })}
                  onAnswer={(a) => {
                    if (a === 'approved' && full) {
                      toast('The group is full. Raise the limit or remove someone first.', 'danger');
                      return;
                    }
                    answerRequest(r.id, a);
                    toast(a === 'approved' ? `${r.user.name} joined the group` : `Request from ${r.user.name} rejected`, a === 'approved' ? 'success' : 'default');
                  }}
                />
              </View>
            ))}
          </Card>
        ) : null}

        {/* Plan */}
        <SectionHeader title="Ride plan" style={{ marginTop: 22 }} />
        <Card padded={false}>
          <MapCanvas
            style={{ height: 190 }}
            interactive={false}
            padding={30}
            routes={routes}
            markers={markers}
            fitTo={group.route}
            onPress={() => (isLive && isMember ? navigation.push('GroupLiveMap', { groupId }) : toast(isLive ? 'Join the group to open the live map' : 'The live map opens when the ride starts', 'info'))}
          />
          <View style={{ paddingHorizontal: 14, paddingVertical: 8 }}>
            <InfoLine icon="calendar-outline" label={isCompleted ? 'Started' : 'Date & time'} value={formatDateTime(group.scheduledAt)} />
            <InfoLine icon="play-circle-outline" label="Start" value={group.startName} />
            <InfoLine icon="flag-outline" label="Destination" value={group.destinationName} />
            <InfoLine icon="resize-outline" label="Distance" value={`${formatDistance(group.distanceKm)} km planned`} />
          </View>
          {isLiveMode && isOrganiser && !isCompleted && group.status !== 'cancelled' ? (
            <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}>
              <Button label="Change destination" icon="flag-outline" variant="outline" size="sm" full onPress={() => setDestOpen(true)} />
            </View>
          ) : null}
        </Card>

        {isLiveMode && isMember && !isCompleted && group.status !== 'cancelled' ? (
          <OfflineMapsCard routeKey={`group:${group.id}`} title={`${group.startName} → ${group.destinationName}`} route={group.route} style={{ marginTop: 14 }} />
        ) : null}

        {group.checkpoints.length > 0 ? (
          <>
            <SectionHeader title="Checkpoints" subtitle="Planned regroup points" style={{ marginTop: 22 }} />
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
                      {formatDistance(c.distanceKm)} km from start{c.plannedStopMin ? ` · ${c.plannedStopMin} min stop` : ''}
                    </Text>
                  </View>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        {/* Participants */}
        <SectionHeader
          title="Participants"
          subtitle={`${group.participants.length} of ${group.participantLimit} places taken`}
          action={isMember && !isCompleted ? 'Invite' : undefined}
          onAction={() => navigation.push('GroupInvite', { groupId })}
          style={{ marginTop: 22 }}
        />
        <ProgressBar progress={group.participants.length / group.participantLimit} style={{ marginBottom: 10 }} />
        <Card padded={false}>
          {group.participants.map((p, i) => {
            const status = (isLive ? findLive(live, p.id)?.status : undefined) ?? p.status;
            const mine = p.id === myParticipantId(group);
            return (
              <View key={p.id}>
                {i > 0 ? <Divider inset={68} /> : null}
                <PressableScale onPress={() => openParticipant(p)} scaleTo={0.99} accessibilityLabel={`Open ${p.user.name}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 }}>
                  <Avatar user={p.user} size={42} />
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <UserName user={p.user} variant="title" />
                      {mine ? (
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
                  <StatusPill status={status} />
                  {isOrganiser && !mine && !isCompleted ? (
                    <IconButton icon="remove-circle-outline" color="danger" size={36} onPress={() => setConfirm({ kind: 'remove', participant: p })} accessibilityLabel={`Remove ${p.user.name}`} />
                  ) : null}
                </PressableScale>
              </View>
            );
          })}
        </Card>

        {invited.length > 0 ? (
          <>
            <SectionHeader title="Invited" subtitle="Waiting for a response" style={{ marginTop: 22 }} />
            <Card padded={false}>
              {invited.map((u, i) => (
                <View key={u.id}>
                  {i > 0 ? <Divider inset={68} /> : null}
                  <PressableScale onPress={() => navigation.push('UserProfile', { userId: u.id })} scaleTo={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 }}>
                    <Avatar user={u} size={38} />
                    <View style={{ flex: 1 }}>
                      <UserName user={u} variant="label" />
                      <Text variant="caption" color="textMuted">
                        @{u.username}
                      </Text>
                    </View>
                    <Badge label="Invited" tone="info" icon="mail-outline" />
                  </PressableScale>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        {/* Secondary actions */}
        <View style={{ gap: 8, marginTop: 22 }}>
          {isMember ? <Button label="Group chat" icon="chatbubbles-outline" variant="secondary" full onPress={() => navigation.push('Chat', { conversationId: group.conversationId })} /> : null}
          <Button label="Share group" icon="share-outline" variant="secondary" full onPress={() => setShare(true)} />
          {isOrganiser && !isCompleted ? <Button label="Manage invitations" icon="link-outline" variant="secondary" full onPress={() => navigation.push('GroupInvite', { groupId })} /> : null}
          {role === 'member' && !isCompleted ? <Button label="Leave group" icon="exit-outline" variant="dangerSoft" full onPress={() => setConfirm({ kind: 'leave' })} /> : null}
          {isOrganiser && isLocal && group.status === 'upcoming' ? <Button label="Delete group" icon="trash-outline" variant="dangerSoft" full onPress={() => setConfirm({ kind: 'delete' })} /> : null}
        </View>

        {isLive ? (
          isLiveMode ? (
            <Banner style={{ marginTop: 16 }} tone="info" icon="navigate-outline" text="Riders appear on the live map only while they choose to share their location. You can turn your own sharing on or off from the live map." />
          ) : (
            <Banner style={{ marginTop: 16 }} tone="warning" icon="flask-outline" text="Rider positions in this prototype are simulated on your device. No real location is shared." />
          )
        ) : null}
      </View>

      <ConfirmDialog
        visible={confirm !== null}
        title={confirm ? confirmCopy[confirm.kind].title : ''}
        message={confirm ? confirmCopy[confirm.kind].message : undefined}
        confirmLabel={confirm ? confirmCopy[confirm.kind].label : 'Confirm'}
        danger
        icon="alert-circle-outline"
        onConfirm={runConfirm}
        onCancel={() => setConfirm(null)}
      />
      <DestinationSheet
        visible={destOpen}
        onClose={() => setDestOpen(false)}
        current={group.destinationName}
        note={isLive ? 'Everyone in the ride gets a notification and their live map updates to the new destination.' : 'Everyone who joined gets a notification.'}
        onSave={async (p) => {
          try {
            await useGroupStore.getState().changeDestination(groupId, p);
            toast(`Destination changed to ${p.name}`, 'success');
          } catch (e) {
            toast(e instanceof Error && e.message ? e.message : 'Could not change the destination', 'danger');
            throw e;
          }
        }}
      />
      <ShareSheet
        visible={share}
        onClose={() => setShare(false)}
        title="Share group"
        attachment={{ kind: 'group', group: toGroupPreview(group) }}
        shareText={`Join “${group.name}” on ${BRAND.name}: ${group.startName} → ${group.destinationName}, ${formatDateTime(group.scheduledAt)}.${group.inviteCode ? ` Invite code ${group.inviteCode}` : ''}`}
      />
    </Screen>
  );
}
