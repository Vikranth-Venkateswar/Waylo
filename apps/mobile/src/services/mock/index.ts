import type { Api } from '../api';
import type { User } from '../../types/models';
import { ACTIVITIES, PERSONAL_RECORDS, activityById } from './activities';
import { GROUPS, groupById } from './groups';
import { CONVERSATIONS, MESSAGES } from './messages';
import { NOTIFICATIONS } from './notifications';
import { COMMENTS, HASHTAGS, POSTS, STORIES, postById } from './posts';
import { INITIAL_FOLLOWERS, INITIAL_FOLLOWING, ME_ID, USERS, scene, userById } from './users';

/** Small artificial latency so loading states are exercised like a real network. */
const delay = <T,>(value: T, ms = 140): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), ms));

const byNewest = <T extends { createdAt: string }>(list: T[]) =>
  [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

const match = (text: string, q: string) => text.toLowerCase().includes(q.trim().toLowerCase());

export const mockApi: Api = {
  auth: {
    signIn: async () => delay(userById(ME_ID), 500),
    signUp: async ({ name, username }) => {
      const base = userById(ME_ID);
      const user: User = { ...base, name, username, cover: scene('mountainRoad', 3, { aspect: 16 / 9 }) };
      return delay(user, 600);
    },
  },
  users: {
    get: (id) => delay(USERS.find((u) => u.id === id)),
    list: () => delay(USERS),
    suggested: () => delay(USERS.filter((u) => u.id !== ME_ID && !INITIAL_FOLLOWING.includes(u.id))),
    search: (q) =>
      delay(q.trim() ? USERS.filter((u) => u.id !== ME_ID && (match(u.username, q) || match(u.name, q))) : []),
    followers: (userId) =>
      delay(userId === ME_ID ? INITIAL_FOLLOWERS.map(userById) : USERS.filter((u) => u.id !== userId).slice(0, 7)),
    following: (userId) =>
      delay(userId === ME_ID ? INITIAL_FOLLOWING.map(userById) : USERS.filter((u) => u.id !== userId).slice(3, 9)),
  },
  feed: {
    home: () => delay(byNewest(POSTS)),
    stories: () => delay(STORIES),
    explore: (category = 'all') =>
      delay(
        POSTS.filter((p) => p.author.id !== ME_ID && (category === 'all' || p.category === category)).sort(
          (a, b) => b.likeCount - a.likeCount,
        ),
      ),
    reels: () => delay(POSTS.filter((p) => p.kind === 'reel').sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0))),
    post: (id) => delay(postById(id)),
    comments: (postId) => delay(COMMENTS.filter((c) => c.postId === postId)),
    byUser: (userId) => delay(byNewest(POSTS.filter((p) => p.author.id === userId))),
    byHashtag: (tag) => delay(POSTS.filter((p) => p.hashtags.includes(tag.replace('#', '').toLowerCase()))),
    hashtags: () => delay(HASHTAGS),
    search: (q) =>
      delay(q.trim() ? POSTS.filter((p) => match(p.caption, q) || p.hashtags.some((t) => match(t, q)) || match(p.location ?? '', q)) : []),
  },
  activities: {
    get: (id) => delay(activityById(id)),
    byUser: (userId) =>
      delay(
        ACTIVITIES.filter((a) => a.user.id === userId).sort(
          (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
        ),
      ),
    publicFeed: () =>
      delay(
        ACTIVITIES.filter((a) => a.visibility === 'public' && a.user.id !== ME_ID && !a.groupId).sort(
          (a, b) => b.likeCount - a.likeCount,
        ),
      ),
    records: () => delay(PERSONAL_RECORDS),
  },
  groups: {
    list: () => delay(GROUPS),
    get: (id) => delay(groupById(id)),
  },
  messages: {
    conversations: () =>
      delay(
        [...CONVERSATIONS].sort(
          (a, b) => new Date(b.lastMessage.createdAt).getTime() - new Date(a.lastMessage.createdAt).getTime(),
        ),
      ),
    thread: (conversationId) => delay(MESSAGES.filter((m) => m.conversationId === conversationId)),
  },
  notifications: {
    list: () => delay(byNewest(NOTIFICATIONS)),
  },
};

export { ME_ID, INITIAL_FOLLOWING, INITIAL_FOLLOWERS, userById, summary } from './users';
export { CHENNAI_KODAI_ID } from './activities';
export { LIVE_GROUP_ID, ROUTE_PRESETS, planRouteBetween, toGroupPreview } from './groups';
export { toPreview, buildActivity, densify } from './activityBuilder';
export { ROUTES, PLACES, EAST_COAST, WEST_COAST, HIGHWAYS, type RouteKey, type Waypoint } from './geoData';
