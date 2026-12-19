import React, { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import {
  Avatar,
  Badge,
  Button,
  Chip,
  ChipRow,
  EmptyState,
  FollowButton,
  Header,
  Icon,
  LoadingState,
  MediaView,
  PressableScale,
  Screen,
  Text,
  type IconName,
} from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useGroup, useNotifications } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { myRoleIn, useGroupStore } from '../../stores/groupStore';
import { useNotificationStore } from '../../stores/notificationStore';
import { useSocialStore } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme, type ThemeColors } from '../../theme';
import type { AppNotification, NotificationType } from '../../types/models';
import { timeAgo } from '../../utils/format';

type Filter = 'all' | 'social' | 'groups' | 'activity' | 'bookings';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'social', label: 'Social' },
  { value: 'groups', label: 'Groups' },
  { value: 'activity', label: 'Activity' },
  { value: 'bookings', label: 'Bookings' },
];

const CATEGORY: Record<NotificationType, Exclude<Filter, 'all'>> = {
  follow: 'social',
  followRequest: 'social',
  like: 'social',
  comment: 'social',
  mention: 'social',
  message: 'social',
  groupInvite: 'groups',
  joinRequest: 'groups',
  groupUpdate: 'groups',
  separation: 'groups',
  emergencyDemo: 'groups',
  emergency: 'groups',
  system: 'activity',
  activityComplete: 'activity',
  booking: 'bookings',
  order: 'bookings',
};

const META: Record<NotificationType, { icon: IconName; fg: keyof ThemeColors; bg: keyof ThemeColors }> = {
  follow: { icon: 'person-add', fg: 'info', bg: 'infoSoft' },
  followRequest: { icon: 'person-circle', fg: 'info', bg: 'infoSoft' },
  like: { icon: 'heart', fg: 'danger', bg: 'dangerSoft' },
  comment: { icon: 'chatbubble', fg: 'accent', bg: 'accentSoft' },
  mention: { icon: 'at', fg: 'accent', bg: 'accentSoft' },
  message: { icon: 'paper-plane', fg: 'info', bg: 'infoSoft' },
  groupInvite: { icon: 'people', fg: 'success', bg: 'successSoft' },
  joinRequest: { icon: 'enter', fg: 'warning', bg: 'warningSoft' },
  groupUpdate: { icon: 'radio', fg: 'success', bg: 'successSoft' },
  separation: { icon: 'git-branch', fg: 'warning', bg: 'warningSoft' },
  emergencyDemo: { icon: 'medkit', fg: 'danger', bg: 'dangerSoft' },
  emergency: { icon: 'medkit', fg: 'danger', bg: 'dangerSoft' },
  system: { icon: 'information-circle', fg: 'info', bg: 'infoSoft' },
  activityComplete: { icon: 'flag', fg: 'success', bg: 'successSoft' },
  booking: { icon: 'calendar', fg: 'accent', bg: 'accentSoft' },
  order: { icon: 'cube', fg: 'warning', bg: 'warningSoft' },
};

type Row = { kind: 'header'; id: string; title: string } | { kind: 'item'; id: string; n: AppNotification };

/** Join / View actions for a group invitation. */
function InviteActions({ groupId, onView }: { groupId: string; onView: () => void }) {
  const { group } = useGroup(groupId);
  const membership = useGroupStore((s) => s.membership);
  const requestToJoin = useGroupStore((s) => s.requestToJoin);
  if (!group) return null;
  const role = myRoleIn(group, membership);
  const joined = role === 'member' || role === 'organiser';
  const invitedMe = group.myMembership?.status === 'invited';
  const joinsNow = invitedMe || (group.visibility === 'public' && !isLiveMode);
  return (
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
      <Button
        label={joined ? 'Joined' : role === 'requested' ? 'Requested' : invitedMe ? 'Accept' : 'Join'}
        size="sm"
        icon={joined ? 'checkmark' : undefined}
        variant={joined || role === 'requested' ? 'secondary' : 'primary'}
        disabled={joined || role === 'requested' || group.status === 'completed' || group.status === 'cancelled'}
        onPress={() => {
          requestToJoin(group);
          toast(joinsNow ? `You joined ${group.name}` : `Request sent to join ${group.name}`, 'success');
        }}
      />
      <Button label="View" size="sm" variant="outline" onPress={onView} />
    </View>
  );
}

