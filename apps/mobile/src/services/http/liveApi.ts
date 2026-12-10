import type { Api } from '../api';
import type { PersonalRecord } from '../../types/models';
import { activitiesApi, fetchAllPages, mapActivity } from './activities';
import { authApi } from './auth';
import { HttpError } from './client';
import { mapUser } from './dto';
import { fetchAllGroups, groupsApi, mapGroup } from './groups';
import { fetchConversations, fetchThread } from './messages';
import { fetchNotifications } from './notifications';
import { liveFeed, liveUsers } from './liveSocial';

/**
 * Live-mode implementation of the `Api` contract.
 *
 * Phase 1 wires accounts and activities to the real API. The social, group,
 * messaging and notification sections are not connected yet: they return
 * empty results (the screens show their normal empty states) and never fall
 * back to demo content. Replace each stub with real calls in phase 2.
 */
const none = async <T,>(): Promise<T[]> => [];
const notFound = async (): Promise<undefined> => undefined;

/** A missing or hidden item is "not there", not an error screen. */
async function orUndefined<T>(p: Promise<T>): Promise<T | undefined> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof HttpError && (e.status === 404 || e.status === 403 || e.status === 400)) return undefined;
    throw e;
  }
}

export const liveApi: Api = {
  auth: {
    signIn: async (input) => mapUser(await authApi.login(input)),
    signUp: async (input) => mapUser(await authApi.register(input)),
  },
  // TODO(phase 2): users, feed, groups, messages, notifications.
  users: liveUsers,
  feed: liveFeed,
  activities: {
    get: async (id) => {
      const dto = await orUndefined(activitiesApi.get(id));
      return dto ? mapActivity(dto) : undefined;
    },
    byUser: async (userId) => (await fetchAllPages((cursor) => activitiesApi.byUser(userId, { cursor }))).map(mapActivity),
    publicFeed: async () => {
      const page = await orUndefined(activitiesApi.feed());
      return (page?.items ?? []).map(mapActivity);
    },
    records: async (userId) => {
      const res = await orUndefined(activitiesApi.records(userId));
      if (!res) return [];
      return Array.isArray(res) ? res : ((res as { items?: PersonalRecord[] }).items ?? []);
    },
  },
  groups: {
    list: fetchAllGroups,
    get: async (id) => {
      const dto = await orUndefined(groupsApi.get(id));
      return dto ? mapGroup(dto) : undefined;
    },
  },
  messages: {
    conversations: fetchConversations,
    // A conversation that has not been created on the server yet (placeholder id) has no history.
    thread: async (conversationId) => (conversationId.startsWith('pending:') ? [] : ((await orUndefined(fetchThread(conversationId))) ?? [])),
  },
  notifications: { list: fetchNotifications },
};
