/**
 * Demo data for local development and staging.
 *
 *   npm run db:seed
 *
 * - Safe to run again: every row has a fixed id and is upserted, nothing is duplicated.
 * - Refuses to run when NODE_ENV=production.
 * - Every seeded activity is marked SIMULATED, so it never counts towards a
 *   sponsor's challenge and can always be told apart from recorded data.
 * - Passwords come from SEED_PASSWORD, or a development default printed at the end.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PasswordHasher } from '@nestjs/authentication';
import { PrismaPg } from '@prisma/adapter-pg';
import sharp from 'sharp';
import { encodePolyline, haversineM, type LatLng, toLineStringWkt } from '../src/common/geo/geo.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

if (existsSync('.env') && process.env.NODE_ENV !== 'production') process.loadEnvFile('.env');

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed: NODE_ENV is "production". Demo accounts and content must never be written to the live database.');
  process.exit(1);
}
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const DEFAULT_PASSWORD = 'Waylo-demo-2026!';
const PASSWORD = process.env.SEED_PASSWORD ?? DEFAULT_PASSWORD;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: DATABASE_URL }) });

/** A stable UUID for a seed name, so re-running updates the same rows. */
function id(name: string): string {
  const h = createHash('sha1').update(`waylo-seed:${name}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);
const ahead = (ms: number) => new Date(Date.now() + ms);

/** A smooth path between waypoints (straight interpolation: clearly synthetic, not a recorded track). */
function pathThrough(waypoints: [number, number][], stepsPerLeg = 12): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const [aLat, aLng] = waypoints[i]!;
    const [bLat, bLng] = waypoints[i + 1]!;
    for (let s = 0; s < stepsPerLeg; s++) out.push({ latitude: aLat + ((bLat - aLat) * s) / stepsPerLeg, longitude: aLng + ((bLng - aLng) * s) / stepsPerLeg });
  }
  const [lat, lng] = waypoints[waypoints.length - 1]!;
  out.push({ latitude: lat, longitude: lng });
  return out;
}
const lengthM = (p: LatLng[]) => p.reduce((n, pt, i) => (i ? n + haversineM(p[i - 1]!, pt) : 0), 0);

/* ───────────── Users ───────────── */

const USERS = [
  { key: 'admin', email: 'admin@waylo.local', username: 'waylo_admin', name: 'Waylo Admin', role: 'ADMIN', bio: 'Platform administrator', city: 'Chennai', interests: [] },
  { key: 'moderator', email: 'moderator@waylo.local', username: 'waylo_mod', name: 'Waylo Moderator', role: 'MODERATOR', bio: 'Community moderator', city: 'Bengaluru', interests: [] },
  { key: 'arjun', email: 'arjun@waylo.local', username: 'arjun_rides', name: 'Arjun Mehta', role: 'USER', bio: 'Weekend tourer. Coffee first, then the ghats.', city: 'Chennai', vehicle: 'Royal Enfield Himalayan 450', interests: ['MOTORCYCLE', 'HIKING'], verified: true },
  { key: 'priya', email: 'priya@waylo.local', username: 'priya_pedals', name: 'Priya Nair', role: 'USER', bio: 'Road cyclist. 200 km brevets and filter coffee.', city: 'Kochi', interests: ['CYCLING', 'RUNNING'] },
  { key: 'kabir', email: 'kabir@waylo.local', username: 'kabir_drives', name: 'Kabir Singh', role: 'USER', bio: 'Road trips, old highways, new playlists.', city: 'Delhi', vehicle: 'Mahindra Thar', interests: ['CAR', 'MOTORCYCLE'] },
  { key: 'meera', email: 'meera@waylo.local', username: 'meera_runs', name: 'Meera Iyer', role: 'USER', bio: 'Marathoner in training. Early mornings on the beach road.', city: 'Chennai', interests: ['RUNNING', 'WALKING'] },
  { key: 'dev', email: 'dev@waylo.local', username: 'dev_trails', name: 'Dev Rao', role: 'USER', bio: 'Trails over treadmills.', city: 'Pune', interests: ['HIKING', 'CYCLING'], isPrivate: true },
] as const;
type UserKey = (typeof USERS)[number]['key'];
const uid = (k: UserKey) => id(`user:${k}`);

async function seedUsers(): Promise<void> {
  const passwordHash = await new PasswordHasher().hash(PASSWORD);
  for (const u of USERS) {
    const data = {
      name: u.name,
      bio: u.bio,
      locationText: u.city,
      vehicle: 'vehicle' in u ? u.vehicle : null,
      role: u.role,
      interests: [...u.interests],
      isVerified: 'verified' in u ? u.verified : false,
      isPrivate: 'isPrivate' in u ? u.isPrivate : false,
      emailVerifiedAt: new Date(),
    };
    await prisma.user.upsert({
      where: { id: uid(u.key) },
      // An existing seed account keeps whatever password it has now.
      update: data,
      create: { id: uid(u.key), email: u.email, username: u.username, passwordHash, lastSeenAt: new Date(), ...data },
    });
  }
}

const FOLLOWS: [UserKey, UserKey][] = [
  ['arjun', 'priya'], ['arjun', 'kabir'], ['arjun', 'meera'],
  ['priya', 'arjun'], ['priya', 'meera'],
  ['kabir', 'arjun'], ['kabir', 'priya'],
  ['meera', 'arjun'], ['meera', 'priya'], ['meera', 'kabir'],
  ['dev', 'arjun'], ['arjun', 'dev'],
];

async function seedFollows(): Promise<void> {
  for (const [a, b] of FOLLOWS) {
    await prisma.follow.upsert({ where: { followerId_followingId: { followerId: uid(a), followingId: uid(b) } }, update: {}, create: { followerId: uid(a), followingId: uid(b), status: 'ACCEPTED' } });
  }
}

/* ───────────── Media (sample photos; skipped when storage is unreachable) ───────────── */

/**
 * Each image uses the photo `prisma/seed-images/<key>.jpg` when it exists
 * (Unsplash-licensed sample photos, credited in seed-images/CREDITS.md) and a
 * generated gradient with its label otherwise (the sponsor logo always is).
 */
const IMAGES = [
  { key: 'ghat-road', label: 'Ghat road at sunrise', from: '#1b2b4b', to: '#f59e0b' },
  { key: 'coast-ride', label: 'Coast road', from: '#0f766e', to: '#38bdf8' },
  { key: 'trail-head', label: 'Trail head', from: '#14532d', to: '#a3e635' },
  { key: 'beach-run', label: 'Beach road run', from: '#7c2d12', to: '#fde68a' },
  { key: 'highway', label: 'Open highway', from: '#111827', to: '#c084fc' },
  { key: 'bike-maintenance', label: 'Chain day', from: '#1f2937', to: '#9ca3af' },
  { key: 'sponsor-ad', label: 'Trailhead Gear', from: '#0b0f14', to: '#c6ff3d', purpose: 'ad' },
  { key: 'sponsor-logo', label: 'TG', from: '#c6ff3d', to: '#84cc16', square: true, purpose: 'ad' },
  { key: 'challenge-cover', label: 'Monsoon 100', from: '#1e3a8a', to: '#22d3ee', purpose: 'ad' },
  { key: 'group-cover', label: 'Group ride', from: '#312e81', to: '#f97316', owner: 'arjun', purpose: 'cover' },
  { key: 'avatar-arjun', label: 'AM', from: '#3b82f6', to: '#8b5cf6', square: true, owner: 'arjun', purpose: 'avatar' },
  { key: 'avatar-priya', label: 'PN', from: '#10b981', to: '#3b82f6', square: true, owner: 'priya', purpose: 'avatar' },
  { key: 'avatar-kabir', label: 'KS', from: '#0ea5e9', to: '#22d3ee', square: true, owner: 'kabir', purpose: 'avatar' },
  { key: 'avatar-meera', label: 'MI', from: '#f97316', to: '#ec4899', square: true, owner: 'meera', purpose: 'avatar' },
  { key: 'avatar-dev', label: 'DR', from: '#84cc16', to: '#14b8a6', square: true, owner: 'dev', purpose: 'avatar' },
  { key: 'cover-arjun', label: 'Arjun', from: '#1b2b4b', to: '#f59e0b', owner: 'arjun', purpose: 'cover' },
  { key: 'cover-priya', label: 'Priya', from: '#0f766e', to: '#38bdf8', owner: 'priya', purpose: 'cover' },
  { key: 'cover-kabir', label: 'Kabir', from: '#7c2d12', to: '#fde68a', owner: 'kabir', purpose: 'cover' },
  { key: 'cover-meera', label: 'Meera', from: '#7c2d12', to: '#fb7185', owner: 'meera', purpose: 'cover' },
  { key: 'cover-dev', label: 'Dev', from: '#14532d', to: '#a3e635', owner: 'dev', purpose: 'cover' },
] as const;
type ImageKey = (typeof IMAGES)[number]['key'];
const mid = (k: ImageKey) => id(`media:${k}`);
// The seed is compiled to dist/ before it runs, so the photos are found from the API folder (like .env above).
const SEED_IMAGE_DIR = resolve('prisma/seed-images');

/** Profile pictures and cover photos for the demo members, when the photos were seeded. */
const PROFILE_MEDIA: Partial<Record<UserKey, { avatar: ImageKey; cover: ImageKey }>> = {
  arjun: { avatar: 'avatar-arjun', cover: 'cover-arjun' },
  priya: { avatar: 'avatar-priya', cover: 'cover-priya' },
  kabir: { avatar: 'avatar-kabir', cover: 'cover-kabir' },
  meera: { avatar: 'avatar-meera', cover: 'cover-meera' },
  dev: { avatar: 'avatar-dev', cover: 'cover-dev' },
};

async function imageBytes(img: (typeof IMAGES)[number]): Promise<{ original: Buffer; w: number; h: number }> {
  const square = 'square' in img;
  const photo = join(SEED_IMAGE_DIR, `${img.key}.jpg`);
  if (existsSync(photo)) {
    const pipeline = sharp(photo).rotate();
    const resized = square ? pipeline.resize(512, 512, { fit: 'cover' }) : pipeline.resize({ width: 1440, height: 1440, fit: 'inside', withoutEnlargement: true });
    const { data, info } = await resized.jpeg({ quality: 82, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    return { original: data, w: info.width, h: info.height };
  }
  const w = square ? 512 : 1440;
  const h = square ? 512 : 1080;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${img.from}"/><stop offset="1" stop-color="${img.to}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><text x="50%" y="52%" font-family="sans-serif" font-size="${Math.round(w / 14)}" font-weight="700" fill="rgba(255,255,255,0.92)" text-anchor="middle">${img.label}</text><text x="50%" y="${h - 36}" font-family="sans-serif" font-size="${Math.round(w / 48)}" fill="rgba(255,255,255,0.6)" text-anchor="middle">Waylo demo image</text></svg>`;
  return { original: await sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer(), w, h };
}

async function seedMedia(ownerId: string): Promise<boolean> {
  const bucket = process.env.S3_BUCKET ?? 'waylo-media';
  const endpoint = process.env.S3_ENDPOINT || undefined;
  const s3 = new S3Client({
    region: process.env.S3_REGION ?? 'ap-south-1',
    endpoint,
    forcePathStyle: /^(1|true|yes)$/i.test(process.env.S3_FORCE_PATH_STYLE ?? ''),
    requestChecksumCalculation: 'WHEN_REQUIRED',
    maxAttempts: 1,
    ...(process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY ? { credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY } } : {}),
  });
  try {
    for (const img of IMAGES) {
      const { original, w, h } = await imageBytes(img);
      const thumb = await sharp(original).resize(400, 400, { fit: 'cover' }).jpeg({ quality: 78 }).toBuffer();
      // A content fingerprint in the path: when an image changes its URL changes too, so phones do not keep showing a cached old copy.
      const base = `seed/${img.key}/${createHash('sha1').update(original).digest('hex').slice(0, 10)}`;
      for (const [key, body] of [[`${base}/original.jpg`, original], [`${base}/thumb.jpg`, thumb]] as const) {
        await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: 'image/jpeg' }));
      }
      const owner = 'owner' in img ? uid(img.owner) : ownerId;
      const purpose = 'purpose' in img ? img.purpose : 'post';
      const data = { ownerId: owner, type: 'IMAGE', status: 'READY', purpose, contentType: 'image/jpeg', sizeBytes: original.length, width: w, height: h, storageKey: `${base}/original.jpg`, thumbnailKey: `${base}/thumb.jpg`, variants: {} } as const;
      await prisma.media.upsert({ where: { id: mid(img.key) }, update: data, create: { id: mid(img.key), ...data } });
    }
    for (const [user, m] of Object.entries(PROFILE_MEDIA) as [UserKey, { avatar: ImageKey; cover: ImageKey }][]) {
      await prisma.user.update({ where: { id: uid(user) }, data: { avatarMediaId: mid(m.avatar), coverMediaId: mid(m.cover) } });
    }
    return true;
  } catch (e) {
    console.warn(`  ! Media storage is not reachable (${e instanceof Error ? e.name : 'error'}): seeding without images. Start the dev stack and run the seed again to add them.`);
    return false;
  } finally {
    s3.destroy();
  }
}

