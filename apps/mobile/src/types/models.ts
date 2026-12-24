/**
 * Domain models shared by the UI, stores and the service layer.
 * These mirror the DTOs the future NestJS API is expected to return, so the
 * mock services can be swapped for HTTP clients without touching screens.
 */

export type ID = string;
export type ISODate = string;

export type ActivityType = 'motorcycle' | 'car' | 'cycling' | 'running' | 'walking' | 'hiking';
export type Visibility = 'public' | 'followers' | 'private';

export interface LatLng {
  latitude: number;
  longitude: number;
}

/* ───────────────────────── Media ───────────────────────── */

/** Illustrated sample scenes bundled with the prototype (no network needed). */
export type SceneKind =
  | 'mountainRoad'
  | 'coast'
  | 'city'
  | 'forest'
  | 'desert'
  | 'nightRide'
  | 'trail'
  | 'lake'
  | 'sunriseRun'
  | 'highway';

export interface Media {
  id: ID;
  type: 'image' | 'video';
  /** Bundled illustrated scene. Used for all seeded sample content. */
  scene?: SceneKind;
  seed?: number;
  /** Device / remote file: the photo, or for a video the playable video file. */
  uri?: string;
  /** Server videos: a smaller 480p file, played on mobile data (see components/media/videoSource.ts). */
  uriLow?: string;
  /** Videos: a still frame to show when the video is not playing. */
  posterUri?: string;
  durationSec?: number;
  /** width / height. Defaults to 4:5. */
  aspect?: number;
}

/* ───────────────────────── Users ───────────────────────── */

export interface UserSummary {
  id: ID;
  username: string;
  name: string;
  avatarSeed: number;
  avatarUri?: string;
  isVerified?: boolean;
}

export interface ActivityTotal {
  type: ActivityType;
  count: number;
  distanceKm: number;
}

export interface User extends UserSummary {
  bio: string;
  location: string;
  /** Only a photo the person chose; absent means no cover (a plain band is drawn). */
  cover?: Media;
  isCreator: boolean;
  isPrivate: boolean;
  followers: number;
  following: number;
  postCount: number;
  interests: ActivityType[];
  activityTotals: ActivityTotal[];
  joinedAt: ISODate;
  website?: string;
  vehicle?: string;
}

/* ───────────────────────── Social ───────────────────────── */

export type PostKind = 'photo' | 'carousel' | 'video' | 'reel' | 'activity' | 'groupUpdate';
export type ContentCategory = ActivityType | 'general';

export interface Post {
  id: ID;
  author: UserSummary;
  kind: PostKind;
  media: Media[];
  caption: string;
  hashtags: string[];
  location?: string;
  createdAt: ISODate;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  category: ContentCategory;
  /** Present when the post shares a completed activity. */
  activity?: ActivityPreview;
  /** Present when the post is a group ride update. */
  group?: GroupPreview;
  /** Shown in the feed as "Suggested for you" (author not followed). */
  recommended?: boolean;
  viewCount?: number;
  /** 'subscribers' = exclusive content of the author's subscription. Absent means public. */
  audience?: 'public' | 'subscribers';
  /** Exclusive content this viewer has not unlocked: no caption or media was sent, only `lockedPreview`. */
  locked?: boolean;
  lockedPreview?: LockedPreview;
}

export interface LockedPreview {
  mediaCount: number;
  mediaTypes: ('image' | 'video')[];
  /** The author's plan, when they are accepting subscribers. Amounts are paise. */
  subscription?: { creatorId: ID; priceMinor: number; currency: string; period: 'month' };
}

export interface Comment {
  id: ID;
  postId: ID;
  author: UserSummary;
  text: string;
  createdAt: ISODate;
  likeCount: number;
  /** Set for replies. */
  parentId?: ID;
}

export interface StoryItem {
  id: ID;
  media: Media;
  createdAt: ISODate;
  caption?: string;
  activity?: ActivityPreview;
}

export interface Story {
  id: ID;
  user: UserSummary;
  items: StoryItem[];
  /** Set when this is a sponsored story (live mode only). Always shown with its label. */
  ad?: SponsoredAd;
}

/** A paid placement from the ads API. Only ever shown in the home feed and between stories, with `label` visible. */
export interface SponsoredAd {
  id: ID;
  placement: 'homeFeed' | 'story';
  /** e.g. "Sponsored". */
  label: string;
  sponsor: { name: string; logoUri?: string; website?: string };
  headline: string;
  body?: string;
  media?: Media;
  ctaLabel?: string;
  ctaUrl?: string;
}

export interface Hashtag {
  tag: string;
  postCount: number;
  category: ContentCategory;
}

/* ───────────────────────── Activities ───────────────────────── */

export type StopCategory = 'food' | 'fuel' | 'rest' | 'photo' | 'mechanical' | 'traffic' | 'other';

