import { describe, expect, it } from 'vitest';
import { PROFILES } from '../profiles';
import { createStopState, feedStop, openManualStop, type StopEvent, type StopInput } from '../stopDetector';
import { T0, north } from './helpers';

const p = PROFILES.motorcycle; // minStopSec 180, stopRadiusM 60

function run(inputs: StopInput[], state = createStopState()) {
  const events: StopEvent[] = [];
  for (const i of inputs) {
    const r = feedStop(state, i, p);
    state = r.state;
    if (r.event) events.push(r.event);
  }
  return { state, events };
}

const still = (fromSec: number, toSec: number, lat = 13.05): StopInput[] => {
  const out: StopInput[] = [];
  for (let s = fromSec; s <= toSec; s += 5) out.push({ t: T0 + s * 1000, lat, lng: 80.25, kind: 'stationary', distanceM: 1000 });
  return out;
};
const moveAway = (sec: number, lat: number): StopInput => ({ t: T0 + sec * 1000, lat, lng: 80.25, kind: 'moving', distanceM: 1200 });

describe('stop detection', () => {
  it('ignores a short traffic halt', () => {
    const { events } = run([...still(0, 90), moveAway(95, north(13.05, 200))]);
    expect(events).toEqual([]);
  });

  it('raises a possible stop once after the minimum standstill', () => {
    const { events } = run(still(0, 400));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'detected', arrivedAt: T0, distanceM: 1000 });
  });

  it('reports the departure with the arrival it belongs to', () => {
    const { events } = run([...still(0, 300), moveAway(305, north(13.05, 200))]);
    expect(events.map((e) => e.type)).toEqual(['detected', 'departed']);
    expect(events[1]).toEqual({ type: 'departed', arrivedAt: T0, departedAt: T0 + 305_000 });
  });

  it('keeps the stop open while the rider moves around inside the radius', () => {
    const { events, state } = run([...still(0, 200), moveAway(205, north(13.05, 30)), ...still(210, 300, north(13.05, 30))]);
    expect(events.map((e) => e.type)).toEqual(['detected']);
    expect(state.candidate?.since).toBe(T0);
  });

  it('detects two separate stops on one journey', () => {
    const second = north(13.05, 5000);
    const { events } = run([...still(0, 200), moveAway(205, north(13.05, 300)), ...still(600, 800, second), moveAway(805, north(second, 300))]);
    expect(events.map((e) => e.type)).toEqual(['detected', 'departed', 'detected', 'departed']);
  });

  it('a manual stop ends when the rider leaves, without a second prompt', () => {
    const { events } = run([...still(0, 400), moveAway(405, north(13.05, 200))], openManualStop(13.05, 80.25, T0, 500));
    expect(events).toEqual([{ type: 'departed', arrivedAt: T0, departedAt: T0 + 405_000 }]);
  });
});
