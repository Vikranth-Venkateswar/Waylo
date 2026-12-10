import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { env } from '../../config/env.js';
import { EXTENSIONS } from './media.signature.js';
import { StorageService } from './storage.service.js';

const run = promisify(execFile);

/** Longest edge of each image rendition, in pixels. */
export const IMAGE_RENDITIONS = { sm: 320, md: 720, lg: 1440 } as const;
const THUMB_SIZE = 400;

const OUTPUT: Record<string, { format: 'jpeg' | 'png' | 'webp'; contentType: string }> = {
  'image/jpeg': { format: 'jpeg', contentType: 'image/jpeg' },
  'image/png': { format: 'png', contentType: 'image/png' },
  'image/webp': { format: 'webp', contentType: 'image/webp' },
};

/**
 * Turns an uploaded original into what the apps display.
 *
 * Images: auto-rotated, ALL metadata removed (EXIF, GPS position, device
 * details), renditions sm / md / lg plus a square thumbnail. The original
 * object itself is overwritten with a metadata-free copy, so no stored file
 * can leak where a photo was taken.
 *
 * Videos: with an `ffmpeg` binary (PATH or FFMPEG_PATH) a poster frame and a
 * 720p H.264 rendition are produced and the original is re-muxed without
 * metadata. Without ffmpeg the video is marked READY with the original only
 * and the reason is recorded on the row.
 */
@Injectable()
export class MediaProcessorService {
  private readonly logger = new Logger(MediaProcessorService.name);
  private ffmpegPath: string | null | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** Idempotent: safe to run again for the same media (retries). Throws on failure so the queue retries. */
  async process(mediaId: string): Promise<void> {
    const media = await this.prisma.media.findUnique({ where: { id: mediaId } });
    if (!media || media.status === 'DELETED' || media.status === 'PENDING') return;
    if (media.status === 'READY') return;
    await this.prisma.media.update({ where: { id: mediaId }, data: { status: 'PROCESSING' } });
    if (media.type === 'IMAGE') await this.processImage(media.id, media.storageKey, media.contentType);
    else await this.processVideo(media.id, media.storageKey, media.contentType);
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

  private async processVideo(id: string, key: string, contentType: string): Promise<void> {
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
      await run(ffmpeg, ['-y', '-ss', String(Math.min(0.5, (info.durationSec ?? 1) / 2)), '-i', input, '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-q:v', '3', poster], { timeout: 120_000 });
      const thumbnailKey = `${base}/poster.jpg`;
      await this.storage.put(thumbnailKey, await readFile(poster), 'image/jpeg');

      const out720 = join(dir, 'v720.mp4');
      await run(
        ffmpeg,
        ['-y', '-i', input, '-vf', "scale=-2:'min(720,ih)'", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-map_metadata', '-1', out720],
        { timeout: 900_000, maxBuffer: 16 * 1024 * 1024 },
      );
      const variants = { video720: `${base}/video720.mp4` };
      await this.storage.put(variants.video720, await readFile(out720), 'video/mp4');

      // Strip location / device metadata from the original without re-encoding it.
      const clean = join(dir, `clean.${EXTENSIONS[contentType] ?? 'mp4'}`);
      await run(ffmpeg, ['-y', '-i', input, '-c', 'copy', '-map_metadata', '-1', '-movflags', '+faststart', clean], { timeout: 300_000 });
      const cleanBuf = await readFile(clean);
      await this.storage.put(key, cleanBuf, contentType);

      await this.prisma.media.update({
        where: { id },
        data: { status: 'READY', variants, thumbnailKey, width: info.width ?? null, height: info.height ?? null, durationSec: info.durationSec ?? null, sizeBytes: cleanBuf.length, failureReason: null },
      });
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
