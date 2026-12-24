/**
 * Data hooks used by screens. Each one reads catalogue data through the `api`
 * abstraction (TanStack Query) and layers the user's local changes from the
 * zustand stores on top. Screens never import mock data directly.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { isLiveMode } from '../config/runtime';
import { api } from '../services';
import { adsApi } from '../services/http/ads';
import { fetchAllPages } from '../services/http/activities';
import { mapsApi } from '../services/http/maps';
import { socialApi } from '../services/http/social';
import { adToStory, mapAd, mapPosts, mapUsers } from '../services/http/socialDto';
import { usersApi } from '../services/http/users';
import type { GroupLiveState } from '../services/sim/groupSim';
import { applyActivityOverrides, useActivityStore } from '../stores/activityStore';
import { toSummary, useAuthStore, getMyId, isMe } from '../stores/authStore';
import { resolveGroup, useGroupStore } from '../stores/groupStore';
import { useMessageStore } from '../stores/messageStore';
import { useNotificationStore } from '../stores/notificationStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useSocialStore } from '../stores/socialStore';
import type {
  Activity,
  ActivityType,
  AppNotification,
  Comment,
  ContentCategory,
  Conversation,
  Group,
  LatLng,
  Message,
  Post,
  User,
} from '../types/models';

const newestFirst = <T extends { createdAt: string }>(list: T[]) =>
  [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

const EMPTY: never[] = [];

/* ───────────────────────── Feed ───────────────────────── */

function useVisiblePosts(posts: Post[] | undefined): Post[] {
  const blocked = useSettingsStore((s) => s.blockedUserIds);
  return useMemo(() => (posts ?? EMPTY).filter((p) => !blocked.includes(p.author.id)), [posts, blocked]);
}

export function useHomeFeed() {
  const q = useQuery({ queryKey: ['feed', 'home'], queryFn: api.feed.home });
  const myPosts = useSocialStore((s) => s.myPosts);
  const visible = useVisiblePosts(q.data);
  const posts = useMemo(() => newestFirst([...myPosts, ...visible]), [myPosts, visible]);
  return { posts, isLoading: q.isLoading, refetch: q.refetch, isRefetching: q.isRefetching };
}

export function useStories() {
  const q = useQuery({ queryKey: ['feed', 'stories'], queryFn: api.feed.stories });
  return { stories: q.data ?? EMPTY, isLoading: q.isLoading };
}

export function useExplore(category: ContentCategory | 'all' = 'all') {
  const q = useQuery({ queryKey: ['feed', 'explore', category], queryFn: () => api.feed.explore(category) });
  return { posts: useVisiblePosts(q.data), isLoading: q.isLoading };
}

export function useReels() {
  const q = useQuery({ queryKey: ['feed', 'reels'], queryFn: api.feed.reels });
  const visible = useVisiblePosts(q.data);
  // A locked exclusive reel has no video to play; it appears (locked) in feeds and grids, not in the player.
  const reels = useMemo(() => visible.filter((p) => !p.locked), [visible]);
  return { reels, isLoading: q.isLoading };
}

export function usePost(id: string) {
  const mine = useSocialStore((s) => s.myPosts.find((p) => p.id === id));
  const q = useQuery({ queryKey: ['post', id], queryFn: async () => (await api.feed.post(id)) ?? null, enabled: !mine && !!id });
  return { post: mine ?? q.data ?? undefined, isLoading: !mine && q.isLoading };
}

/** `enabled: false` for a locked exclusive post: its comments are for subscribers and are not requested. */
export function useComments(postId: string, enabled = true) {
  const q = useQuery({ queryKey: ['comments', postId], queryFn: () => api.feed.comments(postId), enabled });
  const mine = useSocialStore((s) => s.myComments);
  const comments: Comment[] = useMemo(
    () =>
      [...(q.data ?? EMPTY), ...mine.filter((c) => c.postId === postId && !(q.data ?? EMPTY).some((s) => s.id === c.id))].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      ),
    [q.data, mine, postId],
  );
  return { comments, isLoading: q.isLoading };
}

