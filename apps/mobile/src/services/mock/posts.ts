import type { Comment, ContentCategory, Hashtag, Media, Post, PostKind, Story } from '../../types/models';
import { activityById } from './activities';
import { toPreview } from './activityBuilder';
import { groupById, toGroupPreview } from './groups';
import { ME_ID, clip, hoursAgo, minutesAgo, scene, summary } from './users';

interface PostSeed {
  id: string;
  by: string;
  kind: PostKind;
  media: Media[];
  caption: string;
  tags: string[];
  location?: string;
  hoursAgo: number;
  likes: number;
  comments: number;
  shares?: number;
  category: ContentCategory;
  activityId?: string;
  groupId?: string;
  recommended?: boolean;
  views?: number;
}

const make = (s: PostSeed): Post => {
  const activity = s.activityId ? activityById(s.activityId) : undefined;
  const group = s.groupId ? groupById(s.groupId) : undefined;
  return {
    id: s.id,
    author: summary(s.by),
    kind: s.kind,
    media: s.media,
    caption: s.caption,
    hashtags: s.tags,
    location: s.location,
    createdAt: hoursAgo(s.hoursAgo),
    likeCount: s.likes,
    commentCount: s.comments,
    shareCount: s.shares ?? Math.round(s.likes / 40),
    category: s.category,
    activity: activity ? toPreview(activity) : undefined,
    group: group ? toGroupPreview(group) : undefined,
    recommended: s.recommended,
    viewCount: s.views,
  };
};

