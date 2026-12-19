/**
 * Live-mode behaviour of the group store: every action talks to the API and
 * the realtime connection instead of the demo simulator.
 *
 * The local "overlay" slices of the store (membership, statusOverrides, …) are
 * used only as optimistic state: set when the user acts, cleared as soon as
 * the server has answered and the ride has been reloaded.
 *
 * Location privacy rules enforced here:
 *  - nothing is sent until the rider turns sharing on for that ride
 *  - location permission is requested at that moment, never earlier
 *  - the sharing flag shown in the UI is the server's, and the position feed
 *    stops the moment the server says sharing ended
 */
import { isHttpError } from '../services/http';
import {
  fetchAllGroups,
  groupsApi,
  mapEmergency,
  mapGroup,
  mapParticipantLive,
  type EmergencyAlertDto,
  type GroupDto,
  type GroupLiveStateDto,
  type ParticipantLiveDto,
} from '../services/http/groups';
import { messagesApi } from '../services/http/messages';
import { queryClient } from '../services/queryClient';
import { realtime, RealtimeError } from '../services/realtime';
import { addEvent, applyEmergency, applyParticipant, emptyLive, fromSnapshot, refreshAges, removeParticipant } from '../services/realtime/liveState';
import { activeFeedGroupId, currentCoordIfPermitted, startLocationFeed, stopLocationFeed } from '../services/realtime/locationFeed';
import type { GroupLiveState } from '../services/sim/groupSim';
import { getReadiness, requestForeground } from '../tracking/permissions';
import type { Group } from '../types/models';
import { getMyId } from './authStore';
import type { CreateGroupInput, GroupState } from './groupStore';
import type { Place } from '../utils/places';
import { toast } from './toastStore';

type Set = (partial: Partial<GroupState> | ((s: GroupState) => Partial<GroupState>)) => void;
type Get = () => GroupState;

const errorText = (e: unknown, fallback: string) => (isHttpError(e) && e.message ? e.message : e instanceof RealtimeError ? fallback : fallback);

const ENDED_TEXT: Record<string, string> = {
  stopped: 'Location sharing stopped',
  left: 'Location sharing stopped: you left the ride',
  removed: 'Location sharing stopped: you were removed from the ride',
  finished: 'The ride finished. Location sharing has stopped.',
  cancelled: 'The ride was cancelled. Location sharing has stopped.',
  expired: 'Location sharing stopped after 30 minutes without a position',
  account_inactive: 'Location sharing stopped',
  group_not_live: 'The ride is no longer live. Location sharing has stopped.',
  not_sharing: 'Location sharing has stopped',
  not_a_member: 'Location sharing stopped: you are no longer in this ride',
  forbidden: 'Location sharing has stopped',
};

/** Reloads rides from the server (lists and the open detail). */
export function refreshGroups(groupId?: string) {
  void queryClient.invalidateQueries({ queryKey: ['groups'] });
  if (groupId) void queryClient.invalidateQueries({ queryKey: ['group', groupId] });
}

function putGroup(dto: GroupDto): Group {
  const group = mapGroup(dto);
  queryClient.setQueryData(['group', group.id], group);
  queryClient.setQueryData<Group[]>(['groups'], (list) => {
    if (!list) return list;
    return list.some((g) => g.id === group.id) ? list.map((g) => (g.id === group.id ? { ...group, route: group.route.length ? group.route : g.route } : g)) : [group, ...list];
  });
  return group;
}

function cachedGroups(): Group[] {
  const out: Group[] = [...(queryClient.getQueryData<Group[]>(['groups']) ?? [])];
  for (const [, g] of queryClient.getQueriesData<Group | null>({ queryKey: ['group'] })) if (g) out.unshift(g);
  return out;
}