/* ───────────── Activities (all SIMULATED) ───────────── */

const ACTIVITIES = [
  { key: 'ecr-ride', user: 'arjun', type: 'MOTORCYCLE', title: 'ECR sunrise run to Mahabalipuram', daysAgo: 2, hours: 1.6, from: 'Thiruvanmiyur, Chennai', to: 'Mahabalipuram', gain: 60, waypoints: [[12.983, 80.259], [12.9, 80.25], [12.79, 80.25], [12.7, 80.23], [12.617, 80.199]] },
  { key: 'kochi-loop', user: 'priya', type: 'CYCLING', title: 'Fort Kochi morning loop', daysAgo: 1, hours: 1.4, from: 'Fort Kochi', to: 'Fort Kochi', gain: 85, waypoints: [[9.966, 76.242], [9.94, 76.26], [9.91, 76.28], [9.93, 76.3], [9.96, 76.27], [9.966, 76.242]] },
  { key: 'marina-run', user: 'meera', type: 'RUNNING', title: 'Marina tempo run', daysAgo: 1, hours: 0.9, from: 'Marina Beach, Chennai', to: 'Besant Nagar', gain: 12, waypoints: [[13.05, 80.282], [13.03, 80.279], [13.01, 80.275], [13.0, 80.272]] },
  { key: 'jaipur-drive', user: 'kabir', type: 'CAR', title: 'Delhi to Neemrana for lunch', daysAgo: 4, hours: 2.6, from: 'Gurugram', to: 'Neemrana Fort', gain: 140, waypoints: [[28.459, 77.026], [28.3, 76.85], [28.15, 76.6], [27.99, 76.385]] },
  { key: 'sinhagad-hike', user: 'dev', type: 'HIKING', title: 'Sinhagad fort climb', daysAgo: 6, hours: 2.2, from: 'Sinhagad base, Pune', to: 'Sinhagad Fort', gain: 610, waypoints: [[18.38, 73.77], [18.375, 73.762], [18.37, 73.758], [18.366, 73.755]] },
  { key: 'yelagiri-ride', user: 'arjun', type: 'MOTORCYCLE', title: 'Yelagiri hairpins', daysAgo: 9, hours: 4.1, from: 'Chennai', to: 'Yelagiri', gain: 980, waypoints: [[13.05, 80.2], [12.95, 79.7], [12.75, 79.1], [12.58, 78.64]] },
] as const;
type ActivityKey = (typeof ACTIVITIES)[number]['key'];
const aid = (k: ActivityKey) => id(`activity:${k}`);

