import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isLiveMode } from '../config/runtime';
import { fetchAllPages } from '../services/http/activities';
import { HttpError } from '../services/http/client';
import { isLocalUri, MediaUploadError, uploadLocalFile } from '../services/http/media';
import { postKindFor } from '../services/http/postKind';
import { socialApi } from '../services/http/social';
import { mapComments, mapPosts } from '../services/http/socialDto';
import { usersApi } from '../services/http/users';
import { setViewerSink } from '../services/http/viewerState';
import { INITIAL_FOLLOWING } from '../services/mock';
import { queryClient } from '../services/queryClient';
import type { ActivityPreview, Comment, ContentCategory, Media, Post, User } from '../types/models';
import { uid } from '../utils/format';
import { getMeSummary, getMyId, useAuthStore } from './authStore';
import { applyServerSettings, useSettingsStore } from './settingsStore';
import { STORAGE_KEYS, persistStorage } from './storage';
import { toast } from './toastStore';

/**
 * Interaction layer for social features (likes, saves, follows, comments,
 * posts).
 *
 *  - Demo mode: everything stays on this device, layered over the demo data.
 *  - Live mode: every action updates the screen at once, then calls the API.
 *    A failed call is undone and the person is told. What the server says
 *    about the signed-in user (liked, saved, following, seen) arrives through
 *    the viewer sink at the bottom of this file.
 */
interface CreatePostInput {
  caption: string;
  media: Media[];
  hashtags: string[];
  location?: string;
  category: ContentCategory;
  activity?: ActivityPreview;
  /** Live mode: 'subscribers' publishes exclusive content. */
  audience?: 'public' | 'subscribers';
  /** One vertical video published as a reel rather than a video post. */
  reel?: boolean;
}

interface SocialState {
  /** Live mode: the account this local state belongs to. */
  ownerId: string;
  liked: Record<string, boolean>;
  saved: Record<string, boolean>;
  likedComments: Record<string, boolean>;
  following: Record<string, boolean>;
  /** Follow requests sent to private accounts. */
  requested: Record<string, boolean>;
  /** Incoming follow requests the user has answered. */
  handledFollowRequests: Record<string, 'accepted' | 'declined'>;
  myPosts: Post[];
  myComments: Comment[];
  viewedStories: Record<string, boolean>;
  recentSearches: string[];
  toggleLike: (postId: string) => void;
  toggleSave: (postId: string) => void;
  toggleCommentLike: (commentId: string) => void;
  toggleFollow: (userId: string, isPrivate?: boolean) => void;
  answerFollowRequest: (userId: string, answer: 'accepted' | 'declined') => void;
  /** Removes someone from the signed-in user's followers. */
  removeFollower: (userId: string) => void;
  addComment: (postId: string, text: string, parentId?: string) => Comment;
  /** Demo mode: adds a post that lives on this device. */
  createPost: (input: CreatePostInput) => Post;
  /** Live mode: uploads the photos, then publishes the post. Rejects with a message that is safe to show. */
  publishPost: (input: CreatePostInput & { activityId?: string }) => Promise<Post>;
  /** Live mode: uploads one photo or video and adds it to the signed-in user's story (visible for 24 hours). Rejects with a message that is safe to show. */
  publishStory: (input: { media: Media; caption?: string }) => Promise<void>;
  deletePost: (postId: string) => void;
  markStoryViewed: (storyId: string) => void;
  /** Live mode: tells the server one story item was seen. */
  markStoryItemViewed: (itemId: string) => void;
  addRecentSearch: (query: string) => void;
  clearRecentSearches: () => void;
  reset: () => void;
}

// Demo mode starts with a few followed demo users; a real account starts with what the server says.
const initialFollowing = () => (isLiveMode ? {} : Object.fromEntries(INITIAL_FOLLOWING.map((id) => [id, true])));

/* ───────── Live-mode helpers ───────── */

/** Ids with a request in flight: the server's older answer must not overwrite the newer tap. */
const pending = new Set<string>();
const seenStoryItems = new Set<string>();

