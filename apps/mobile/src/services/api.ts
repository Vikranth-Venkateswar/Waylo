import type {
  Activity,
  AppNotification,
  Comment,
  ContentCategory,
  Conversation,
  Group,
  Hashtag,
  Message,
  PersonalRecord,
  Post,
  Story,
  User,
} from '../types/models';

/**
 * The contract between the UI and the data source.
 *
 * Today `services/mock` implements it with bundled demo data. When the NestJS
 * backend exists, add `services/http` implementing the same interface with
 * fetch calls and switch the export in `services/index.ts` — screens, hooks
 * and stores do not need to change.
 */
export interface Api {
  auth: {
    signIn(input: { email: string; password: string }): Promise<User>;
    signUp(input: { name: string; username: string; email: string; password: string }): Promise<User>;
  };
  users: {
    get(id: string): Promise<User | undefined>;
    list(): Promise<User[]>;
    suggested(): Promise<User[]>;
    search(query: string): Promise<User[]>;
    followers(userId: string): Promise<User[]>;
    following(userId: string): Promise<User[]>;
  };
  feed: {
    home(): Promise<Post[]>;
    stories(): Promise<Story[]>;
    explore(category?: ContentCategory | 'all'): Promise<Post[]>;
    reels(): Promise<Post[]>;
    post(id: string): Promise<Post | undefined>;
    comments(postId: string): Promise<Comment[]>;
    byUser(userId: string): Promise<Post[]>;
    byHashtag(tag: string): Promise<Post[]>;
    hashtags(): Promise<Hashtag[]>;
    search(query: string): Promise<Post[]>;
  };
  activities: {
    get(id: string): Promise<Activity | undefined>;
    byUser(userId: string): Promise<Activity[]>;
    publicFeed(): Promise<Activity[]>;
    records(userId: string): Promise<PersonalRecord[]>;
  };
  groups: {
    list(): Promise<Group[]>;
    get(id: string): Promise<Group | undefined>;
  };
  messages: {
    conversations(): Promise<Conversation[]>;
    thread(conversationId: string): Promise<Message[]>;
  };
  notifications: {
    list(): Promise<AppNotification[]>;
  };
}
