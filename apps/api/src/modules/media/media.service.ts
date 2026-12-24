import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';
import { uuidv7 } from './uuid.js';
import { type MediaDto, mediaSelect, toMediaDto } from '../../common/dto/shared.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { env } from '../../config/env.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { BunnyStreamService, bunnyVideoId, storageKeysOfVariants } from './bunny-stream.service.js';
import { MediaQueue } from './media.queue.js';
import type { CreateUploadInput } from './media.schemas.js';
import { ALLOWED_CONTENT_TYPES, classOf, EXTENSIONS, sniff, SNIFF_BYTES } from './media.signature.js';
import { isPrivateKey, PRIVATE_PREFIX, PUBLIC_PREFIX, rekey, toMediaDtoSigned } from './protected-media.js';
import { StorageService } from './storage.service.js';

/** How long a presigned upload URL stays valid. */
export const UPLOAD_URL_TTL_SEC = 15 * 60;
/** Uploads never completed are removed after this long. */
export const STALE_UPLOAD_MS = 24 * 3600 * 1000;

const ownMediaSelect = { ...mediaSelect, ownerId: true, purpose: true, contentType: true, sizeBytes: true, failureReason: true, createdAt: true } satisfies Prisma.MediaSelect;
type OwnMediaRow = Prisma.MediaGetPayload<{ select: typeof ownMediaSelect }>;

/** What the owner of an upload sees: the public media shape plus upload details. */
export interface OwnMediaDto extends MediaDto {
  purpose: string;
  contentType: string;
  sizeBytes: number | null;
  /** Why processing failed, or a note such as "video_not_transcoded: …". */
  note: string | null;
  createdAt: string;
}

export interface UploadTicketDto {
  media: OwnMediaDto;
  upload: {
    method: 'PUT';
    url: string;
    /** Send exactly these headers with the PUT. */
    headers: Record<string, string>;
    expiresAt: string;
    maxBytes: number;
  };
}

