/**
 * Local simulator for a live group activity: moves every participant along the
 * planned route, demonstrates one rider becoming separated, the regroup flow
 * and the emergency demo. In production these positions arrive over Socket.IO.
 */
import type { EmergencyAlert, Group, ParticipantLive, ParticipantStatus } from '../../types/models';
import { pointAtProgress } from '../../utils/geo';

export interface GroupLiveEvent {
  id: string;
  atSec: number;
  /** Live mode: the real time of the event. */
  at?: string;
  text: string;
  kind: 'info' | 'separation' | 'regroup' | 'emergency' | 'checkpoint';
}

export interface GroupLiveState {
  groupId: string;
  /** Real seconds since the simulation started. */
  tick: number;
  participants: ParticipantLive[];
  /** Participant currently separated from the group, if any. */
  separatedId: string | null;
  /** The demo separation happens once per session. */
  separationDone: boolean;
  separationDismissed: boolean;
  regroupRequested: boolean;
  /** True while the main group is holding position for a separated rider. */
  waiting: boolean;
  emergency: EmergencyAlert | null;
  /** Live mode: every active alert in the ride. */
  alerts?: EmergencyAlert[];
  events: GroupLiveEvent[];
  finished: boolean;
}

/** Simulated seconds per real second, so progress is visible during a demo. */
const TIME_SCALE = 12;
const SEPARATION_START_TICK = 10;
const SEPARATION_HALT_TICKS = 22;
const SEPARATION_GAP_KM = 1.2;
const REGROUP_GAP_KM = 0.25;

const PACE: Record<Group['activityType'], number> = {
  motorcycle: 54,
  car: 58,
  cycling: 23,
  running: 10,
  walking: 5,
  hiking: 3.5,
};

/** Which participant demonstrates separation (never the current user, never the organiser). */
function pickSeparated(group: Group, meId: string): string | null {
  const c = group.participants.filter((p) => p.user.id !== meId && p.role !== 'organiser');
  return c.length > 0 ? c[Math.min(1, c.length - 1)].id : null;
}

export function initGroupLive(group: Group): GroupLiveState {
  const base = group.status === 'live' && group.id === 'g1' ? 0.3 : 0.02;
  return {
    groupId: group.id,
    tick: 0,
    participants: group.participants.map((p, i) => {
      const progress = Math.max(0, base - i * 0.006);
      return {
        participantId: p.id,
        coord: pointAtProgress(group.route, progress),
        progress,
        speedKmh: 0,
        distanceKm: progress * group.distanceKm,
        status: 'riding' as ParticipantStatus,
        lastUpdateSec: 1 + (i % 3),
        gapKm: 0,
      };
    }),
    separatedId: null,
    separationDone: false,
    separationDismissed: false,
    regroupRequested: false,
    waiting: false,
    emergency: null,
    events: [{ id: 'e0', atSec: 0, text: 'Live tracking started (simulated)', kind: 'info' }],
    finished: false,
  };
}

export function tickGroupLive(state: GroupLiveState, group: Group, meId: string): GroupLiveState {
  if (state.finished) return state;
  const tick = state.tick + 1;
  const pace = PACE[group.activityType];
  const demoId = pickSeparated(group, meId);
  const events = [...state.events];
  const pushEvent = (text: string, kind: GroupLiveEvent['kind']) =>
    events.push({ id: `e${tick}_${events.length}`, atSec: tick, text, kind });

  const emergencyActive = state.emergency?.status === 'active';
  const inHalt = !state.separationDone && tick >= SEPARATION_START_TICK && tick < SEPARATION_START_TICK + SEPARATION_HALT_TICKS;
  let separatedId = state.separatedId;
  let separationDone = state.separationDone;
  let waiting = state.waiting;
  let regroupRequested = state.regroupRequested;
  let separationDismissed = state.separationDismissed;

  // Leader progress = furthest non-separated rider.
  const packLead = Math.max(...state.participants.filter((p) => p.participantId !== separatedId).map((p) => p.progress));

  const participants = state.participants.map((p, i) => {
    const isDemo = p.participantId === demoId;
    const isSeparated = p.participantId === separatedId;
    let speed = pace * (0.94 + 0.1 * Math.sin(tick * 0.5 + i * 1.7));
    let status: ParticipantStatus = 'riding';

    if (emergencyActive) {
      // Everyone holds position during an emergency demo.
      speed = 0;
      status = p.participantId === state.emergency?.participantId ? 'emergency' : 'stopped';
    } else if (isDemo && inHalt) {
      speed = 0;
      status = isSeparated ? 'separated' : 'stopped';
    } else if (isSeparated) {
      // Rejoining at a normal, safe pace — the group waits rather than the rider rushing.
      speed = pace * 0.98;
      status = 'separated';
    } else if (waiting) {
      speed = 0;
      status = 'stopped';
    } else {
      // Keep a tidy staggered formation behind the leader.
      const slot = packLead - i * 0.004;
      if (p.progress > slot + 0.002) speed *= 0.8;
    }

    const stepKm = (speed * TIME_SCALE) / 3600;
    const progress = Math.min(1, p.progress + (group.distanceKm > 0 ? stepKm / group.distanceKm : 0));
    if (progress >= 1 && !emergencyActive) status = 'arrived';
    return {
      ...p,
      progress,
      coord: pointAtProgress(group.route, progress),
      speedKmh: Math.round(speed),
      distanceKm: Math.round(progress * group.distanceKm * 10) / 10,
      status,
      lastUpdateSec: status === 'separated' ? 4 + ((tick * 7) % 30) : 1 + ((tick + i) % 4),
      gapKm: 0,
    };
  });

  const lead = Math.max(...participants.filter((p) => p.participantId !== demoId).map((p) => p.progress));
  const withGaps = participants.map((p) => ({
    ...p,
    gapKm: Math.max(0, Math.round((lead - p.progress) * group.distanceKm * 10) / 10),
  }));

  // Separation detection for the demo rider.
  const demo = withGaps.find((p) => p.participantId === demoId);
  if (demo && !separationDone && !emergencyActive) {
    if (!separatedId && demo.gapKm >= SEPARATION_GAP_KM) {
      separatedId = demo.participantId;
      const name = group.participants.find((p) => p.id === demoId)?.user.name.split(' ')[0] ?? 'A rider';
      pushEvent(`${name} is ${demo.gapKm.toFixed(1)} km behind the group`, 'separation');
    }
    if (separatedId && regroupRequested && !waiting) {
      waiting = true;
      pushEvent('Group is holding position to regroup', 'regroup');
    }
    if (separatedId && demo.gapKm <= REGROUP_GAP_KM && tick > SEPARATION_START_TICK + SEPARATION_HALT_TICKS) {
      separatedId = null;
      separationDone = true;
      waiting = false;
      regroupRequested = false;
      separationDismissed = false;
      pushEvent('Group is back together', 'regroup');
    }
  }

  const final = withGaps.map((p) =>
    p.participantId === separatedId && p.status !== 'emergency' ? { ...p, status: 'separated' as ParticipantStatus } : p,
  );
  const finished = final.every((p) => p.status === 'arrived');
  if (finished) pushEvent('Everyone has arrived', 'info');

  return {
    ...state,
    tick,
    participants: final,
    separatedId,
    separationDone,
    separationDismissed,
    regroupRequested,
    waiting,
    events: events.slice(-30),
    finished,
  };
}
