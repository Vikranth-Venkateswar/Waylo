import type { ActivityType, Checkpoint, Group, GroupPreview, Participant } from '../../types/models';
import { cumulativeKm, downsample } from '../../utils/geo';
import { activityById } from './activities';
import { densify } from './activityBuilder';
import { ROUTES, type Waypoint } from './geoData';
import { ME_ID, NOW, dayAt, hoursAgo, minutesAgo, scene, summary } from './users';

function plan(waypoints: Waypoint[], seed: number, checkpointAt: { at: number; stopMin?: number }[], factor = 1.16) {
  const { route, waypointIndex } = densify(waypoints, seed, 200);
  const cum = cumulativeKm(route).map((k) => k * factor);
  const checkpoints: Checkpoint[] = checkpointAt.map((c, i) => ({
    id: `cp${seed}_${i}`,
    name: waypoints[c.at].name,
    coord: route[waypointIndex[c.at]],
    routeIndex: waypointIndex[c.at],
    distanceKm: Math.round(cum[waypointIndex[c.at]] * 10) / 10,
    plannedStopMin: c.stopMin,
  }));
  const first = waypoints[0];
  const last = waypoints[waypoints.length - 1];
  return {
    route,
    checkpoints,
    distanceKm: Math.round(cum[cum.length - 1] * 10) / 10,
    startName: first.name,
    startCoord: route[0],
    destinationName: last.name,
    destinationCoord: route[route.length - 1],
  };
}

const member = (
  userId: string,
  status: Participant['status'],
  vehicle?: string,
  role: Participant['role'] = 'member',
  activityId?: string,
): Participant => ({ id: `p_${userId}`, user: summary(userId), role, status, vehicle, activityId });

const inDays = (d: number, hour: number, minute = 0) => new Date(dayAt(-d, hour, minute)).toISOString();

const pondySummary = (uid: string, activityId: string) => {
  const a = activityById(activityId)!;
  return {
    participantId: `p_${uid}`,
    activityId,
    distanceKm: a.stats.distanceKm,
    movingSec: a.stats.movingSec,
    avgSpeedKmh: a.stats.movingAvgSpeedKmh,
    maxSpeedKmh: a.stats.maxSpeedKmh,
  };
};

const pondyMe = activityById('a_pondy_group_me')!;

export const LIVE_GROUP_ID = 'g1';