export function useUserPosts(userId: string) {
  const q = useQuery({ queryKey: ['posts', 'user', userId], queryFn: () => api.feed.byUser(userId) });
  const myPosts = useSocialStore((s) => s.myPosts);
  const posts = useMemo(
    () => (isMe(userId) ? newestFirst([...myPosts, ...(q.data ?? EMPTY)]) : (q.data ?? EMPTY)),
    [q.data, myPosts, userId],
  );
  return { posts, isLoading: q.isLoading };
}

export function useSavedPosts() {
  // Demo: saved posts are picked out of the demo feed. Live: the server keeps the list.
  const q = useQuery<Post[]>({
    queryKey: isLiveMode ? ['feed', 'saved'] : ['feed', 'home'],
    queryFn: isLiveMode ? async () => mapPosts(await fetchAllPages((cursor) => socialApi.saved({ cursor, limit: 50 }))) : api.feed.home,
  });
  const saved = useSocialStore((s) => s.saved);
  const myPosts = useSocialStore((s) => s.myPosts);
  const posts = useMemo(
    () => (isLiveMode ? (q.data ?? EMPTY).filter((p) => saved[p.id] !== false) : [...myPosts, ...(q.data ?? EMPTY)].filter((p) => saved[p.id])),
    [q.data, saved, myPosts],
  );
  return { posts, isLoading: q.isLoading };
}

export function useHashtagPosts(tag: string) {
  const q = useQuery({ queryKey: ['posts', 'tag', tag], queryFn: () => api.feed.byHashtag(tag) });
  return { posts: useVisiblePosts(q.data), isLoading: q.isLoading };
}

export function useHashtags() {
  const q = useQuery({ queryKey: ['hashtags'], queryFn: api.feed.hashtags });
  return { hashtags: q.data ?? EMPTY, isLoading: q.isLoading };
}

export function useSearch(query: string) {
  const term = query.trim();
  const users = useQuery({ queryKey: ['search', 'users', term], queryFn: () => api.users.search(term), enabled: term.length > 0 });
  const posts = useQuery({ queryKey: ['search', 'posts', term], queryFn: () => api.feed.search(term), enabled: term.length > 0 });
  const tags = useHashtags();
  const hashtags = useMemo(
    () => (term ? tags.hashtags.filter((h) => h.tag.includes(term.replace('#', '').toLowerCase())) : EMPTY),
    [tags.hashtags, term],
  );
  return {
    users: users.data ?? EMPTY,
    posts: posts.data ?? EMPTY,
    hashtags,
    isLoading: term.length > 0 && (users.isLoading || posts.isLoading),
  };
}

/* ───────────────────────── Users ───────────────────────── */

export function useUser(id: string): { user: User | undefined; isLoading: boolean } {
  const me = useAuthStore((s) => s.me);
  const q = useQuery({ queryKey: ['user', id], queryFn: async () => (await api.users.get(id)) ?? null, enabled: !isMe(id) && !!id });
  return isMe(id) ? { user: me, isLoading: false } : { user: q.data ?? undefined, isLoading: q.isLoading };
}

export function useUsers() {
  const q = useQuery({ queryKey: ['users'], queryFn: api.users.list });
  const users = useMemo(() => (q.data ?? EMPTY).filter((u) => !isMe(u.id)), [q.data]);
  return { users, isLoading: q.isLoading };
}

export function useSuggestedUsers() {
  const q = useQuery({ queryKey: ['users', 'suggested'], queryFn: api.users.suggested });
  return { users: q.data ?? EMPTY, isLoading: q.isLoading };
}

export function useFollowers(userId: string) {
  const q = useQuery({ queryKey: ['followers', userId], queryFn: () => api.users.followers(userId) });
  return { users: q.data ?? EMPTY, isLoading: q.isLoading };
}

