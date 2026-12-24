import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { env } from '../../config/env.js';
import { BUNNY_STATUS, BUNNY_VARIANT, BunnyStreamService, bunnyVideoId } from './bunny-stream.service.js';
import { EXTENSIONS } from './media.signature.js';
import { isPrivateKey } from './protected-media.js';
import { StorageService } from './storage.service.js';

const run = promisify(execFile);

/** A video Bunny has not finished encoding after this long is encoded here instead. */
export const BUNNY_MAX_WAIT_MS = 20 * 60_000;

/** Longest edge of each image rendition, in pixels. */
export const IMAGE_RENDITIONS = { sm: 320, md: 720, lg: 1440 } as const;
const THUMB_SIZE = 400;

const OUTPUT: Record<string, { format: 'jpeg' | 'png' | 'webp'; contentType: string }> = {
  'image/jpeg': { format: 'jpeg', contentType: 'image/jpeg' },
  'image/png': { format: 'png', contentType: 'image/png' },
  'image/webp': { format: 'webp', contentType: 'image/webp' },
};

/**
 * Video renditions, largest first. Reels are watched on phones, mostly on
 * mobile data: 720p for Wi-Fi, 480p by default on cellular. CRF keeps calm
 * scenes small; the maxrate cap stops shaky riding footage from ballooning.
 * Average targets: ~1.2 Mbps (720p) and ~0.7 Mbps (480p) including audio.
 */
export const VIDEO_LADDER = [
  { key: 'video720', shortSide: 720, crf: 26, maxKbps: 1500, audioKbps: 96 },
  { key: 'video480', shortSide: 480, crf: 27, maxKbps: 800, audioKbps: 64 },
] as const;

// libvips (sharp) would also size its thread pool and cache from the host's cores and RAM, not ours.
sharp.concurrency(2);
sharp.cache({ memory: 64, files: 0, items: 50 });

/**
 * ffmpeg starts one thread per CPU core it can see, and a cloud host shows
 * every core of the machine (20+), not the share we pay for. Each decoder
 * thread holds full-size frames: a 1080p reel peaked at ~800 MB that way and
 * the 512 MB server was killed mid-encode. Fixed small thread counts keep the
 * peak near 250 MB and are no slower on a fraction of a CPU.
 */
export const FFMPEG_DECODE_THREADS = ['-threads', '1'] as const;
export const FFMPEG_FILTER_THREADS = ['-filter_complex_threads', '1'] as const;
export const FFMPEG_ENCODE_THREADS = ['-threads', '2'] as const;

/** ffmpeg scale filter that limits the SHORT side (never upscales) and keeps even dimensions. */
export function scaleShortSide(px: number): string {
  return `scale='if(gt(iw,ih),-2,min(${px},iw))':'if(gt(iw,ih),min(${px},ih),-2)'`;
}

/**
 * Turns an uploaded original into what the apps display.
 *
 * Images: auto-rotated, ALL metadata removed (EXIF, GPS position, device
 * details), renditions sm / md / lg plus a square thumbnail. The original
 * object itself is overwritten with a metadata-free copy, so no stored file
 * can leak where a photo was taken.
 *
 * Videos: with an `ffmpeg` binary (PATH or FFMPEG_PATH) a poster frame and
 * two H.264 renditions are produced in one pass: 720p (short side) for Wi-Fi
 * and 480p for mobile data, both bitrate-capped (see VIDEO_LADDER) and free
 * of metadata. The original upload is then deleted: nothing plays it, and it
 * can be several times larger than both renditions together. Without ffmpeg
 * the video is marked READY with the original only and the reason is recorded.
 */