const SEEDS: PostSeed[] = [
  {
    id: 'p1', by: 'u1', kind: 'activity', hoursAgo: 1.2, likes: 12840, comments: 402, category: 'motorcycle',
    media: [scene('forest', 191), scene('lake', 192), scene('mountainRoad', 193)],
    caption: 'Kochi to Munnar in peak monsoon. Wet tarmac, waterfalls on every bend and tea country waiting at the top. Full route and stops below.',
    tags: ['monsoonride', 'munnar', 'motorcycletravel'], location: 'Munnar, Kerala', activityId: 'a_munnar_ride',
  },
  {
    id: 'p2', by: 'u7', kind: 'groupUpdate', hoursAgo: 0.6, likes: 86, comments: 14, category: 'motorcycle',
    media: [scene('coast', 301, { aspect: 16 / 9 })],
    caption: 'We are rolling! Six bikes on ECR this morning. Follow the live map if you want to catch us at Kovalam.',
    tags: ['ecr', 'sundayride', 'chennairiders'], location: 'East Coast Road, Chennai', groupId: 'g1',
  },
  {
    id: 'p3', by: 'u3', kind: 'photo', hoursAgo: 2.5, likes: 2190, comments: 74, category: 'running',
    media: [scene('sunriseRun', 201)],
    caption: 'Threshold loops done before the city woke up. Reminder: your easy pace should feel embarrassingly easy.',
    tags: ['runclub', 'cubbonpark', 'marathontraining'], location: 'Cubbon Park, Bengaluru',
  },
  {
    id: 'p4', by: 'u5', kind: 'carousel', hoursAgo: 4, likes: 1630, comments: 58, category: 'hiking',
    media: [scene('trail', 211), scene('forest', 212), scene('lake', 213), scene('forest', 214)],
    caption: "Dolphin's Nose at 6:50 AM. The mist lifted for exactly four minutes. Swipe for the before and after.",
    tags: ['kodaikanal', 'hiking', 'westernghats'], location: 'Vattakanal, Kodaikanal',
  },
  {
    id: 'p5', by: ME_ID, kind: 'activity', hoursAgo: 70, likes: 248, comments: 31, category: 'motorcycle',
    media: [scene('mountainRoad', 101), scene('forest', 102), scene('lake', 103)],
    caption: 'Chennai to Kodaikanal, door to door. Five stops, one biryani detour and a ghat road I will remember for a long time.',
    tags: ['kodaikanal', 'ghatroads', 'himalayan450'], location: 'Kodaikanal, Tamil Nadu', activityId: 'a_chennai_kodai',
  },
  {
    id: 'p6', by: 'u10', kind: 'reel', hoursAgo: 5, likes: 48200, comments: 913, category: 'motorcycle', recommended: true, views: 1_240_000,
    media: [clip('desert', 401, 28)],
    caption: 'POV: you finally took that solo trip everyone told you not to take.',
    tags: ['solotravel', 'motorcyclediaries', 'reels'], location: 'Rann of Kutch',
  },
  {
    id: 'p7', by: 'u6', kind: 'activity', hoursAgo: 46, likes: 4210, comments: 186, category: 'car',
    media: [scene('highway', 171), scene('desert', 172)],
    caption: 'Old Mysuru Road, the slow way. The expressway saves 40 minutes and costs you the entire trip.',
    tags: ['roadtrip', 'mysuru', 'slowtravel'], location: 'Mysuru, Karnataka', activityId: 'a_mysuru_drive',
  },
  {
    id: 'p8', by: 'u4', kind: 'photo', hoursAgo: 7, likes: 207, comments: 19, category: 'cycling',
    media: [scene('coast', 241)],
    caption: 'Tailwind out, headwind home. ECR always collects its tax.',
    tags: ['cycling', 'ecr', 'brevet'], location: 'Kovalam, Chennai',
  },
  {
    id: 'p9', by: 'u9', kind: 'activity', hoursAgo: 22, likes: 318, comments: 27, category: 'motorcycle',
    media: [scene('forest', 181), scene('mountainRoad', 182)],
    caption: '36 hairpins before breakfast. Coonoor tea tastes better when you have earned it.',
    tags: ['ooty', 'nilgiris', 'classic350'], location: 'Coonoor, Tamil Nadu', activityId: 'a_ooty_ride',
  },
  {
    id: 'p10', by: 'u11', kind: 'video', hoursAgo: 9, likes: 540, comments: 33, category: 'cycling', recommended: true, views: 18400,
    media: [scene('mountainRoad', 221, { type: 'video', durationSec: 42, aspect: 1 })],
    caption: 'Hairpin 20 on the third repeat. Legs are a rumour at this point.',
    tags: ['nandihills', 'climbing', 'cyclinglife'], location: 'Nandi Hills',
  },
  {
    id: 'p11', by: 'u1', kind: 'reel', hoursAgo: 12, likes: 31900, comments: 512, category: 'motorcycle', views: 640_000,
    media: [clip('mountainRoad', 402, 34)],
    caption: 'Five things I pack for every monsoon ride (number 4 saved my trip).',
    tags: ['ridinggear', 'monsoon', 'mototips'],
  },
  {
    id: 'p12', by: 'u2', kind: 'groupUpdate', hoursAgo: 26, likes: 164, comments: 22, category: 'motorcycle',
    media: [scene('mountainRoad', 302, { aspect: 16 / 9 })],
    caption: 'Kodai Weekend Climb is open. 12 seats, full gear mandatory, sweep rider confirmed. Request to join from the group page.',
    tags: ['groupride', 'kodaikanal', 'chennairiders'], groupId: 'g2',
  },
  {
    id: 'p13', by: 'u8', kind: 'carousel', hoursAgo: 15, likes: 421, comments: 30, category: 'cycling',
    media: [scene('lake', 501), scene('coast', 502), scene('sunriseRun', 503)],
    caption: 'Brick session by the backwaters: 40 km bike, 8 km run, one very large breakfast.',
    tags: ['triathlon', 'kochi', 'bricksession'], location: 'Fort Kochi',
  },
  {
    id: 'p14', by: 'u6', kind: 'reel', hoursAgo: 18, likes: 22400, comments: 388, category: 'car', recommended: true, views: 412_000,
    media: [clip('highway', 403, 21)],
    caption: 'The best dhaba on NH44 is not on any list. Coordinates in the comments.',
    tags: ['roadtripindia', 'dhaba', 'highwayfood'],
  },
  {
    id: 'p15', by: 'u5', kind: 'photo', hoursAgo: 28, likes: 2870, comments: 96, category: 'hiking',
    media: [scene('lake', 504, { aspect: 1 })],
    caption: 'Berijam at dawn. No filter, no people, no signal.',
    tags: ['kodaikanal', 'lakes', 'landscape'], location: 'Berijam Lake',
  },
  {
    id: 'p16', by: 'u3', kind: 'reel', hoursAgo: 30, likes: 15800, comments: 240, category: 'running', views: 298_000,
    media: [clip('sunriseRun', 404, 18)],
    caption: 'Three drills that fixed my cadence. Save this for your next warm-up.',
    tags: ['runningform', 'drills', 'runtips'],
  },
  {
    id: 'p17', by: 'u12', kind: 'photo', hoursAgo: 20, likes: 44, comments: 5, category: 'walking',
    media: [scene('city', 231)],
    caption: 'Yellow walls, long shadows. The French Quarter at 5:40 PM.',
    tags: ['pondicherry', 'eveningwalk'], location: 'White Town, Puducherry',
  },
  {
    id: 'p18', by: 'u10', kind: 'carousel', hoursAgo: 34, likes: 61200, comments: 1204, category: 'hiking', recommended: true,
    media: [scene('trail', 505), scene('mountainRoad', 506), scene('forest', 507), scene('lake', 508), scene('nightRide', 509)],
    caption: 'Seven days, one valley. Swipe for the full trail journal and the campsite I still think about.',
    tags: ['trekking', 'trailjournal', 'himalayas'], location: 'Spiti Valley',
  },
  {
    id: 'p19', by: 'u4', kind: 'activity', hoursAgo: 118, likes: 207, comments: 19, category: 'cycling',
    media: [scene('coast', 241)],
    caption: 'Century attempt, part one. Made it to Marakkanam before the heat won.',
    tags: ['century', 'ecr', 'cycling'], activityId: 'a_ecr_ride_rohan',
  },
  {
    id: 'p20', by: ME_ID, kind: 'photo', hoursAgo: 26, likes: 64, comments: 7, category: 'running',
    media: [scene('sunriseRun', 111)],
    caption: 'Marina at sunrise never gets old.',
    tags: ['marinabeach', 'morningrun'], location: 'Marina Beach, Chennai',
  },
  {
    id: 'p21', by: 'u7', kind: 'photo', hoursAgo: 50, likes: 132, comments: 11, category: 'motorcycle',
    media: [scene('nightRide', 510)],
    caption: 'Last light on OMR. Home in time for dinner, for once.',
    tags: ['nightride', 'duke390'], location: 'OMR, Chennai',
  },
  {
    id: 'p22', by: 'u11', kind: 'activity', hoursAgo: 72, likes: 540, comments: 33, category: 'cycling',
    media: [scene('mountainRoad', 221)],
    caption: 'Nandi repeats. One of three, and the only one I am proud of.',
    tags: ['nandihills', 'hillrepeats'], activityId: 'a_nandi_climb',
  },
  {
    id: 'p23', by: 'u9', kind: 'reel', hoursAgo: 40, likes: 3900, comments: 71, category: 'motorcycle', views: 52_000,
    media: [clip('forest', 405, 24)],
    caption: 'Kallar to Coonoor in 24 seconds. Sound on.',
    tags: ['nilgiris', 'hairpins', 'motovlog'],
  },
  {
    id: 'p24', by: 'u2', kind: 'activity', hoursAgo: 330, likes: 133, comments: 18, category: 'motorcycle',
    media: [scene('coast', 311), scene('city', 312)],
    caption: 'Pondy Coast Cruise wrapped. Five riders, 160 km, zero incidents. Thanks for riding disciplined, everyone.',
    tags: ['pondicherry', 'groupride', 'chennaicoastriders'], location: 'Puducherry', activityId: 'a_pondy_group_u2', groupId: 'g3',
  },
  {
    id: 'p25', by: 'u8', kind: 'reel', hoursAgo: 60, likes: 2100, comments: 44, category: 'cycling', recommended: true, views: 31_000,
    media: [clip('coast', 406, 16)],
    caption: 'Sunrise paceline on the Kochi bypass.',
    tags: ['paceline', 'roadcycling'],
  },
  {
    id: 'p26', by: 'u6', kind: 'photo', hoursAgo: 90, likes: 8800, comments: 212, category: 'car', recommended: true,
    media: [scene('desert', 511, { aspect: 16 / 9 })],
    caption: 'Empty road, full tank, no playlist needed.',
    tags: ['roadtrip', 'openroad'], location: 'NH 52',
  },
];