export interface ActivityStats {
  distanceKm: number;
  elapsedSec: number;
  movingSec: number;
  stoppedSec: number;
  avgSpeedKmh: number;
  movingAvgSpeedKmh: number;
  /** Highest speed after filtering GPS spikes. */
  maxSpeedKmh: number;
  elevationGainM: number;
  elevationLossM: number;
  /** False when the device recorded no reliable altitude: show "—" instead of 0 m. Absent in demo data (treated as true). */
  hasElevation?: boolean;
  stopCount: number;
}

export interface ActivityStop {
  id: ID;
  name: string;
  category: StopCategory;
  coord: LatLng;
  arrivedAt: ISODate;
  departedAt: ISODate;
  durationSec: number;
  distanceFromStartKm: number;
  /** Index into `Activity.route`. */
  routeIndex: number;
  source: 'auto' | 'manual';
  note?: string;
}

/** A leg of the journey between two consecutive places (start, stops, destination). */
export interface ActivitySegment {
  id: ID;
  index: number;
  fromName: string;
  toName: string;
  distanceKm: number;
  durationSec: number;
  avgSpeedKmh: number;
  startAt: ISODate;
  endAt: ISODate;
  startRouteIndex: number;
  endRouteIndex: number;
}

export interface Activity {
  id: ID;
  user: UserSummary;
  type: ActivityType;
  title: string;
  description?: string;
  startedAt: ISODate;
  endedAt: ISODate;
  startName: string;
  endName: string;
  visibility: Visibility;
  route: LatLng[];
  /** Elevation in metres, one sample per route point. */
  elevation: number[];
  /** Speed in km/h, one sample per route point (0 while stopped). */
  speed: number[];
  stats: ActivityStats;
  stops: ActivityStop[];
  segments: ActivitySegment[];
  media: Media[];
  groupId?: ID;
  likeCount: number;
  commentCount: number;
  /** Always true in this prototype: all GPS data is generated locally. */
  simulated: boolean;
}

/** Lightweight activity payload embedded in posts, messages and stories. */
export interface ActivityPreview {
  id: ID;
  type: ActivityType;
  title: string;
  startName: string;
  endName: string;
  distanceKm: number;
  elapsedSec: number;
  movingSec: number;
  avgSpeedKmh: number;
  elevationGainM: number;
  stopCount: number;
  routePreview: LatLng[];
  simulated: boolean;
  /** When the journey finished (ISO), if known. */
  finishedAt?: string;
}

export interface PersonalRecord {
  id: ID;
  type: ActivityType;
  label: string;
  value: string;
  unit: string;
  activityId: ID;
  achievedAt: ISODate;
}

/* ───────────────────────── Groups ───────────────────────── */

export type GroupStatus = 'upcoming' | 'live' | 'completed' | 'cancelled';
export type ParticipantStatus = 'ready' | 'riding' | 'stopped' | 'separated' | 'arrived' | 'offline' | 'emergency';

export interface Participant {
  id: ID;
  user: UserSummary;
  role: 'organiser' | 'member';
  status: ParticipantStatus;
  vehicle?: string;
  /** Each participant gets their own activity record once the ride completes. */
  activityId?: ID;
  /** Live mode: true while this person is sharing their live location with the ride. */
  sharingLocation?: boolean;
}

export interface JoinRequest {
  id: ID;
  user: UserSummary;
  message?: string;
  requestedAt: ISODate;
}

export interface Checkpoint {
  id: ID;
  name: string;
  coord: LatLng;
  routeIndex: number;
  distanceKm: number;
  plannedStopMin?: number;
}

export interface GroupTimelineEvent {
  id: ID;
  time: ISODate;
  label: string;
  kind: 'start' | 'checkpoint' | 'stop' | 'alert' | 'photo' | 'finish';
}

export interface ParticipantSummary {
  participantId: ID;
  activityId: ID;
  distanceKm: number;
  movingSec: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
}

export interface GroupCompletion {
  endedAt: ISODate;
  distanceKm: number;
  durationSec: number;
  movingSec: number;
  participantSummaries: ParticipantSummary[];
  photos: Media[];
  timeline: GroupTimelineEvent[];
}

export interface Group {
  id: ID;
  name: string;
  description: string;
  activityType: ActivityType;
  organiser: UserSummary;
  startName: string;
  startCoord: LatLng;
  destinationName: string;
  destinationCoord: LatLng;
  scheduledAt: ISODate;
  status: GroupStatus;
  visibility: 'public' | 'private';
  participantLimit: number;
  participants: Participant[];
  joinRequests: JoinRequest[];
  route: LatLng[];
  checkpoints: Checkpoint[];
  distanceKm: number;
  cover: Media;
  inviteCode: string;
  conversationId: ID;
  completion?: GroupCompletion;
  /** Live mode: the signed-in user's own membership, null when not part of the ride. */
  myMembership?: { participantId: ID; role: 'organiser' | 'member'; status: 'invited' | 'requested' | 'joined'; sharingLocation: boolean } | null;
  /** Live mode, organiser only: people invited who have not answered yet. */
  invited?: UserSummary[];
  separationThresholdKm?: number;
  startedAt?: ISODate;
  endedAt?: ISODate;
}