export function createLiveGroupActions(set: Set, get: Get): Partial<GroupState> {
  /** Views currently showing each ride's live map. */
  const viewers: Record<string, number> = {};
  let serverOffsetMs = 0;
  let wired = false;
  let ageTimer: ReturnType<typeof setInterval> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;

  const myId = () => getMyId();
  const patch = (groupId: string, fn: (s: GroupLiveState) => GroupLiveState) =>
    set((s) => {
      const cur = s.live[groupId];
      if (!cur) return {};
      const next = fn(cur);
      return next === cur ? {} : { live: { ...s.live, [groupId]: next } };
    });
  const dropKey = <T,>(rec: Record<string, T>, key: string) => {
    const { [key]: _gone, ...rest } = rec;
    return rest;
  };

  /** Runs a server call behind an optimistic overlay, then drops the overlay and reloads. */
  async function act<T>(groupId: string, call: () => Promise<T>, failText: string, clear: () => void): Promise<T | undefined> {
    try {
      const res = await call();
      if (res && typeof res === 'object' && 'participants' in (res as object) && 'organiser' in (res as object)) putGroup(res as unknown as GroupDto);
      return res;
    } catch (e) {
      toast(errorText(e, failText), 'danger');
      return undefined;
    } finally {
      clear();
      refreshGroups(groupId);
    }
  }

  const sharingEnded = (groupId: string, reason: string, quiet = false) => {
    if (activeFeedGroupId() === groupId) stopLocationFeed();
    const was = get().sharing[groupId];
    set((s) => ({ sharing: { ...s.sharing, [groupId]: false } }));
    patch(groupId, (st) => removeParticipant(st, st.participants.find((p) => p.userId === myId())?.participantId ?? '', myId()));
    if (was && !quiet) toast(ENDED_TEXT[reason] ?? 'Location sharing has stopped', 'info');
  };

  const feedCallbacks = (groupId: string) => ({
    onParticipant: (p: ParticipantLiveDto) => patch(groupId, (st) => applyParticipant(st, mapParticipantLive(p), myId())),
    onEnded: (code: string) => sharingEnded(groupId, code),
  });

  /** Applies a server snapshot. If the server says we are sharing, resume the feed only when permission is already granted. */
  const applySnapshot = (dto: GroupLiveStateDto) => {
    serverOffsetMs = new Date(dto.serverTime).getTime() - Date.now();
    const snap = { groupId: dto.groupId, participants: dto.participants.map(mapParticipantLive), emergencies: dto.emergencies.map(mapEmergency) };
    set((s) => ({ live: { ...s.live, [dto.groupId]: fromSnapshot(s.live[dto.groupId], snap, myId()) }, sharing: { ...s.sharing, [dto.groupId]: dto.sharing } }));
    if (dto.status !== 'live') {
      if (activeFeedGroupId() === dto.groupId) stopLocationFeed();
      return;
    }
    if (dto.sharing && activeFeedGroupId() !== dto.groupId) {
      void getReadiness().then(async (r) => {
        if (r.foreground === 'granted' && r.servicesEnabled) {
          await startLocationFeed(dto.groupId, feedCallbacks(dto.groupId));
        } else {
          // Sharing was left on from an earlier session but this device cannot provide a position: turn it off rather than show a stale "sharing" state.
          await groupsApi.stopSharing(dto.groupId).catch(() => undefined);
          sharingEnded(dto.groupId, 'stopped', true);
        }
      });
    }
  };

  const join = async (groupId: string) => {
    try {
      const ack = await realtime.request<{ state: GroupLiveStateDto }>('group:join', { groupId });
      applySnapshot(ack.state);
    } catch {
      // Socket down or not ready: the REST snapshot keeps the map truthful until it reconnects.
      try {
        applySnapshot(await groupsApi.live(groupId));
      } catch {
        // offline: keep what we have
      }
    }
  };

  const openIds = () => Object.keys(viewers).filter((id) => viewers[id] > 0);

  const wire = () => {
    if (wired) return;
    wired = true;
    realtime.onReady(() => openIds().forEach((id) => void join(id)));
    realtime.on('group:state', (dto: GroupLiveStateDto) => {
      if (viewers[dto.groupId] > 0) applySnapshot(dto);
    });
    realtime.on('participant:update', (m: { groupId: string; participant: ParticipantLiveDto }) =>
      patch(m.groupId, (st) => applyParticipant(st, mapParticipantLive(m.participant), myId())),
    );
    realtime.on('sharing:changed', (m: { groupId: string; participantId: string; userId: string; sharing: boolean }) => {
      const name = cachedGroups().find((g) => g.id === m.groupId)?.participants.find((p) => p.id === m.participantId)?.user.name.split(' ')[0] ?? 'A rider';
      patch(m.groupId, (st) => {
        const next = m.sharing ? st : removeParticipant(st, m.participantId, myId());
        return m.userId === myId() ? next : addEvent(next, m.sharing ? `${name} started sharing their location` : `${name} stopped sharing their location`, 'info');
      });
      void queryClient.invalidateQueries({ queryKey: ['group', m.groupId] });
    });
    realtime.on('sharing:ended', (m: { groupId: string; reason: string }) => sharingEnded(m.groupId, m.reason));
    realtime.on('group:alert', (m: { groupId: string; kind: string; participantId: string; gapKm: number }) => {
      if (m.kind !== 'separation') return;
      const name = cachedGroups().find((g) => g.id === m.groupId)?.participants.find((p) => p.id === m.participantId)?.user.name.split(' ')[0] ?? 'A rider';
      patch(m.groupId, (st) => addEvent(st, `${name} is ${m.gapKm.toFixed(1)} km from the group`, 'separation'));
    });
    const onEmergency = (raised: boolean) => (m: { groupId: string; alert: EmergencyAlertDto; notice?: string }) => {
      const alert = mapEmergency(m.alert);
      if (m.notice) set({ emergencyNotice: m.notice });
      const who = cachedGroups().find((g) => g.id === m.groupId)?.participants.find((p) => p.id === alert.participantId)?.user.name.split(' ')[0] ?? 'A rider';
      set((s) => {
        const cur = s.live[m.groupId] ?? emptyLive(m.groupId);
        const next = addEvent(
          applyEmergency(cur, alert, myId()),
          raised ? `${alert.userId === myId() ? 'You' : who} raised an emergency alert` : `Emergency alert ${alert.status === 'cancelled' ? 'cancelled' : 'resolved'}`,
          'emergency',
        );
        return { live: { ...s.live, [m.groupId]: next } };
      });
      if (raised && alert.userId !== myId()) toast(`${who} raised an emergency alert`, 'danger');
    };
    realtime.on('emergency:raised', onEmergency(true));
    realtime.on('emergency:updated', onEmergency(false));
    realtime.on('group:updated', (m: { groupId: string }) => refreshGroups(m.groupId));
  };
  wire();

  const tick = () => {
    const now = Date.now();
    for (const id of openIds()) patch(id, (st) => refreshAges(st, now, serverOffsetMs));
  };

  return {
    sharing: {},
    sharingBusy: {},
    emergencyNotice: '',

    // Never used in live mode: rides are created on the server (createGroupLive).
    createGroup: () => {
      throw new Error('createGroup is demo-only; use createGroupLive');
    },
    createGroupLive: async (input: CreateGroupInput) => {
      // The rider's chosen places supply the start and destination; the server plans the route itself.
      const places = input.places;
      if (!places) throw new Error('Choose a starting point and a destination');
      const dto = await groupsApi.create({
        name: input.name.trim(),
        description: input.description.trim(),
        activityType: input.activityType,
        visibility: input.visibility,
        startName: places.start.name,
        startCoord: places.start.coord,
        destinationName: places.destination.name,
        destinationCoord: places.destination.coord,
        scheduledAt: input.scheduledAt,
        participantLimit: Math.max(2, Math.min(100, input.participantLimit)),
        checkpoints: [],
      });
      const group = putGroup(dto);
      refreshGroups();
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      return group;
    },
    changeDestination: async (groupId: string, place: Place) => {
      const group = putGroup(await groupsApi.update(groupId, { destinationName: place.name, destinationCoord: place.coord }));
      refreshGroups(groupId);
      return group;
    },
    joinByCode: async (code: string) => {
      const group = putGroup(await groupsApi.joinByCode(code));
      refreshGroups(group.id);
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      return group;
    },
    deleteGroup: (groupId) => {
      void act(groupId, () => groupsApi.remove(groupId), 'Could not delete the ride', () => undefined);
    },
    requestToJoin: (group) => {
      const invited = group.myMembership?.status === 'invited';
      set((s) => ({ membership: { ...s.membership, [group.id]: invited ? 'joined' : 'requested' } }));
      void act(
        group.id,
        () => (invited ? groupsApi.acceptInvite(group.id) : groupsApi.requestToJoin(group.id)),
        invited ? 'Could not join the ride' : 'Could not send the join request',
        () => set((s) => ({ membership: dropKey(s.membership, group.id) })),
      ).then(() => void queryClient.invalidateQueries({ queryKey: ['conversations'] }));
    },
    declineInvite: (groupId: string) => {
      void act(groupId, () => groupsApi.declineInvite(groupId), 'Could not decline the invitation', () => undefined);
    },
    cancelRequest: (groupId) => {
      set((s) => ({ membership: { ...s.membership, [groupId]: 'left' } }));
      void act(groupId, () => groupsApi.cancelRequest(groupId), 'Could not cancel the request', () => set((s) => ({ membership: dropKey(s.membership, groupId) })));
    },
    leaveGroup: (groupId) => {
      set((s) => ({ membership: { ...s.membership, [groupId]: 'left' } }));
      if (activeFeedGroupId() === groupId) stopLocationFeed();
      void act(groupId, () => groupsApi.leave(groupId), 'Could not leave the ride', () => set((s) => ({ membership: dropKey(s.membership, groupId) }))).then(
        () => void queryClient.invalidateQueries({ queryKey: ['conversations'] }),
      );
    },
    answerRequest: (requestId, answer) => {
      const group = cachedGroups().find((g) => g.joinRequests.some((r) => r.id === requestId));
      if (!group) return;
      set((s) => ({ handledRequests: { ...s.handledRequests, [requestId]: answer } }));
      void act(
        group.id,
        () => groupsApi.answerRequest(group.id, requestId, answer === 'approved' ? 'approve' : 'decline'),
        'Could not answer the request',
        () => set((s) => ({ handledRequests: dropKey(s.handledRequests, requestId) })),
      );
    },
    removeParticipant: (groupId, participantId) => {
      const userId = cachedGroups().find((g) => g.id === groupId)?.participants.find((p) => p.id === participantId)?.user.id;
      if (!userId) return;
      set((s) => ({ removed: { ...s.removed, [groupId]: [...(s.removed[groupId] ?? []), participantId] } }));
      void act(groupId, () => groupsApi.removeMember(groupId, userId), 'Could not remove this participant', () => set((s) => ({ removed: dropKey(s.removed, groupId) })));
    },
    invite: (groupId, user) => {
      set((s) => {
        const list = s.invited[groupId] ?? [];
        return list.some((u) => u.id === user.id) ? {} : { invited: { ...s.invited, [groupId]: [...list, user] } };
      });
      void act(groupId, () => groupsApi.invite(groupId, [user.id]), `Could not invite ${user.name}`, () =>
        set((s) => ({ invited: { ...s.invited, [groupId]: (s.invited[groupId] ?? []).filter((u) => u.id !== user.id) } })),
      );
    },
    startRide: (groupId) => {
      set((s) => ({ statusOverrides: { ...s.statusOverrides, [groupId]: 'live' } }));
      void act(groupId, () => groupsApi.start(groupId), 'Could not start the ride', () => set((s) => ({ statusOverrides: dropKey(s.statusOverrides, groupId) })));
    },
    completeRide: (group) => {
      set((s) => ({ statusOverrides: { ...s.statusOverrides, [group.id]: 'completed' } }));
      if (activeFeedGroupId() === group.id) stopLocationFeed();
      void act(group.id, () => groupsApi.finish(group.id), 'Could not end the ride', () => set((s) => ({ statusOverrides: dropKey(s.statusOverrides, group.id) })));
    },
    cancelRide: (groupId: string) => {
      if (activeFeedGroupId() === groupId) stopLocationFeed();
      void act(groupId, () => groupsApi.cancel(groupId), 'Could not cancel the ride', () => undefined);
    },

    /* ───────────── live map ───────────── */

    startLive: (group) => {
      viewers[group.id] = (viewers[group.id] ?? 0) + 1;
      if (!get().live[group.id]) set((s) => ({ live: { ...s.live, [group.id]: emptyLive(group.id) } }));
      if (viewers[group.id] === 1) void join(group.id);
      if (!ageTimer) ageTimer = setInterval(tick, 5000);
      // While the socket is down, poll the REST snapshot so the map does not silently freeze.
      if (!pollTimer)
        pollTimer = setInterval(() => {
          if (realtime.status() !== 'online') openIds().forEach((id) => void groupsApi.live(id).then(applySnapshot).catch(() => undefined));
        }, 10_000);
    },
    stopLive: (groupId) => {
      viewers[groupId] = Math.max(0, (viewers[groupId] ?? 1) - 1);
      if (viewers[groupId] === 0) void realtime.request('group:leave', { groupId }).catch(() => undefined); // closing the view does not stop sharing
      if (openIds().length === 0) {
        if (ageTimer) clearInterval(ageTimer);
        if (pollTimer) clearInterval(pollTimer);
        ageTimer = null;
        pollTimer = null;
      }
    },
    restartLive: (group) => void join(group.id),
    dismissSeparation: (groupId) => patch(groupId, (s) => ({ ...s, separationDismissed: true })),
    requestRegroup: (groupId) => {
      // There is no "hold" command on the server: the request is a real message in the ride's chat.
      const group = cachedGroups().find((g) => g.id === groupId);
      const st = get().live[groupId];
      const who = group?.participants.find((p) => p.id === st?.separatedId)?.user.name.split(' ')[0];
      if (!group?.conversationId) {
        toast('Join the ride to message the group', 'danger');
        return;
      }
      patch(groupId, (s) => ({ ...s, regroupRequested: true }));
      messagesApi
        .send(group.conversationId, { clientId: `regroup_${groupId}_${Date.now()}`, text: who ? `Regroup request: please hold at the next safe spot so ${who} can catch up.` : 'Regroup request: please hold at the next safe spot.' })
        .then(() => {
          patch(groupId, (s) => addEvent(s, 'You asked the group to hold position (sent to the ride chat)', 'regroup'));
          void queryClient.invalidateQueries({ queryKey: ['thread', group.conversationId] });
        })
        .catch((e) => {
          patch(groupId, (s) => ({ ...s, regroupRequested: false }));
          toast(errorText(e, 'Could not send the hold request'), 'danger');
        });
    },

    setSharing: async (group: Group, on: boolean) => {
      const id = group.id;
      if (get().sharingBusy[id]) return get().sharing[id] ?? false;
      set((s) => ({ sharingBusy: { ...s.sharingBusy, [id]: true } }));
      try {
        if (!on) {
          stopLocationFeed();
          try {
            await realtime.request('sharing:stop', { groupId: id });
          } catch {
            await groupsApi.stopSharing(id);
          }
          sharingEnded(id, 'stopped', true);
          toast('Location sharing stopped', 'info');
          return false;
        }
        // Explicit opt-in: this is the only place a ride asks for location access.
        const ready = await requestForeground();
        if (!ready.servicesEnabled) {
          toast('Turn on location services to share your position', 'danger');
          return false;
        }
        if (ready.foreground !== 'granted') {
          toast('Location permission is needed to share your position with the ride', 'danger');
          return false;
        }
        try {
          await realtime.request('sharing:start', { groupId: id });
        } catch (e) {
          if (e instanceof RealtimeError && e.code !== 'not_connected' && e.code !== 'timeout' && e.code !== 'token_expired') throw e;
          await groupsApi.startSharing(id);
        }
        const started = await startLocationFeed(id, feedCallbacks(id));
        if (!started) {
          await groupsApi.stopSharing(id).catch(() => undefined);
          toast('Could not read your position. Location sharing is off.', 'danger');
          return false;
        }
        set((s) => ({ sharing: { ...s.sharing, [id]: true } }));
        toast('Sharing your live location with this ride', 'success');
        return true;
      } catch (e) {
        const code = e instanceof RealtimeError ? e.code : isHttpError(e) ? e.code : '';
        toast(code === 'group_not_live' ? 'Location can be shared only while the ride is live' : errorText(e, 'Could not change location sharing'), 'danger');
        return get().sharing[id] ?? false;
      } finally {
        set((s) => ({ sharingBusy: { ...s.sharingBusy, [id]: false } }));
      }
    },

    /* ───────────── emergency ───────────── */

    raiseEmergency: (groupId, type, note) => {
      void (async () => {
        try {
          // Include a position only if the rider already granted location access; never prompt during an emergency.
          const coord = await currentCoordIfPermitted();
          const res = await groupsApi.raiseEmergency(groupId, { type, note, coord });
          const alert = mapEmergency(res.alert);
          set((s) => ({ emergencyNotice: res.notice, live: { ...s.live, [groupId]: applyEmergency(s.live[groupId] ?? emptyLive(groupId), alert, myId()) } }));
        } catch (e) {
          set({ emergencyError: errorText(e, 'The alert could not be sent. Check your connection and try again, or call for help directly.') });
          toast('The alert was NOT sent', 'danger');
        }
      })();
    },
    resolveEmergency: (groupId, outcome) => {
      const st = get().live[groupId];
      const alert = (st?.alerts ?? []).find((a) => a.userId === myId()) ?? st?.emergency;
      if (!alert) return;
      void groupsApi
        .updateEmergency(groupId, alert.id, outcome)
        .then(() => patch(groupId, (s) => applyEmergency(s, { ...alert, status: outcome }, myId())))
        .catch((e) => toast(errorText(e, 'Could not update the alert'), 'danger'));
    },
    loadEmergencies: async (groupId: string) => {
      try {
        const res = await groupsApi.emergencies(groupId);
        set((s) => {
          let st = s.live[groupId] ?? emptyLive(groupId);
          st = { ...st, alerts: [], emergency: null };
          for (const a of res.items) st = applyEmergency(st, mapEmergency(a), myId());
          return { emergencyNotice: res.notice, live: { ...s.live, [groupId]: st } };
        });
      } catch {
        // not a member, or offline: the screen shows its normal state
      }
    },
    clearEmergencyError: () => set({ emergencyError: '' }),

    reset: () => {
      stopLocationFeed();
      set({ created: [], membership: {}, handledRequests: {}, removed: {}, invited: {}, statusOverrides: {}, completions: {}, live: {}, sharing: {}, sharingBusy: {}, emergencyNotice: '', emergencyError: '' });
    },
  };
}

/** Called when the signed-in session ends: nothing may keep sending positions. */
export function stopAllLiveSharing() {
  stopLocationFeed();
}

export { fetchAllGroups };
