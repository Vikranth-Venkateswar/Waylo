import React from 'react';
import { ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import { Avatar, Button, Icon, PressableScale, Text, UserName, type MapMarker, type MapRoute } from '../../../components';
import type { GroupLiveState } from '../../../services/sim/groupSim';
import { useTheme, type Theme } from '../../../theme';
import type { Checkpoint, Group, JoinRequest, Participant, ParticipantLive, ParticipantStatus } from '../../../types/models';
import { participantStatusLabels, timeAgo } from '../../../utils/format';
import { getMyId, isMe } from '../../../stores/authStore';

/**
 * The signed-in user's participant id in a ride. Demo rides use `p_<userId>`;
 * live rides use the id the server assigned to the membership.
 */
export function myParticipantId(group?: Pick<Group, 'participants' | 'myMembership'> | null): string {
  return group?.participants.find((p) => isMe(p.user.id))?.id ?? group?.myMembership?.participantId ?? `p_${getMyId()}`;
}

export function statusColor(t: Theme, status: ParticipantStatus): string {
  switch (status) {
    case 'riding':
      return t.colors.success;
    case 'stopped':
      return t.colors.warning;
    case 'separated':
    case 'emergency':
      return t.colors.danger;
    case 'arrived':
      return t.colors.info;
    case 'ready':
      return t.colors.accent;
    default:
      return t.colors.textMuted;
  }
}

export const firstName = (name: string) => name.split(' ')[0];

/** "12s ago" style label for a simulated location fix. */
export const lastUpdateLabel = (sec: number) => (sec <= 1 ? 'just now' : sec < 90 ? `${sec}s ago` : `${Math.round(sec / 60)} min ago`);

export function formatElapsedTicks(tick: number): string {
  const m = Math.floor(tick / 60);
  const s = tick % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** The checkpoint ahead of a rider and how far away it is. */
export function nextCheckpoint(group: Group, progress: number): { checkpoint: Checkpoint | null; name: string; distanceKm: number } {
  const doneKm = progress * group.distanceKm;
  const ahead = group.checkpoints.filter((c) => c.distanceKm > doneKm + 0.05).sort((a, b) => a.distanceKm - b.distanceKm)[0];
  if (ahead) return { checkpoint: ahead, name: ahead.name, distanceKm: Math.max(0, ahead.distanceKm - doneKm) };
  return { checkpoint: null, name: group.destinationName, distanceKm: Math.max(0, group.distanceKm - doneKm) };
}

/** Planned route line for a group. */
export function groupRoute(group: Group, t: Theme, opts: { dimmed?: boolean } = {}): MapRoute {
  return { id: `route_${group.id}`, coords: group.route, color: t.activityColors[group.activityType], width: opts.dimmed ? 3.5 : 4.5, opacity: opts.dimmed ? 0.75 : 1 };
}

/** Start, destination and checkpoint markers for a group. */
export function groupStaticMarkers(group: Group, opts: { labels?: boolean } = {}): MapMarker[] {
  const labels = opts.labels ?? true;
  return [
    { id: `start_${group.id}`, coord: group.startCoord, kind: 'start', label: labels ? group.startName : undefined },
    ...group.checkpoints.map<MapMarker>((c, i) => ({
      id: `cp_${c.id}`,
      coord: c.coord,
      kind: 'checkpoint',
      index: i + 1,
      label: labels ? c.name : undefined,
    })),
    { id: `end_${group.id}`, coord: group.destinationCoord, kind: 'end', label: labels ? group.destinationName : undefined },
  ];
}

/** One marker per rider from the simulated live state. */
export function participantMarkers(group: Group, live: GroupLiveState | undefined, t: Theme, selectedId?: string | null, labels = true): MapMarker[] {
  if (!live) return [];
  return live.participants
    .map<MapMarker | null>((lp) => {
      const p = group.participants.find((x) => x.id === lp.participantId);
      if (!p) return null;
      const mine = p.id === myParticipantId(group);
      return {
        id: p.id,
        coord: lp.coord,
        kind: 'participant',
        name: p.user.name,
        label: labels ? (mine ? 'You' : firstName(p.user.name)) : undefined,
        color: mine && lp.status === 'riding' ? t.colors.accent : statusColor(t, lp.status),
        selected: selectedId === p.id,
        faded: lp.status === 'offline',
      };
    })
    .filter((m): m is MapMarker => m !== null);
}

export function StatusPill({ status, style }: { status: ParticipantStatus; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const c = statusColor(t, status);
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: c + '26', alignSelf: 'flex-start' }, style]}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c }} />
      <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 11, color: c }}>{participantStatusLabels[status]}</Text>
    </View>
  );
}

