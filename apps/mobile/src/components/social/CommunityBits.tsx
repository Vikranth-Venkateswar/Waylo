import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useAppNavigation } from '../../navigation/types';
import type { CommunityDto, SponsoredEventDto } from '../../services/http/socialDto';
import { useTheme } from '../../theme';
import type { ActivityType } from '../../types/models';
import { activityLabels, formatCount, formatDate, initialsOf } from '../../utils/format';
import { ListingImage } from '../explore/ExploreBits';
import { PressableScale } from '../ui/Buttons';
import { Badge } from '../ui/Controls';
import { ActivityIcon, Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

const isActivityType = (v: string | undefined): v is ActivityType => !!v && v in activityLabels;

export function communityMeta(c: CommunityDto): string {
  const parts = [`${formatCount(c.memberCount)} member${c.memberCount === 1 ? '' : 's'}`];
  if (isActivityType(c.activityType)) parts.push(activityLabels[c.activityType]);
  if (c.isPrivate) parts.push('Private');
  return parts.join(' · ');
}

export function membershipLabel(c: CommunityDto): string | null {
  if (c.viewer.status === 'member') return c.viewer.role === 'owner' ? 'Owner' : 'Joined';
  if (c.viewer.status === 'pending') return 'Requested';
  return null;
}

/** The community's cover photo, or a tile in its activity colour with its initials. */
export function CommunityCover({ community: c, width, height, radius }: { community: CommunityDto; width: number; height: number; radius: number }) {
  const t = useTheme();
  const uri = c.cover?.uri ?? c.cover?.thumbnailUri;
  if (uri) return <ListingImage uri={uri} width={width} height={height} radius={radius} icon="people-outline" />;
  const base = isActivityType(c.activityType) ? t.activityColors[c.activityType] : t.gradient[0];
  return (
    <LinearGradient colors={[base, t.gradient[1]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width, height, borderRadius: radius, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <View style={{ position: 'absolute', right: -height * 0.3, top: -height * 0.3, width: height, height, borderRadius: height / 2, backgroundColor: 'rgba(255,255,255,0.14)' }} />
      <Text style={{ fontFamily: t.fonts.displayHeavy, fontSize: Math.round(Math.min(width, height) * 0.36), color: '#FFFFFF' }}>{initialsOf(c.name)}</Text>
    </LinearGradient>
  );
}

/** Cover-first community card for horizontal rows. */
export function CommunityCard({ community: c, width, style }: { community: CommunityDto; width: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const nav = useAppNavigation();
  const status = membershipLabel(c);
  return (
    <PressableScale onPress={() => nav.push('CommunityDetail', { ref: c.slug || c.id })} scaleTo={0.98} accessibilityLabel={`Open community ${c.name}`} style={[{ width }, style]}>
      <CommunityCover community={c} width={width} height={Math.round(width * 0.56)} radius={t.radius.md} />
      {status ? <Badge label={status} tone="accent" style={{ position: 'absolute', top: 8, left: 8 }} /> : null}
      <Text variant="label" numberOfLines={1} style={{ marginTop: 8 }}>
        {c.name}
      </Text>
      <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: 1 }}>
        {communityMeta(c)}
      </Text>
    </PressableScale>
  );
}

/** Full-width community row for lists. */
export function CommunityRow({ community: c }: { community: CommunityDto }) {
  const t = useTheme();
  const nav = useAppNavigation();
  const status = membershipLabel(c);
  return (
    <PressableScale onPress={() => nav.push('CommunityDetail', { ref: c.slug || c.id })} scaleTo={0.99} accessibilityLabel={`Open community ${c.name}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
      <CommunityCover community={c} width={64} height={64} radius={t.radius.md} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {isActivityType(c.activityType) ? <ActivityIcon type={c.activityType} size={15} /> : null}
          <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
            {c.name}
          </Text>
        </View>
        <Text variant="caption" color="textSecondary" numberOfLines={1}>
          {communityMeta(c)}
        </Text>
        {c.description ? (
          <Text variant="bodySm" color="textSecondary" numberOfLines={1} style={{ marginTop: 2 }}>
            {c.description}
          </Text>
        ) : null}
      </View>
      {status ? <Badge label={status} tone="accent" /> : <Icon name="chevron-forward" size={16} color="textMuted" />}
    </PressableScale>
  );
}

export const eventKindLabel = (kind: string): string => (kind === 'challenge' ? 'Challenge' : kind === 'ride' ? 'Group ride' : kind === 'event' ? 'Event' : 'Event');

export function eventDates(e: SponsoredEventDto): string {
  const a = formatDate(e.startsAt);
  const b = formatDate(e.endsAt);
  return a === b ? a : `${a} – ${b}`;
}

/** Sponsored challenge / ride / event card. Always carries its sponsor label. */
export function EventCard({ event: e, width, style }: { event: SponsoredEventDto; width: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const nav = useAppNavigation();
  return (
    <PressableScale
      onPress={() => nav.push('EventDetail', { eventId: e.id })}
      scaleTo={0.98}
      accessibilityLabel={`Open ${e.title}`}
      style={[{ width, borderRadius: t.radius.lg, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden' }, style]}
    >
      <ListingImage uri={e.cover?.uri ?? e.cover?.thumbnailUri} width={width} height={Math.round(width * 0.46)} icon="flag-outline" />
      <View style={{ position: 'absolute', top: 8, left: 8, flexDirection: 'row', gap: 6 }}>
        <Badge label={eventKindLabel(e.kind)} tone="accent" />
        {e.me.joined ? <Badge label="Joined" tone="success" icon="checkmark" /> : null}
      </View>
      <View style={{ padding: 12 }}>
        <Text variant="title" numberOfLines={1}>
          {e.title}
        </Text>
        <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: 2 }}>
          {eventDates(e)}
          {e.locationName ? ` · ${e.locationName}` : ''}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
          <Text variant="caption" color="textMuted" numberOfLines={1} style={{ flex: 1 }}>
            {e.label} · {e.sponsor.name}
          </Text>
          <Text variant="caption" color="textSecondary">
            {formatCount(e.participantCount)} joined
          </Text>
        </View>
      </View>
    </PressableScale>
  );
}