export function errorMessage(e: unknown, fallback: string): string {
  if (e instanceof MediaUploadError) return e.message;
  if (e instanceof HttpError) {
    if (e.isNetwork) return 'No connection. Check your internet and try again.';
    if (e.status === 429) return 'Too many requests. Wait a moment and try again.';
    if (e.status >= 400 && e.status < 500 && e.message) return e.message;
  }
  return fallback;
}

const invalidate = (...keys: unknown[][]) => keys.forEach((queryKey) => void queryClient.invalidateQueries({ queryKey }));

const isPost = (v: unknown): v is Post => !!v && typeof v === 'object' && 'caption' in v && 'author' in v && 'id' in v;

/** Applies a change to one post wherever it is cached (feeds, grids, detail). Return null to remove it. */
function patchCachedPost(postId: string, change: (p: Post) => Post | null) {
  for (const query of queryClient.getQueryCache().findAll()) {
    const data = query.state.data;
    if (Array.isArray(data)) {
      if (!data.some((p) => isPost(p) && p.id === postId)) continue;
      queryClient.setQueryData(
        query.queryKey,
        data.flatMap((p) => {
          if (!isPost(p) || p.id !== postId) return [p];
          const next = change(p);
          return next ? [next] : [];
        }),
      );
    } else if (isPost(data) && data.id === postId) {
      queryClient.setQueryData(query.queryKey, change(data));
    }
  }
}

function patchCachedUser(userId: string, change: (u: User) => User) {
  const key = ['user', userId];
  const cached = queryClient.getQueryData<User | null>(key);
  if (cached) queryClient.setQueryData(key, change(cached));
}

const refreshMe = () => void useAuthStore.getState().refreshMe().catch(() => undefined);

