import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isLiveMode } from '../config/runtime';
import { planRouteBetween, summary, type RouteKey } from '../services/mock';
import { initGroupLive, tickGroupLive, type GroupLiveState } from '../services/sim/groupSim';
import { CRUISE_KMH, activityFromTrack } from '../services/sim/recording';
import type {
  ActivityType,
  EmergencyType,
  Group,
  GroupCompletion,
  GroupStatus,
  Participant,
  UserSummary,
} from '../types/models';
import { uid } from '../utils/format';
import type { Place } from '../utils/places';
import { getMeSummary, getMyId, isMe } from './authStore';
import { useActivityStore } from './activityStore';
import { createLiveGroupActions } from './groupLive';
import { useNotificationStore } from './notificationStore';
import { STORAGE_KEYS, persistStorage } from './storage';

export interface CreateGroupInput {
  name: string;
  description: string;
  activityType: ActivityType;
  /** Demo mode: one of the sample routes. */
  routeKey?: RouteKey;
  /** Live mode: the start point and destination the rider chose. */
  places?: { start: Place; destination: Place };
  scheduledAt: string;
  participantLimit: number;
  visibility: 'public' | 'private';
}

type Membership = 'joined' | 'requested' | 'left';

export interface GroupState {
  created: Group[];
  membership: Record<string, Membership>;
  handledRequests: Record<string, 'approved' | 'rejected'>;
  removed: Record<string, string[]>;
  /** Users invited by username, per group. */
  invited: Record<string, UserSummary[]>;
  statusOverrides: Record<string, GroupStatus>;
  completions: Record<string, { completion: GroupCompletion; activityIds: Record<string, string> }>;
  /** Live simulation state per group. Not persisted. */
  live: Record<string, GroupLiveState>;

  createGroup: (input: CreateGroupInput) => Group;
  deleteGroup: (groupId: string) => void;
  requestToJoin: (group: Group) => void;
  cancelRequest: (groupId: string) => void;
  leaveGroup: (groupId: string) => void;
  answerRequest: (requestId: string, answer: 'approved' | 'rejected') => void;
  removeParticipant: (groupId: string, participantId: string) => void;
  invite: (groupId: string, user: UserSummary) => void;
  startRide: (groupId: string) => void;
  completeRide: (group: Group) => void;

  startLive: (group: Group) => void;
  stopLive: (groupId: string) => void;
  restartLive: (group: Group) => void;
  requestRegroup: (groupId: string) => void;
  dismissSeparation: (groupId: string) => void;
  raiseEmergency: (groupId: string, type: EmergencyType, note?: string) => void;
  resolveEmergency: (groupId: string, outcome: 'resolved' | 'cancelled') => void;
  reset: () => void;

  /* ── Live mode only (see groupLive.ts). In demo mode these are inert. ── */
  /** Whether the signed-in user is sharing their location, per ride. Mirrors the server. */
  sharing: Record<string, boolean>;
  sharingBusy: Record<string, boolean>;
  /** The server's notice about what an emergency alert does and does not do. */
  emergencyNotice: string;
  /** Set when an emergency alert could not be sent. */
  emergencyError: string;
  createGroupLive: (input: CreateGroupInput) => Promise<Group>;
  /** Organiser: change where the ride ends, before or during the ride. Members are told and their maps update. */
  changeDestination: (groupId: string, place: Place) => Promise<Group>;
  joinByCode: (code: string) => Promise<Group>;
  declineInvite: (groupId: string) => void;
  cancelRide: (groupId: string) => void;
  /** Explicit opt-in / opt-out of live location sharing for one ride. Resolves to the resulting state. */
  setSharing: (group: Group, on: boolean) => Promise<boolean>;
  loadEmergencies: (groupId: string) => Promise<void>;
  clearEmergencyError: () => void;
}

const timers: Record<string, ReturnType<typeof setInterval>> = {};
const refCounts: Record<string, number> = {};
/** Latest resolved group per live simulation, so the timer sees participant changes. */
const liveGroups: Record<string, Group> = {};