export const POSTS: Post[] = SEEDS.map(make);
export const postById = (id: string) => POSTS.find((p) => p.id === id);

const c = (id: string, postId: string, by: string, text: string, minsAgo: number, likes = 0, parentId?: string): Comment => ({
  id,
  postId,
  author: summary(by),
  text,
  createdAt: minutesAgo(minsAgo),
  likeCount: likes,
  parentId,
});

export const COMMENTS: Comment[] = [
  c('cm1', 'p1', 'u2', 'That Cheeyappara stop is mandatory. Great film as always.', 50, 84),
  c('cm2', 'p1', 'u9', 'How were the roads after Adimali? Planning this next month.', 44, 12),
  c('cm3', 'p1', 'u1', 'Broken in two patches near Pallivasal, otherwise smooth. Carry rain liners!', 40, 31, 'cm2'),
  c('cm4', 'p1', ME_ID, 'Saving the route. The stop timeline is so useful.', 32, 9),
  c('cm5', 'p1', 'u10', 'Monsoon Munnar is unbeatable.', 20, 140),
  c('cm6', 'p2', 'u4', 'Wave when you pass the cyclists near Muttukadu!', 30, 4),
  c('cm7', 'p2', 'u12', 'Ride safe, all of you.', 25, 2),
  c('cm8', 'p3', 'u8', 'Needed this reminder today.', 120, 22),
  c('cm9', 'p3', ME_ID, 'What pace were the threshold reps?', 100, 3),
  c('cm10', 'p3', 'u3', 'Around 4:25/km for me. Yours will be different, go by effort!', 92, 18, 'cm9'),
  c('cm11', 'p4', 'u1', 'Those four minutes were worth it.', 200, 45),
  c('cm12', 'p5', 'u7', 'The biryani detour is the real personal record here.', 4000, 21),
  c('cm13', 'p5', 'u2', 'Solid moving average for a loaded bike. Ghat section looked wet?', 3900, 8),
  c('cm14', 'p5', ME_ID, 'Damp after Perumalmalai, took it very easy.', 3880, 5, 'cm13'),
  c('cm15', 'p5', 'u5', 'Welcome to the hills! Come walk the Vattakanal trail next time.', 3700, 11),
  c('cm16', 'p7', 'u3', 'Bidadi thatte idli supremacy.', 2600, 201),
  c('cm17', 'p7', ME_ID, 'Doing this exact route next weekend.', 2500, 14),
  c('cm18', 'p9', 'u1', 'See you on the Nilgiris loop next week!', 1200, 16),
  c('cm19', 'p12', 'u10', 'Sent a request. Hope there is still room!', 1400, 7),
  c('cm20', 'p12', 'u7', 'In. I will ride sweep.', 1380, 9),
  c('cm21', 'p20', 'u3', 'Best running spot in Chennai.', 1500, 6),
  c('cm22', 'p24', ME_ID, 'Great lead, Kabir. Same time next month?', 19000, 12),
  c('cm23', 'p24', 'u9', 'Sorry about the Kalpakkam detour, everyone!', 18900, 15),
];

