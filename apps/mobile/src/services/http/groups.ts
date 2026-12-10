/**
 * Group rides, live-location fallbacks and emergency alerts
 * (docs/api/groups-realtime.md, sections 1 and 2).
 */
import type {
  ActivityType,
  Checkpoint,
  EmergencyAlert,
  EmergencyType,
  Group,
  GroupCompletion,
  LatLng,
  ParticipantLive,
  ParticipantStatus,
} from '../../types/models';
import { mapMedia, mapUserSummary, seedFrom, type MediaDto, type UserSummaryDto } from './dto';
import { http } from './index';

export interface PageDto<T> {
  items: T[];
  nextCursor: string | null;
}

export interface ParticipantDto {
  id: string;
  user: UserSummaryDto;
  role: 'organiser' | 'member';
  status: ParticipantStatus;
  vehicle?: string;
  activityId?: string;
  sharingLocation: boolean;
}

export interface GroupDto {
  id: string;
  name: string;
  description: string;
  activityType: ActivityType;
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
  joinRequests: { id: string; user: UserSummaryDto; message?: string; requestedAt: string }[];
  invited: UserSummaryDto[];
  route: LatLng[];
  checkpoints: Checkpoint[];
  distanceKm: number;
  separationThresholdKm: number;
  cover: MediaDto | null;
  inviteCode: string;
  conversationId: string;
  completion?: Omit<GroupCompletion, 'photos'> & { photos: MediaDto[] };
  myMembership: { participantId: string; role: 'organiser' | 'member'; status: 'invited' | 'requested' | 'joined'; sharingLocation: boolean } | null;
}

export interface ParticipantLiveDto {
  participantId: string;
  userId: string;
  coord: LatLng;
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
  type: EmergencyType;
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
  participants: ParticipantLiveDto[];
  sharing: boolean;
  emergencies: EmergencyAlertDto[];
  serverTime: string;
}

/** One real GPS fix. Readings the device did not provide are left out, never estimated. */
export interface LocationPayload {
  latitude: number;
  longitude: number;
  speedMps?: number;
  headingDeg?: number;
  accuracyM?: number;
  batteryPct?: number;
  recordedAt?: string;
}

export interface CreateGroupBody {
  name: string;
  description?: string;
  activityType: ActivityType;
  visibility?: 'public' | 'private';
  startName: string;
  startCoord: LatLng;
  destinationName: string;
  destinationCoord: LatLng;
  scheduledAt: string;
  participantLimit?: number;
  checkpoints?: { name: string; coord: LatLng; plannedStopMin?: number }[];
  inviteUserIds?: string[];
}

export function mapGroup(dto: GroupDto): Group {
  return {
    id: dto.id,
    name: dto.name,
    description: dto.description ?? '',
    activityType: dto.activityType,
    organiser: mapUserSummary(dto.organiser),
    startName: dto.startName,
    startCoord: dto.startCoord,
    destinationName: dto.destinationName,
    destinationCoord: dto.destinationCoord,
    scheduledAt: dto.scheduledAt,
    status: dto.status,
    visibility: dto.visibility,
    participantLimit: dto.participantLimit,
    participants: dto.participants.map((p) => ({
      id: p.id,
      user: mapUserSummary(p.user),
      role: p.role,
      status: p.status,
      vehicle: p.vehicle,
      activityId: p.activityId,
      sharingLocation: p.sharingLocation,
    })),
    joinRequests: (dto.joinRequests ?? []).map((r) => ({ id: r.id, user: mapUserSummary(r.user), message: r.message, requestedAt: r.requestedAt })),
    invited: (dto.invited ?? []).map(mapUserSummary),
    route: dto.route ?? [],
    checkpoints: dto.checkpoints ?? [],
    distanceKm: dto.distanceKm,
    // No cover chosen: a neutral generated backdrop, as for profiles.
    cover: dto.cover?.uri
      ? mapMedia(dto.cover)
      : { id: `cover_${dto.id}`, type: 'image', scene: dto.activityType === 'running' || dto.activityType === 'walking' ? 'sunriseRun' : 'mountainRoad', seed: seedFrom(dto.id), aspect: 16 / 9 },
    inviteCode: dto.inviteCode ?? '',
    conversationId: dto.conversationId ?? '',
    completion: dto.completion ? { ...dto.completion, photos: (dto.completion.photos ?? []).map(mapMedia) } : undefined,
    myMembership: dto.myMembership,
    separationThresholdKm: dto.separationThresholdKm,
    startedAt: dto.startedAt,
    endedAt: dto.endedAt,
  };
}