@Injectable()
export class MediaProcessorService {
  private readonly logger = new Logger(MediaProcessorService.name);
  private ffmpegPath: string | null | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly bunny: BunnyStreamService,
  ) {}

  /** Idempotent: safe to run again for the same media (retries). Throws on failure so the queue retries. */
  async process(mediaId: string, opts: { local?: boolean } = {}): Promise<void> {
    const media = await this.prisma.media.findUnique({ where: { id: mediaId } });
    if (!media || media.status === 'DELETED' || media.status === 'PENDING') return;
    if (media.status === 'READY') return;
    // A retried job for a video already handed to Bunny: finishBunny takes it from here,
    // unless the upload itself was cut off (e.g. the server restarted mid-upload).
    const existing = media.type === 'VIDEO' && !opts.local ? bunnyVideoId(media.variants) : undefined;
    if (existing && (await this.bunnyUploadDone(existing))) return;
    await this.prisma.media.update({ where: { id: mediaId }, data: { status: 'PROCESSING' } });
    if (media.type === 'IMAGE') await this.processImage(media.id, media.storageKey, media.contentType);
    else await this.processVideo(media.id, media.storageKey, media.contentType, opts.local === true, existing);
  }

  /** True once Bunny has the whole file (or the video is gone, so there is nothing to resume). */
  private async bunnyUploadDone(guid: string): Promise<boolean> {
    try {
      const v = await this.bunny.getVideo(guid);
      return !v || v.status !== BUNNY_STATUS.created;
    } catch {
      return false;
    }
  }

  /**
   * Public videos go to Bunny Stream when it is configured: the file is
   * streamed there and the row stays PROCESSING until `finishBunny` sees the
   * encode done. Subscribers-only videos (private keys) never go to Bunny,
   * whose links are public. Returns false (and cleans up) on any failure, so
   * the caller encodes the video here instead.
   */
  private async sendToBunny(id: string, key: string, resumeGuid?: string): Promise<boolean> {
    let guid: string | undefined = resumeGuid;
    try {
      if (!guid) {
        guid = await this.bunny.createVideo(id);
        // Recorded before the upload, so a restart mid-upload resumes into this video instead of leaving it orphaned.
        await this.prisma.media.update({ where: { id }, data: { variants: { [BUNNY_VARIANT]: guid }, failureReason: null } });
      }
      await this.bunny.uploadFromUrl(guid, await this.storage.presignGet(key, 30 * 60));
      return true;
    } catch (e) {
      this.logger.warn(`Bunny upload failed, encoding on this server instead (${e instanceof Error ? e.message : 'error'})`);
      if (guid) await this.bunny.deleteVideo(guid);
      await this.prisma.media.update({ where: { id }, data: { variants: {} } });
      return false;
    }
  }

  /**
   * Checks a video handed to Bunny. `ready`: playable, the stored original was
   * deleted. `pending`: still encoding. `fallback`: Bunny failed or took too
   * long; its copy is deleted and the caller should encode the video here.
   * `skip`: nothing to do (deleted, already finished, not a Bunny video).
   */
  async finishBunny(mediaId: string, now = Date.now()): Promise<'ready' | 'pending' | 'fallback' | 'skip'> {
    const m = await this.prisma.media.findUnique({ where: { id: mediaId } });
    const guid = m ? bunnyVideoId(m.variants) : undefined;
    if (!m || !guid || m.status !== 'PROCESSING') return 'skip';
    const v = await this.bunny.getVideo(guid);
    const tooSlow = now - m.updatedAt.getTime() > BUNNY_MAX_WAIT_MS;
    if (v && v.status === BUNNY_STATUS.finished) {
      if (v.length > env.MEDIA_MAX_VIDEO_SECONDS + 1) {
        await this.bunny.deleteVideo(guid);
        await this.fail(mediaId, `The video is longer than ${env.MEDIA_MAX_VIDEO_SECONDS} seconds`);
        return 'skip';
      }
      // Bunny reports the stored frame size; a rotation flag of 90/270 means it plays sideways-swapped.
      const swap = v.rotation === 90 || v.rotation === 270 || v.rotation === -90;
      const updated = await this.prisma.media.updateMany({
        where: { id: mediaId, status: 'PROCESSING' },
        data: {
          status: 'READY',
          contentType: 'application/vnd.apple.mpegurl',
          thumbnailKey: null,
          width: (swap ? v.height : v.width) || null,
          height: (swap ? v.width : v.height) || null,
          durationSec: v.length || null,
          sizeBytes: v.storageSize ?? m.sizeBytes,
          failureReason: null,
        },
      });
      if (updated.count) await this.storage.delete(m.storageKey); // Bunny holds the video now
      return 'ready';
    }
    if (!v || v.status === BUNNY_STATUS.error || v.status === BUNNY_STATUS.uploadFailed || tooSlow) {
      if (v) await this.bunny.deleteVideo(guid);
      await this.prisma.media.updateMany({ where: { id: mediaId, status: 'PROCESSING' }, data: { variants: {} } });
      return 'fallback';
    }
    return 'pending';
  }

  /** Called when every retry failed. */
  async markFailed(mediaId: string, reason: string): Promise<void> {
    await this.prisma.media.updateMany({ where: { id: mediaId, status: { in: ['UPLOADED', 'PROCESSING'] } }, data: { status: 'FAILED', failureReason: reason.slice(0, 300) } });
  }

  private async processImage(id: string, key: string, contentType: string): Promise<void> {
    const original = await this.storage.getBuffer(key);
    const base = key.slice(0, key.lastIndexOf('/'));
    let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
    try {
      meta = await sharp(original).metadata();
    } catch {
      // Typically HEIC on a libvips build without an HEVC decoder.
      await this.fail(id, contentType.includes('hei') ? 'HEIC images cannot be decoded on this server; upload JPEG instead' : 'The image could not be decoded');
      return;
    }
    // `.rotate()` with no angle applies the EXIF orientation; sharp drops all metadata unless asked to keep it.
    const upright = () => sharp(original, { failOn: 'error' }).rotate();
    const rotated = (meta.orientation ?? 1) >= 5;
    const width = rotated ? meta.height : meta.width;
    const height = rotated ? meta.width : meta.height;

    const variants: Record<string, string> = {};
    try {
      for (const [name, edge] of Object.entries(IMAGE_RENDITIONS)) {
        const buf = await upright().resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
        variants[name] = `${base}/${name}.jpg`;
        await this.storage.put(variants[name], buf, 'image/jpeg');
      }
      const thumb = await upright().resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: 'cover' }).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
      const thumbnailKey = `${base}/thumb.jpg`;
      await this.storage.put(thumbnailKey, thumb, 'image/jpeg');

      // Replace the original with a metadata-free copy in the same format (JPEG for anything else).
      const out = OUTPUT[contentType] ?? OUTPUT['image/jpeg']!;
      const clean = await upright()[out.format]({ quality: 92 }).toBuffer();
      let storageKey = key;
      if (!OUTPUT[contentType]) {
        storageKey = `${base}/original.${EXTENSIONS['image/jpeg']}`;
        await this.storage.put(storageKey, clean, out.contentType);
        await this.storage.delete(key);
      } else {
        await this.storage.put(key, clean, out.contentType);
      }
      await this.prisma.media.update({
        where: { id },
        data: { status: 'READY', variants, thumbnailKey, width: width ?? null, height: height ?? null, storageKey, contentType: out.contentType, sizeBytes: clean.length, failureReason: null },
      });
    } catch (e) {
      if (isDecodeError(e)) {
        await this.fail(id, 'The image is corrupt or cannot be decoded');
        return;
      }
      throw e;
    }
  }

  private async processVideo(id: string, key: string, contentType: string, local = false, resumeGuid?: string): Promise<void> {
    if (!local && this.bunny.enabled && !isPrivateKey(key) && (await this.sendToBunny(id, key, resumeGuid))) return;
    const ffmpeg = await this.findFfmpeg();
    if (!ffmpeg) {
      await this.prisma.media.update({ where: { id }, data: { status: 'READY', failureReason: 'video_not_transcoded: ffmpeg is not installed on this server; the original file is served as uploaded' } });
      return;
    }
    const dir = await mkdtemp(join(tmpdir(), 'waylo-media-'));
    try {
      const base = key.slice(0, key.lastIndexOf('/'));
      const input = join(dir, `in.${EXTENSIONS[contentType] ?? 'mp4'}`);
      await writeFile(input, await this.storage.getBuffer(key));
      const info = await this.probe(ffmpeg, input);
      // One second of grace for container rounding (a 60.4 s clip from a 60 s recording).
      if (info.durationSec !== undefined && info.durationSec > env.MEDIA_MAX_VIDEO_SECONDS + 1) {
        await this.fail(id, `The video is longer than ${env.MEDIA_MAX_VIDEO_SECONDS} seconds`);
        return;
      }

      const poster = join(dir, 'poster.jpg');
      await run(ffmpeg, ['-y', ...FFMPEG_DECODE_THREADS, '-ss', String(Math.min(0.5, (info.durationSec ?? 1) / 2)), '-i', input, '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-q:v', '3', poster], { timeout: 120_000 });
      const thumbnailKey = `${base}/poster.jpg`;
      await this.storage.put(thumbnailKey, await readFile(poster), 'image/jpeg');

      // Both renditions from one decode. The short side is scaled, so portrait reels get 720×1280, not 405×720.
      const shortSide = Math.min(info.width ?? 720, info.height ?? 720);
      const rungs = VIDEO_LADDER.filter((r, i) => i === 0 || shortSide > r.shortSide);
      const outs = rungs.map((r) => ({ ...r, file: join(dir, `${r.key}.mp4`) }));
      const split = `[0:v]split=${outs.length}${outs.map((_, i) => `[s${i}]`).join('')};` + outs.map((r, i) => `[s${i}]${scaleShortSide(r.shortSide)}[v${i}]`).join(';');
      await run(
        ffmpeg,
        [
          '-y',
          ...FFMPEG_DECODE_THREADS,
          '-i',
          input,
          ...FFMPEG_FILTER_THREADS,
          '-filter_complex',
          split,
          ...outs.flatMap((r, i) => [
            '-map',
            `[v${i}]`,
            '-map',
            '0:a?',
            '-c:v',
            'libx264',
            ...FFMPEG_ENCODE_THREADS,
            '-preset',
            'veryfast',
            '-profile:v',
            'high',
            '-crf',
            String(r.crf),
            '-maxrate',
            `${r.maxKbps}k`,
            '-bufsize',
            `${r.maxKbps * 2}k`,
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-b:a',
            `${r.audioKbps}k`,
            '-ac',
            '2',
            '-movflags',
            '+faststart',
            '-map_metadata',
            '-1',
            r.file,
          ]),
        ],
        { timeout: 900_000, maxBuffer: 16 * 1024 * 1024 },
      );
      const variants: Record<string, string> = {};
      let mainBytes = 0;
      for (const r of outs) {
        const buf = await readFile(r.file);
        variants[r.key] = `${base}/${r.key}.mp4`;
        await this.storage.put(variants[r.key], buf, 'video/mp4');
        if (r.key === 'video720') mainBytes = buf.length;
      }

      // Dimensions of what is actually played (upright: ffmpeg applied any rotation flag while encoding).
      const played = await this.probe(ffmpeg, outs[0].file);

      // The 720p rendition becomes the stored file; the original is removed only after the row points away from it.
      await this.prisma.media.update({
        where: { id },
        data: {
          status: 'READY',
          storageKey: variants.video720,
          contentType: 'video/mp4',
          variants,
          thumbnailKey,
          width: played.width ?? info.width ?? null,
          height: played.height ?? info.height ?? null,
          durationSec: played.durationSec ?? info.durationSec ?? null,
          sizeBytes: mainBytes,
          failureReason: null,
        },
      });
      if (key !== variants.video720) await this.storage.deleteMany([key]);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** Duration and dimensions parsed from ffmpeg's own banner (no ffprobe needed). */
  private async probe(ffmpeg: string, file: string): Promise<{ durationSec?: number; width?: number; height?: number }> {
    const stderr = await run(ffmpeg, ['-hide_banner', '-i', file], { timeout: 60_000 }).then(
      (r) => r.stderr,
      (e: { stderr?: string }) => e.stderr ?? '', // ffmpeg exits non-zero when given no output file
    );
    const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
    const v = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(stderr);
    return {
      durationSec: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : undefined,
      width: v ? Number(v[1]) : undefined,
      height: v ? Number(v[2]) : undefined,
    };
  }

  /** Path of a working ffmpeg binary, or null. Checked once per process. */
  async findFfmpeg(): Promise<string | null> {
    if (this.ffmpegPath !== undefined) return this.ffmpegPath;
    // FFMPEG_PATH is an optional deployment override, read here because it is a binary location, not app configuration.
    const candidate = process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
    try {
      await run(candidate, ['-version'], { timeout: 10_000 });
      this.ffmpegPath = candidate;
    } catch {
      this.ffmpegPath = null;
      this.logger.warn('ffmpeg not found: videos will be stored without a poster or 720p rendition');
    }
    return this.ffmpegPath;
  }

  private async fail(id: string, reason: string): Promise<void> {
    await this.prisma.media.update({ where: { id }, data: { status: 'FAILED', failureReason: reason } });
  }
}

function isDecodeError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : '';
  return /unsupported image format|corrupt|premature|VipsJpeg|bad seek|Input buffer|unable to/i.test(msg);
}