async function seedActivities(): Promise<void> {
  for (const a of ACTIVITIES) {
    const path = pathThrough(a.waypoints.map((w) => [w[0], w[1]] as [number, number]));
    const distanceM = Math.round(lengthM(path));
    const elapsedSec = Math.round(a.hours * 3600);
    const movingSec = Math.round(elapsedSec * 0.88);
    const startedAt = ago(a.daysAgo * DAY + 6 * HOUR);
    const endedAt = new Date(startedAt.getTime() + elapsedSec * 1000);
    const polyline = encodePolyline(path);
    // Other people only ever receive the public route: here the first and last leg are trimmed off, as the privacy rules require.
    const publicPolyline = encodePolyline(path.slice(2, -2));
    const start = path[0]!;
    const end = path[path.length - 1]!;
    const avg = distanceM / 1000 / (elapsedSec / 3600);
    const movingAvg = distanceM / 1000 / (movingSec / 3600);
    const data = {
      userId: uid(a.user),
      type: a.type,
      status: 'COMPLETED',
      source: 'SIMULATED',
      title: a.title,
      description: 'Demo activity created by the seed script (simulated route).',
      visibility: 'PUBLIC',
      startedAt,
      endedAt,
      startName: a.from,
      endName: a.to,
      startLat: start.latitude,
      startLng: start.longitude,
      endLat: end.latitude,
      endLng: end.longitude,
      distanceM,
      elapsedSec,
      movingSec,
      stoppedSec: elapsedSec - movingSec,
      avgSpeedKmh: Math.round(avg * 10) / 10,
      movingAvgSpeedKmh: Math.round(movingAvg * 10) / 10,
      maxSpeedKmh: Math.round(movingAvg * 1.45 * 10) / 10,
      elevationGainM: a.gain,
      elevationLossM: Math.round(a.gain * 0.8),
      pointCount: path.length,
      routePolyline: polyline,
      publicRoutePolyline: publicPolyline,
      processedAt: endedAt,
    } as const;
    await prisma.activity.upsert({ where: { id: aid(a.key) }, update: data, create: { id: aid(a.key), clientId: `seed-${a.key}`, ...data } });
    await prisma.$executeRaw`UPDATE "activities" SET "route" = ST_GeomFromText(${toLineStringWkt(path)}, 4326) WHERE "id" = ${aid(a.key)}::uuid`;

    const step = elapsedSec / (path.length - 1);
    let run = 0;
    const distances = path.map((p, i) => (i ? (run += haversineM(path[i - 1]!, p)) : 0)).map((d) => Math.round(d));
    const track = { polyline, timeOffsetsSec: path.map((_, i) => Math.round(i * step)), speedsKmh: path.map(() => Math.round(movingAvg * 10) / 10), elevationsM: [] as number[], distancesM: distances };
    await prisma.activityTrack.upsert({ where: { activityId: aid(a.key) }, update: track, create: { activityId: aid(a.key), ...track } });
  }
}