/** Values the device did not report stay null so the UI can show them as unknown. */
export function mapParticipantLive(dto: ParticipantLiveDto): ParticipantLive {
  return {
    participantId: dto.participantId,
    userId: dto.userId,
    coord: dto.coord,
    progress: dto.progress,
    speedKmh: dto.speedKmh ?? null,
    distanceKm: dto.distanceKm,
    status: dto.status,
    lastUpdateSec: dto.lastUpdateSec,
    gapKm: dto.gapKm,
    updatedAt: dto.updatedAt,
    headingDeg: dto.headingDeg ?? null,
    accuracyM: dto.accuracyM ?? null,
    batteryPct: dto.batteryPct ?? null,
  };
}

export function mapEmergency(dto: EmergencyAlertDto): EmergencyAlert {
  return { id: dto.id, groupId: dto.groupId, type: dto.type, participantId: dto.participantId, userId: dto.userId, raisedAt: dto.raisedAt, note: dto.note, status: dto.status, coord: dto.coord };
}

const enc = encodeURIComponent;

export const groupsApi = {
  list: (scope: 'mine' | 'invites' | 'discover', cursor?: string | null) => http.get<PageDto<GroupDto>>('/groups', { query: { scope, limit: 50, cursor } }),
  get: (id: string) => http.get<GroupDto>(`/groups/${enc(id)}`),
  create: (body: CreateGroupBody) => http.post<GroupDto>('/groups', body),
  update: (id: string, body: Partial<CreateGroupBody>) => http.patch<GroupDto>(`/groups/${enc(id)}`, body),
  remove: (id: string) => http.delete<void>(`/groups/${enc(id)}`),
  start: (id: string) => http.post<GroupDto>(`/groups/${enc(id)}/start`),
  finish: (id: string) => http.post<GroupDto>(`/groups/${enc(id)}/finish`),
  cancel: (id: string) => http.post<GroupDto>(`/groups/${enc(id)}/cancel`),
  byCode: (code: string) => http.get<GroupDto>(`/groups/by-code/${enc(code.trim())}`),
  joinByCode: (code: string, vehicle?: string) => http.post<GroupDto>('/groups/join', { code: code.trim(), vehicle }),
  invite: (id: string, userIds: string[]) => http.post<GroupDto>(`/groups/${enc(id)}/invites`, { userIds }),
  acceptInvite: (id: string) => http.post<GroupDto>(`/groups/${enc(id)}/invite/accept`, {}),
  declineInvite: (id: string) => http.post<void>(`/groups/${enc(id)}/invite/decline`),
  requestToJoin: (id: string, message?: string) => http.post<GroupDto>(`/groups/${enc(id)}/requests`, { message }),
  cancelRequest: (id: string) => http.delete<void>(`/groups/${enc(id)}/requests/mine`),
  answerRequest: (id: string, requestId: string, answer: 'approve' | 'decline') => http.post<GroupDto>(`/groups/${enc(id)}/requests/${enc(requestId)}/${answer}`),
  leave: (id: string) => http.post<void>(`/groups/${enc(id)}/leave`),
  removeMember: (id: string, userId: string) => http.delete<void>(`/groups/${enc(id)}/members/${enc(userId)}`),

  live: (id: string) => http.get<GroupLiveStateDto>(`/groups/${enc(id)}/live`),
  startSharing: (id: string) => http.post<{ sharing: boolean }>(`/groups/${enc(id)}/sharing/start`),
  stopSharing: (id: string) => http.post<{ sharing: boolean }>(`/groups/${enc(id)}/sharing/stop`),
  sendLocation: (id: string, fix: LocationPayload) => http.post<{ participant: ParticipantLiveDto }>(`/groups/${enc(id)}/location`, fix, { timeoutMs: 8000 }),

  emergencies: (id: string) => http.get<{ items: EmergencyAlertDto[]; notice: string }>(`/groups/${enc(id)}/emergencies`),
  raiseEmergency: (id: string, body: { type: EmergencyType; note?: string; coord?: LatLng }) =>
    http.post<{ alert: EmergencyAlertDto; notice: string }>(`/groups/${enc(id)}/emergencies`, body),
  updateEmergency: (id: string, alertId: string, status: 'resolved' | 'cancelled') =>
    http.patch<{ alert: EmergencyAlertDto; notice?: string } | EmergencyAlertDto>(`/groups/${enc(id)}/emergencies/${enc(alertId)}`, { status }),
};

/** Every ride the signed-in user can see in lists: joined / requested, invited, then public ones to discover. */
export async function fetchAllGroups(): Promise<Group[]> {
  const [mine, invites, discover] = await Promise.all([groupsApi.list('mine'), groupsApi.list('invites'), groupsApi.list('discover')]);
  const seen = new Set<string>();
  const out: Group[] = [];
  for (const dto of [...mine.items, ...invites.items, ...discover.items]) {
    if (seen.has(dto.id)) continue;
    seen.add(dto.id);
    out.push(mapGroup(dto));
  }
  return out;
}
