/**
 * Live group map state in live mode, built only from what the server sends.
 * Pure functions (unit-tested): no position, speed or status is ever invented
 * here. The shape matches the demo simulator's `GroupLiveState` so the same
 * screens render both.
 */
import type { EmergencyAlert, ParticipantLive } from '../../types/models';
import type { GroupLiveEvent, GroupLiveState } from '../sim/groupSim';

export interface LiveSnapshot {
  groupId: string;
  participants: ParticipantLive[];
  emergencies: EmergencyAlert[];
}

const MAX_EVENTS = 40;
let eventSeq = 0;

function event(text: string, kind: GroupLiveEvent['kind'], now: number): GroupLiveEvent {
  return { id: `ev_${now}_${++eventSeq}`, atSec: 0, at: new Date(now).toISOString(), text, kind };
}

export function addEvent(state: GroupLiveState, text: string, kind: GroupLiveEvent['kind'], now: number = Date.now()): GroupLiveState {
  return { ...state, events: [...state.events, event(text, kind, now)].slice(-MAX_EVENTS) };
}

/** The alert the screens show: the viewer's own active alert first, otherwise the oldest active one. */
function pickEmergency(alerts: EmergencyAlert[], myUserId: string): EmergencyAlert | null {
  const active = alerts.filter((a) => a.status === 'active');
  return active.find((a) => a.userId === myUserId) ?? active[0] ?? null;
}

/** Derives the separation fields from the participants' server-assigned statuses. */
function withSeparation(prev: GroupLiveState | undefined, next: GroupLiveState, myUserId: string): GroupLiveState {
  const separated = next.participants.filter((p) => p.status === 'separated');
  const current = separated.find((p) => p.participantId === prev?.separatedId) ?? separated.find((p) => p.userId !== myUserId) ?? separated[0];
  const separatedId = current?.participantId ?? null;
  const wasSeparated = !!prev?.separatedId;
  if (separatedId && separatedId !== prev?.separatedId) {
    // A new separation: show the alert again and forget any earlier hold request.
    return { ...next, separatedId, separationDone: false, separationDismissed: false, regroupRequested: false };
  }
  if (!separatedId && wasSeparated) {
    return { ...next, separatedId: null, separationDone: true, separationDismissed: false, regroupRequested: false };
  }
  return { ...next, separatedId, separationDone: separatedId ? false : (prev?.separationDone ?? false) };
}

export function emptyLive(groupId: string): GroupLiveState {
  return { groupId, tick: 0, participants: [], separatedId: null, separationDone: false, separationDismissed: false, regroupRequested: false, waiting: false, emergency: null, events: [], finished: false };
}

/** Replaces the state with a server snapshot (first join and every reconnect), keeping local UI flags and the event log. */
export function fromSnapshot(prev: GroupLiveState | undefined, snap: LiveSnapshot, myUserId: string): GroupLiveState {
  const base = prev ?? emptyLive(snap.groupId);
  const next: GroupLiveState = { ...base, participants: snap.participants, emergency: pickEmergency(snap.emergencies, myUserId), alerts: snap.emergencies.filter((a) => a.status === 'active') };
  return withSeparation(prev, next, myUserId);
}

export function applyParticipant(state: GroupLiveState, p: ParticipantLive, myUserId: string): GroupLiveState {
  const exists = state.participants.some((x) => x.participantId === p.participantId);
  const participants = exists ? state.participants.map((x) => (x.participantId === p.participantId ? p : x)) : [...state.participants, p];
  return withSeparation(state, { ...state, participants }, myUserId);
}

/** Someone stopped sharing: their marker is removed, not frozen at the last position. */
export function removeParticipant(state: GroupLiveState, participantId: string, myUserId: string): GroupLiveState {
  if (!state.participants.some((p) => p.participantId === participantId)) return state;
  return withSeparation(state, { ...state, participants: state.participants.filter((p) => p.participantId !== participantId) }, myUserId);
}

export function applyEmergency(state: GroupLiveState, alert: EmergencyAlert, myUserId: string): GroupLiveState {
  const others = (state.alerts ?? []).filter((a) => a.id !== alert.id);
  const alerts = alert.status === 'active' ? [...others, alert] : others;
  return { ...state, alerts, emergency: pickEmergency(alerts, myUserId) };
}

/** Ages every "last update" from its timestamp, so a silent rider visibly goes stale. `offsetMs` = server clock minus device clock. */
export function refreshAges(state: GroupLiveState, now: number, offsetMs = 0): GroupLiveState {
  let changed = false;
  const participants = state.participants.map((p) => {
    if (!p.updatedAt) return p;
    const sec = Math.max(0, Math.round((now + offsetMs - new Date(p.updatedAt).getTime()) / 1000));
    if (sec === p.lastUpdateSec) return p;
    changed = true;
    return { ...p, lastUpdateSec: sec };
  });
  return changed ? { ...state, participants } : state;
}
