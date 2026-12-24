import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActivityIcon,
  AvatarStack,
  Button,
  Icon,
  IconButton,
  MapCanvas,
  PressableScale,
  SimulatedBadge,
  Text,
  type MapMarker,
  type MapRoute,
} from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useGroupLive, useGroups, useMyActivities, useMyGroups } from '../../hooks/queries';
import { useAppNavigation } from '../../navigation/types';
import { useActivityStore } from '../../stores/activityStore';
import { useTheme } from '../../theme';
import type { Group } from '../../types/models';
import { formatClock, formatDateTime, formatDistance } from '../../utils/format';
import {
  LivePill,
  myParticipantId,
  ParticipantStrip,
  findLive,
  firstName,
  groupRoute,
  groupStaticMarkers,
  nextCheckpoint,
  participantMarkers,
} from '../group/components/liveHelpers';

/** Live Map tab: the user's live group ride, or an overview of upcoming rides. */

/** Mainland India, the fallback view when there is nothing to centre on. */
const INDIA_BOUNDS = [
  { latitude: 8, longitude: 68.5 },
  { latitude: 35, longitude: 97 },
];
export function LiveMapScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const nav = useAppNavigation();
  const { groups: myGroups } = useMyGroups();
  const { groups: allGroups } = useGroups();
  const recording = useActivityStore((s) => s.session !== null);
  const recordingElapsed = useActivityStore((s) => s.session?.elapsedSec ?? 0);
  const [panelH, setPanelH] = useState(240);
  const [topH, setTopH] = useState(80);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const liveGroup: Group | undefined = useMemo(() => myGroups.find((g) => g.status === 'live'), [myGroups]);
  const upcoming = useMemo(
    () => myGroups.filter((g) => g.status === 'upcoming').sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime()),
    [myGroups],
  );
  const discoverLive = useMemo(() => allGroups.filter((g) => g.status === 'live' && !myGroups.some((m) => m.id === g.id)), [allGroups, myGroups]);
  const live = useGroupLive(liveGroup);

  const routes = useMemo<MapRoute[]>(() => {
    if (liveGroup) return [groupRoute(liveGroup, t)];
    return upcoming.map((g) => groupRoute(g, t, { dimmed: true }));
  }, [liveGroup, upcoming, t]);

  const markers = useMemo<MapMarker[]>(() => {
    if (liveGroup) return [...groupStaticMarkers(liveGroup, { labels: false }), ...participantMarkers(liveGroup, live, t, selectedId)];
    return upcoming.flatMap<MapMarker>((g) => [
      { id: `s_${g.id}`, coord: g.startCoord, kind: 'start' },
      { id: `e_${g.id}`, coord: g.destinationCoord, kind: 'end', label: g.destinationName },
    ]);
  }, [liveGroup, live, upcoming, t, selectedId]);

  // With no ride to show, open on the city of your latest activity, else on India, never on the whole world.
  const { activities: mine } = useMyActivities();
  const homeStart = mine.find((a) => a.route.length > 0)?.route[0];
  const fitTo = useMemo(() => {
    const rides = liveGroup ? liveGroup.route : upcoming.flatMap((g) => g.route);
    if (rides.length > 0) return rides;
    if (homeStart) {
      const d = 0.2;
      return [
        { latitude: homeStart.latitude - d, longitude: homeStart.longitude - d },
        { latitude: homeStart.latitude + d, longitude: homeStart.longitude + d },
      ];
    }
    return INDIA_BOUNDS;
  }, [liveGroup, upcoming, homeStart]);
  const separated = liveGroup && live?.separatedId ? liveGroup.participants.find((p) => p.id === live.separatedId) : undefined;
  const meLive = findLive(live, myParticipantId(liveGroup));
  const next = liveGroup ? nextCheckpoint(liveGroup, meLive?.progress ?? 0) : null;

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <MapCanvas
        style={{ flex: 1 }}
        routes={routes}
        markers={markers}
        fitTo={fitTo}
        bottomInset={panelH}
        topInset={topH}
        onMarkerPress={(m) => {
          if (!liveGroup) return;
          if (liveGroup.participants.some((p) => p.id === m.id)) setSelectedId((cur) => (cur === m.id ? null : m.id));
        }}
      />

      {/* Top overlay */}
      <View pointerEvents="box-none" onLayout={(e) => setTopH(e.nativeEvent.layout.height + insets.top + t.spacing.sm)} style={{ position: 'absolute', top: insets.top + t.spacing.sm, left: t.spacing.md, right: t.spacing.md, gap: t.spacing.sm }}>
        {liveGroup && nav.canGoBack() ? <IconButton icon="chevron-back" filled onPress={() => nav.goBack()} accessibilityLabel="Go back" style={{ alignSelf: 'flex-start' }} /> : null}
        {liveGroup ? (
          <PressableScale
            onPress={() => nav.push('GroupLiveMap', { groupId: liveGroup.id })}
            scaleTo={0.98}
            accessibilityLabel={`Open live map for ${liveGroup.name}`}
            style={[{ borderRadius: t.radius.lg, backgroundColor: t.colors.elevated, borderWidth: 1, borderColor: t.colors.border, padding: t.spacing.md }, t.shadow.floating]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm + 2 }}>
              <ActivityIcon type={liveGroup.activityType} size={22} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <LivePill />
                  <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
                    {liveGroup.name}
                  </Text>
                </View>
                <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: 2 }}>
                  {liveGroup.participants.length} riders on the map · {liveGroup.startName} → {liveGroup.destinationName}
                </Text>
              </View>
              <Icon name="expand-outline" size={18} color="textMuted" />
            </View>
            {separated ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: t.spacing.sm + 2, padding: t.spacing.sm, borderRadius: t.radius.sm, backgroundColor: t.colors.dangerSoft }}>
                <Icon name="git-branch-outline" size={15} color="danger" />
                <Text variant="caption" color="danger" style={{ flex: 1 }} numberOfLines={1}>
                  {firstName(separated.user.name)} is separated from the group · tap to respond
                </Text>
              </View>
            ) : null}
          </PressableScale>
        ) : (
          <View style={[{ borderRadius: t.radius.lg, backgroundColor: t.colors.elevated, borderWidth: 1, borderColor: t.colors.border, paddingHorizontal: t.spacing.md, paddingVertical: t.spacing.sm + 2, flexDirection: 'row', alignItems: 'center', gap: 10 }, t.shadow.floating]}>
            {nav.canGoBack() ? <IconButton icon="chevron-back" onPress={() => nav.goBack()} accessibilityLabel="Go back" style={{ marginLeft: -8 }} /> : null}
            <View style={{ flex: 1 }}>
              <Text variant="h3">Live Map</Text>
              <Text variant="caption" color="textSecondary" numberOfLines={1}>
                {upcoming.length > 0 ? `${upcoming.length} upcoming ride${upcoming.length === 1 ? '' : 's'} planned` : 'No live ride right now'}
              </Text>
            </View>
            <IconButton icon="people-outline" filled onPress={() => nav.push('GroupList')} accessibilityLabel="All groups" />
            <IconButton icon="add" background={t.colors.primary} color={t.colors.onPrimary} onPress={() => nav.push('GroupCreate')} accessibilityLabel="Create group ride" />
          </View>
        )}

        {recording ? (
          <PressableScale
            onPress={() => nav.push('LiveTracking')}
            haptic
            accessibilityLabel="Open your recording"
            style={[{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, height: 40, paddingHorizontal: t.spacing.md, borderRadius: t.radius.pill, backgroundColor: t.colors.danger }, t.shadow.card]}
          >
            <Icon name="radio-button-on" size={14} color="onPrimary" />
            <Text variant="label" color="onPrimary" tabular>
              Recording · {formatClock(recordingElapsed)}
            </Text>
            <Icon name="chevron-forward" size={13} color="onPrimary" />
          </PressableScale>
        ) : null}
      </View>

      {/* Bottom panel */}
      <View
        onLayout={(e) => setPanelH(e.nativeEvent.layout.height)}
        style={[
          { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: t.colors.surface, borderTopLeftRadius: t.radius.xl, borderTopRightRadius: t.radius.xl, borderTopWidth: 1, borderColor: t.colors.border, paddingTop: t.spacing.md, paddingBottom: t.spacing.md },
          t.shadow.floating,
        ]}
      >
        {liveGroup ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.spacing.lg, marginBottom: 6, gap: t.spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Text variant="title">Riders</Text>
                {next ? (
                  <Text variant="caption" color="textSecondary" numberOfLines={1}>
                    Next: {next.name} · {formatDistance(next.distanceKm, 1)} km
                  </Text>
                ) : null}
              </View>
              {isLiveMode ? null : <SimulatedBadge />}
            </View>
            <ParticipantStrip
              group={liveGroup}
              live={live}
              selectedId={selectedId}
              onSelect={(p) => nav.push('ParticipantDetail', { groupId: liveGroup.id, participantId: p.id })}
            />
            <View style={{ flexDirection: 'row', gap: t.spacing.sm, paddingHorizontal: t.spacing.lg, marginTop: t.spacing.md }}>
              <Button label="Open full live map" icon="map" onPress={() => nav.push('GroupLiveMap', { groupId: liveGroup.id })} style={{ flex: 1 }} />
              <Button label="Group" icon="people-outline" variant="secondary" onPress={() => nav.push('GroupDashboard', { groupId: liveGroup.id })} />
            </View>
          </>
        ) : (
          <View style={{ paddingHorizontal: t.spacing.lg }}>
            <Text variant="title">Ride together, see everyone</Text>
            <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
              When a group ride you are part of goes live, every rider appears here on a shared map.
            </Text>
            <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.md }}>
              <Button label="Create group ride" icon="add" onPress={() => nav.push('GroupCreate')} style={{ flex: 1 }} />
              <Button label="Browse" icon="search" variant="secondary" onPress={() => nav.push('GroupList')} />
            </View>
          </View>
        )}

        {(upcoming.length > 0 || discoverLive.length > 0) ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: t.spacing.lg, marginTop: t.spacing.md, marginBottom: t.spacing.xs }}>
              <Text variant="micro" color="textMuted">
                {discoverLive.length > 0 ? 'Upcoming and live rides' : 'Your upcoming rides'}
              </Text>
              <PressableScale onPress={() => nav.push('GroupList')} accessibilityRole="button" accessibilityLabel="All groups" style={{ flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 40, paddingLeft: t.spacing.sm }}>
                <Text variant="label" color="accent">
                  All groups
                </Text>
                <Icon name="chevron-forward" size={13} color="accent" />
              </PressableScale>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.sm + 2 }}>
              {[...upcoming, ...discoverLive].map((g) => (
                <PressableScale
                  key={g.id}
                  onPress={() => nav.push('GroupDashboard', { groupId: g.id })}
                  scaleTo={0.97}
                  accessibilityLabel={`Open ${g.name}`}
                  style={{ width: 216, padding: t.spacing.md, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <ActivityIcon type={g.activityType} size={16} />
                    <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
                      {g.name}
                    </Text>
                    {g.status === 'live' ? <LivePill /> : null}
                  </View>
                  <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: 3 }}>
                    {g.status === 'live' ? `${g.startName} → ${g.destinationName}` : formatDateTime(g.scheduledAt)}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
                    <AvatarStack users={g.participants.map((p) => p.user)} size={22} max={4} />
                    <Text variant="caption" color="textMuted">
                      {formatDistance(g.distanceKm, 0)} km
                    </Text>
                  </View>
                </PressableScale>
              ))}
              <PressableScale
                onPress={() => nav.push('GroupCreate')}
                scaleTo={0.97}
                accessibilityLabel="Create group ride"
                style={{ width: 120, padding: t.spacing.md, borderRadius: t.radius.md, borderWidth: 1.5, borderColor: t.colors.borderStrong, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              >
                <Icon name="add-circle-outline" size={22} color="accent" />
                <Text variant="caption" color="textSecondary" align="center">
                  Create group ride
                </Text>
              </PressableScale>
            </ScrollView>
          </>
        ) : null}
      </View>
    </View>
  );
}