const bad = (code: string, message: string) => new BadRequestException({ statusCode: 400, error: 'Bad Request', code, message });

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly queue: MediaQueue,
    private readonly bunny: BunnyStreamService,
  ) {}

  private async toDto(row: OwnMediaRow): Promise<OwnMediaDto> {
    // The owner's own exclusive uploads are private objects: they get expiring URLs like every entitled viewer.
    return { ...(isPrivateKey(row.storageKey) ? await toMediaDtoSigned(this.storage, row) : toMediaDto(row)), purpose: row.purpose, contentType: row.contentType, sizeBytes: row.sizeBytes, note: row.failureReason, createdAt: row.createdAt.toISOString() };
  }

  private maxBytes(type: 'image' | 'video'): number {
    return type === 'image' ? env.MEDIA_MAX_IMAGE_BYTES : env.MEDIA_MAX_VIDEO_BYTES;
  }

  /** Step 1 of an upload: reserve a media row and get a URL to PUT the file to. */
  async createUpload(userId: string, input: CreateUploadInput): Promise<UploadTicketDto> {
    const allowed: readonly string[] = ALLOWED_CONTENT_TYPES[input.type];
    if (!allowed.includes(input.contentType)) throw bad('unsupported_media_type', `Unsupported ${input.type} type. Allowed: ${allowed.join(', ')}`);
    const max = this.maxBytes(input.type);
    if (input.sizeBytes > max) {
      throw new PayloadTooLargeException({ statusCode: 413, error: 'Payload Too Large', code: 'file_too_large', message: `File is too large (limit ${Math.floor(max / 1024 / 1024)} MB)`, maxBytes: max });
    }
    const id = uuidv7();
    const storageKey = `${input.purpose === 'exclusive' ? PRIVATE_PREFIX : PUBLIC_PREFIX}${userId}/${id}/original.${EXTENSIONS[input.contentType]}`;
    const row = await this.prisma.media.create({
      data: { id, ownerId: userId, type: input.type === 'image' ? 'IMAGE' : 'VIDEO', purpose: input.purpose, storageKey, contentType: input.contentType, sizeBytes: input.sizeBytes },
      select: ownMediaSelect,
    });
    const url = await this.storage.presignPut(storageKey, input.contentType, UPLOAD_URL_TTL_SEC);
    return {
      media: await this.toDto(row),
      upload: { method: 'PUT', url, headers: { 'Content-Type': input.contentType }, expiresAt: new Date(Date.now() + UPLOAD_URL_TTL_SEC * 1000).toISOString(), maxBytes: max },
    };
  }

  /**
   * Step 3 of an upload (after the PUT): verify what actually arrived and
   * start processing. Safe to call again; later calls return the current state.
   */
  async completeUpload(userId: string, mediaId: string): Promise<OwnMediaDto> {
    const media = await this.own(userId, mediaId);
    if (media.status !== 'PENDING') return this.toDto(media);

    const head = await this.storage.head(media.storageKey);
    if (!head) throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'upload_missing', message: 'The file has not been uploaded yet' });

    const kind = media.type === 'IMAGE' ? 'image' : 'video';
    const reject = async (code: string, message: string) => {
      await this.storage.delete(media.storageKey).catch(() => undefined);
      await this.prisma.media.update({ where: { id: mediaId }, data: { status: 'FAILED', failureReason: code } });
      return bad(code, message);
    };
    if (head.sizeBytes === 0) throw await reject('empty_file', 'The uploaded file is empty');
    if (head.sizeBytes > this.maxBytes(kind)) throw await reject('file_too_large', 'The uploaded file is larger than allowed');

    // Trust the bytes, not the declared type or the file name.
    const actual = sniff(await this.storage.getPrefix(media.storageKey, SNIFF_BYTES));
    if (!actual || classOf(actual) !== kind) throw await reject('content_mismatch', `The uploaded file is not a supported ${kind}`);

    const updated = await this.prisma.media.updateMany({ where: { id: mediaId, status: 'PENDING' }, data: { status: 'UPLOADED', sizeBytes: head.sizeBytes, contentType: actual } });
    if (updated.count === 1) await this.queue.enqueue(mediaId);
    return this.toDto(await this.own(userId, mediaId));
  }

  /**
   * Upload through the API instead of the presigned URL, for web pages (the
   * partner website) where a browser cannot PUT to the bucket without a CORS
   * rule on it. Images only; the bytes are checked by `completeUpload` exactly
   * as for a presigned upload.
   */
  async uploadDirect(userId: string, mediaId: string, body: unknown, contentType: string | undefined): Promise<OwnMediaDto> {
    const media = await this.own(userId, mediaId);
    if (media.status !== 'PENDING') return this.toDto(media);
    if (media.type !== 'IMAGE') throw bad('images_only', 'Only images can be uploaded this way');
    if (!Buffer.isBuffer(body) || body.length === 0) throw bad('empty_file', 'Send the image bytes as the request body, with its Content-Type');
    if (body.length > this.maxBytes('image')) {
      throw new PayloadTooLargeException({ statusCode: 413, error: 'Payload Too Large', code: 'file_too_large', message: `File is too large (limit ${Math.floor(this.maxBytes('image') / 1024 / 1024)} MB)` });
    }
    await this.storage.put(media.storageKey, body, contentType ?? media.contentType ?? 'application/octet-stream');
    return this.completeUpload(userId, mediaId);
  }

  async get(userId: string, mediaId: string): Promise<OwnMediaDto> {
    return this.toDto(await this.own(userId, mediaId));
  }

  /**
   * Deletes an upload and its stored files. Media that is still attached to
   * something visible (a post, story, profile picture, activity, message,
   * group, ad …) is refused with 409 `media_in_use`: remove or replace it
   * there first, so nothing is left pointing at a missing file.
   */
  async remove(userId: string, mediaId: string): Promise<void> {
    const media = await this.own(userId, mediaId);
    if (await this.inUse(mediaId)) throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'media_in_use', message: 'This media is still in use. Remove it from where it is used first.' });
    await this.storage.deleteMany(this.objectKeys(media));
    const guid = bunnyVideoId(media.variants);
    if (guid) await this.bunny.deleteVideo(guid);
    await this.prisma.media.update({ where: { id: mediaId }, data: { status: 'DELETED', deletedAt: new Date(), variants: {}, thumbnailKey: null } });
  }

  /** Removes uploads that were started but never completed. Returns how many. */
  async cleanupStale(olderThanMs = STALE_UPLOAD_MS): Promise<number> {
    const stale = await this.prisma.media.findMany({
      where: { status: 'PENDING', createdAt: { lt: new Date(Date.now() - olderThanMs) } },
      select: { id: true, storageKey: true },
      take: 500,
    });
    if (stale.length === 0) return 0;
    await this.storage.deleteMany(stale.map((m) => m.storageKey)); // a partial upload may exist
    await this.prisma.media.deleteMany({ where: { id: { in: stale.map((m) => m.id) }, status: 'PENDING' } });
    return stale.length;
  }

  /**
   * Frees storage held by uploads that failed processing a while ago (the
   * original and any partial renditions). Media still attached somewhere is
   * left alone, so nothing ends up pointing at a missing file.
   */
  async cleanupFailed(olderThanMs = STALE_UPLOAD_MS): Promise<number> {
    const failed = await this.prisma.media.findMany({
      where: { status: 'FAILED', updatedAt: { lt: new Date(Date.now() - olderThanMs) } },
      select: ownMediaSelect,
      take: 200,
    });
    let removed = 0;
    for (const m of failed) {
      if (await this.inUse(m.id)) continue;
      await this.storage.deleteMany(this.objectKeys(m));
      const guid = bunnyVideoId(m.variants);
      if (guid) await this.bunny.deleteVideo(guid);
      await this.prisma.media.updateMany({ where: { id: m.id, status: 'FAILED' }, data: { status: 'DELETED', deletedAt: new Date(), variants: {}, thumbnailKey: null } });
      removed++;
    }
    return removed;
  }

  @Cron('41 * * * *')
  async cleanupCron(): Promise<void> {
    const [lock] = await this.prisma.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_lock(7310002) AS locked`;
    if (!lock?.locked) return;
    try {
      const n = await this.cleanupStale();
      if (n) this.logger.log(`Removed ${n} abandoned upload(s)`);
      const f = await this.cleanupFailed();
      if (f) this.logger.log(`Removed files of ${f} failed upload(s)`);
    } finally {
      await this.prisma.$queryRaw`SELECT pg_advisory_unlock(7310002)`;
    }
  }

  /** An account is being erased: remove every file it owns from storage. */
  @OnEvent('account.purging', { suppressErrors: false })
  async onAccountPurging(event: { userId: string; objectKeys?: string[]; bunnyVideos?: string[] }): Promise<void> {
    await this.storage.deleteMany(event.objectKeys ?? []);
    for (const guid of event.bunnyVideos ?? []) await this.bunny.deleteVideo(guid);
    // Also sweep the user's prefix for anything not recorded on a row (partial uploads, old renditions).
    await this.storage.deletePrefix(`u/${event.userId}/`);
    await this.storage.deletePrefix(`${PRIVATE_PREFIX}${event.userId}/`);
  }

  /**
   * Makes sure every given media item of `ownerId` is stored on the right side:
   * under the private prefix for subscribers-only posts, the public one otherwise.
   * Objects are copied, the row is repointed, then the old objects are deleted,
   * so no moment exists in which a private file sits under a public key.
   * 409 `media_processing` while a file that must move is still being processed.
   */
  async ensurePlacement(ownerId: string, mediaIds: string[], toPrivate: boolean): Promise<void> {
    if (mediaIds.length === 0) return;
    const rows = await this.prisma.media.findMany({ where: { id: { in: mediaIds }, ownerId }, select: ownMediaSelect });
    for (const m of rows) {
      if (isPrivateKey(m.storageKey) === toPrivate) continue;
      if (m.status !== 'READY') {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'media_processing',
          message: toPrivate ? 'Upload media for subscribers-only posts with purpose "exclusive", or wait until processing has finished' : 'This media is still being processed. Try again in a moment.',
        });
      }
      if (toPrivate && bunnyVideoId(m.variants)) {
        // Bunny's links are public and cannot be moved behind the paywall.
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'video_published_publicly', message: 'This video was published publicly and cannot be made subscribers-only. Upload it again for the subscribers-only post.' });
      }
      const variants = (m.variants ?? {}) as Record<string, string>;
      const oldKeys = this.objectKeys(m);
      for (const key of oldKeys) await this.storage.copy(key, rekey(key, toPrivate));
      await this.prisma.media.update({
        where: { id: m.id },
        data: {
          storageKey: rekey(m.storageKey, toPrivate),
          thumbnailKey: m.thumbnailKey ? rekey(m.thumbnailKey, toPrivate) : null,
          variants: Object.fromEntries(Object.entries(variants).map(([k, v]) => [k, rekey(v, toPrivate)])),
          purpose: toPrivate ? 'exclusive' : 'post',
        },
      });
      await this.storage.deleteMany(oldKeys);
    }
  }

  private objectKeys(m: OwnMediaRow): string[] {
    return [m.storageKey, m.thumbnailKey, ...storageKeysOfVariants(m.variants)].filter((k): k is string => typeof k === 'string' && k.length > 0);
  }

  private async own(userId: string, mediaId: string): Promise<OwnMediaRow> {
    const row = await this.prisma.media.findUnique({ where: { id: mediaId }, select: ownMediaSelect });
    // Someone else's media answers 404, never 403: ids must not be confirmable.
    if (!row || row.ownerId !== userId || row.status === 'DELETED') throw new NotFoundException('Media not found');
    return row;
  }

  private async inUse(mediaId: string): Promise<boolean> {
    const m = await this.prisma.media.findUnique({
      where: { id: mediaId },
      select: {
        _count: {
          select: {
            avatarOf: true,
            coverOf: true,
            postMedia: { where: { post: { deletedAt: null } } },
            stories: { where: { deletedAt: null, expiresAt: { gt: new Date() } } },
            activityMedia: true,
            messages: { where: { deletedAt: null } },
            groupCovers: true,
            ads: true,
            sponsorLogos: true,
            communityCovers: true,
            eventCovers: true,
          },
        },
      },
    });
    return m ? Object.values(m._count).some((n) => n > 0) : false;
  }
}