export const GROUPS: Group[] = [
  {
    id: 'g1',
    name: 'Sunday ECR Breakfast Run',
    description:
      'Easy-paced coastal ride to Mahabalipuram. Regroup at Muttukadu bridge and Kovalam. Staggered formation, no overtaking the lead.',
    activityType: 'motorcycle',
    organiser: summary('u7'),
    ...plan(ROUTES.ecrMahabalipuram, 501, [{ at: 3, stopMin: 10 }, { at: 4, stopMin: 5 }]),
    scheduledAt: minutesAgo(38),
    status: 'live',
    visibility: 'private',
    participantLimit: 10,
    participants: [
      member('u7', 'riding', 'Duke 390', 'organiser'),
      member(ME_ID, 'riding', 'Himalayan 450'),
      member('u2', 'riding', 'Interceptor 650'),
      member('u9', 'riding', 'Classic 350'),
      member('u10', 'riding', 'Scrambler 400'),
      member('u1', 'riding', 'Tiger 900'),
    ],
    joinRequests: [],
    cover: scene('coast', 301, { aspect: 16 / 9 }),
    inviteCode: 'ECR-7QK2',
    conversationId: 'c_g1',
  },
  {
    id: 'g2',
    name: 'Kodai Weekend Climb',
    description:
      'Two-day ride from Chennai to Kodaikanal. Early start, breakfast at Tindivanam, lunch in Dindigul and the ghat section before sunset. Full gear mandatory.',
    activityType: 'motorcycle',
    organiser: summary(ME_ID),
    ...plan(ROUTES.chennaiKodaikanal, 502, [{ at: 4, stopMin: 30 }, { at: 8, stopMin: 15 }, { at: 10, stopMin: 45 }, { at: 12, stopMin: 10 }]),
    scheduledAt: inDays(5, 5, 0),
    status: 'upcoming',
    visibility: 'public',
    participantLimit: 12,
    participants: [
      member(ME_ID, 'ready', 'Himalayan 450', 'organiser'),
      member('u2', 'ready', 'Interceptor 650'),
      member('u7', 'ready', 'Duke 390'),
      member('u9', 'ready', 'Classic 350'),
    ],
    joinRequests: [
      { id: 'jr1', user: summary('u10'), message: 'Would love to join and film the ghat section!', requestedAt: hoursAgo(3) },
      { id: 'jr2', user: summary('u6'), message: 'Can I follow in the support car?', requestedAt: hoursAgo(9) },
      { id: 'jr3', user: summary('u8'), requestedAt: hoursAgo(20) },
    ],
    cover: scene('mountainRoad', 302, { aspect: 16 / 9 }),
    inviteCode: 'KODAI-3F9D',
    conversationId: 'c_g2',
  },
  {
    id: 'g3',
    name: 'Pondy Coast Cruise',
    description: 'Monthly coast ride with Chennai Coast Riders. Breakfast at Mahabalipuram, coffee in the French Quarter.',
    activityType: 'motorcycle',
    organiser: summary('u2'),
    ...plan(ROUTES.chennaiPondicherry, 900, [{ at: 2, stopMin: 15 }, { at: 4, stopMin: 10 }]),
    scheduledAt: pondyMe.startedAt,
    status: 'completed',
    visibility: 'public',
    participantLimit: 15,
    participants: [
      member('u2', 'arrived', 'Interceptor 650', 'organiser', 'a_pondy_group_u2'),
      member(ME_ID, 'arrived', 'Himalayan 450', 'member', 'a_pondy_group_me'),
      member('u7', 'arrived', 'Duke 390', 'member', 'a_pondy_group_u7'),
      member('u9', 'arrived', 'Classic 350', 'member', 'a_pondy_group_u9'),
      member('u4', 'arrived', 'Continental GT', 'member', 'a_pondy_group_u4'),
    ],
    joinRequests: [],
    cover: scene('coast', 303, { aspect: 16 / 9 }),
    inviteCode: 'PONDY-8M2A',
    conversationId: 'c_g3',
    completion: {
      endedAt: pondyMe.endedAt,
      distanceKm: pondyMe.stats.distanceKm,
      durationSec: pondyMe.stats.elapsedSec,
      movingSec: pondyMe.stats.movingSec,
      participantSummaries: [
        pondySummary('u2', 'a_pondy_group_u2'),
        pondySummary(ME_ID, 'a_pondy_group_me'),
        pondySummary('u7', 'a_pondy_group_u7'),
        pondySummary('u9', 'a_pondy_group_u9'),
        pondySummary('u4', 'a_pondy_group_u4'),
      ],
      photos: [scene('coast', 311), scene('city', 312), scene('highway', 313), scene('coast', 314), scene('lake', 315)],
      timeline: [
        { id: 't1', time: pondyMe.startedAt, label: 'Group rolled out from Thiruvanmiyur', kind: 'start' },
        { id: 't2', time: pondyMe.stops[0].arrivedAt, label: 'Regrouped at Mahabalipuram', kind: 'checkpoint' },
        {
          id: 't3',
          time: new Date(new Date(pondyMe.stops[0].departedAt).getTime() + 22 * 60000).toISOString(),
          label: 'Arjun separated near Kalpakkam · regrouped in 6 min',
          kind: 'alert',
        },
        { id: 't4', time: pondyMe.stops[1].arrivedAt, label: 'Fuel stop at Marakkanam', kind: 'stop' },
        {
          id: 't5',
          time: new Date(new Date(pondyMe.stops[1].departedAt).getTime() + 30 * 60000).toISOString(),
          label: 'Group photo at Auroville gate',
          kind: 'photo',
        },
        { id: 't6', time: pondyMe.endedAt, label: 'Everyone arrived in Puducherry', kind: 'finish' },
      ],
    },
  },
  {
    id: 'g4',
    name: 'Nandi Hills Dawn Patrol',
    description: 'Group climb up Nandi. No-drop until the base, then everyone at their own pace. Coffee at the top.',
    activityType: 'cycling',
    organiser: summary('u11'),
    ...plan(ROUTES.bengaluruNandi, 504, [{ at: 3, stopMin: 10 }, { at: 4 }], 1.1),
    scheduledAt: inDays(2, 5, 15),
    status: 'upcoming',
    visibility: 'public',
    participantLimit: 25,
    participants: [
      member('u11', 'ready', 'Road bike', 'organiser'),
      member('u8', 'ready', 'Tri bike'),
      member('u4', 'ready', 'Steel gravel bike'),
      member('u3', 'ready', 'Road bike'),
    ],
    joinRequests: [],
    cover: scene('mountainRoad', 304, { aspect: 16 / 9 }),
    inviteCode: 'NANDI-5T1C',
    conversationId: 'c_g4',
  },
  {
    id: 'g5',
    name: 'Cubbon 10K Crew',
    description: 'Saturday social run. Four loops of the park at conversational pace, filter coffee after.',
    activityType: 'running',
    organiser: summary('u3'),
    ...plan(ROUTES.cubbonRun, 505, [{ at: 2 }], 1.06),
    scheduledAt: inDays(3, 6, 0),
    status: 'upcoming',
    visibility: 'public',
    participantLimit: 40,
    participants: [member('u3', 'ready', undefined, 'organiser'), member('u8', 'ready'), member('u12', 'ready')],
    joinRequests: [],
    cover: scene('sunriseRun', 305, { aspect: 16 / 9 }),
    inviteCode: 'CUBBON-2R7X',
    conversationId: 'c_g5',
  },
  {
    id: 'g6',
    name: 'Nilgiris Hairpin Loop',
    description: 'Coimbatore to Ooty via Coonoor. 36 hairpins, tea stops, slow and scenic.',
    activityType: 'motorcycle',
    organiser: summary('u9'),
    ...plan(ROUTES.coimbatoreOoty, 506, [{ at: 1, stopMin: 10 }, { at: 3, stopMin: 25 }]),
    scheduledAt: inDays(9, 6, 30),
    status: 'upcoming',
    visibility: 'public',
    participantLimit: 8,
    participants: [member('u9', 'ready', 'Classic 350', 'organiser'), member('u1', 'ready', 'Tiger 900'), member('u10', 'ready', 'Scrambler 400')],
    joinRequests: [],
    cover: scene('forest', 306, { aspect: 16 / 9 }),
    inviteCode: 'NILGIRI-9P4L',
    conversationId: 'c_g6',
  },
];

