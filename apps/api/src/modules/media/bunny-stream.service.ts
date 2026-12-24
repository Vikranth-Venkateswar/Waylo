import { Injectable, Logger } from '@nestjs/common';
import { env } from '../../config/env.js';

/**
 * Bunny Stream: encodes videos into adaptive HLS (360p–720p, chosen in the
 * library's encoding settings) and serves them from its CDN.
 *
 * Optional. It is on only when all three BUNNY_STREAM_* variables are set;
 * otherwise, or whenever a call fails, the server encodes videos itself.
 * The API key stays on the server: the phone uploads to our storage as
 * usual and the server streams the file on to Bunny.
 *
 * API reference: https://bunny.net/docs/reference/video_createvideo
 */

/** Where a media row keeps its Bunny video id (inside `variants`, which otherwise holds storage keys). */
export const BUNNY_VARIANT = 'bunnyVideo';

/** `variants` values that are storage keys (everything but the Bunny video id). */
export function storageKeysOfVariants(variants: unknown): string[] {
  return Object.entries((variants ?? {}) as Record<string, unknown>)
    .filter(([name, v]) => name !== BUNNY_VARIANT && typeof v === 'string' && v.length > 0)
    .map(([, v]) => v as string);
}

export function bunnyVideoId(variants: unknown): string | undefined {
  const v = ((variants ?? {}) as Record<string, unknown>)[BUNNY_VARIANT];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

/** Video status codes returned by Get Video. */
export const BUNNY_STATUS = { created: 0, uploaded: 1, processing: 2, transcoding: 3, finished: 4, error: 5, uploadFailed: 6 } as const;

export interface BunnyVideo {
  guid: string;
  status: number;
  /** Seconds. */
  length: number;
  width: number;
  height: number;
  rotation?: number | null;
  storageSize?: number;
  encodeProgress?: number;
  availableResolutions?: string | null;
}

/** Playback addresses on the library's CDN. */
export function bunnyPlayback(guid: string, host = env.BUNNY_STREAM_CDN_HOST): { hls: string; thumbnail: string } | null {
  if (!host) return null;
  const base = `https://${host.replace(/^https?:\/\//, '').replace(/\/$/, '')}/${encodeURIComponent(guid)}`;
  return { hls: `${base}/playlist.m3u8`, thumbnail: `${base}/thumbnail.jpg` };
}

export class BunnyError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'BunnyError';
  }
}

const API = 'https://video.bunnycdn.com';

@Injectable()
export class BunnyStreamService {
  private readonly logger = new Logger(BunnyStreamService.name);

  get enabled(): boolean {
    return !!(env.BUNNY_STREAM_LIBRARY_ID && env.BUNNY_STREAM_API_KEY && env.BUNNY_STREAM_CDN_HOST);
  }

  private url(path = ''): string {
    return `${API}/library/${encodeURIComponent(env.BUNNY_STREAM_LIBRARY_ID ?? '')}/videos${path}`;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { AccessKey: env.BUNNY_STREAM_API_KEY ?? '', accept: 'application/json', ...extra };
  }