/* ───────────── Posts, likes, comments ───────────── */

const POSTS = [
  { key: 'p1', user: 'arjun', kind: 'ACTIVITY', category: 'MOTORCYCLE', caption: 'ECR before the traffic wakes up. Nothing beats it. #ecr #sunriseride', where: 'East Coast Road', image: 'ghat-road', activity: 'ecr-ride', hoursAgo: 40 },
  { key: 'p2', user: 'priya', kind: 'ACTIVITY', category: 'CYCLING', caption: 'Flat, fast and salty. Fort Kochi loop done. #cycling #kochi', where: 'Fort Kochi', image: 'coast-ride', activity: 'kochi-loop', hoursAgo: 20 },
  { key: 'p3', user: 'meera', kind: 'PHOTO', category: 'RUNNING', caption: 'Tempo day on the beach road. Legs are toast. #running #marina', where: 'Marina Beach', image: 'beach-run', activity: 'marina-run', hoursAgo: 18 },
  { key: 'p4', user: 'kabir', kind: 'PHOTO', category: 'CAR', caption: 'NH48, a full tank and a fort at the end of it. #roadtrip', where: 'Neemrana', image: 'highway', activity: 'jaipur-drive', hoursAgo: 90 },
  { key: 'p5', user: 'dev', kind: 'PHOTO', category: 'HIKING', caption: 'Sinhagad never gets easier, you just get slower politely. #hiking', where: 'Sinhagad Fort', image: 'trail-head', activity: 'sinhagad-hike', hoursAgo: 140 },
  { key: 'p6', user: 'arjun', kind: 'PHOTO', category: 'GENERAL', caption: 'Chain lubed, tyres checked. Where to this weekend?', where: 'Chennai', image: 'bike-maintenance', activity: null, hoursAgo: 6 },
] as const;
type PostKey = (typeof POSTS)[number]['key'];
const pid = (k: PostKey) => id(`post:${k}`);