export function useFollowingList(userId: string) {
  const q = useQuery({ queryKey: ['following', userId], queryFn: () => api.users.following(userId) });
  const all = useQuery({ queryKey: ['users'], queryFn: api.users.list, enabled: !isLiveMode });
  const following = useSocialStore((s) => s.following);
  const users = useMemo(() => {
    if (!isMe(userId)) return q.data ?? EMPTY;
    // For the signed-in user the list reflects live follow / unfollow actions.
    if (isLiveMode) return (q.data ?? EMPTY).filter((u) => following[u.id] !== false);
    return (all.data ?? EMPTY).filter((u) => following[u.id]);
  }, [q.data, all.data, following, userId]);
  return { users, isLoading: q.isLoading || (!isLiveMode && all.isLoading) };
}

/** People the signed-in user has blocked. */
export function useBlockedUsers() {
  const { users } = useUsers();
  const blockedIds = useSettingsStore((s) => s.blockedUserIds);
  const q = useQuery({
    queryKey: ['blocks'],
    queryFn: async () => mapUsers(await fetchAllPages((cursor) => usersApi.blocks({ cursor, limit: 50 }), 10)),
    enabled: isLiveMode,
  });
  const blocked = useMemo(() => (isLiveMode ? (q.data ?? EMPTY) : users).filter((u) => blockedIds.includes(u.id)), [q.data, users, blockedIds]);
  return { users: blocked, isLoading: isLiveMode && q.isLoading };
}

/** People matching a name or username who are not blocked yet (Settings → Blocked users). */
export function useBlockCandidates(query: string) {
  const term = query.trim();
  const { users } = useUsers();
  const blockedIds = useSettingsStore((s) => s.blockedUserIds);
  const q = useQuery({ queryKey: ['search', 'users', term], queryFn: () => api.users.search(term), enabled: isLiveMode && term.length > 0 });
  return useMemo(() => {
    if (!term) return EMPTY as User[];
    const lower = term.toLowerCase();
    const pool = isLiveMode ? (q.data ?? EMPTY) : users.filter((u) => u.name.toLowerCase().includes(lower) || u.username.toLowerCase().includes(lower));
    return pool.filter((u) => !blockedIds.includes(u.id) && !isMe(u.id)).slice(0, 6);
  }, [term, q.data, users, blockedIds]);
}

/** Live mode: places hidden from every route other people see. Only ever returned to their owner. */
export function usePrivacyZones() {
  const q = useQuery({ queryKey: ['privacyZones'], queryFn: async () => (await usersApi.zones()).items, enabled: isLiveMode });
  return { zones: q.data ?? EMPTY, isLoading: isLiveMode && q.isLoading, refetch: q.refetch };
}

/* ───────────────────────── Sponsored content (live mode) ───────────────────────── */

/**
 * Ads for the home feed. Only the home feed and the story viewer ever ask for
 * ads; tracking, maps, live rides and emergency screens never do. Demo mode
 * shows none.
 */
