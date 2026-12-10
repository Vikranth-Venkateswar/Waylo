import type { MediaDto, UserSummaryDto } from '../../common/dto/shared.js';
import type { LatLng } from '../../common/geo/geo.js';

export type ParticipantStatus = 'ready' | 'riding' | 'stopped' | 'separated' | 'arrived' | 'offline' | 'emergency';

export interface ParticipantDto {
  id: string;
  user: UserSummaryDto;
  role: 'organiser' | 'member';
  status: ParticipantStatus;
  vehicle?: string;
  activityId?: string;
  /** True while this person is sharing their live location with the ride. */
  sharingLocation: boolean;
}

export interface JoinRequestDto {
  id: string;
  user: UserSummaryDto;
  message?: string;
  requestedAt: string;
}

export interface CheckpointDto {
  id: string;
  name: string;
  coord: LatLng;
  routeIndex: number;
  distanceKm: number;
  plannedStopMin?: number;
}

export interface ParticipantSummaryDto {
  participantId: string;
  /** Empty when the activity is not visible to the viewer. */
  activityId: string;
  distanceKm: number;
  movingSec: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
}

export interface GroupCompletionDto {
  endedAt: string;
  distanceKm: number;
  durationSec: number;
  movingSec: number;
  participantSummaries: ParticipantSummaryDto[];
  photos: MediaDto[];
  timeline: { id: string; time: string; label: string; kind: 'start' | 'checkpoint' | 'stop' | 'alert' | 'photo' | 'finish' }[];
}

/** Matches the mobile app's `Group` model, plus the viewer's own membership. */
export interface GroupDto {
  id: string;
  name: string;
  description: string;
  activityType: string;
  organiser: UserSummaryDto;
  startName: string;
  startCoord: LatLng;
  destinationName: string;
  destinationCoord: LatLng;
  scheduledAt: string;
  startedAt?: string;
  endedAt?: string;
  status: 'upcoming' | 'live' | 'completed' | 'cancelled';
  visibility: 'public' | 'private';
  participantLimit: number;
  participantCount: number;
  participants: ParticipantDto[];
  /** Only filled for the organiser. */
  joinRequests: JoinRequestDto[];
  /** People invited who have not answered yet. Only filled for the organiser. */
  invited: UserSummaryDto[];
  route: LatLng[];
  checkpoints: CheckpointDto[];
  distanceKm: number;
  separationThresholdKm: number;
  cover: MediaDto | null;
  /** Empty unless the viewer has joined. */
  inviteCode: string;
  /** Empty unless the viewer has joined. */
  conversationId: string;
  completion?: GroupCompletionDto;
  myMembership: {
    participantId: string;
    role: 'organiser' | 'member';
    status: 'invited' | 'requested' | 'joined';
    sharingLocation: boolean;
  } | null;
}

/** Matches the mobile app's `ParticipantLive` model. Readings the device did not send are null: never estimated. */
export interface ParticipantLiveDto {
  participantId: string;
  userId: string;
  coord: LatLng;
  /** 0..1 along the planned route. */
  progress: number;
  speedKmh: number | null;
  distanceKm: number;
  status: ParticipantStatus;
  lastUpdateSec: number;
  gapKm: number;
  updatedAt: string;
  headingDeg: number | null;
  accuracyM: number | null;
  batteryPct: number | null;
}

export interface EmergencyAlertDto {
  id: string;
  groupId: string;
  type: string;
  participantId: string;
  userId: string;
  raisedAt: string;
  resolvedAt?: string;
  note?: string;
  status: 'active' | 'resolved' | 'cancelled';
  coord?: LatLng;
}

export interface GroupLiveStateDto {
  groupId: string;
  status: GroupDto['status'];
  /** Only people who are sharing right now. */
  participants: ParticipantLiveDto[];
  /** Whether the viewer is sharing their own location. */
  sharing: boolean;
  emergencies: EmergencyAlertDto[];
  serverTime: string;
}

export const EMERGENCY_NOTICE =
  'This alert is shown only to the members of this ride inside Waylo. Waylo does not contact emergency services. If anyone is in danger, call your local emergency number now.';