export const useGroupStore = create<GroupState>()(
  persist(
    (set, get) => {
      const patchLive = (groupId: string, fn: (s: GroupLiveState) => GroupLiveState) => {
        const cur = get().live[groupId];
        if (cur) set((s) => ({ live: { ...s.live, [groupId]: fn(cur) } }));
      };

      return {
        created: [],
        membership: {},
        handledRequests: {},
        removed: {},
        invited: {},
        statusOverrides: {},
        completions: {},
        live: {},

        createGroup: (input) => {
          const id = uid('grp');
          const plan = planRouteBetween(input.routeKey ?? 'ecrMahabalipuram', input.activityType, 600 + get().created.length);
          const me = getMeSummary();
          const group: Group = {
            id,
            name: input.name.trim(),
            description: input.description.trim(),
            activityType: input.activityType,
            organiser: me,
            ...plan,
            scheduledAt: input.scheduledAt,
            status: 'upcoming',
            visibility: input.visibility,
            participantLimit: input.participantLimit,
            participants: [{ id: `p_${getMyId()}`, user: me, role: 'organiser', status: 'ready' }],
            joinRequests: [],
            cover: {
              id: uid('m'),
              type: 'image',
              scene: input.activityType === 'running' || input.activityType === 'walking' ? 'sunriseRun' : 'mountainRoad',
              seed: 700 + get().created.length * 7,
              aspect: 16 / 9,
            },
            inviteCode: `${input.name.replace(/[^A-Za-z]/g, '').slice(0, 5).toUpperCase() || 'RIDE'}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            conversationId: `c_${id}`,
          };
          set((s) => ({ created: [group, ...s.created] }));
          return group;
        },
        deleteGroup: (groupId) => set((s) => ({ created: s.created.filter((g) => g.id !== groupId) })),
        requestToJoin: (group) =>
          set((s) => ({ membership: { ...s.membership, [group.id]: group.visibility === 'public' ? 'joined' : 'requested' } })),
        cancelRequest: (groupId) =>
          set((s) => {
            const m = { ...s.membership };
            delete m[groupId];
            return { membership: m };
          }),
        leaveGroup: (groupId) => set((s) => ({ membership: { ...s.membership, [groupId]: 'left' } })),
        answerRequest: (requestId, answer) => set((s) => ({ handledRequests: { ...s.handledRequests, [requestId]: answer } })),
        removeParticipant: (groupId, participantId) =>
          set((s) => ({ removed: { ...s.removed, [groupId]: [...(s.removed[groupId] ?? []), participantId] } })),
        invite: (groupId, user) =>
          set((s) => {
            const list = s.invited[groupId] ?? [];
            if (list.some((u) => u.id === user.id)) return s;
            return { invited: { ...s.invited, [groupId]: [...list, user] } };
          }),
        startRide: (groupId) => set((s) => ({ statusOverrides: { ...s.statusOverrides, [groupId]: 'live' } })),

        completeRide: (group) => {
          const live = get().live[group.id];
          const startMs = Date.now() - 1000 * 60 * 60 * 3;
          const cruise = CRUISE_KMH[group.activityType] * 0.82;
          const activityIds: Record<string, string> = {};
          const lastIdx = group.route.length - 1;
          const activities = group.participants.map((p, i) => {
            const progress = live?.participants.find((l) => l.participantId === p.id)?.progress ?? 1;
            const done = Math.max(0.05, Math.min(1, progress));
            const end = Math.max(1, Math.round(done * lastIdx));
            const route = group.route.slice(0, end + 1);
            const distanceKm = group.distanceKm * done;
            const movingSec = Math.round((distanceKm / (cruise * (1 - i * 0.012))) * 3600);
            const cps = group.checkpoints.filter((c) => c.routeIndex <= end);
            const stopTotal = cps.reduce((sum, c) => sum + (c.plannedStopMin ?? 8) * 60, 0);
            let clock = 0;
            let prev = 0;
            const stops = cps.map((c) => {
              const prog = c.routeIndex / end;
              clock += Math.round((prog - prev) * movingSec);
              const arrivedSec = clock;
              const durationSec = (c.plannedStopMin ?? 8) * 60;
              clock += durationSec;
              prev = prog;
              return { name: c.name, category: 'rest' as const, progress: Math.min(1, prog), arrivedSec, durationSec, source: 'auto' as const };
            });
            const id = uid('act');
            activityIds[p.id] = id;
            return activityFromTrack({
              id,
              user: p.user,
              type: group.activityType,
              title: group.name,
              startMs,
              startName: group.startName,
              endName: done >= 0.99 ? group.destinationName : 'Ride ended early',
              route,
              elevation: route.map((_, k) => 10 + Math.round(6 * Math.sin(k / 9))),
              distanceKm,
              elapsedSec: movingSec + stopTotal,
              movingSec,
              maxSpeedKmh: cruise * 1.3,
              stops,
              visibility: 'public',
              groupId: group.id,
            });
          });
          const mine = activities.find((a) => isMe(a.user.id)) ?? activities[0];
          const completion: GroupCompletion = {
            endedAt: mine.endedAt,
            distanceKm: mine.stats.distanceKm,
            durationSec: mine.stats.elapsedSec,
            movingSec: mine.stats.movingSec,
            participantSummaries: group.participants.map((p, i) => ({
              participantId: p.id,
              activityId: activityIds[p.id],
              distanceKm: activities[i].stats.distanceKm,
              movingSec: activities[i].stats.movingSec,
              avgSpeedKmh: activities[i].stats.movingAvgSpeedKmh,
              maxSpeedKmh: activities[i].stats.maxSpeedKmh,
            })),
            photos: [],
            timeline: [
              { id: uid('t'), time: mine.startedAt, label: `Group rolled out from ${group.startName}`, kind: 'start' },
              ...mine.stops.map((s) => ({ id: uid('t'), time: s.arrivedAt, label: `Regrouped at ${s.name}`, kind: 'checkpoint' as const })),
              { id: uid('t'), time: mine.endedAt, label: 'Ride completed', kind: 'finish' },
            ],
          };
          useActivityStore.getState().addActivities(activities);
          get().stopLive(group.id);
          set((s) => ({
            statusOverrides: { ...s.statusOverrides, [group.id]: 'completed' },
            completions: { ...s.completions, [group.id]: { completion, activityIds } },
          }));
          useNotificationStore.getState().push({
            type: 'groupUpdate',
            text: `${group.name} is complete. View the group summary and your activity record.`,
            target: { kind: 'group', groupId: group.id },
          });
        },

        startLive: (group) => {
          liveGroups[group.id] = group;
          refCounts[group.id] = (refCounts[group.id] ?? 0) + 1;
          if (!get().live[group.id]) set((s) => ({ live: { ...s.live, [group.id]: initGroupLive(group) } }));
          if (!timers[group.id]) {
            timers[group.id] = setInterval(() => {
              const cur = get().live[group.id];
              const g = liveGroups[group.id];
              if (!cur || !g) return;
              set((s) => ({ live: { ...s.live, [group.id]: tickGroupLive(cur, g, getMyId()) } }));
            }, 1000);
          }
        },
        stopLive: (groupId) => {
          refCounts[groupId] = Math.max(0, (refCounts[groupId] ?? 1) - 1);
          if (refCounts[groupId] === 0 && timers[groupId]) {
            clearInterval(timers[groupId]);
            delete timers[groupId];
          }
        },
        restartLive: (group) => {
          liveGroups[group.id] = group;
          set((s) => ({ live: { ...s.live, [group.id]: initGroupLive(group) } }));
        },
        requestRegroup: (groupId) => patchLive(groupId, (s) => ({ ...s, regroupRequested: true })),
        dismissSeparation: (groupId) => patchLive(groupId, (s) => ({ ...s, separationDismissed: true })),
        raiseEmergency: (groupId, type, note) => {
          const cur = get().live[groupId];
          const me = cur?.participants.find((p) => p.participantId === `p_${getMyId()}`);
          const alert = {
            id: uid('sos'),
            groupId,
            type,
            participantId: `p_${getMyId()}`,
            raisedAt: new Date().toISOString(),
            note,
            status: 'active' as const,
            coord: me?.coord,
          };
          if (cur) {
            patchLive(groupId, (s) => ({
              ...s,
              emergency: alert,
              events: [...s.events, { id: uid('e'), atSec: s.tick, text: 'Emergency demo alert raised by you', kind: 'emergency' }],
            }));
          } else {
            set((s) => ({
              live: {
                ...s.live,
                [groupId]: {
                  groupId,
                  tick: 0,
                  participants: [],
                  separatedId: null,
                  separationDone: false,
                  separationDismissed: false,
                  regroupRequested: false,
                  waiting: false,
                  emergency: alert,
                  events: [],
                  finished: false,
                },
              },
            }));
          }
          useNotificationStore.getState().push({
            type: 'emergencyDemo',
            text: 'Demo: you raised an emergency alert. No real notification was sent.',
            target: { kind: 'groupMap', groupId },
            actor: summary(getMyId()),
          });
        },
        resolveEmergency: (groupId, outcome) =>
          patchLive(groupId, (s) => ({
            ...s,
            emergency: null,
            events: [
              ...s.events,
              { id: uid('e'), atSec: s.tick, text: outcome === 'resolved' ? 'Emergency demo resolved' : 'Emergency demo cancelled', kind: 'emergency' },
            ],
          })),
        reset: () => {
          Object.keys(timers).forEach((k) => {
            clearInterval(timers[k]);
            delete timers[k];
          });
          set({ created: [], membership: {}, handledRequests: {}, removed: {}, invited: {}, statusOverrides: {}, completions: {}, live: {} });
        },

        // Demo mode has no server: these exist only so both modes share one store shape.
        sharing: {},
        sharingBusy: {},
        emergencyNotice: '',
        emergencyError: '',
        createGroupLive: async (input) => get().createGroup(input),
        changeDestination: async () => {
          throw new Error('Changing the destination needs a connection to the server');
        },
        joinByCode: async () => {
          throw new Error('Invite codes need a connection to the server');
        },
        declineInvite: () => undefined,
        cancelRide: () => undefined,
        setSharing: async () => false,
        loadEmergencies: async () => undefined,
        clearEmergencyError: () => undefined,

        ...(isLiveMode ? createLiveGroupActions(set, get) : {}),
      };
    },
    {
      name: STORAGE_KEYS.group,
      storage: persistStorage,
      partialize: (s) =>
        isLiveMode
          ? {}
          : {
        created: s.created,
        membership: s.membership,
        handledRequests: s.handledRequests,
        removed: s.removed,
        invited: s.invited,
        statusOverrides: s.statusOverrides,
        completions: s.completions,
      },
    },
  ),
);

type GroupSlice = Pick<GroupState, 'membership' | 'handledRequests' | 'removed' | 'statusOverrides' | 'completions'>;

/**
 * Merge the user's local changes (joined / left, approved requests, removed
 * riders, started / completed rides) into a group returned by the API.
 */
export function resolveGroup(base: Group, s: GroupSlice, me: UserSummary): Group {
  const removed = s.removed[base.id] ?? [];
  let participants: Participant[] = base.participants.filter((p) => !removed.includes(p.id));
  const approved = base.joinRequests.filter((r) => s.handledRequests[r.id] === 'approved');
  for (const r of approved) {
    if (!participants.some((p) => p.user.id === r.user.id) && !removed.includes(`p_${r.user.id}`)) {
      participants.push({ id: `p_${r.user.id}`, user: r.user, role: 'member', status: 'ready' });
    }
  }
  const membership = s.membership[base.id];
  const hasMe = participants.some((p) => p.user.id === me.id);
  if (membership === 'joined' && !hasMe) {
    participants = [...participants, { id: `p_${me.id}`, user: me, role: 'member', status: 'ready' }];
  } else if (membership === 'left' && hasMe) {
    participants = participants.filter((p) => p.user.id !== me.id);
  }
  const done = s.completions[base.id];
  const status = s.statusOverrides[base.id] ?? base.status;
  if (done) {
    participants = participants.map((p) => ({ ...p, status: 'arrived', activityId: done.activityIds[p.id] ?? p.activityId }));
  } else if (status === 'live' && base.status !== 'live') {
    participants = participants.map((p) => ({ ...p, status: 'riding' }));
  }
  return {
    ...base,
    status,
    participants,
    joinRequests: base.joinRequests.filter((r) => !s.handledRequests[r.id]),
    completion: done?.completion ?? base.completion,
  };
}

export type MyGroupRole = 'organiser' | 'member' | 'requested' | 'none';

export function myRoleIn(group: Group, membership: Record<string, Membership>): MyGroupRole {
  const mine = group.participants.find((p) => isMe(p.user.id));
  if (mine) return mine.role === 'organiser' ? 'organiser' : 'member';
  if (membership[group.id] === 'requested') return 'requested';
  if (membership[group.id] !== 'left' && group.myMembership?.status === 'requested') return 'requested';
  return 'none';
}
