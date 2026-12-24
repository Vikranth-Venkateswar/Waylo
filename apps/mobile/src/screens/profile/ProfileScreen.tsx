import { useRoute } from '@react-navigation/native';
import React, { useMemo, useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { FlatList, Linking, ScrollView, Share, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ACTIVITY_ICONS,
  ActionSheet,
  ReportSheet,
  ActivityBadge,
  ActivityCard,
  Avatar,
  Banner,
  Button,
  Card,
  EmptyState,
  FollowButton,
  Icon,
  IconButton,
  LiveBadge,
  LoadingState,
  MapCanvas,
  MediaView,
  PostTile,
  PressableScale,
  SegmentedControl,
  SubscribeButton,
  SubscriptionStatus,
  Tabs,
  Text,
  UserName,
  VISIBILITY_ICONS,
  type MapMarker,
  type MapRoute,
  routeLabel,
} from '../../components';
import { isLiveMode } from '../../config/runtime';
import { BRAND } from '../../constants/brand';
import { useActiveLive } from '../../hooks/live';
import { useConversations, useUser, useUserActivities, useUserPosts } from '../../hooks/queries';
import { useAppNavigation } from '../../navigation/types';
import { useActivityStore } from '../../stores/activityStore';
import { toSummary, getMyId, isMe } from '../../stores/authStore';
import { useMessageStore } from '../../stores/messageStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useIsFollowing } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { Activity, ActivityTotal, Post, Visibility } from '../../types/models';
import { totalsByType } from '../../utils/analytics';
import {
  activityLabels,
  formatCount,
  formatDayDate,
  formatDistance,
  formatDuration,
  formatNumber,
  visibilityLabels,
} from '../../utils/format';
import { downsample } from '../../utils/geo';

type ContentTab = 'posts' | 'reels' | 'photos' | 'activities';
type ActivityView = 'cards' | 'map' | 'timeline';

type Row =
  | { kind: 'grid'; key: string; posts: Post[] }
  | { kind: 'activity'; key: string; activity: Activity }
  | { kind: 'block'; key: string };

const GAP = 2;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const VISIBILITIES: Visibility[] = ['public', 'followers', 'private'];
const VISIBILITY_HINTS: Record<Visibility, string> = {
  public: 'Anyone can see the route, stops and stats',
  followers: 'Only people who follow you',
  private: 'Hidden from your profile and feed',
};

/** Opens a profile website in the browser; bare domains get https. */
function openWebsite(raw: string) {
  const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  Linking.openURL(url).catch(() => toast('Could not open this link', 'danger'));
}

function Count({ value, label, onPress }: { value: string; label: string; onPress?: () => void }) {
  const body = (
    <>
      <Text variant="stat" tabular>
        {value}
      </Text>
      <Text variant="caption" color="textSecondary">
        {label}
      </Text>
    </>
  );
  return onPress ? (
    <PressableScale onPress={onPress} hitSlop={8} accessibilityLabel={`${value} ${label}`} style={{ alignItems: 'center', minWidth: 72 }}>
      {body}
    </PressableScale>
  ) : (
    <View style={{ alignItems: 'center', minWidth: 72 }}>{body}</View>
  );
}

function IdentityTile({ total, wide }: { total: ActivityTotal; wide?: number }) {
  const t = useTheme();
  return (
    <View style={[{ width: wide ?? 142, padding: 14, borderRadius: t.radius.lg, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.dark ? t.colors.border : t.colors.cardBorder, overflow: 'hidden' }, t.dark ? null : t.shadow.card]}>
      <View style={{ position: 'absolute', right: -28, top: -28, width: 90, height: 90, borderRadius: 45, backgroundColor: t.activityColors[total.type], opacity: t.dark ? 0.16 : 0.12 }} />
      <ActivityBadge type={total.type} size={36} />
      <Text variant="stat" tabular style={{ marginTop: 10 }}>
        {formatNumber(total.distanceKm)}
        <Text variant="caption" color="textSecondary">
          {' '}
          km
        </Text>
      </Text>
      <Text variant="caption" color="textSecondary" numberOfLines={1}>
        {wide ? `${activityLabels[total.type]} · ` : ''}
        {total.count} {total.count === 1 ? 'activity' : 'activities'}
      </Text>
    </View>
  );
}

function Timeline({ activities }: { activities: Activity[] }) {
  const t = useTheme();
  const nav = useAppNavigation();
  const groups = useMemo(() => {
    const out: { label: string; items: Activity[] }[] = [];
    for (const a of activities) {
      const d = new Date(a.startedAt);
      const label = `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(a);
      else out.push({ label, items: [a] });
    }
    return out;
  }, [activities]);

  return (
    <View style={{ paddingHorizontal: t.spacing.lg }}>
      {groups.map((g) => (
        <View key={g.label} style={{ marginBottom: t.spacing.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: t.spacing.sm, marginBottom: t.spacing.sm }}>
            <Text variant="h3" numberOfLines={1} style={{ flexShrink: 1 }}>
              {g.label}
            </Text>
            <Text variant="caption" color="textMuted">
              {g.items.length} · {formatDistance(g.items.reduce((s, a) => s + a.stats.distanceKm, 0), 0)} km
            </Text>
          </View>
          <Card padded={false} style={{ paddingHorizontal: t.spacing.md, paddingVertical: t.spacing.xs }}>
          {g.items.map((a, i) => (
            <PressableScale
              key={a.id}
              scaleTo={0.99}
              onPress={() => nav.push('ActivityDetail', { activityId: a.id })}
              accessibilityRole="button"
              accessibilityLabel={`${a.title}, ${formatDayDate(a.startedAt)}, ${visibilityLabels[a.visibility]}`}
              style={{ flexDirection: 'row', gap: t.spacing.md }}
            >
              <View style={{ alignItems: 'center', width: 16 }}>
                <View style={{ width: 2, height: 14, backgroundColor: i === 0 ? 'transparent' : t.colors.border }} />
                <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: t.activityColors[a.type], borderWidth: 2.5, borderColor: t.colors.surface }} />
                <View style={{ width: 2, flex: 1, backgroundColor: i === g.items.length - 1 ? 'transparent' : t.colors.border }} />
              </View>
              <View style={{ flex: 1, paddingVertical: t.spacing.sm }}>
                <Text variant="caption" color="textMuted">
                  {formatDayDate(a.startedAt)}
                </Text>
                <Text variant="title" numberOfLines={1}>
                  {a.title}
                </Text>
                {routeLabel(a.startName, a.endName) ? (
                  <Text variant="bodySm" color="textSecondary" numberOfLines={1}>
                    {routeLabel(a.startName, a.endName)}
                  </Text>
                ) : null}
                <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: 2 }}>
                  {formatDistance(a.stats.distanceKm)} km · {formatDuration(a.stats.movingSec)} moving
                  {a.stats.stopCount > 0 ? ` · ${a.stats.stopCount} stop${a.stats.stopCount === 1 ? '' : 's'}` : ''}
                </Text>
              </View>
              <View style={{ justifyContent: 'center' }}>
                <Icon name={VISIBILITY_ICONS[a.visibility]} size={14} color="textMuted" />
              </View>
            </PressableScale>
          ))}
          </Card>
        </View>
      ))}
    </View>
  );
}

export function ProfileScreen() {
  const t = useTheme();
  const nav = useAppNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const userId = (route.params as { userId?: string } | undefined)?.userId ?? getMyId();
  const isStack = route.name === 'UserProfile';
  const isOwn = isMe(userId);

  const { user, isLoading } = useUser(userId);
  const { posts } = useUserPosts(userId);
  const { activities } = useUserActivities(userId);
  const { all: conversations } = useConversations();
  const following = useIsFollowing(userId);
  const { session: liveSession, isLive } = useActiveLive(userId);
  const showStats = useSettingsStore((s) => s.privacy.showActivityStatsOnProfile);
  const privateAccount = useSettingsStore((s) => s.privacy.privateAccount);
  const blocked = useSettingsStore((s) => s.blockedUserIds.includes(userId));
  const blockUser = useSettingsStore((s) => s.blockUser);
  const unblockUser = useSettingsStore((s) => s.unblockUser);
  const startDirect = useMessageStore((s) => s.startDirect);
  const setVisibility = useActivityStore((s) => s.setVisibility);

  const [tab, setTab] = useState<ContentTab>('posts');
  const [view, setView] = useState<ActivityView>('cards');
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState(false);
  const [visibilityFor, setVisibilityFor] = useState<Activity | null>(null);

  const tile = (width - GAP * 2) / 3;
  const locked = !!user && !isOwn && user.isPrivate && !following;

  const totals: ActivityTotal[] = useMemo(() => {
    if (!user) return [];
    if (!isOwn) return user.activityTotals;
    const computed = totalsByType(activities);
    return computed.length > 0 ? computed : user.activityTotals;
  }, [user, isOwn, activities]);

  const filtered = useMemo(() => {
    if (tab === 'reels') return posts.filter((p) => p.kind === 'reel' || p.kind === 'video');
    if (tab === 'photos') return posts.filter((p) => p.kind === 'photo' || p.kind === 'carousel');
    return posts;
  }, [posts, tab]);

  const rows: Row[] = useMemo(() => {
    if (locked || blocked) return [];
    if (tab === 'activities') {
      if (activities.length === 0) return [];
      if (view === 'cards') return activities.map((a) => ({ kind: 'activity' as const, key: a.id, activity: a }));
      return [{ kind: 'block' as const, key: view }];
    }
    const out: Row[] = [];
    for (let i = 0; i < filtered.length; i += 3) out.push({ kind: 'grid', key: `g${tab}${i}`, posts: filtered.slice(i, i + 3) });
    return out;
  }, [locked, blocked, tab, view, activities, filtered]);

  const mapData = useMemo(() => {
    const shown = activities.filter((a) => a.visibility === 'public').slice(0, 24);
    const routes: MapRoute[] = shown.map((a) => ({ id: a.id, coords: downsample(a.route, 60), color: t.activityColors[a.type], width: 3.5, opacity: 0.9 }));
    const seen = new Set<string>();
    const markers: MapMarker[] = [];
    for (const a of shown) {
      // One marker per distinct start point / type so stacked routes stay tappable.
      const key = `${a.type}${a.route[0].latitude.toFixed(2)}${a.route[0].longitude.toFixed(2)}${a.endName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      markers.push({ id: a.id, coord: a.route[a.route.length - 1], kind: 'stop', icon: ACTIVITY_ICONS[a.type], color: t.activityColors[a.type], label: a.endName });
    }
    return { routes, markers, count: shown.length };
  }, [activities, t.activityColors]);

  if (isLoading || !user) {
    return (
      <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: insets.top }}>
        {isLoading ? <LoadingState /> : <EmptyState icon="person-outline" title="Profile not found" message="This account may have been removed." action={isStack ? 'Go back' : undefined} onAction={() => nav.goBack()} />}
      </View>
    );
  }

  const shareProfile = () => Share.share({ message: `Follow @${user.username} on ${BRAND.name}` }).catch(() => undefined);
  const openMessage = () => {
    const id = startDirect(toSummary(user), conversations);
    nav.push('Chat', { conversationId: id });
  };
  // Demo data does not include the viewer's own follow; the server's count already does.
  const followerCount = user.followers + (!isLiveMode && !isOwn && following ? 1 : 0);
  const coverH = Math.round(Math.min(190, width * 0.46));
  const isPrivateShown = isOwn ? privateAccount : user.isPrivate;

  const header = (
    <View>
      <View>
        {user.cover ? (
          <MediaView media={user.cover} style={{ width, height: coverH + insets.top * 0.5 }} />
        ) : (
          <LinearGradient colors={t.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width, height: coverH + insets.top * 0.5, overflow: 'hidden' }}>
            <View style={{ position: 'absolute', right: -40, top: -30, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.10)' }} />
            <View style={{ position: 'absolute', left: -60, bottom: -90, width: 220, height: 220, borderRadius: 110, backgroundColor: 'rgba(255,255,255,0.07)' }} />
          </LinearGradient>
        )}
        <View style={{ position: 'absolute', top: insets.top + 6, left: 8, right: 8, flexDirection: 'row', alignItems: 'center' }}>
          {isStack ? <IconButton icon="chevron-back" onPress={() => nav.goBack()} accessibilityLabel="Go back" background="rgba(0,0,0,0.45)" color="#FFFFFF" /> : null}
          <View style={{ flex: 1 }} />
          {isOwn ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <IconButton icon="bookmark-outline" onPress={() => nav.navigate('SavedPosts')} accessibilityLabel="Saved posts" background="rgba(0,0,0,0.45)" color="#FFFFFF" />
              <IconButton icon="settings-outline" onPress={() => nav.navigate('Settings')} accessibilityLabel="Settings" background="rgba(0,0,0,0.45)" color="#FFFFFF" />
            </View>
          ) : (
            <IconButton icon="ellipsis-horizontal" onPress={() => setMenu(true)} accessibilityLabel="More options" background="rgba(0,0,0,0.45)" color="#FFFFFF" />
          )}
        </View>
      </View>

      <View style={{ paddingHorizontal: t.spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: -42 }}>
          <View style={{ borderRadius: (92 + 8) / 2, borderWidth: 4, borderColor: t.colors.bg, backgroundColor: t.colors.bg }}>
            <Avatar user={user} size={92} ring={isLive ? 'live' : undefined} />
          </View>
          <View style={{ flexDirection: 'row', flex: 1, justifyContent: 'space-evenly', marginLeft: 8, paddingBottom: 4 }}>
            <Count value={formatCount(isOwn ? Math.max(user.postCount, posts.length) : user.postCount)} label="Posts" />
            <Count value={formatCount(followerCount)} label="Followers" onPress={locked ? undefined : () => nav.push('FollowList', { userId, tab: 'followers' })} />
            <Count value={formatCount(user.following)} label="Following" onPress={locked ? undefined : () => nav.push('FollowList', { userId, tab: 'following' })} />
          </View>
        </View>

        <View style={{ marginTop: t.spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
            <UserName user={user} variant="h2" />
            {isPrivateShown ? <Icon name="lock-closed" size={14} color="textMuted" /> : null}
          </View>
          <Text variant="bodySm" color="textSecondary">
            @{user.username}
            {user.isCreator ? ' · Creator' : ''}
          </Text>
          {user.bio ? <Text style={{ marginTop: t.spacing.sm }}>{user.bio}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: t.spacing.xs, marginTop: t.spacing.sm }}>
            {user.location ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon name="location-outline" size={13} color="textMuted" />
                <Text variant="bodySm" color="textSecondary">
                  {user.location}
                </Text>
              </View>
            ) : null}
            {user.vehicle ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon name="speedometer-outline" size={13} color="textMuted" />
                <Text variant="bodySm" color="textSecondary">
                  {user.vehicle}
                </Text>
              </View>
            ) : null}
            {user.website ? (
              <PressableScale onPress={() => openWebsite(user.website!)} accessibilityRole="link" hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' }}>
                <Icon name="link-outline" size={13} color="info" />
                <Text variant="bodySm" color="info" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {user.website}
                </Text>
              </PressableScale>
            ) : null}
          </View>
        </View>

        {!blocked && !locked && isLive && liveSession ? (
          <PressableScale
            onPress={() => nav.navigate(isOwn ? 'LiveHost' : 'LiveViewer', { sessionId: liveSession.id })}
            accessibilityLabel={isOwn ? 'You are live. Open your broadcast' : `${user.name} is live. Watch now`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, marginTop: t.spacing.md, padding: t.spacing.md, borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}
          >
            <LiveBadge size="sm" />
            <Text variant="bodySm" numberOfLines={1} style={{ flex: 1 }}>
              {liveSession.title || (isOwn ? 'You are live' : `${user.name.split(' ')[0]} is live now`)}
            </Text>
            <Text variant="bodySm" color="accent">
              {isOwn ? 'Open' : 'Watch'}
            </Text>
          </PressableScale>
        ) : null}

        <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.lg }}>
          {isOwn ? (
            <>
              <Button label="Edit profile" variant="secondary" icon="create-outline" onPress={() => nav.navigate('EditProfile')} style={{ flex: 1 }} />
              <Button label="Share profile" variant="secondary" icon="share-outline" onPress={shareProfile} style={{ flex: 1 }} />
            </>
          ) : blocked ? (
            <Button label="Unblock" variant="outline" full onPress={() => { unblockUser(userId); toast(`${user.name} unblocked`); }} style={{ flex: 1 }} />
          ) : (
            <>
              <View style={{ flex: 1 }}>
                <FollowButton user={user} size="md" full />
              </View>
              <Button label="Message" variant="secondary" icon="chatbubble-outline" onPress={openMessage} style={{ flex: 1 }} />
            </>
          )}
        </View>
        {isOwn && isLiveMode ? (
          <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.sm }}>
            <Button label="My bookings" variant="outline" icon="calendar-outline" onPress={() => nav.navigate('MyBookings')} style={{ flex: 1 }} />
            {user.isCreator ? <Button label="Creator hub" variant="outline" icon="wallet-outline" onPress={() => nav.navigate('CreatorHub')} style={{ flex: 1 }} /> : null}
          </View>
        ) : null}
        {!isOwn && !blocked ? (
          <>
            <SubscribeButton userId={userId} userName={user.name} full style={{ marginTop: t.spacing.sm }} />
            <SubscriptionStatus userId={userId} style={{ marginTop: 8 }} />
          </>
        ) : null}
      </View>

      {!locked && !blocked ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: t.spacing.lg, marginTop: t.spacing.xxl, marginBottom: t.spacing.md }}>
            <Text variant="h3">Activity stats</Text>
            {isOwn ? (
              <PressableScale onPress={() => nav.navigate('PrivacySettings')} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Activity stats ${showStats ? 'visible on profile' : 'hidden from others'}. Open privacy settings`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon name={showStats ? 'earth' : 'eye-off-outline'} size={13} color="textMuted" />
                <Text variant="caption" color="textSecondary">
                  {showStats ? 'Visible on profile' : 'Hidden from others'}
                </Text>
              </PressableScale>
            ) : null}
          </View>
          {totals.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.sm }}>
              {totals.map((tt) => (
                <IdentityTile key={tt.type} total={tt} wide={totals.length === 1 ? width - t.spacing.lg * 2 : undefined} />
              ))}
            </ScrollView>
          ) : (
            <Text variant="bodySm" color="textSecondary" style={{ paddingHorizontal: t.spacing.lg }}>
              No tracked activities yet.
            </Text>
          )}
          {isOwn && !showStats ? (
            <Banner
              tone="neutral"
              icon="eye-off-outline"
              text="Only you can see these totals. Other people will not see activity statistics on your profile."
              action="Change in privacy settings"
              onAction={() => nav.navigate('PrivacySettings')}
              style={{ marginHorizontal: t.spacing.lg, marginTop: t.spacing.md }}
            />
          ) : null}

          <Tabs<ContentTab>
            value={tab}
            onChange={setTab}
            style={{ marginTop: t.spacing.xl }}
            options={[
              { value: 'posts', icon: 'grid-outline' },
              { value: 'reels', icon: 'play-circle-outline' },
              { value: 'photos', icon: 'image-outline' },
              { value: 'activities', icon: 'navigate-outline' },
            ]}
          />
          {tab === 'activities' ? (
            <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.lg, paddingBottom: 4 }}>
              <SegmentedControl<ActivityView>
                value={view}
                onChange={setView}
                options={[
                  { value: 'cards', label: 'Cards', icon: 'albums-outline' },
                  { value: 'map', label: 'Map', icon: 'map-outline' },
                  { value: 'timeline', label: 'Timeline', icon: 'git-commit-outline' },
                ]}
              />
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.md, marginTop: t.spacing.md }}>
                <Text variant="caption" color="textSecondary" style={{ flex: 1 }}>
                  {isOwn ? `${activities.length} activities · tap a visibility pill to change who can see it` : `${activities.length} public journeys`}
                </Text>
                {isOwn ? (
                  <PressableScale onPress={() => nav.push('ActivityHistory', undefined)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Activity history">
                    <Text variant="label" color="accent">
                      History
                    </Text>
                  </PressableScale>
                ) : null}
              </View>
            </View>
          ) : (
            <View style={{ height: GAP }} />
          )}
        </>
      ) : (
        <View style={{ marginTop: t.spacing.xl, borderTopWidth: 1, borderTopColor: t.colors.border }}>
          {blocked ? (
            <EmptyState icon="ban-outline" title="You blocked this account" message="Unblock to see their posts and journeys again." />
          ) : (
            <EmptyState icon="lock-closed-outline" title="This account is private" message={`Follow @${user.username} to see their posts, reels and journeys.`} />
          )}
        </View>
      )}
    </View>
  );

  const empty =
    locked || blocked ? null : tab === 'activities' ? (
      <EmptyState
        icon="navigate-outline"
        title={isOwn ? 'No activities yet' : 'No public journeys'}
        message={isOwn ? 'Record a ride, run or walk and it will show up here.' : `${user.name.split(' ')[0]} has not shared any journeys publicly.`}
        action={isOwn ? 'Start an activity' : undefined}
        onAction={() => nav.navigate('ActivitySetup')}
      />
    ) : (
      <EmptyState
        icon={tab === 'reels' ? 'play-circle-outline' : 'images-outline'}
        title={tab === 'reels' ? 'No reels yet' : tab === 'photos' ? 'No photos yet' : 'No posts yet'}
        message={isOwn ? 'Share a photo or a completed journey with your followers.' : undefined}
        action={isOwn ? 'Create a post' : undefined}
        onAction={() => nav.navigate('CreatePost')}
      />
    );

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={header}
        ListEmptyComponent={empty ?? undefined}
        contentContainerStyle={{ paddingBottom: (isStack ? insets.bottom : 0) + t.spacing.xxl }}
        renderItem={({ item }) => {
          if (item.kind === 'grid') {
            return (
              <View style={{ flexDirection: 'row', gap: GAP, marginBottom: GAP }}>
                {item.posts.map((p) => (
                  <PostTile key={p.id} post={p} size={tile} />
                ))}
              </View>
            );
          }
          if (item.kind === 'activity') {
            return (
              <ActivityCard
                activity={item.activity}
                showVisibility={isOwn}
                onVisibilityPress={isOwn ? () => setVisibilityFor(item.activity) : undefined}
                style={{ marginHorizontal: t.spacing.lg, marginTop: t.spacing.md }}
              />
            );
          }
          if (view === 'map') {
            return (
              <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md }}>
                <MapCanvas
                  routes={mapData.routes}
                  markers={mapData.markers}
                  radius={t.radius.lg}
                  style={{ height: 420, borderWidth: 1, borderColor: t.colors.border }}
                  onMarkerPress={(m) => nav.push('ActivityDetail', { activityId: m.id })}
                />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6, marginTop: t.spacing.md }}>
                  {totals.map((tt) => (
                    <View key={tt.type} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View style={{ width: 14, height: 4, borderRadius: 2, backgroundColor: t.activityColors[tt.type] }} />
                      <Text variant="caption" color="textSecondary">
                        {activityLabels[tt.type]}
                      </Text>
                    </View>
                  ))}
                </View>
                <Text variant="caption" color="textMuted" style={{ marginTop: t.spacing.sm }}>
                  Showing {mapData.count} public route{mapData.count === 1 ? '' : 's'}. Tap a marker to open the journey.
                  {isOwn ? ' Followers-only and private activities are never drawn here.' : ''}
                </Text>
              </View>
            );
          }
          return (
            <View style={{ paddingTop: t.spacing.lg }}>
              <Timeline activities={activities} />
            </View>
          );
        }}
      />

      <ActionSheet
        visible={menu}
        onClose={() => setMenu(false)}
        title={user.name}
        options={[
          { label: 'Share profile', icon: 'share-outline', onPress: shareProfile },
          { label: 'Send message', icon: 'chatbubble-outline', onPress: openMessage },
          {
            label: 'Report account',
            icon: 'flag-outline',
            danger: true,
            onPress: () => (isLiveMode ? setTimeout(() => setReport(true), 280) : toast('Thanks — this report is a demo and was not sent', 'info')),
          },
          blocked
            ? { label: `Unblock ${user.name}`, icon: 'ban-outline', onPress: () => { unblockUser(userId); toast(`${user.name} unblocked`); } }
            : {
                label: `Block ${user.name}`,
                icon: 'ban-outline',
                danger: true,
                onPress: () => {
                  blockUser(userId);
                  toast(`${user.name} blocked. Manage in Settings → Blocked users.`);
                },
              },
        ]}
      />
      {isLiveMode ? <ReportSheet visible={report} onClose={() => setReport(false)} targetType="user" targetId={userId} title="Report account" /> : null}
      <ActionSheet
        visible={!!visibilityFor}
        onClose={() => setVisibilityFor(null)}
        title="Who can see this activity?"
        subtitle={visibilityFor?.title}
        options={VISIBILITIES.map((v) => ({
          label: visibilityLabels[v],
          subtitle: VISIBILITY_HINTS[v],
          icon: VISIBILITY_ICONS[v],
          selected: visibilityFor?.visibility === v,
          onPress: () => {
            if (visibilityFor) {
              setVisibility(visibilityFor.id, v);
              toast(`Visibility set to ${visibilityLabels[v]}`, 'success');
            }
          },
        }))}
      />
    </View>
  );
}
