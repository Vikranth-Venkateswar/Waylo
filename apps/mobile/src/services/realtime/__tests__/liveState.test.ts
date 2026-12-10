import { describe, expect, it } from 'vitest';
import type { EmergencyAlert, ParticipantLive } from '../../../types/models';
import { addEvent, applyEmergency, applyParticipant, fromSnapshot, refreshAges, removeParticipant } from '../liveState';

const ME = 'me';
const p = (id: string, over: Partial<ParticipantLive> = {}): ParticipantLive => ({
  participantId: `p_${id}`,
  userId: id,
  coord: { latitude: 12, longitude: 80 },
  progress: 0.2,
  speedKmh: null,
  distanceKm: 4,
  status: 'riding',
  lastUpdateSec: 0,
  gapKm: 0,
  updatedAt: '2026-01-01T00:00:00.000Z',
  headingDeg: null,
  accuracyM: null,
  batteryPct: null,
  ...over,
});
const alert = (id: string, userId: string, status: EmergencyAlert['status'] = 'active'): EmergencyAlert => ({ id, groupId: 'g', type: 'breakdown', participantId: `p_${userId}`, userId, raisedAt: '2026-01-01T00:00:00.000Z', status });

describe('live group state (live mode)', () => {
  it('shows only the riders the server says are sharing, with unknown readings left null', () => {
    const s = fromSnapshot(undefined, { groupId: 'g', participants: [p('a')], emergencies: [] }, ME);
    expect(s.participants.map((x) => x.participantId)).toEqual(['p_a']);
    expect(s.participants[0].speedKmh).toBeNull();
    expect(s.separatedId).toBeNull();
    expect(s.finished).toBe(false);
  });

  it('adds a new rider on their first position and replaces it on the next', () => {
    let s = fromSnapshot(undefined, { groupId: 'g', participants: [], emergencies: [] }, ME);
    s = applyParticipant(s, p('a', { distanceKm: 1 }), ME);
    s = applyParticipant(s, p('a', { distanceKm: 2, speedKmh: 40 }), ME);
    expect(s.participants).toHaveLength(1);
    expect(s.participants[0]).toMatchObject({ distanceKm: 2, speedKmh: 40 });
  });

  it('removes the marker when a rider stops sharing', () => {
    let s = fromSnapshot(undefined, { groupId: 'g', participants: [p('a'), p('b')], emergencies: [] }, ME);
    s = removeParticipant(s, 'p_a', ME);
    expect(s.participants.map((x) => x.participantId)).toEqual(['p_b']);
  });

  it('raises a separation from the server status, re-shows a dismissed alert for a new one, and reports the regroup', () => {
    let s = fromSnapshot(undefined, { groupId: 'g', participants: [p('a'), p('b')], emergencies: [] }, ME);
    s = applyParticipant(s, p('b', { status: 'separated', gapKm: 2.1 }), ME);
    expect(s.separatedId).toBe('p_b');
    expect(s.separationDone).toBe(false);
    s = { ...s, separationDismissed: true, regroupRequested: true };
    s = applyParticipant(s, p('b', { status: 'riding', gapKm: 0.2 }), ME);
    expect(s.separatedId).toBeNull();
    expect(s.separationDone).toBe(true);
    expect(s.regroupRequested).toBe(false);
    s = applyParticipant(s, p('a', { status: 'separated', gapKm: 3 }), ME);
    expect(s.separatedId).toBe('p_a');
    expect(s.separationDismissed).toBe(false);
  });

  it('keeps local flags and the event log across a reconnect snapshot', () => {
    let s = fromSnapshot(undefined, { groupId: 'g', participants: [p('b', { status: 'separated' })], emergencies: [] }, ME);
    s = addEvent({ ...s, separationDismissed: true }, 'B is 2.0 km from the group', 'separation', 1000);
    const again = fromSnapshot(s, { groupId: 'g', participants: [p('b', { status: 'separated' })], emergencies: [] }, ME);
    expect(again.separationDismissed).toBe(true);
    expect(again.events).toHaveLength(1);
    expect(again.events[0].at).toBe(new Date(1000).toISOString());
  });

  it("prefers the viewer's own active alert and clears it when resolved", () => {
    let s = fromSnapshot(undefined, { groupId: 'g', participants: [], emergencies: [alert('e1', 'a')] }, ME);
    expect(s.emergency?.id).toBe('e1');
    s = applyEmergency(s, alert('e2', ME), ME);
    expect(s.emergency?.id).toBe('e2');
    expect(s.alerts).toHaveLength(2);
    s = applyEmergency(s, alert('e2', ME, 'resolved'), ME);
    expect(s.emergency?.id).toBe('e1');
    s = applyEmergency(s, alert('e1', 'a', 'cancelled'), ME);
    expect(s.emergency).toBeNull();
    expect(s.alerts).toHaveLength(0);
  });

  it('ages the last-update time from the timestamp, allowing for clock difference, without touching positions', () => {
    const s = fromSnapshot(undefined, { groupId: 'g', participants: [p('a')], emergencies: [] }, ME);
    const t0 = new Date('2026-01-01T00:00:00.000Z').getTime();
    const aged = refreshAges(s, t0 + 50_000);
    expect(aged.participants[0].lastUpdateSec).toBe(50);
    expect(aged.participants[0].coord).toEqual(s.participants[0].coord);
    // Device clock 10 s behind the server.
    expect(refreshAges(s, t0 + 40_000, 10_000).participants[0].lastUpdateSec).toBe(50);
    expect(refreshAges(aged, t0 + 50_000)).toBe(aged); // no change, same object
  });
});