const LIKES: [UserKey, PostKey][] = [['priya', 'p1'], ['kabir', 'p1'], ['meera', 'p1'], ['arjun', 'p2'], ['meera', 'p2'], ['arjun', 'p3'], ['priya', 'p3'], ['arjun', 'p4'], ['arjun', 'p5'], ['priya', 'p6']];
const COMMENTS: { key: string; user: UserKey; post: PostKey; text: string }[] = [
  { key: 'c1', user: 'priya', post: 'p1', text: 'That light! Which stretch is this?' },
  { key: 'c2', user: 'arjun', post: 'p1', text: 'Just after Kovalam. Come along next Sunday.' },
  { key: 'c3', user: 'meera', post: 'p2', text: 'Strong ride. Brevet season soon?' },
  { key: 'c4', user: 'kabir', post: 'p6', text: 'Yelagiri. Always Yelagiri.' },
];

async function seedPosts(withMedia: boolean): Promise<void> {
  for (const p of POSTS) {
    const data = { authorId: uid(p.user), kind: p.kind, caption: p.caption, locationText: p.where, category: p.category, visibility: 'PUBLIC', activityId: p.activity ? aid(p.activity) : null, createdAt: ago(p.hoursAgo * HOUR) } as const;
    await prisma.post.upsert({ where: { id: pid(p.key) }, update: data, create: { id: pid(p.key), ...data } });
    if (withMedia && p.image) {
      await prisma.postMedia.upsert({ where: { postId_mediaId: { postId: pid(p.key), mediaId: mid(p.image) } }, update: {}, create: { postId: pid(p.key), mediaId: mid(p.image), position: 0 } });
    }
    for (const tag of p.caption.match(/#[a-z0-9_]+/gi) ?? []) {
      const name = tag.slice(1).toLowerCase();
      const hashtag = await prisma.hashtag.upsert({ where: { tag: name }, update: {}, create: { tag: name, category: p.category } });
      await prisma.postHashtag.upsert({ where: { postId_hashtagId: { postId: pid(p.key), hashtagId: hashtag.id } }, update: {}, create: { postId: pid(p.key), hashtagId: hashtag.id } });
    }
  }
  for (const [user, post] of LIKES) {
    await prisma.postLike.upsert({ where: { postId_userId: { postId: pid(post), userId: uid(user) } }, update: {}, create: { postId: pid(post), userId: uid(user) } });
  }
  for (const c of COMMENTS) {
    const data = { postId: pid(c.post), authorId: uid(c.user), text: c.text };
    await prisma.comment.upsert({ where: { id: id(`comment:${c.key}`) }, update: data, create: { id: id(`comment:${c.key}`), ...data } });
  }
}

/* ───────────── Community and a group ride ───────────── */

async function seedCommunityAndGroup(withMedia: boolean): Promise<void> {
  const communityId = id('community:chennai-tourers');
  const community = { name: 'Chennai Weekend Tourers', description: 'Sunday rides out of Chennai. All bikes welcome, ATGATT.', activityType: 'MOTORCYCLE', isPrivate: false, ownerId: uid('arjun') } as const;
  await prisma.community.upsert({ where: { id: communityId }, update: community, create: { id: communityId, slug: 'chennai-weekend-tourers', ...community } });
  for (const [user, role] of [['arjun', 'OWNER'], ['kabir', 'MEMBER'], ['priya', 'MEMBER']] as const) {
    await prisma.communityMember.upsert({ where: { communityId_userId: { communityId, userId: uid(user) } }, update: { role }, create: { communityId, userId: uid(user), role } });
  }

  const groupId = id('group:pondy-ride');
  const route = pathThrough([[12.983, 80.259], [12.617, 80.199], [12.25, 79.98], [11.934, 79.83]]);
  const group = {
    organiserId: uid('arjun'),
    name: 'Sunday ride to Pondicherry',
    description: 'Breakfast at Mahabalipuram, coffee in White Town. Demo ride from the seed script.',
    activityType: 'MOTORCYCLE',
    visibility: 'PUBLIC',
    status: 'UPCOMING',
    startName: 'Thiruvanmiyur, Chennai',
    startLat: 12.983,
    startLng: 80.259,
    destinationName: 'Promenade Beach, Pondicherry',
    destinationLat: 11.934,
    destinationLng: 79.83,
    scheduledAt: ahead(4 * DAY),
    participantLimit: 12,
    routePolyline: encodePolyline(route),
    distanceM: Math.round(lengthM(route)),
    communityId,
    coverMediaId: withMedia ? mid('group-cover') : null,
  } as const;
  await prisma.group.upsert({ where: { id: groupId }, update: group, create: { id: groupId, inviteCode: 'SEEDPONDY', ...group } });
  await prisma.$executeRaw`UPDATE "groups" SET "route" = ST_GeomFromText(${toLineStringWkt(route)}, 4326) WHERE "id" = ${groupId}::uuid`;
  for (const [user, role] of [['arjun', 'ORGANISER'], ['kabir', 'MEMBER'], ['meera', 'MEMBER']] as const) {
    await prisma.groupMember.upsert({
      where: { groupId_userId: { groupId, userId: uid(user) } },
      update: { role, status: 'JOINED' },
      // Location sharing stays off: it is something each rider turns on themselves.
      create: { groupId, userId: uid(user), role, status: 'JOINED', joinedAt: new Date(), sharingLocation: false },
    });
  }
  for (const [position, name, lat, lng, stop] of [[0, 'Mahabalipuram breakfast stop', 12.617, 80.199, 40], [1, 'Marakkanam fuel stop', 12.25, 79.98, 15]] as const) {
    const data = { name, lat, lng, plannedStopMin: stop, distanceM: Math.round(lengthM(route.filter((p) => p.latitude >= lat))) };
    await prisma.groupCheckpoint.upsert({ where: { groupId_position: { groupId, position } }, update: data, create: { groupId, position, ...data } });
  }
}

/* ───────────── Sponsor, campaign, ads, sponsored challenge ───────────── */

async function seedSponsorship(withMedia: boolean): Promise<void> {
  const sponsorId = id('sponsor:trailhead');
  const sponsor = { name: 'Trailhead Gear (demo sponsor)', website: 'https://example.com', contactName: 'Demo Contact', contactEmail: 'partners@example.com', status: 'ACTIVE', notes: 'Fictional sponsor created by the seed script.', logoMediaId: withMedia ? mid('sponsor-logo') : null } as const;
  await prisma.sponsor.upsert({ where: { id: sponsorId }, update: sponsor, create: { id: sponsorId, ...sponsor } });

  const adCampaignId = id('campaign:trailhead-ads');
  const adCampaign = { sponsorId, type: 'ADVERTISING', name: 'Monsoon touring range', status: 'ACTIVE', startsAt: ago(3 * DAY), endsAt: ahead(30 * DAY), targeting: { activityTypes: ['MOTORCYCLE', 'CYCLING'] }, impressionCap: 50_000, createdById: uid('admin') } as const;
  await prisma.campaign.upsert({ where: { id: adCampaignId }, update: adCampaign, create: { id: adCampaignId, ...adCampaign } });

  const ads = [
    { key: 'feed', placement: 'HOME_FEED', headline: 'Panniers that survive the monsoon', body: 'Waterproof, lockable, and fitted in ten minutes.', ctaLabel: 'See the range', status: 'ACTIVE', weight: 3 },
    { key: 'story', placement: 'STORY', headline: 'Ride further this season', body: 'Touring luggage built for Indian roads.', ctaLabel: 'Learn more', status: 'ACTIVE', weight: 1 },
    { key: 'draft', placement: 'HOME_FEED', headline: 'Winter liners are back', body: 'Awaiting approval: drafts are never shown to users.', ctaLabel: 'Shop now', status: 'DRAFT', weight: 1 },
  ] as const;
  for (const a of ads) {
    const data = { campaignId: adCampaignId, placement: a.placement, headline: a.headline, body: a.body, ctaLabel: a.ctaLabel, ctaUrl: 'https://example.com/trailhead', status: a.status, weight: a.weight, mediaId: withMedia ? mid('sponsor-ad') : null } as const;
    await prisma.ad.upsert({ where: { id: id(`ad:${a.key}`) }, update: data, create: { id: id(`ad:${a.key}`), ...data } });
  }

  const challengeCampaignId = id('campaign:trailhead-challenge');
  const challengeCampaign = { sponsorId, type: 'SPONSORED_CHALLENGE', name: 'Monsoon 100 challenge', status: 'ACTIVE', startsAt: ago(3 * DAY), endsAt: ahead(30 * DAY), createdById: uid('admin') } as const;
  await prisma.campaign.upsert({ where: { id: challengeCampaignId }, update: challengeCampaign, create: { id: challengeCampaignId, ...challengeCampaign } });

  const cover = withMedia ? mid('challenge-cover') : null;
  const events = [
    { key: 'monsoon-100', kind: 'CHALLENGE', title: 'Monsoon 100', description: 'Cycle 100 km before the month ends. Every recorded ride counts.', activityType: 'CYCLING', startsAt: ago(2 * DAY), endsAt: ahead(28 * DAY), goalType: 'DISTANCE_KM', goalValue: 100, locationName: null, lat: null, lng: null },
    { key: 'breakfast-ride', kind: 'RIDE', title: 'Trailhead breakfast ride', description: 'A relaxed sponsored group ride down the coast, breakfast included.', activityType: 'MOTORCYCLE', startsAt: ahead(10 * DAY), endsAt: ahead(10 * DAY + 6 * HOUR), goalType: 'NONE', goalValue: null, locationName: 'Mahabalipuram', lat: 12.617, lng: 80.199 },
  ] as const;
  for (const e of events) {
    const { key, ...rest } = e;
    const data = { campaignId: challengeCampaignId, coverMediaId: cover, published: true, ...rest } as const;
    await prisma.sponsoredEvent.upsert({ where: { id: id(`event:${key}`) }, update: data, create: { id: id(`event:${key}`), ...data } });
  }
  const eventId = id('event:monsoon-100');
  for (const user of ['priya', 'dev'] as const) {
    // Progress stays at 0: seeded activities are simulated and never count towards a sponsor's challenge.
    await prisma.sponsoredEventParticipant.upsert({ where: { eventId_userId: { eventId, userId: uid(user) } }, update: {}, create: { eventId, userId: uid(user) } });
  }
}

/* ───────────── A report for the moderation queue ───────────── */

async function seedReport(): Promise<void> {
  const reportId = id('report:r1');
  const data = { reporterId: uid('meera'), targetType: 'POST', targetId: pid('p4'), reason: 'spam', details: 'Demo report created by the seed script.' } as const;
  await prisma.report.upsert({ where: { id: reportId }, update: {}, create: { id: reportId, ...data } });
}

/* ───────────── Counters (recomputed for the seeded rows only) ───────────── */

async function recount(): Promise<void> {
  const users = USERS.map((u) => uid(u.key));
  const posts = POSTS.map((p) => pid(p.key));
  await prisma.$executeRaw`UPDATE "users" u SET
      "followerCount" = (SELECT count(*) FROM "follows" f WHERE f."followingId" = u."id" AND f."status" = 'ACCEPTED'),
      "followingCount" = (SELECT count(*) FROM "follows" f WHERE f."followerId" = u."id" AND f."status" = 'ACCEPTED'),
      "postCount" = (SELECT count(*) FROM "posts" p WHERE p."authorId" = u."id" AND p."deletedAt" IS NULL AND p."removedAt" IS NULL)
    WHERE u."id" = ANY(${users}::uuid[])`;
  await prisma.$executeRaw`UPDATE "posts" p SET
      "likeCount" = (SELECT count(*) FROM "post_likes" l WHERE l."postId" = p."id"),
      "commentCount" = (SELECT count(*) FROM "comments" c WHERE c."postId" = p."id" AND c."deletedAt" IS NULL AND c."removedAt" IS NULL)
    WHERE p."id" = ANY(${posts}::uuid[])`;
  await prisma.$executeRaw`UPDATE "hashtags" h SET "postCount" = (SELECT count(*) FROM "post_hashtags" ph JOIN "posts" p ON p."id" = ph."postId" WHERE ph."hashtagId" = h."id" AND p."deletedAt" IS NULL AND p."removedAt" IS NULL)
    WHERE h."id" IN (SELECT "hashtagId" FROM "post_hashtags" WHERE "postId" = ANY(${posts}::uuid[]))`;
  await prisma.$executeRaw`UPDATE "communities" c SET "memberCount" = (SELECT count(*) FROM "community_members" m WHERE m."communityId" = c."id" AND m."approved") WHERE c."id" = ${id('community:chennai-tourers')}::uuid`;
  await prisma.$executeRaw`UPDATE "sponsored_events" e SET "participantCount" = (SELECT count(*) FROM "sponsored_event_participants" p WHERE p."eventId" = e."id") WHERE e."id" = ${id('event:monsoon-100')}::uuid`;
}

/**
 * Creator monetisation, development convenience: two demo members are approved
 * creators on the default commission programme so subscriptions, live and the
 * wallet can be tried. No earnings, payments, balances or KYC are invented.
 */
const DEMO_CREATORS: UserKey[] = ['arjun', 'priya'];
async function seedApprovedCreators(): Promise<void> {
  for (const key of DEMO_CREATORS) {
    await prisma.$executeRaw`
      INSERT INTO "creator_profiles" ("userId", "eligibility", "programmeId", "joinedProgrammeAt", "approvedAt", "updatedAt")
      SELECT ${uid(key)}::uuid, 'APPROVED', p."id", now(), now(), now() FROM "commission_programmes" p WHERE p."isDefault"
      ON CONFLICT ("userId") DO NOTHING`;
    await prisma.$executeRaw`UPDATE "users" SET "isCreator" = true WHERE "id" = ${uid(key)}::uuid`;
  }
}

async function main(): Promise<void> {
  const target = new URL(DATABASE_URL!);
  console.log(`Seeding ${target.hostname}:${target.port || '5432'}${target.pathname} (NODE_ENV=${process.env.NODE_ENV ?? 'development'})`);
  const step = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
    const result = await fn();
    console.log(`  ✓ ${label}`);
    return result;
  };
  await step(`${USERS.length} users (1 admin, 1 moderator, 5 members)`, seedUsers);
  await step(`${FOLLOWS.length} follows`, seedFollows);
  const withMedia = await seedMedia(uid('admin'));
  if (withMedia) console.log(`  ✓ ${IMAGES.length} demo images`);
  await step(`${ACTIVITIES.length} simulated activities with routes`, seedActivities);
  await step(`${POSTS.length} posts, ${LIKES.length} likes, ${COMMENTS.length} comments`, () => seedPosts(withMedia));
  await step('1 community, 1 upcoming group ride with 2 checkpoints', () => seedCommunityAndGroup(withMedia));
  await step('1 sponsor, 2 campaigns, 3 ads (1 draft), 2 sponsored events', () => seedSponsorship(withMedia));
  await step('1 open report', seedReport);
  await step('counters', recount);
  await step(`${DEMO_CREATORS.length} approved creators (standard commission programme, no earnings)`, seedApprovedCreators);

  console.log('\nSign in with any of these (all share one password):');
  for (const u of USERS) console.log(`  ${u.role.padEnd(9)} ${u.email}`);
  console.log(process.env.SEED_PASSWORD ? '\nPassword: the value of SEED_PASSWORD (applies to accounts created by this run).' : `\nPassword: ${DEFAULT_PASSWORD}   (development default; set SEED_PASSWORD to choose another)`);
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