export const groupById = (id: string): Group | undefined => GROUPS.find((g) => g.id === id);

export const toGroupPreview = (g: Group): GroupPreview => ({
  id: g.id,
  name: g.name,
  activityType: g.activityType,
  status: g.status,
  startName: g.startName,
  destinationName: g.destinationName,
  scheduledAt: g.scheduledAt,
  participantCount: g.participants.length,
  distanceKm: g.distanceKm,
  routePreview: downsample(g.route, 48),
});

/** Helper used when the user creates a new group in the prototype. */
export function planRouteBetween(startKey: keyof typeof ROUTES, type: ActivityType, seed: number) {
  const wps = ROUTES[startKey];
  const mid = wps.length > 3 ? [{ at: Math.floor(wps.length / 2), stopMin: 15 }] : [];
  return plan(wps, seed, mid, type === 'motorcycle' || type === 'car' ? 1.16 : 1.08);
}

export const ROUTE_PRESETS: { key: keyof typeof ROUTES; label: string; types: ActivityType[] }[] = [
  { key: 'chennaiKodaikanal', label: 'Chennai → Kodaikanal', types: ['motorcycle', 'car'] },
  { key: 'chennaiPondicherry', label: 'Chennai → Puducherry (ECR)', types: ['motorcycle', 'car', 'cycling'] },
  { key: 'ecrMahabalipuram', label: 'Thiruvanmiyur → Mahabalipuram', types: ['motorcycle', 'car', 'cycling'] },
  { key: 'bengaluruNandi', label: 'Bengaluru → Nandi Hills', types: ['motorcycle', 'car', 'cycling'] },
  { key: 'bengaluruMysuru', label: 'Bengaluru → Mysuru', types: ['motorcycle', 'car'] },
  { key: 'coimbatoreOoty', label: 'Coimbatore → Ooty', types: ['motorcycle', 'car'] },
  { key: 'kochiMunnar', label: 'Kochi → Munnar', types: ['motorcycle', 'car'] },
  { key: 'omrLoop', label: 'Besant Nagar OMR loop', types: ['cycling', 'running'] },
  { key: 'marinaRun', label: 'Marina Beach out-and-back', types: ['running', 'walking'] },
  { key: 'besantRun', label: 'Besant Nagar loop', types: ['running', 'walking'] },
  { key: 'cubbonRun', label: 'Cubbon Park loop', types: ['running', 'walking'] },
  { key: 'dolphinsNoseHike', label: "Vattakanal → Dolphin's Nose", types: ['hiking', 'walking'] },
  { key: 'pondyWalk', label: 'Puducherry promenade', types: ['walking', 'running'] },
  { key: 'nandiClimb', label: 'Nandi Hills climb', types: ['cycling', 'hiking'] },
];

void NOW;