export interface GroupPreview {
  id: ID;
  name: string;
  activityType: ActivityType;
  status: GroupStatus;
  startName: string;
  destinationName: string;
  scheduledAt: ISODate;
  participantCount: number;
  distanceKm: number;
  routePreview: LatLng[];
}

/** Live (simulated) position of one participant during a group activity. */
export interface ParticipantLive {
  participantId: ID;
  coord: LatLng;
  /** 0..1 along the group route. */
  progress: number;
  /** Null when the device did not report a speed (live mode never estimates one). */
  speedKmh: number | null;
  distanceKm: number;
  status: ParticipantStatus;
  lastUpdateSec: number;
  /** Distance from the main group in km (0 when riding with the group). */
  gapKm: number;
  /** Live mode extras. Null = the device did not report it. */
  userId?: ID;
  updatedAt?: ISODate;
  headingDeg?: number | null;
  accuracyM?: number | null;
  batteryPct?: number | null;
}

export type EmergencyType = 'accident' | 'medical' | 'breakdown' | 'puncture' | 'mechanical' | 'other';

export interface EmergencyAlert {
  id: ID;
  groupId: ID;
  type: EmergencyType;
  participantId: ID;
  /** Live mode: who raised it. */
  userId?: ID;
  raisedAt: ISODate;
  note?: string;
  status: 'active' | 'resolved' | 'cancelled';
  coord?: LatLng;
}

/* ───────────────────────── Messages ───────────────────────── */

export type MessageAttachment =
  | { kind: 'image'; media: Media }
  | { kind: 'post'; postId: ID; author: UserSummary; caption: string; media: Media }
  | { kind: 'activity'; activity: ActivityPreview }
  | { kind: 'group'; group: GroupPreview }
  /** Live mode: the shared item was deleted or is not visible to you. */
  | { kind: 'unavailable' };

export interface Message {
  id: ID;
  conversationId: ID;
  senderId: ID;
  createdAt: ISODate;
  text?: string;
  attachment?: MessageAttachment;
  status: 'sent' | 'delivered' | 'read';
  /** Centered system line, e.g. "Arjun joined the ride". */
  system?: boolean;
  /** Live mode: id chosen on this device, reused on every retry so the server stores the message once. */
  clientId?: string;
  /** Live mode: still being sent from this device. */
  pending?: boolean;
  /** Live mode: could not be sent; the user can retry. */
  failed?: boolean;
}

export interface Conversation {
  id: ID;
  kind: 'direct' | 'group' | 'ride';
  title?: string;
  participants: UserSummary[];
  groupId?: ID;
  lastMessage: Message;
  unreadCount: number;
  isRequest?: boolean;
  muted?: boolean;
}

/* ───────────────────────── Notifications ───────────────────────── */

export type NotificationType =
  | 'follow'
  | 'followRequest'
  | 'like'
  | 'comment'
  | 'mention'
  | 'message'
  | 'groupInvite'
  | 'joinRequest'
  | 'groupUpdate'
  | 'separation'
  | 'emergencyDemo'
  | 'emergency'
  | 'system'
  | 'activityComplete'
  /** A stay or experience booking changed (confirmed, payment failed, host cancelled). */
  | 'booking'
  /** A gear order changed (confirmed, shipped, delivered, cancelled). */
  | 'order';

export type NotificationTarget =
  | { kind: 'post'; postId: ID }
  | { kind: 'user'; userId: ID }
  | { kind: 'group'; groupId: ID }
  | { kind: 'groupMap'; groupId: ID }
  | { kind: 'activity'; activityId: ID }
  | { kind: 'chat'; conversationId: ID }
  | { kind: 'messageRequests' }
  | { kind: 'booking'; bookingId: ID }
  | { kind: 'gearOrder'; orderId: ID }
  /** My bookings, on one of its tabs (when a booking or order notification carries no id). */
  | { kind: 'myBookings'; tab: 'upcoming' | 'orders' }
  /** Informational only (e.g. cost alerts for administrators): tapping opens nothing. */
  | { kind: 'system' };

export interface AppNotification {
  id: ID;
  type: NotificationType;
  actor?: UserSummary;
  text: string;
  createdAt: ISODate;
  read: boolean;
  target: NotificationTarget;
  preview?: Media;
}

/* ───────────────────────── Analytics ───────────────────────── */

export type AnalyticsPeriod = 'day' | 'week' | 'month' | 'year';

export interface AnalyticsBucket {
  label: string;
  distanceKm: number;
  movingSec: number;
  stoppedSec: number;
  elevationGainM: number;
  activityCount: number;
  avgSpeedKmh: number;
}

export interface AnalyticsSummary {
  period: AnalyticsPeriod;
  rangeLabel: string;
  buckets: AnalyticsBucket[];
  totals: {
    distanceKm: number;
    movingSec: number;
    stoppedSec: number;
    elevationGainM: number;
    activityCount: number;
    avgSpeedKmh: number;
    activeDays: number;
  };
  /** Change vs the previous period, as a fraction (0.12 = +12%). */
  distanceDelta: number;
  byType: { type: ActivityType; distanceKm: number; count: number }[];
}