function FollowRequestActions({ userId, name }: { userId: string; name: string }) {
  const handled = useSocialStore((s) => s.handledFollowRequests[userId]);
  const answer = useSocialStore((s) => s.answerFollowRequest);
  if (handled) {
    return (
      <Text variant="caption" color="textMuted" style={{ marginTop: 8 }}>
        {handled === 'accepted' ? 'Request accepted' : 'Request declined'}
      </Text>
    );
  }
  return (
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
      <Button
        label="Accept"
        size="sm"
        onPress={() => {
          answer(userId, 'accepted');
          toast(`${name} now follows you`, 'success');
        }}
      />
      <Button
        label="Decline"
        size="sm"
        variant="secondary"
        onPress={() => {
          answer(userId, 'declined');
          toast('Follow request declined');
        }}
      />
    </View>
  );
}

export function NotificationsScreen({ navigation }: ScreenProps<'Notifications'>) {
  const t = useTheme();
  const { notifications, unreadCount, isLoading } = useNotifications();
  const markRead = useNotificationStore((s) => s.markRead);
  const markAllRead = useNotificationStore((s) => s.markAllRead);
  const [filter, setFilter] = useState<Filter>('all');

  const rows = useMemo<Row[]>(() => {
    const list = filter === 'all' ? notifications : notifications.filter((n) => CATEGORY[n.type] === filter);
    const fresh = list.filter((n) => !n.read);
    const earlier = list.filter((n) => n.read);
    const out: Row[] = [];
    if (fresh.length > 0) {
      out.push({ kind: 'header', id: 'h_new', title: 'New' });
      fresh.forEach((n) => out.push({ kind: 'item', id: n.id, n }));
    }
    if (earlier.length > 0) {
      out.push({ kind: 'header', id: 'h_earlier', title: 'Earlier' });
      earlier.forEach((n) => out.push({ kind: 'item', id: n.id, n }));
    }
    return out;
  }, [notifications, filter]);

  const open = (n: AppNotification) => {
    markRead(n.id);
    const target = n.target;
    switch (target.kind) {
      case 'post':
        return navigation.navigate('PostDetail', { postId: target.postId });
      case 'user':
        return navigation.navigate('UserProfile', { userId: target.userId });
      case 'group':
        return navigation.navigate('GroupDashboard', { groupId: target.groupId });
      case 'groupMap':
        return navigation.navigate('GroupLiveMap', { groupId: target.groupId });
      case 'activity':
        return navigation.navigate('ActivityDetail', { activityId: target.activityId });
      case 'chat':
        return navigation.navigate('Chat', { conversationId: target.conversationId });
      case 'messageRequests':
        return navigation.navigate('MessageRequests');
      case 'booking':
        return navigation.navigate('BookingDetail', { bookingId: target.bookingId });
      case 'gearOrder':
        return navigation.navigate('GearOrderDetail', { orderId: target.orderId });
      case 'myBookings':
        return navigation.navigate('MyBookings', { tab: target.tab });
    }
  };

  return (
    <Screen>
      <Header
        title="Notifications"
        subtitle={unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
        actions={[{ icon: 'settings-outline', label: 'Notification settings', onPress: () => navigation.navigate('NotificationSettings') }]}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <ChipRow style={{ flex: 1 }}>
          {FILTERS.map((f) => (
            <Chip key={f.value} label={f.label} size="sm" selected={filter === f.value} onPress={() => setFilter(f.value)} />
          ))}
        </ChipRow>
        {unreadCount > 0 ? (
          <PressableScale
            onPress={() => {
              markAllRead(notifications.map((n) => n.id));
              toast('All notifications marked as read');
            }}
            hitSlop={8}
            accessibilityLabel="Mark all as read"
            style={{ paddingHorizontal: t.spacing.lg, height: 30, justifyContent: 'center' }}
          >
            <Text variant="label" color="accent">
              Mark all read
            </Text>
          </PressableScale>
        ) : null}
      </View>

      {isLoading ? (
        <LoadingState />
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={rows}
          keyExtractor={(r) => r.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 32, paddingTop: 6 }}
          ListEmptyComponent={
            <EmptyState
              icon="notifications-outline"
              title="Nothing here yet"
              message={filter === 'all' ? 'Likes, comments, group updates and safety alerts will show up here.' : 'No notifications in this category.'}
              action={filter === 'all' ? 'Notification settings' : 'Show all'}
              onAction={() => (filter === 'all' ? navigation.navigate('NotificationSettings') : setFilter('all'))}
            />
          }
          renderItem={({ item }) => {
            if (item.kind === 'header') {
              return (
                <Text variant="micro" color="textMuted" style={{ paddingHorizontal: t.spacing.lg, marginTop: 14, marginBottom: 4 }}>
                  {item.title}
                </Text>
              );
            }
            const n = item.n;
            const meta = META[n.type];
            return (
              <PressableScale
                onPress={() => open(n)}
                scaleTo={0.99}
                accessibilityLabel={n.text}
                style={{
                  flexDirection: 'row',
                  gap: 12,
                  paddingHorizontal: t.spacing.lg,
                  paddingVertical: 12,
                  backgroundColor: n.read ? 'transparent' : t.colors.surface,
                }}
              >
                <View style={{ width: 46, height: 46 }}>
                  {n.actor ? (
                    <>
                      <Avatar user={n.actor} size={44} />
                      <View
                        style={{
                          position: 'absolute',
                          right: -4,
                          bottom: -2,
                          width: 22,
                          height: 22,
                          borderRadius: 11,
                          backgroundColor: t.colors[meta.fg],
                          borderWidth: 2,
                          borderColor: n.read ? t.colors.bg : t.colors.surface,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Icon name={meta.icon} size={11} color="#FFFFFF" />
                      </View>
                    </>
                  ) : (
                    <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.colors[meta.bg], alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={meta.icon} size={20} color={meta.fg} />
                    </View>
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  {n.type === 'emergencyDemo' ? <Badge label="Demo · no real alert" tone="danger" icon="flask-outline" style={{ marginBottom: 5 }} /> : null}
                  {n.type === 'emergency' ? <Badge label="Emergency alert" tone="danger" icon="warning-outline" style={{ marginBottom: 5 }} /> : null}
                  {n.type === 'separation' ? <Badge label={isLiveMode ? 'Safety' : 'Safety · simulated'} tone="warning" icon="warning-outline" style={{ marginBottom: 5 }} /> : null}
                  <Text variant="bodySm" color="text" style={{ lineHeight: 19 }}>
                    {n.text}{' '}
                    <Text variant="bodySm" color="textMuted">
                      {timeAgo(n.createdAt)}
                    </Text>
                  </Text>
                  {n.type === 'followRequest' && n.actor ? <FollowRequestActions userId={n.actor.id} name={n.actor.name} /> : null}
                  {n.type === 'groupInvite' && n.target.kind === 'group' ? <InviteActions groupId={n.target.groupId} onView={() => open(n)} /> : null}
                  {n.type === 'joinRequest' ? (
                    <View style={{ marginTop: 10 }}>
                      <Button label="Review request" size="sm" variant="secondary" icon="people-outline" onPress={() => open(n)} />
                    </View>
                  ) : null}
                  {n.type === 'separation' ? (
                    <View style={{ marginTop: 10 }}>
                      <Button label="Open live map" size="sm" variant="secondary" icon="map-outline" onPress={() => open(n)} />
                    </View>
                  ) : null}
                </View>
                {n.type === 'follow' && n.actor ? (
                  <View style={{ justifyContent: 'center' }}>
                    <FollowButton user={n.actor} />
                  </View>
                ) : n.preview ? (
                  <MediaView media={n.preview} radius={8} showVideoBadge={false} style={{ width: 46, height: 46 }} />
                ) : null}
                {!n.read ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.accent, alignSelf: 'center' }} /> : null}
              </PressableScale>
            );
          }}
        />
      )}
    </Screen>
  );
}