export const useSocialStore = create<SocialState>()(
  persist(
    (set, get) => ({
      ownerId: '',
      liked: {},
      saved: {},
      likedComments: {},
      following: initialFollowing(),
      requested: {},
      handledFollowRequests: {},
      myPosts: [],
      myComments: [],
      viewedStories: {},
      recentSearches: isLiveMode ? [] : ['kodaikanal', 'ghat roads', 'meera'],
      toggleLike: (postId) => {
        const next = !get().liked[postId];
        set((s) => ({ liked: { ...s.liked, [postId]: next } }));
        if (!isLiveMode) return;
        pending.add(postId);
        (next ? socialApi.like(postId) : socialApi.unlike(postId))
          .catch((e) => {
            set((s) => ({ liked: { ...s.liked, [postId]: !next } }));
            toast(errorMessage(e, 'Your like could not be saved.'), 'danger');
          })
          .finally(() => pending.delete(postId));
      },
      toggleSave: (postId) => {
        const next = !get().saved[postId];
        set((s) => ({ saved: { ...s.saved, [postId]: next } }));
        if (!isLiveMode) return;
        const key = `save:${postId}`;
        pending.add(key);
        (next ? socialApi.save(postId) : socialApi.unsave(postId))
          .then(() => invalidate(['feed', 'saved']))
          .catch((e) => {
            set((s) => ({ saved: { ...s.saved, [postId]: !next } }));
            toast(errorMessage(e, 'That could not be saved.'), 'danger');
          })
          .finally(() => pending.delete(key));
      },
      toggleCommentLike: (id) => {
        const next = !get().likedComments[id];
        set((s) => ({ likedComments: { ...s.likedComments, [id]: next } }));
        if (!isLiveMode || id.startsWith('tmp_')) return;
        pending.add(id);
        (next ? socialApi.likeComment(id) : socialApi.unlikeComment(id))
          .catch((e) => {
            set((s) => ({ likedComments: { ...s.likedComments, [id]: !next } }));
            toast(errorMessage(e, 'Your like could not be saved.'), 'danger');
          })
          .finally(() => pending.delete(id));
      },
      toggleFollow: (userId, isPrivate) => {
        const before = { following: !!get().following[userId], requested: !!get().requested[userId] };
        set((s) => {
          if (s.following[userId]) return { following: { ...s.following, [userId]: false } };
          if (isPrivate) return { requested: { ...s.requested, [userId]: !s.requested[userId] } };
          return { following: { ...s.following, [userId]: true } };
        });
        if (!isLiveMode) return;
        const undo = before.following || before.requested;
        const key = `follow:${userId}`;
        pending.add(key);
        (undo ? usersApi.unfollow(userId) : usersApi.follow(userId))
          .then((rel) => {
            const nowFollowing = rel.following === 'accepted';
            set((s) => ({
              following: { ...s.following, [userId]: nowFollowing },
              requested: { ...s.requested, [userId]: rel.following === 'pending' },
            }));
            if (nowFollowing !== before.following) {
              patchCachedUser(userId, (u) => ({ ...u, followers: Math.max(0, u.followers + (nowFollowing ? 1 : -1)) }));
              refreshMe();
            }
            invalidate(['following', getMyId()], ['followers', userId], ['feed', 'home'], ['feed', 'stories']);
          })
          .catch((e) => {
            set((s) => ({
              following: { ...s.following, [userId]: before.following },
              requested: { ...s.requested, [userId]: before.requested },
            }));
            toast(errorMessage(e, undo ? 'Could not unfollow. Try again.' : 'Could not follow. Try again.'), 'danger');
          })
          .finally(() => pending.delete(key));
      },
      answerFollowRequest: (userId, answer) => {
        set((s) => ({ handledFollowRequests: { ...s.handledFollowRequests, [userId]: answer } }));
        if (!isLiveMode) return;
        (answer === 'accepted' ? usersApi.acceptFollowRequest(userId) : usersApi.declineFollowRequest(userId))
          .then(() => {
            refreshMe();
            invalidate(['followers', getMyId()], ['followRequests']);
          })
          .catch((e) => {
            // 404: the request was withdrawn or already answered; the row stays as answered.
            if (e instanceof HttpError && e.status === 404) return;
            set((s) => {
              const { [userId]: _undone, ...rest } = s.handledFollowRequests;
              return { handledFollowRequests: rest };
            });
            toast(errorMessage(e, 'That request could not be answered.'), 'danger');
          });
      },
      removeFollower: (userId) => {
        if (!isLiveMode) return;
        usersApi
          .removeFollower(userId)
          .then(() => {
            refreshMe();
            invalidate(['followers', getMyId()]);
          })
          .catch((e) => {
            if (e instanceof HttpError && e.status === 404) return;
            invalidate(['followers', getMyId()]);
            toast(errorMessage(e, 'That follower could not be removed.'), 'danger');
          });
      },
      addComment: (postId, text, parentId) => {
        const comment: Comment = {
          id: uid(isLiveMode ? 'tmp_cm' : 'cm'),
          postId,
          author: getMeSummary(),
          text: text.trim(),
          createdAt: new Date().toISOString(),
          likeCount: 0,
          parentId,
        };
        set((s) => ({ myComments: [...s.myComments, comment] }));
        if (!isLiveMode) return comment;
        const drop = () => set((s) => ({ myComments: s.myComments.filter((c) => c.id !== comment.id) }));
        socialApi
          .addComment(postId, { text: comment.text, parentId })
          .then((dto) => {
            const saved = mapComments([dto])[0];
            // The comment now lives in the cached thread and the cached counts, not in the local list.
            queryClient.setQueryData<Comment[]>(['comments', postId], (list) => [...(list ?? []).filter((c) => c.id !== saved.id), saved]);
            patchCachedPost(postId, (p) => ({ ...p, commentCount: p.commentCount + 1 }));
            drop();
          })
          .catch((e) => {
            drop();
            toast(errorMessage(e, 'Your comment could not be posted.'), 'danger');
          });
        return comment;
      },
      createPost: (input) => {
        const post: Post = {
          id: uid('post'),
          author: getMeSummary(),
          kind: input.activity ? 'activity' : input.media.length > 1 ? 'carousel' : 'photo',
          media: input.media,
          caption: input.caption.trim(),
          hashtags: input.hashtags,
          location: input.location,
          createdAt: new Date().toISOString(),
          likeCount: 0,
          commentCount: 0,
          shareCount: 0,
          category: input.category,
          activity: input.activity,
        };
        set((s) => ({ myPosts: [post, ...s.myPosts] }));
        return post;
      },
      publishPost: async (input) => {
        try {
          const exclusive = input.audience === 'subscribers' && !input.activityId;
          const mediaIds: string[] = [];
          for (const m of input.media) {
            // Exclusive media is stored privately from the first byte; it can never be a public upload.
            if (isLocalUri(m.uri)) mediaIds.push((await uploadLocalFile(m.uri!, exclusive ? 'exclusive' : 'post')).id);
            else if (m.uri) mediaIds.push(m.id); // already on the server (e.g. a photo from the shared activity)
          }
          const kind = postKindFor(input.media.filter((m) => !!m.uri), { activity: !!input.activityId, reel: input.reel });
          const dto = await socialApi.createPost({
            kind,
            mediaIds,
            caption: input.caption.trim(),
            hashtags: input.hashtags,
            location: input.location,
            category: input.category,
            activityId: input.activityId,
            ...(exclusive ? { audience: 'subscribers' as const } : {}),
          });
          const post = mapPosts([dto])[0];
          invalidate(['feed'], ['posts'], ['hashtags']);
          refreshMe();
          return post;
        } catch (e) {
          throw new Error(errorMessage(e, 'Your post could not be shared. Try again.'));
        }
      },
      publishStory: async ({ media, caption }) => {
        try {
          if (!media.uri) throw new MediaUploadError('unsupported', 'Choose a photo or video for your story.');
          const mediaId = isLocalUri(media.uri) ? (await uploadLocalFile(media.uri, 'story')).id : media.id;
          await socialApi.createStory({ mediaId, caption: caption?.trim() || undefined });
          invalidate(['feed', 'stories']);
        } catch (e) {
          throw new Error(errorMessage(e, 'Your story could not be shared. Try again.'));
        }
      },
      deletePost: (postId) => {
        set((s) => ({ myPosts: s.myPosts.filter((p) => p.id !== postId) }));
        if (!isLiveMode) return;
        socialApi
          .deletePost(postId)
          .then(() => {
            patchCachedPost(postId, () => null);
            refreshMe();
          })
          .catch((e) => {
            if (e instanceof HttpError && e.status === 404) return patchCachedPost(postId, () => null);
            toast(errorMessage(e, 'The post could not be deleted.'), 'danger');
          });
      },
      markStoryViewed: (storyId) => set((s) => (s.viewedStories[storyId] ? s : { viewedStories: { ...s.viewedStories, [storyId]: true } })),
      markStoryItemViewed: (itemId) => {
        if (!isLiveMode || seenStoryItems.has(itemId) || itemId.startsWith('ad_')) return;
        seenStoryItems.add(itemId);
        socialApi.viewStory(itemId).catch(() => seenStoryItems.delete(itemId)); // retried the next time it is shown
      },
      addRecentSearch: (query) => {
        const q = query.trim();
        if (!q) return;
        set({ recentSearches: [q, ...get().recentSearches.filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(0, 8) });
      },
      clearRecentSearches: () => set({ recentSearches: [] }),
      reset: () =>
        set({
          liked: {},
          saved: {},
          likedComments: {},
          following: initialFollowing(),
          requested: {},
          handledFollowRequests: {},
          myPosts: [],
          myComments: [],
          viewedStories: {},
          ...(isLiveMode ? { recentSearches: [] } : {}),
        }),
    }),
    { name: STORAGE_KEYS.social, storage: persistStorage },
  ),
);

/** Like / save / comment state for one post, with counts adjusted for local interactions. */
export function usePostInteraction(post: Post) {
  const liked = useSocialStore((s) => !!s.liked[post.id]);
  const saved = useSocialStore((s) => !!s.saved[post.id]);
  const localComments = useSocialStore((s) => s.myComments.filter((c) => c.postId === post.id).length);
  return {
    liked,
    saved,
    likeCount: post.likeCount + (liked ? 1 : 0),
    commentCount: post.commentCount + localComments,
  };
}

export const useIsFollowing = (userId: string) => useSocialStore((s) => !!s.following[userId]);
export const useIsRequested = (userId: string) => useSocialStore((s) => !!s.requested[userId]);

/* ───────── Live mode: what the server knows about the signed-in user ───────── */

if (isLiveMode) {
  setViewerSink((facts) => {
    useSocialStore.setState((s) => {
      const next: Partial<SocialState> = {};
      if (facts.posts?.length) {
        const liked = { ...s.liked };
        const saved = { ...s.saved };
        for (const p of facts.posts) {
          if (!pending.has(p.id)) liked[p.id] = p.liked;
          if (!pending.has(`save:${p.id}`)) saved[p.id] = p.saved;
        }
        next.liked = liked;
        next.saved = saved;
      }
      if (facts.comments?.length) {
        const likedComments = { ...s.likedComments };
        for (const c of facts.comments) if (!pending.has(c.id)) likedComments[c.id] = c.liked;
        next.likedComments = likedComments;
      }
      if (facts.users?.length) {
        const following = { ...s.following };
        const requested = { ...s.requested };
        for (const u of facts.users) {
          if (pending.has(`follow:${u.id}`)) continue;
          following[u.id] = u.following === 'accepted';
          requested[u.id] = u.following === 'pending';
        }
        next.following = following;
        next.requested = requested;
      }
      if (facts.stories?.some((st) => st.seen && !s.viewedStories[st.id])) {
        const viewedStories = { ...s.viewedStories };
        for (const st of facts.stories) if (st.seen) viewedStories[st.id] = true;
        next.viewedStories = viewedStories;
      }
      return next;
    });
  });

  /**
   * Runs when an account is signed in on this device: clears state left by a
   * different account, then loads who the user follows and has blocked, so
   * follow buttons and hidden content are right before any profile is opened.
   */
  let syncedFor = '';
  const syncAccount = () => {
    const auth = useAuthStore.getState();
    if (!auth.hydrated || !useSocialStore.persist.hasHydrated()) return;
    const myId = auth.isAuthenticated ? auth.me.id : '';
    if (!myId) {
      // Signed out: nothing fetched for the previous account may stay in memory.
      if (syncedFor) queryClient.clear();
      syncedFor = '';
      return;
    }
    if (useSocialStore.getState().ownerId !== myId) {
      useSocialStore.getState().reset();
      useSocialStore.setState({ ownerId: myId, recentSearches: [] });
      useSettingsStore.setState({ blockedUserIds: [] });
      queryClient.clear();
    }
    if (auth.account) applyServerSettings(auth.account.settings, auth.me.isPrivate);
    if (syncedFor === myId) return;
    syncedFor = myId;
    fetchAllPages((cursor) => usersApi.following(myId, { cursor, limit: 50 }), 10)
      .then((list) => {
        if (getMyId() !== myId) return;
        useSocialStore.setState((s) => {
          const following = { ...s.following };
          for (const id of Object.keys(following)) if (!pending.has(`follow:${id}`)) following[id] = false;
          for (const u of list) if (!pending.has(`follow:${u.id}`)) following[u.id] = true;
          return { following };
        });
      })
      .catch(() => {
        syncedFor = ''; // offline at launch: try again on the next auth change
      });
    fetchAllPages((cursor) => usersApi.blocks({ cursor, limit: 50 }), 10)
      .then((list) => {
        if (getMyId() === myId) useSettingsStore.setState({ blockedUserIds: list.map((u) => u.id) });
      })
      .catch(() => undefined);
  };

  useAuthStore.subscribe(syncAccount);
  useSocialStore.persist.onFinishHydration(syncAccount);
  syncAccount();
}
