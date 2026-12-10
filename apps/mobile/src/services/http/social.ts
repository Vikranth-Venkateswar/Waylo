import type { ContentCategory, PostKind, Visibility } from '../../types/models';
import { http } from './index';
import type { CommentDto, Page, PostDto, StoryDto, StoryItemDto, UserWithRelationshipDto } from './socialDto';

/** Posts, comments, feeds, stories, search and hashtags (docs/api/social.md). */
type PageQuery = { cursor?: string; limit?: number };
const enc = encodeURIComponent;

export interface CreatePostBody {
  kind: PostKind;
  mediaIds?: string[];
  caption?: string;
  hashtags?: string[];
  location?: string;
  category?: ContentCategory;
  visibility?: Visibility;
  activityId?: string;
  groupId?: string;
  communityId?: string;
  /** 'subscribers' publishes exclusive content (the author needs an enabled subscription plan). */
  audience?: 'public' | 'subscribers';
}

export const socialApi = {
  home: (q: PageQuery = {}) => http.get<Page<PostDto>>('/feed/home', { query: q }),
  explore: (category: ContentCategory | 'all' = 'all', q: PageQuery = {}) => http.get<Page<PostDto>>('/feed/explore', { query: { category, ...q } }),
  reels: (q: PageQuery = {}) => http.get<Page<PostDto>>('/feed/reels', { query: q }),

  createPost: (body: CreatePostBody) => http.post<PostDto>('/posts', body),
  post: (id: string) => http.get<PostDto>(`/posts/${enc(id)}`),
  deletePost: (id: string) => http.delete<void>(`/posts/${enc(id)}`),
  like: (id: string) => http.post<{ liked: boolean; likeCount: number }>(`/posts/${enc(id)}/like`),
  unlike: (id: string) => http.delete<{ liked: boolean; likeCount: number }>(`/posts/${enc(id)}/like`),
  save: (id: string) => http.post<{ saved: boolean; saveCount: number }>(`/posts/${enc(id)}/save`),
  unsave: (id: string) => http.delete<{ saved: boolean; saveCount: number }>(`/posts/${enc(id)}/save`),
  share: (id: string, channel: 'message' | 'external' | 'story' = 'external') => http.post<{ shareCount: number }>(`/posts/${enc(id)}/share`, { channel }),
  view: (id: string) => http.post<{ viewCount: number }>(`/posts/${enc(id)}/view`),
  saved: (q: PageQuery = {}) => http.get<Page<PostDto>>('/posts/saved', { query: q }),
  searchPosts: (term: string, q: PageQuery = {}) => http.get<Page<PostDto>>('/posts/search', { query: { q: term, ...q } }),
  byUser: (userId: string, q: PageQuery & { kind?: PostKind } = {}) => http.get<Page<PostDto>>(`/users/${enc(userId)}/posts`, { query: q }),

  comments: (postId: string, q: PageQuery = {}) => http.get<Page<CommentDto>>(`/posts/${enc(postId)}/comments`, { query: { flat: true, ...q } }),
  addComment: (postId: string, body: { text: string; parentId?: string }) => http.post<CommentDto>(`/posts/${enc(postId)}/comments`, body),
  deleteComment: (id: string) => http.delete<void>(`/comments/${enc(id)}`),
  likeComment: (id: string) => http.post<{ liked: boolean; likeCount: number }>(`/comments/${enc(id)}/like`),
  unlikeComment: (id: string) => http.delete<{ liked: boolean; likeCount: number }>(`/comments/${enc(id)}/like`),

  stories: () => http.get<{ items: StoryDto[] }>('/stories'),
  createStory: (body: { mediaId: string; caption?: string; activityId?: string }) => http.post<StoryItemDto>('/stories', body),
  /** `itemId` is one story item, not the author's story ring. */
  viewStory: (itemId: string) => http.post<{ seen: boolean }>(`/stories/${enc(itemId)}/view`),
  deleteStory: (itemId: string) => http.delete<void>(`/stories/${enc(itemId)}`),

  search: (term: string, limit = 10) =>
    http.get<{ users: UserWithRelationshipDto[]; posts: PostDto[]; hashtags: { tag: string; postCount: number; category?: string }[] }>('/search', { query: { q: term, limit } }),
  trendingHashtags: (limit = 30) => http.get<{ items: { tag: string; postCount: number; category?: string }[] }>('/hashtags/trending', { query: { limit } }),
  hashtags: (q?: string, limit = 30) => http.get<{ items: { tag: string; postCount: number; category?: string }[] }>('/hashtags', { query: { q, limit } }),
  hashtagPosts: (tag: string, q: PageQuery = {}) => http.get<Page<PostDto>>(`/hashtags/${enc(tag.replace(/^#/, '').toLowerCase())}/posts`, { query: q }),
};