  /** Creates an empty video and returns its id. */
  async createVideo(title: string): Promise<string> {
    const res = await fetch(this.url(), { method: 'POST', headers: this.headers({ 'content-type': 'application/json' }), body: JSON.stringify({ title }), signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new BunnyError(`create video failed (${res.status})`, res.status);
    const body = (await res.json()) as { guid?: string };
    if (!body.guid) throw new BunnyError('create video returned no id');
    return body.guid;
  }

  /**
   * Streams the file at `sourceUrl` (a short-lived storage link) into the
   * video, without holding it in memory: the server has 512 MB in all.
   */
  async uploadFromUrl(guid: string, sourceUrl: string): Promise<void> {
    const src = await fetch(sourceUrl, { signal: AbortSignal.timeout(60_000) });
    if (!src.ok || !src.body) throw new BunnyError(`could not read the upload from storage (${src.status})`);
    const length = src.headers.get('content-length');
    const res = await fetch(this.url(`/${encodeURIComponent(guid)}`), {
      method: 'PUT',
      headers: this.headers({ 'content-type': 'application/octet-stream', ...(length ? { 'content-length': length } : {}) }),
      body: src.body,
      // Node's fetch needs this to send a streamed body.
      duplex: 'half',
      signal: AbortSignal.timeout(15 * 60_000),
    } as RequestInit & { duplex: 'half' });
    if (!res.ok) throw new BunnyError(`upload failed (${res.status})`, res.status);
  }

  /** null when the video no longer exists. */
  async getVideo(guid: string): Promise<BunnyVideo | null> {
    const res = await fetch(this.url(`/${encodeURIComponent(guid)}`), { headers: this.headers(), signal: AbortSignal.timeout(20_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new BunnyError(`get video failed (${res.status})`, res.status);
    return (await res.json()) as BunnyVideo;
  }

  /* ───────────── Usage and billing (admin Costs page) ───────────── */

  /** A read-only account key (BUNNY_BILLING_API_KEY) is set: Bunny's own bill can be shown. */
  get billingConnected(): boolean {
    return !!env.BUNNY_BILLING_API_KEY;
  }

  private async account<T>(path: string): Promise<T> {
    const res = await fetch(`https://api.bunny.net${path}`, { headers: { AccessKey: env.BUNNY_BILLING_API_KEY ?? '', accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new BunnyError(`Bunny account API ${path.split('?')[0]} failed (${res.status})`, res.status);
    return (await res.json()) as T;
  }

  /** This month's charges for the whole Bunny account, in US dollars, and its balance. */
  async billing(): Promise<{ thisMonthChargesUsd: number; balanceUsd: number; bandwidthBytesThisMonth: number | null }> {
    const b = await this.account<{ ThisMonthCharges?: number; Balance?: number; MonthlyBandwidthUsed?: number }>('/billing');
    return { thisMonthChargesUsd: b.ThisMonthCharges ?? 0, balanceUsd: b.Balance ?? 0, bandwidthBytesThisMonth: b.MonthlyBandwidthUsed ?? null };
  }

  /** The video library's storage (total) and traffic (this month), as Bunny reports them. */
  async libraryUsage(): Promise<{ storageBytes: number | null; trafficBytesThisMonth: number | null; videoCount: number | null }> {
    const l = await this.account<{ StorageUsage?: number; TrafficUsage?: number; VideoCount?: number }>(`/videolibrary/${encodeURIComponent(env.BUNNY_STREAM_LIBRARY_ID ?? '')}`);
    return { storageBytes: l.StorageUsage ?? null, trafficBytesThisMonth: l.TrafficUsage ?? null, videoCount: l.VideoCount ?? null };
  }

  /** Video views in the library between two dates (library key; views only, Bunny's API reports no bytes here). */
  async libraryViews(from: Date, to: Date): Promise<number> {
    const q = new URLSearchParams({ dateFrom: from.toISOString(), dateTo: to.toISOString() });
    const res = await fetch(`${this.url().replace(/\/videos$/, '')}/statistics?${q}`, { headers: this.headers(), signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new BunnyError(`library statistics failed (${res.status})`, res.status);
    const s = (await res.json()) as { viewsChart?: Record<string, number> };
    return Object.values(s.viewsChart ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
  }

  /** Best effort: a video that is already gone counts as deleted. Never throws. */
  async deleteVideo(guid: string): Promise<boolean> {
    if (!env.BUNNY_STREAM_LIBRARY_ID || !env.BUNNY_STREAM_API_KEY) return false;
    try {
      const res = await fetch(this.url(`/${encodeURIComponent(guid)}`), { method: 'DELETE', headers: this.headers(), signal: AbortSignal.timeout(20_000) });
      if (res.ok || res.status === 404) return true;
      this.logger.warn(`Bunny delete failed (${res.status})`);
    } catch (e) {
      this.logger.warn(`Bunny delete failed (${e instanceof Error ? e.name : 'error'})`);
    }
    return false;
  }
}
