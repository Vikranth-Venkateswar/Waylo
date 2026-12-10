import type { Api } from '../api';
import type { User } from '../../types/models';
import { fetchAllPages } from './activities';
import { HttpError } from './client';
import { getMyId } from '../../stores/authStore';
import { socialApi } from './social';
import { usersApi } from './users';
import { mapComments, mapHashtag, mapPosts, mapStories, mapUsers } from './socialDto';

/**
 * Live-mode users and feed sections of the `Api` contract.
 *
 * The screens work on whole lists, so each call loads the first pages (up to
 * the limits below) rather than paging on scroll.
 */
const FEED_LIMIT = 50;

/** Not found, hidden by privacy or a block, or a non-server id: "not there" rather than an error screen. */
async function orNull<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof HttpError && (e.status === 404 || e.status === 403 || e.status === 400)) return null;
    throw e;
  }
}

const dedupe = (list: User[]) => {
  const seen = new Set<string>();
  return list.filter((u) => (seen.has(u.id) ? false : (seen.add(u.id), true)));
};

export const liveUsers: Api['users'] = {
  get: async (id) => {
    const dto = await orNull(usersApi.get(id));
    return dto ? mapUsers([dto])[0] : undefined;
  },
  /** There is no "everyone" list on the server: people you follow plus suggestions. */
  list: async () => {
    const myId = getMyId();
    const [following, suggested] = await Promise.all([
      myId ? orNull(fetchAllPages((cursor) => usersApi.following(myId, { cursor, limit: 50 }))) : null,
      orNull(usersApi.suggested({ limit: 30 })),
    ]);
    return dedupe(mapUsers([...(following ?? []), ...(suggested?.items ?? [])]));
  },
  suggested: async () => mapUsers((await usersApi.suggested({ limit: 12 })).items),
  search: async (query) => mapUsers((await orNull(usersApi.search(query, { limit: 20 })))?.items ?? []),
  followers: async (userId) => mapUsers((await orNull(fetchAllPages((cursor) => usersApi.followers(userId, { cursor, limit: 50 })))) ?? []),
  following: async (userId) => mapUsers((await orNull(fetchAllPages((cursor) => usersApi.following(userId, { cursor, limit: 50 })))) ?? []),
};

export const liveFeed: Api['feed'] = {
  home: async () => mapPosts((await socialApi.home({ limit: FEED_LIMIT })).items),
  stories: async () => mapStories((await socialApi.stories()).items),
  explore: async (category = 'all') => mapPosts((await socialApi.explore(category, { limit: FEED_LIMIT })).items),
  reels: async () => mapPosts((await socialApi.reels({ limit: 30 })).items),
  post: async (id) => {
    const dto = await orNull(socialApi.post(id));
    return dto ? mapPosts([dto])[0] : undefined;
  },
  comments: async (postId) => mapComments((await orNull(fetchAllPages((cursor) => socialApi.comments(postId, { cursor, limit: 50 })))) ?? []),
  byUser: async (userId) => mapPosts((await orNull(fetchAllPages((cursor) => socialApi.byUser(userId, { cursor, limit: 50 }), 2))) ?? []),
  byHashtag: async (tag) => mapPosts((await orNull(socialApi.hashtagPosts(tag, { limit: FEED_LIMIT })))?.items ?? []),
  hashtags: async () => (await socialApi.trendingHashtags(30)).items.map(mapHashtag),
  search: async (query) => mapPosts((await orNull(socialApi.searchPosts(query, { limit: 30 })))?.items ?? []),
};