const story = (userId: string, items: { m: Media; mins: number; caption?: string; activityId?: string }[]): Story => ({
  id: `s_${userId}`,
  user: summary(userId),
  items: items.map((it, i) => {
    const a = it.activityId ? activityById(it.activityId) : undefined;
    return {
      id: `s_${userId}_${i}`,
      media: { ...it.m, aspect: 9 / 16 },
      createdAt: minutesAgo(it.mins),
      caption: it.caption,
      activity: a ? toPreview(a) : undefined,
    };
  }),
});

export const STORIES: Story[] = [
  story('u7', [
    { m: scene('coast', 601), mins: 30, caption: 'Rolling out. ECR, here we come.' },
    { m: scene('highway', 602), mins: 12, caption: 'Regroup at Muttukadu' },
  ]),
  story('u1', [
    { m: scene('forest', 603), mins: 80, caption: 'New film drops Friday', activityId: 'a_munnar_ride' },
    { m: scene('lake', 604), mins: 75 },
    { m: scene('mountainRoad', 605), mins: 70, caption: 'Tea country' },
  ]),
  story('u3', [{ m: scene('sunriseRun', 606), mins: 150, caption: 'Loops done', activityId: 'a_cubbon_run' }]),
  story('u5', [
    { m: scene('trail', 607), mins: 240, caption: 'Mist again' },
    { m: scene('forest', 608), mins: 230 },
  ]),
  story('u9', [{ m: scene('forest', 609), mins: 300, caption: 'Hairpin 14', activityId: 'a_ooty_ride' }]),
  story('u4', [{ m: scene('coast', 610), mins: 420, caption: 'Headwind tax paid' }]),
  story('u2', [
    { m: scene('mountainRoad', 611), mins: 500, caption: 'Kodai climb · 5 days to go' },
    { m: scene('nightRide', 612), mins: 480 },
  ]),
  story('u10', [{ m: scene('desert', 613), mins: 600, caption: 'Golden hour, always' }]),
  story('u6', [{ m: scene('highway', 614), mins: 700, caption: 'NH44 mornings' }]),
];

export const HASHTAGS: Hashtag[] = [
  { tag: 'ghatroads', postCount: 48200, category: 'motorcycle' },
  { tag: 'motorcycletravel', postCount: 912000, category: 'motorcycle' },
  { tag: 'ecr', postCount: 26400, category: 'motorcycle' },
  { tag: 'roadtrip', postCount: 1_840_000, category: 'car' },
  { tag: 'slowtravel', postCount: 210000, category: 'car' },
  { tag: 'cycling', postCount: 2_300_000, category: 'cycling' },
  { tag: 'brevet', postCount: 18900, category: 'cycling' },
  { tag: 'nandihills', postCount: 61300, category: 'cycling' },
  { tag: 'marathontraining', postCount: 740000, category: 'running' },
  { tag: 'runclub', postCount: 330000, category: 'running' },
  { tag: 'hiking', postCount: 1_120_000, category: 'hiking' },
  { tag: 'westernghats', postCount: 96000, category: 'hiking' },
  { tag: 'kodaikanal', postCount: 152000, category: 'general' },
  { tag: 'groupride', postCount: 84000, category: 'motorcycle' },
  { tag: 'monsoonride', postCount: 37000, category: 'motorcycle' },
];
