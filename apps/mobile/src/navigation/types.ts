import type { NavigatorScreenParams } from '@react-navigation/native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ActivityType } from '../types/models';

export type TabParamList = {
  Home: undefined;
  Explore: undefined;
  /** Start / record a journey (the activity dashboard). */
  Journey: undefined;
  Communities: undefined;
  Profile: undefined;
};

export type RootStackParamList = {
  // Auth
  Onboarding: undefined;
  SignIn: undefined;
  SignUp: undefined;
  // Tabs
  Main: NavigatorScreenParams<TabParamList> | undefined;
  // Social
  PostDetail: { postId: string; focusComment?: boolean };
  StoryViewer: { storyId: string };
  ReelViewer: { postId?: string };
  /** `mode` opens the composer on Post (default), Story or Reel. */
  CreatePost: { activityId?: string; mode?: 'post' | 'story' | 'reel' } | undefined;
  SavedPosts: undefined;
  Search: { query?: string } | undefined;
  Hashtag: { tag: string };
  // Explore marketplace
  Listings: { section: 'stays' | 'gear' | 'experiences'; category?: string };
  StayDetail: { id: string };
  GearDetail: { id: string };
  ExperienceDetail: { id: string };
  // Booking stays and experiences, ordering gear (live mode only)
  BookStay: { id: string };
  BookExperience: { id: string; date?: string; time?: string };
  /** Test payment step for a held booking. `testMode` falls back to the server's payments config. */
  BookingPayment: { bookingId: string; orderId: string; testMode?: boolean };
  BookingConfirmation: { bookingId: string };
  OrderGear: { id: string };
  MyBookings: { tab?: 'upcoming' | 'past' | 'orders' } | undefined;
  BookingDetail: { bookingId: string };
  GearOrderDetail: { orderId: string; justPlaced?: boolean };
  // Communities & events
  CommunityDetail: { ref: string };
  CommunityCreate: undefined;
  EventDetail: { eventId: string };
  // Maps
  LiveMap: undefined;
  // Profile
  UserProfile: { userId: string };
  FollowList: { userId: string; tab: 'followers' | 'following' };
  EditProfile: undefined;
  // Activity
  ActivitySetup: { mode?: 'solo' | 'group'; groupId?: string; type?: ActivityType } | undefined;
  LiveTracking: undefined;
  ActivityDetail: { activityId: string; justFinished?: boolean };
  StopDetail: { activityId: string; stopId: string };
  JourneyReplay: { activityId: string };
  Analytics: undefined;
  PersonalRecords: undefined;
  ActivityHistory: { userId?: string } | undefined;
  // Groups
  GroupList: undefined;
  GroupCreate: undefined;
  GroupDashboard: { groupId: string };
  GroupInvite: { groupId: string };
  GroupLiveMap: { groupId: string };
  ParticipantDetail: { groupId: string; participantId: string };
  Emergency: { groupId: string };
  GroupSummary: { groupId: string };
  // Messages
  Chat: { conversationId: string };
  NewMessage: undefined;
  MessageRequests: undefined;
  Inbox: undefined;
  // Live streaming
  LiveHub: undefined;
  GoLive: undefined;
  LiveHost: { sessionId: string };
  LiveViewer: { sessionId: string };
  // Notifications
  Notifications: undefined;
  NotificationSettings: undefined;
  // Subscriptions
  SubscriptionSettings: undefined;
  Subscribers: undefined;
  SubscriptionEarnings: undefined;
  MySubscriptions: undefined;
  // Creator hub (monetisation status, wallet, KYC, payouts)
  CreatorHub: undefined;
  CreatorWallet: undefined;
  CreatorLedger: undefined;
  CreatorKyc: undefined;
  CreatorPayouts: undefined;
  // Settings
  Settings: undefined;
  AccountSettings: undefined;
  PrivacySettings: undefined;
  Appearance: undefined;
  LocationInfo: undefined;
  OfflineMaps: undefined;
  BlockedUsers: undefined;
  Security: undefined;
  Help: undefined;
  About: undefined;
};

export type AppNavigation = NativeStackNavigationProp<RootStackParamList>;
export type ScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, T>;

/** Typed navigation for any screen or component: `const nav = useAppNavigation(); nav.navigate('PostDetail', { postId })`. */
export const useAppNavigation = () => useNavigation<AppNavigation>();

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace ReactNavigation {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