export function useFeedAds() {
  const q = useQuery({
    queryKey: ['ads', 'homeFeed'],
    queryFn: async () => (await adsApi.next('homeFeed', 3)).items.map(mapAd),
    enabled: isLiveMode,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return q.data ?? EMPTY;
}

/** One sponsored story to show between people's stories, already labelled. */
export function useStoryAd() {
  const q = useQuery({
    queryKey: ['ads', 'story'],
    queryFn: async () => {
      const ad = (await adsApi.next('story', 1)).items[0];
      return (ad && adToStory(mapAd(ad))) ?? null;
    },
    enabled: isLiveMode,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return q.data ?? undefined;
}

/* ───────────────────────── Activities ───────────────────────── */

export function useActivity(id: string) {
  const local = useActivityStore((s) => s.recorded.find((a) => a.id === id));
  const overrides = useActivityStore((s) => s.visibilityOverrides);
  // A recording made on this phone is first known by its device id; once uploaded it lives under the server's id.
  const realId = useActivityStore((s) => s.serverIds[id] ?? id);
  const q = useQuery({ queryKey: ['activity', realId], queryFn: async () => (await api.activities.get(realId)) ?? null, enabled: !local && !!realId });
  const activity = useMemo(() => {
    const a = local ?? q.data;
    return a ? applyActivityOverrides(a, overrides) : undefined;
  }, [local, q.data, overrides]);
  return { activity, isLoading: !local && q.isLoading };
}

export function useUserActivities(userId: string) {
  const q = useQuery({ queryKey: ['activities', 'user', userId], queryFn: () => api.activities.byUser(userId) });
  const recorded = useActivityStore((s) => s.recorded);
  const overrides = useActivityStore((s) => s.visibilityOverrides);
  const deleted = useActivityStore((s) => s.deletedIds);
  const activities: Activity[] = useMemo(() => {
    const fromServer = q.data ?? EMPTY;
    const known = new Set(fromServer.map((a) => a.id));
    const list = [...recorded.filter((a) => a.user.id === userId && !known.has(a.id)), ...fromServer]
      .filter((a) => !deleted[a.id])
      .map((a) => applyActivityOverrides(a, overrides))
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
    // Other people's private / followers-only activities are never shown.
    return isMe(userId) ? list : list.filter((a) => a.visibility === 'public');
  }, [q.data, recorded, overrides, deleted, userId]);
  return { activities, isLoading: q.isLoading };
}

export const useMyActivities = () => useUserActivities(getMyId());

export function usePublicActivities() {
  const q = useQuery({ queryKey: ['activities', 'public'], queryFn: api.activities.publicFeed });
  return { activities: q.data ?? EMPTY, isLoading: q.isLoading };
}

export function usePersonalRecords() {
  const q = useQuery({ queryKey: ['records', getMyId()], queryFn: () => api.activities.records(getMyId()) });
  return { records: q.data ?? EMPTY, isLoading: q.isLoading };
}

/* ───────────────────────── Groups ───────────────────────── */

function useGroupSlice() {
  return useGroupStore(
    useShallow((s) => ({
      membership: s.membership,
      handledRequests: s.handledRequests,
      removed: s.removed,
      statusOverrides: s.statusOverrides,
      completions: s.completions,
    })),
  );
}

export function useGroups() {
  const q = useQuery({ queryKey: ['groups'], queryFn: api.groups.list });
  const created = useGroupStore((s) => s.created);
  const slice = useGroupSlice();
  const me = useAuthStore((s) => s.me);
  const groups: Group[] = useMemo(() => {
    const meSummary = toSummary(me);
    return [...created, ...(q.data ?? EMPTY)].map((g) => resolveGroup(g, slice, meSummary));
  }, [q.data, created, slice, me]);
  return { groups, isLoading: q.isLoading };
}

export function useGroup(id: string) {
  const { groups, isLoading } = useGroups();
  // Live mode: lists carry a simplified route, so an open ride loads its full detail.
  const detail = useQuery({ queryKey: ['group', id], queryFn: async () => (await api.groups.get(id)) ?? null, enabled: isLiveMode && !!id });
  const slice = useGroupSlice();
  const me = useAuthStore((s) => s.me);
  const group = useMemo(() => {
    if (isLiveMode && detail.data) return resolveGroup(detail.data, slice, toSummary(me));
    return groups.find((g) => g.id === id);
  }, [groups, id, detail.data, slice, me]);
  return { group, isLoading: isLoading || (isLiveMode && detail.isLoading && !group) };
}

/** Groups the signed-in user organises or has joined. */
export function useMyGroups() {
  const { groups, isLoading } = useGroups();
  const mine = useMemo(() => groups.filter((g) => g.participants.some((p) => isMe(p.user.id))), [groups]);
  return { groups: mine, isLoading };
}

/**
 * Runs the local live-tracking simulation for a group while the calling screen
 * is mounted and returns the current simulated state.
 */
export function useGroupLive(group: Group | undefined): GroupLiveState | undefined {
  const id = group?.id;
  const isLive = group?.status === 'live';
  useEffect(() => {
    if (!group || !isLive) return;
    useGroupStore.getState().startLive(group);
    return () => useGroupStore.getState().stopLive(group.id);
    // Restart only when the group or its roster changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isLive, group?.participants.length]);
  return useGroupStore((s) => (id ? s.live[id] : undefined));
}

/* ───────────────────────── Messages ───────────────────────── */

export function useConversations() {
  const q = useQuery({ queryKey: ['conversations'], queryFn: api.messages.conversations });
  const { sent, read, muted, requests, created } = useMessageStore(
    useShallow((s) => ({ sent: s.sent, read: s.read, muted: s.muted, requests: s.requests, created: s.created })),
  );
  const blocked = useSettingsStore((s) => s.blockedUserIds);
  const all: Conversation[] = useMemo(() => {
    const list = [...created, ...(q.data ?? EMPTY)]
      .filter((c) => requests[c.id] !== 'declined')
      .filter((c) => c.kind !== 'direct' || !c.participants.some((p) => blocked.includes(p.id)))
      .map((c) => {
        const mine = sent[c.id];
        const lastMine = mine?.[mine.length - 1];
        const lastMessage =
          lastMine && new Date(lastMine.createdAt) >= new Date(c.lastMessage.createdAt) ? lastMine : c.lastMessage;
        return {
          ...c,
          lastMessage,
          unreadCount: read[c.id] ? 0 : c.unreadCount,
          muted: muted[c.id] ?? c.muted,
          isRequest: c.isRequest && requests[c.id] !== 'accepted',
        };
      });
    return list.sort((a, b) => new Date(b.lastMessage.createdAt).getTime() - new Date(a.lastMessage.createdAt).getTime());
  }, [q.data, created, sent, read, muted, requests, blocked]);
  // Conversations not created on the server yet (live mode placeholders) are reachable by id but not listed.
  const inbox = useMemo(() => all.filter((c) => !c.isRequest && !c.id.startsWith('pending:')), [all]);
  const requestList = useMemo(() => all.filter((c) => c.isRequest), [all]);
  return { conversations: inbox, requests: requestList, all, isLoading: q.isLoading };
}

export function useConversation(id: string) {
  const { all, isLoading } = useConversations();
  return { conversation: useMemo(() => all.find((c) => c.id === id), [all, id]), isLoading };
}

export function useThread(conversationId: string) {
  const q = useQuery({ queryKey: ['thread', conversationId], queryFn: () => api.messages.thread(conversationId) });
  const mine = useMessageStore((s) => s.sent[conversationId]);
  const messages: Message[] = useMemo(
    () =>
      // A message already confirmed by the server replaces its still-pending local copy.
      [...(q.data ?? EMPTY), ...(mine ?? EMPTY).filter((m) => !m.clientId || !(q.data ?? EMPTY).some((s) => s.clientId === m.clientId))].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      ),
    [q.data, mine],
  );
  return { messages, isLoading: q.isLoading };
}

export function useUnreadMessageCount() {
  const { conversations } = useConversations();
  return useMemo(() => conversations.reduce((n, c) => n + (c.muted ? 0 : c.unreadCount), 0), [conversations]);
}

/* ───────────────────────── Notifications ───────────────────────── */

export function useNotifications() {
  const q = useQuery({ queryKey: ['notifications'], queryFn: api.notifications.list });
  const readIds = useNotificationStore((s) => s.readIds);
  const local = useNotificationStore((s) => s.local);
  const prefs = useSettingsStore((s) => s.notificationPrefs);
  const notifications: AppNotification[] = useMemo(
    () =>
      newestFirst([...local, ...(q.data ?? EMPTY).map((n) => ({ ...n, read: n.read || !!readIds[n.id] }))]).filter(
        (n) => prefs[n.type] !== false,
      ),
    [q.data, local, readIds, prefs],
  );
  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);
  return { notifications, unreadCount, isLoading: q.isLoading };
}

/**
 * Live mode: road route for a solo trip (start → destination), for offline maps.
 * Falls back to null on any error; the caller then uses the straight line.
 */
export function useTripRoute(start: LatLng | null, destination: LatLng | null, type: ActivityType) {
  const key = start && destination ? [start.latitude.toFixed(3), start.longitude.toFixed(3), destination.latitude.toFixed(4), destination.longitude.toFixed(4), type] : null;
  return useQuery({
    queryKey: ['tripRoute', key],
    enabled: isLiveMode && !!key,
    staleTime: 60 * 60_000,
    retry: false,
    queryFn: async () => {
      try {
        return (await mapsApi.route(start!, destination!, type)).path;
      } catch {
        return null;
      }
    },
  });
}
