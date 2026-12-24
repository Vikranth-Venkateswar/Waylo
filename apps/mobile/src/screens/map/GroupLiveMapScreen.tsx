import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Avatar,
  Banner,
  BottomSheet,
  Button,
  EmptyState,
  Header,
  Icon,
  IconButton,
  LoadingState,
  MapCanvas,
  PressableScale,
  ProgressBar,
  Screen,
  SimulatedBadge,
  StatTile,
  Text,
  type IconName,
  type MapMarker,
} from '../../components';
import { isLiveMode } from '../../config/runtime';
import { EMERGENCY_DEMO_NOTE } from '../../constants/brand';
import { useConversations, useGroup, useGroupLive } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import type { GroupLiveEvent } from '../../services/sim/groupSim';
import { myRoleIn, useGroupStore } from '../../stores/groupStore';
import { useMessageStore } from '../../stores/messageStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { Participant } from '../../types/models';
import { emergencyLabels, formatDistance, formatTime } from '../../utils/format';
import {
  myParticipantId,
  ParticipantStrip,
  SharingToggle,
  StatusPill,
  LivePill,
  findLive,
  firstName,
  formatElapsedTicks,
  groupRoute,
  groupStaticMarkers,
  lastUpdateLabel,
  nextCheckpoint,
  participantMarkers,
  statusColor,
} from '../group/components/liveHelpers';

const EVENT_ICONS: Record<GroupLiveEvent['kind'], IconName> = {
  info: 'information-circle-outline',
  separation: 'git-branch-outline',
  regroup: 'people-outline',
  emergency: 'warning-outline',
  checkpoint: 'flag-outline',
};