/** Live mode: the rider's own opt-in switch for sharing their location with this ride. Reflects the server's state. */
export function SharingToggle({ sharing, busy, onToggle }: { sharing: boolean; busy?: boolean; onToggle: () => void }) {
  const t = useTheme();
  return (
    <PressableScale
      onPress={onToggle}
      disabled={busy}
      haptic
      accessibilityRole="switch"
      accessibilityState={{ checked: sharing, busy: !!busy }}
      accessibilityLabel={sharing ? 'Sharing your location with this ride. Tap to stop.' : 'Share your location with this ride'}
      style={{ height: 40, paddingHorizontal: 12, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 6, opacity: busy ? 0.6 : 1, backgroundColor: sharing ? t.colors.accent : t.colors.surfaceAlt, borderWidth: 1, borderColor: sharing ? t.colors.accent : t.colors.border }}
    >
      <Icon name={sharing ? 'navigate' : 'navigate-outline'} size={15} color={sharing ? '#FFFFFF' : 'textSecondary'} />
      <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 12.5, color: sharing ? '#FFFFFF' : t.colors.textSecondary }}>{sharing ? 'Sharing' : 'Share location'}</Text>
    </PressableScale>
  );
}

/** Pulsing "LIVE" pill. */
export function LivePill({ label = 'LIVE' }: { label?: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: t.colors.danger }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' }} />
      <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 10.5, letterSpacing: 0.6, color: '#FFFFFF' }}>{label}</Text>
    </View>
  );
}

/** Horizontal strip of riders with status rings. */
export function ParticipantStrip({
  group,
  live,
  selectedId,
  onSelect,
  style,
}: {
  group: Group;
  live: GroupLiveState | undefined;
  selectedId?: string | null;
  onSelect: (p: Participant) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[{ flexGrow: 0 }, style]} contentContainerStyle={{ paddingHorizontal: 12, gap: 6 }}>
      {group.participants.map((p) => {
        const lp = live?.participants.find((l) => l.participantId === p.id);
        const status = lp?.status ?? p.status;
        const selected = selectedId === p.id;
        return (
          <PressableScale
            key={p.id}
            onPress={() => onSelect(p)}
            scaleTo={0.94}
            accessibilityLabel={`${p.user.name}, ${participantStatusLabels[status]}`}
            style={{ alignItems: 'center', width: 58, paddingVertical: 6, borderRadius: 14, backgroundColor: selected ? t.colors.surfaceAlt : 'transparent' }}
          >
            <Avatar user={p.user} size={40} dot={statusColor(t, status)} />
            <Text numberOfLines={1} style={{ fontFamily: t.fonts.bodyMedium, fontSize: 10.5, color: selected ? t.colors.text : t.colors.textSecondary, marginTop: 4 }}>
              {p.id === myParticipantId(group) ? 'You' : firstName(p.user.name)}
            </Text>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

/** Pending join request with approve / reject. */
export function JoinRequestRow({ request, onAnswer, onOpenProfile }: { request: JoinRequest; onAnswer: (a: 'approved' | 'rejected') => void; onOpenProfile: () => void }) {
  const t = useTheme();
  return (
    <View style={{ paddingVertical: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar user={request.user} size={42} onPress={onOpenProfile} />
        <View style={{ flex: 1 }}>
          <UserName user={request.user} variant="title" />
          <Text variant="caption" color="textMuted">
            @{request.user.username} · {timeAgo(request.requestedAt)} ago
          </Text>
        </View>
      </View>
      {request.message ? (
        <View style={{ marginTop: 8, padding: 10, borderRadius: t.radius.sm, backgroundColor: t.colors.surfaceAlt }}>
          <Text variant="bodySm" color="textSecondary">
            “{request.message}”
          </Text>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
        <Button label="Approve" icon="checkmark" size="sm" onPress={() => onAnswer('approved')} style={{ flex: 1 }} />
        <Button label="Reject" icon="close" size="sm" variant="secondary" onPress={() => onAnswer('rejected')} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

/** Icon + label + value line used in info cards. */
export function InfoLine({ icon, label, value }: { icon: React.ComponentProps<typeof Icon>['name']; label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 }}>
      <Icon name={icon} size={16} color="textMuted" />
      <Text variant="bodySm" color="textSecondary" style={{ width: 92 }}>
        {label}
      </Text>
      <Text variant="bodyMedium" style={{ flex: 1 }} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

export function findLive(live: GroupLiveState | undefined, participantId: string): ParticipantLive | undefined {
  return live?.participants.find((l) => l.participantId === participantId);
}