export function GroupLiveMapScreen({ route, navigation }: ScreenProps<'GroupLiveMap'>) {
  const { groupId } = route.params;
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const { group, isLoading } = useGroup(groupId);
  const live = useGroupLive(group);
  const membership = useGroupStore((s) => s.membership);
  const requestRegroup = useGroupStore((s) => s.requestRegroup);
  const dismissSeparation = useGroupStore((s) => s.dismissSeparation);
  const restartLive = useGroupStore((s) => s.restartLive);
  const completeRide = useGroupStore((s) => s.completeRide);
  const sharing = useGroupStore((s) => !!s.sharing[groupId]);
  const sharingBusy = useGroupStore((s) => !!s.sharingBusy[groupId]);
  const setSharing = useGroupStore((s) => s.setSharing);
  const startDirect = useMessageStore((s) => s.startDirect);
  const { all: conversations } = useConversations();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [panelH, setPanelH] = useState(190);
  const [topH, setTopH] = useState(70);
  const [regroupSheet, setRegroupSheet] = useState(false);
  const [eventsSheet, setEventsSheet] = useState(false);
  const [showRegrouped, setShowRegrouped] = useState(false);
  // The widest gap seen during the current separation (the progress bar fills as it closes).
  const [maxGap, setMaxGap] = useState(0);

  const separatedId = live?.separatedId ?? null;
  const separated = group?.participants.find((p) => p.id === separatedId);
  const separatedLive = separatedId ? findLive(live, separatedId) : undefined;
  if (separatedLive && separatedLive.gapKm > maxGap) setMaxGap(separatedLive.gapKm);

  // Celebrate the regroup for a few seconds once the separation clears.
  const wasDone = useRef(live?.separationDone ?? false);
  useEffect(() => {
    const done = live?.separationDone ?? false;
    if (done && !wasDone.current) {
      setShowRegrouped(true);
      setFollowing(false);
      setMaxGap(0);
      const timer = setTimeout(() => setShowRegrouped(false), 7000);
      wasDone.current = done;
      return () => clearTimeout(timer);
    }
    wasDone.current = done;
  }, [live?.separationDone]);

  // Alert entrance + pulse.
  const alertIn = useState(() => new Animated.Value(0))[0];
  const pulse = useState(() => new Animated.Value(0))[0];
  const alertVisible = !!separatedId && !live?.separationDismissed;
  useEffect(() => {
    Animated.timing(alertIn, { toValue: alertVisible ? 1 : 0, duration: 320, easing: Easing.out(Easing.back(1.2)), useNativeDriver: true }).start();
  }, [alertVisible, alertIn]);
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const routes = useMemo(() => (group ? [groupRoute(group, t)] : []), [group, t]);
  const markers = useMemo<MapMarker[]>(() => {
    if (!group) return [];
    const list = [...groupStaticMarkers(group), ...participantMarkers(group, live, t, selectedId)];
    if (separatedLive && !selectedId) {
      // Make sure the separated rider is drawn on top.
      return list.map((m) => (m.id === separatedId ? { ...m, selected: true } : m));
    }
    return list;
  }, [group, live, t, selectedId, separatedLive, separatedId]);

  const sorted = useMemo(() => {
    if (!group) return [];
    return [...group.participants].sort((a, b) => (findLive(live, b.id)?.progress ?? 0) - (findLive(live, a.id)?.progress ?? 0));
  }, [group, live]);

  if (isLoading && !group) {
    return (
      <Screen>
        <Header title="Live map" />
        <LoadingState />
      </Screen>
    );
  }
  if (!group) {
    return (
      <Screen>
        <Header title="Live map" />
        <EmptyState icon="map-outline" title="Group not found" message="This group ride is no longer available." action="Browse groups" onAction={() => navigation.replace('GroupList')} />
      </Screen>
    );
  }
  if (group.status !== 'live') {
    const completed = group.status === 'completed';
    const cancelled = group.status === 'cancelled';
    return (
      <Screen>
        <Header title={group.name} subtitle="Live map" />
        <EmptyState
          icon={completed ? 'flag-outline' : 'time-outline'}
          title={completed ? 'This ride has finished' : cancelled ? 'This ride was cancelled' : 'This ride has not started yet'}
          message={completed ? 'Live tracking ended when the ride was completed. The full summary is available.' : cancelled ? 'The organiser cancelled this ride. Location sharing has stopped.' : 'The live map opens once the organiser starts the ride.'}
          action={completed ? 'View ride summary' : 'Open group'}
          onAction={() => (completed ? navigation.replace('GroupSummary', { groupId }) : navigation.replace('GroupDashboard', { groupId }))}
        />
      </Screen>
    );
  }

  const role = myRoleIn(group, membership);
  const selected = group.participants.find((p) => p.id === selectedId);
  const selectedLive = selectedId ? findLive(live, selectedId) : undefined;
  const meLive = findLive(live, myParticipantId(group));
  const leadProgress = Math.max(0, ...(live?.participants.map((p) => p.progress) ?? [0]));
  const next = nextCheckpoint(group, meLive?.progress ?? leadProgress);
  const emergency = live?.emergency?.status === 'active' ? live.emergency : null;
  const regrouping = !!separatedId && !!live?.regroupRequested;
  const followCoord = following && selectedLive ? selectedLive.coord : null;

  const select = (p: Participant, follow = false) => {
    setSelectedId((cur) => (cur === p.id && !follow ? null : p.id));
    setFollowing(follow);
  };
  const message = (p: Participant) => {
    const id = startDirect(p.user, conversations);
    navigation.push('Chat', { conversationId: id });
  };
  const endRide = () => {
    completeRide(group);
    navigation.replace('GroupSummary', { groupId });
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <MapCanvas
        style={{ flex: 1 }}
        routes={routes}
        markers={markers}
        fitTo={group.route}
        follow={followCoord}
        followZoom={5}
        bottomInset={panelH}
        topInset={topH}
        onMarkerPress={(m) => {
          const p = group.participants.find((x) => x.id === m.id);
          if (p) select(p);
        }}
      />

      {/* Top overlay */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 6, left: t.spacing.md, right: t.spacing.md }}>
        <View onLayout={(e) => setTopH(e.nativeEvent.layout.height + insets.top + 6)} pointerEvents="box-none">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <IconButton icon="chevron-back" onPress={() => navigation.goBack()} accessibilityLabel="Go back" background={t.colors.elevated} size={42} style={t.shadow.card} />
            <PressableScale
              onPress={() => navigation.push('GroupDashboard', { groupId })}
              scaleTo={0.98}
              accessibilityLabel={`Open ${group.name}`}
              style={[{ flex: 1, minHeight: 42, borderRadius: t.radius.md, backgroundColor: t.colors.elevated, borderWidth: 1, borderColor: t.colors.border, paddingHorizontal: t.spacing.md, paddingVertical: t.spacing.sm }, t.shadow.card]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <LivePill />
                <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
                  {group.name}
                </Text>
              </View>
              <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: 2 }}>
                {isLiveMode
                  ? `${group.participants.length} riders · ${live?.participants.length ?? 0} sharing location · ${group.destinationName}`
                  : `${group.participants.length} riders · sim time ${formatElapsedTicks(live?.tick ?? 0)} · ${group.destinationName}`}
              </Text>
            </PressableScale>
            <IconButton icon="chatbubbles-outline" onPress={() => navigation.push('Chat', { conversationId: group.conversationId })} accessibilityLabel="Open group chat" background={t.colors.elevated} size={42} style={t.shadow.card} />
            <IconButton icon="list-outline" onPress={() => setEventsSheet(true)} accessibilityLabel="Open event log" background={t.colors.elevated} size={42} style={t.shadow.card} badge={alertVisible} />
          </View>
        </View>

        {/* Emergency demo state */}
        {emergency ? (
          <PressableScale
            onPress={() => navigation.push('Emergency', { groupId })}
            scaleTo={0.98}
            accessibilityLabel={isLiveMode ? 'Open emergency alert' : 'Open emergency demo'}
            style={[{ marginTop: t.spacing.sm, borderRadius: t.radius.md, backgroundColor: t.colors.danger, padding: t.spacing.md }, t.shadow.floating]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Animated.View style={{ opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }}>
                <Icon name="warning" size={22} color="onPrimary" />
              </Animated.View>
              <View style={{ flex: 1 }}>
                <Text variant="label" color="onPrimary">
                  {isLiveMode ? 'Emergency alert' : 'Emergency demo active'} · {emergencyLabels[emergency.type]}
                </Text>
                <Text variant="caption" color="onPrimary" style={{ opacity: 0.9 }}>
                  {isLiveMode
                    ? `Raised by ${emergency.participantId === myParticipantId(group) ? 'you' : (group.participants.find((p) => p.id === emergency.participantId)?.user.name ?? 'a rider')}. Tap for details. Call your local emergency number if anyone is in danger.`
                    : `The group is holding position. ${EMERGENCY_DEMO_NOTE}`}
                </Text>
              </View>
              <Icon name="chevron-forward" size={18} color="onPrimary" />
            </View>
          </PressableScale>
        ) : null}

        {/* Separation alert / regroup progress */}
        {separated && separatedLive && !emergency ? (
          regrouping ? (
            <View style={[{ marginTop: t.spacing.sm, borderRadius: t.radius.md, backgroundColor: t.colors.elevated, borderWidth: 1, borderColor: t.colors.warning, padding: t.spacing.md }, t.shadow.floating]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.colors.warningSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="people" size={18} color="warning" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="label">{live?.waiting ? 'Group is holding position' : isLiveMode ? 'Hold request sent to the ride chat' : 'Regroup requested'}</Text>
                  <Text variant="caption" color="textSecondary">
                    {firstName(separated.user.name)} is {formatDistance(separatedLive.gapKm, 1)} km away{isLiveMode ? '' : ', riding at a normal pace'}
                  </Text>
                </View>
                <Button label="Details" size="sm" variant="secondary" onPress={() => setRegroupSheet(true)} />
              </View>
              <ProgressBar progress={maxGap > 0 ? 1 - separatedLive.gapKm / maxGap : 0} color={t.colors.warning} style={{ marginTop: 10 }} />
            </View>
          ) : (
            <Animated.View
              pointerEvents={alertVisible ? 'auto' : 'none'}
              style={[
                { marginTop: t.spacing.sm, borderRadius: t.radius.md, backgroundColor: t.colors.elevated, borderWidth: 1.5, borderColor: t.colors.danger, padding: t.spacing.md, opacity: alertIn, transform: [{ translateY: alertIn.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }] },
                t.shadow.floating,
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
                  <Animated.View
                    style={{ position: 'absolute', width: 40, height: 40, borderRadius: 20, backgroundColor: t.colors.danger, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.35] }) }] }}
                  />
                  <Avatar user={separated.user} size={34} dot={t.colors.danger} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="label" color="danger">
                    Separation alert
                  </Text>
                  <Text variant="bodySm" numberOfLines={2}>
                    {separated.user.name} is {formatDistance(separatedLive.gapKm, 1)} km behind the group
                  </Text>
                  <Text variant="caption" color="textMuted">
                    Last known location {lastUpdateLabel(separatedLive.lastUpdateSec)} · {separatedLive.speedKmh === null ? 'speed unknown' : separatedLive.speedKmh > 0 ? `${separatedLive.speedKmh} km/h` : 'stationary'}
                  </Text>
                </View>
                <IconButton icon="close" size={40} onPress={() => dismissSeparation(groupId)} accessibilityLabel="Dismiss separation alert" filled />
              </View>
              <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.md }}>
                <Button label="View on map" icon="locate" size="sm" variant="secondary" onPress={() => select(separated, true)} style={{ flex: 1 }} />
                <Button label="Regroup" icon="people" size="sm" variant="danger" onPress={() => setRegroupSheet(true)} style={{ flex: 1 }} />
              </View>
            </Animated.View>
          )
        ) : null}

        {showRegrouped && !separatedId ? (
          <View style={[{ marginTop: t.spacing.sm, borderRadius: t.radius.md, backgroundColor: t.colors.elevated, borderWidth: 1, borderColor: t.colors.success, padding: t.spacing.md, flexDirection: 'row', alignItems: 'center', gap: 10 }, t.shadow.floating]}>
            <Icon name="checkmark-circle" size={24} color="success" />
            <View style={{ flex: 1 }}>
              <Text variant="label">Group is back together</Text>
              <Text variant="caption" color="textSecondary">
                {isLiveMode ? 'No rider is separated from the group any more.' : 'Everyone is riding in formation again.'}
              </Text>
            </View>
            <IconButton icon="close" size={40} onPress={() => setShowRegrouped(false)} accessibilityLabel="Dismiss" filled />
          </View>
        ) : null}

        {live?.finished ? (
          <View style={[{ marginTop: t.spacing.sm, borderRadius: t.radius.lg, backgroundColor: t.colors.elevated, borderWidth: 1, borderColor: t.colors.border, padding: t.spacing.lg }, t.shadow.floating]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Icon name="flag" size={22} color="accent" />
              <View style={{ flex: 1 }}>
                <Text variant="title">Everyone has arrived</Text>
                <Text variant="caption" color="textSecondary">
                  The simulated ride reached {group.destinationName}.
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.md }}>
              <Button
                label="Restart simulation"
                icon="refresh"
                size="sm"
                variant="secondary"
                onPress={() => {
                  restartLive(group);
                  setSelectedId(null);
                  toast('Simulation restarted', 'info');
                }}
                style={{ flex: 1 }}
              />
              {role === 'organiser' ? <Button label="End ride & summary" icon="checkmark" size="sm" onPress={endRide} style={{ flex: 1 }} /> : null}
            </View>
          </View>
        ) : null}
      </View>

      {/* Bottom panel */}
      <View
        onLayout={(e) => setPanelH(e.nativeEvent.layout.height)}
        style={[
          { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: t.colors.surface, borderTopLeftRadius: t.radius.xl, borderTopRightRadius: t.radius.xl, borderTopWidth: 1, borderColor: t.colors.border, paddingBottom: Math.max(insets.bottom, 10) },
          t.shadow.floating,
        ]}
      >
        <PressableScale onPress={() => setExpanded((e) => !e)} scaleTo={1} accessibilityLabel={expanded ? 'Collapse rider list' : 'Expand rider list'} style={{ alignItems: 'center', paddingTop: t.spacing.sm, paddingBottom: t.spacing.sm }}>
          <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: t.colors.borderStrong }} />
        </PressableScale>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: t.spacing.lg, paddingBottom: 8 }}>
          <PressableScale onPress={() => setExpanded((e) => !e)} scaleTo={0.99} style={{ flex: 1 }} accessibilityLabel="Toggle rider list">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text variant="title">Riders</Text>
              <Icon name={expanded ? 'chevron-down' : 'chevron-up'} size={16} color="textMuted" />
            </View>
            <Text variant="caption" color="textSecondary" numberOfLines={1}>
              Next: {next.name} · {formatDistance(next.distanceKm, 1)} km
            </Text>
          </PressableScale>
          {isLiveMode ? (
            role === 'none' || role === 'requested' ? null : <SharingToggle sharing={sharing} busy={sharingBusy} onToggle={() => void setSharing(group, !sharing)} />
          ) : (
            <SimulatedBadge />
          )}
          <PressableScale
            onPress={() => navigation.push('Emergency', { groupId })}
            haptic
            accessibilityLabel="Open emergency options"
            style={{ height: 44, paddingHorizontal: t.spacing.lg, borderRadius: t.radius.pill, backgroundColor: t.colors.danger, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <Icon name="warning" size={18} color="onPrimary" />
            <Text variant="h3" color="onPrimary" style={{ letterSpacing: 0.5 }}>
              SOS
            </Text>
          </PressableScale>
        </View>

        {selected ? (
          <View style={{ marginHorizontal: t.spacing.md, marginBottom: t.spacing.sm, padding: t.spacing.md, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Avatar user={selected.user} size={40} dot={statusColor(t, selectedLive?.status ?? selected.status)} />
              <View style={{ flex: 1 }}>
                <Text variant="title" numberOfLines={1}>
                  {selected.id === myParticipantId(group) ? `${selected.user.name} (you)` : selected.user.name}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
                  <StatusPill status={selectedLive?.status ?? selected.status} />
                  <Text variant="caption" color="textMuted" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {isLiveMode && !selectedLive ? 'Not sharing location' : `Last update ${lastUpdateLabel(selectedLive?.lastUpdateSec ?? 0)}`}
                  </Text>
                </View>
              </View>
              <IconButton
                icon="close"
                size={40}
                filled
                onPress={() => {
                  setSelectedId(null);
                  setFollowing(false);
                }}
                accessibilityLabel="Close rider card"
              />
            </View>
            <View style={{ flexDirection: 'row', marginTop: t.spacing.sm + 2 }}>
              <StatTile size="sm" style={{ flex: 1 }} label="Speed" value={isLiveMode && (selectedLive?.speedKmh ?? null) === null ? '–' : String(selectedLive?.speedKmh ?? 0)} unit="km/h" />
              <StatTile size="sm" style={{ flex: 1 }} label="Travelled" value={isLiveMode && !selectedLive ? '–' : formatDistance(selectedLive?.distanceKm ?? 0, 1)} unit="km" />
              <StatTile size="sm" style={{ flex: 1 }} label="Gap" value={isLiveMode && !selectedLive ? '–' : formatDistance(selectedLive?.gapKm ?? 0, 1)} unit="km" color={(selectedLive?.gapKm ?? 0) > 1 ? 'danger' : 'text'} />
            </View>
            <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.md }}>
              <Button label={following ? 'Following' : 'Follow'} icon="locate" size="sm" variant={following ? 'primary' : 'secondary'} onPress={() => setFollowing((f) => !f)} style={{ flex: 1 }} />
              <Button label="Details" size="sm" variant="secondary" onPress={() => navigation.push('ParticipantDetail', { groupId, participantId: selected.id })} style={{ flex: 1 }} />
              {selected.id !== myParticipantId(group) ? <Button label="Message" size="sm" variant="secondary" onPress={() => message(selected)} style={{ flex: 1 }} /> : null}
            </View>
          </View>
        ) : null}

        {expanded ? (
          <ScrollView style={{ maxHeight: screenH * 0.34 }} showsVerticalScrollIndicator={false}>
            {sorted.map((p, i) => {
              const lp = findLive(live, p.id);
              const status = lp?.status ?? p.status;
              return (
                <PressableScale
                  key={p.id}
                  onPress={() => select(p)}
                  scaleTo={0.99}
                  accessibilityLabel={`Select ${p.user.name}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: t.spacing.lg, paddingVertical: 8, backgroundColor: selectedId === p.id ? t.colors.surfaceAlt : 'transparent' }}
                >
                  <Text variant="caption" color="textMuted" style={{ width: 14 }} tabular>
                    {i + 1}
                  </Text>
                  <Avatar user={p.user} size={36} dot={statusColor(t, status)} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyMedium" numberOfLines={1}>
                      {p.id === myParticipantId(group) ? 'You' : p.user.name}
                      {p.role === 'organiser' ? ' · Lead' : ''}
                    </Text>
                    <Text variant="caption" color="textMuted" numberOfLines={1}>
                      {isLiveMode && !lp ? 'Not sharing location' : `Updated ${lastUpdateLabel(lp?.lastUpdateSec ?? 0)}`}
                      {lp && lp.gapKm > 0.3 ? ` · ${formatDistance(lp.gapKm, 1)} km behind` : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 3 }}>
                    <Text variant="label" tabular>
                      {isLiveMode && !lp ? '–' : `${formatDistance(lp?.distanceKm ?? 0, 1)} km`}
                    </Text>
                    <StatusPill status={status} style={{ alignSelf: 'flex-end' }} />
                  </View>
                </PressableScale>
              );
            })}
          </ScrollView>
        ) : (
          <ParticipantStrip group={group} live={live} selectedId={selectedId} onSelect={(p) => select(p)} />
        )}
      </View>

      {/* Regrouping sheet */}
      <BottomSheet visible={regroupSheet} onClose={() => setRegroupSheet(false)} title="Regroup safely" subtitle={separated ? `${separated.user.name} is separated from the group` : 'Group status'}>
        <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.sm, gap: t.spacing.md }}>
          {separated && separatedLive ? (
            <>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <StatTile style={{ flex: 1 }} label="Gap" value={formatDistance(separatedLive.gapKm, 1)} unit="km" color="danger" />
                <StatTile style={{ flex: 1 }} label="Last location" value={lastUpdateLabel(separatedLive.lastUpdateSec)} />
                <StatTile style={{ flex: 1 }} label="Next hold" value={formatDistance(next.distanceKm, 1)} unit="km" />
              </View>
              {[
                { icon: 'pause-circle-outline' as IconName, text: `The main group pulls over at a safe spot — ideally the next checkpoint, ${next.name}.` },
                { icon: 'navigate-outline' as IconName, text: `${firstName(separated.user.name)} keeps riding at a normal, legal pace along the planned route.` },
                { icon: 'speedometer-outline' as IconName, text: 'Nobody should speed to catch up. Waiting a few minutes is always the safer choice.' },
                { icon: 'chatbubble-ellipses-outline' as IconName, text: 'Use the group chat only when stopped.' },
              ].map((s) => (
                <View key={s.text} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
                  <Icon name={s.icon} size={20} color="accent" />
                  <Text variant="bodySm" color="textSecondary" style={{ flex: 1 }}>
                    {s.text}
                  </Text>
                </View>
              ))}
              {regrouping ? (
                <View style={{ padding: t.spacing.md, borderRadius: t.radius.md, backgroundColor: t.colors.warningSoft }}>
                  <Text variant="label" color="warning">
                    {live?.waiting ? 'Group is holding position' : isLiveMode ? 'Hold request sent to the ride chat' : 'Hold requested — the group is slowing down'}
                  </Text>
                  <ProgressBar progress={maxGap > 0 ? 1 - separatedLive.gapKm / maxGap : 0} color={t.colors.warning} style={{ marginTop: 8 }} />
                  <Text variant="caption" color="textSecondary" style={{ marginTop: 6 }}>
                    Gap closing: {formatDistance(separatedLive.gapKm, 1)} km to go
                  </Text>
                </View>
              ) : (
                <Button
                  label="Ask group to hold position"
                  icon="hand-left-outline"
                  full
                  onPress={() => {
                    requestRegroup(groupId);
                    if (!isLiveMode) toast('Hold request shared with the group (simulated)', 'info');
                  }}
                />
              )}
              <Button label="Open group chat" icon="chatbubbles-outline" variant="secondary" full onPress={() => { setRegroupSheet(false); navigation.push('Chat', { conversationId: group.conversationId }); }} />
            </>
          ) : (
            <View style={{ alignItems: 'center', paddingVertical: 16, gap: 8 }}>
              <Icon name="checkmark-circle" size={44} color="success" />
              <Text variant="h3">Group is back together</Text>
              <Text variant="bodySm" color="textSecondary" align="center">
                No rider is currently separated. You will be alerted here if someone falls behind.
              </Text>
              <Button label="Done" full onPress={() => setRegroupSheet(false)} style={{ marginTop: 8 }} />
            </View>
          )}
          {isLiveMode ? null : <Banner tone="warning" icon="flask-outline" text="Separation and regrouping on this screen are a simulation running on your device." />}
        </View>
      </BottomSheet>

      {/* Event log */}
      <BottomSheet visible={eventsSheet} onClose={() => setEventsSheet(false)} title="Ride events" subtitle={isLiveMode ? 'Since you opened the live map' : 'Simulated live activity log'} scroll>
        <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.md }}>
          {[...(live?.events ?? [])].reverse().map((e) => {
            const tone = e.kind === 'separation' || e.kind === 'emergency' ? 'danger' : e.kind === 'regroup' ? 'success' : 'textSecondary';
            return (
              <View key={e.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={EVENT_ICONS[e.kind]} size={17} color={tone} />
                </View>
                <Text variant="bodySm" style={{ flex: 1 }}>
                  {e.text}
                </Text>
                <Text variant="caption" color="textMuted" tabular>
                  {e.at ? formatTime(e.at) : formatElapsedTicks(e.atSec)}
                </Text>
              </View>
            );
          })}
          {(live?.events.length ?? 0) === 0 ? <EmptyState icon="list-outline" title="No events yet" message="Checkpoints, separations and alerts appear here." /> : null}
          {role === 'organiser' ? (
            <Button label="End ride & view summary" icon="flag-outline" variant="outline" full onPress={() => { setEventsSheet(false); endRide(); }} style={{ marginTop: 16 }} />
          ) : null}
        </View>
      </BottomSheet>
    </View>
  );
}
