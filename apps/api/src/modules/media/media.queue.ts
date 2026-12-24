import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { isTest } from '../../config/env.js';
import { BUNNY_VARIANT, BunnyStreamService } from './bunny-stream.service.js';
import { MediaProcessorService } from './media.processor.service.js';

export const MEDIA_QUEUE = 'media-processing';
const ATTEMPTS = 3;

/** Hands uploaded media to the background worker. */
@Injectable()
export class MediaQueue {
  private readonly logger = new Logger(MediaQueue.name);

  constructor(
    @InjectQueue(MEDIA_QUEUE) private readonly queue: Queue,
    private readonly processor: MediaProcessorService,
    private readonly prisma: PrismaService,
    private readonly bunny: BunnyStreamService,
  ) {}

  /** `local`: encode on this server even when Bunny Stream is on (Bunny failed for this video). */
  async enqueue(mediaId: string, opts: { local?: boolean } = {}): Promise<void> {
    if (isTest) {
      // Tests share one Redis: run inline so a worker from another test database can never pick the job up.
      try {
        await this.processor.process(mediaId, opts);
      } catch (e) {
        await this.processor.markFailed(mediaId, e instanceof Error ? e.message : 'Processing failed');
      }
      return;
    }
    // jobId makes a repeated "complete" call a no-op instead of a second job.
    await this.queue.add('process', { mediaId, local: opts.local === true }, { jobId: opts.local ? `media-${mediaId}-local` : `media-${mediaId}`, attempts: ATTEMPTS, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: true, removeOnFail: 500 });
  }

  /** While Bunny Stream is on: every 20 s, finish the videos it has encoded and encode here the ones it could not. */
  @Cron('*/20 * * * * *')
  async checkBunnyCron(): Promise<void> {
    if (!this.bunny.enabled) return;
    const [lock] = await this.prisma.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_lock(7310003) AS locked`;
    if (!lock?.locked) return;
    try {
      await this.checkBunny();
    } finally {
      await this.prisma.$queryRaw`SELECT pg_advisory_unlock(7310003)`;
    }
  }

  /** One pass over videos waiting on Bunny. Returns how many became ready. */
  async checkBunny(): Promise<number> {
    const pending = await this.prisma.media.findMany({
      where: { status: 'PROCESSING', type: 'VIDEO', variants: { path: [BUNNY_VARIANT], string_starts_with: '' } },
      select: { id: true },
      orderBy: { updatedAt: 'asc' },
      take: 25,
    });
    let ready = 0;
    for (const { id } of pending) {
      try {
        const result = await this.processor.finishBunny(id);
        if (result === 'ready') ready++;
        if (result === 'fallback') await this.enqueue(id, { local: true });
      } catch (e) {
        this.logger.warn(`Bunny status check failed (${e instanceof Error ? e.message : 'error'})`);
      }
    }
    return ready;
  }

  /** Waiting + active + delayed + failed job counts for the admin health page. */
  async counts(): Promise<Record<string, number>> {
    return this.queue.getJobCounts('waiting', 'active', 'delayed', 'failed');
  }
}

/** Background worker. Not registered in tests (see MediaQueue.enqueue). */
// One job at a time: a video encode needs ~250 MB and the beta server has 512 MB in all.
@Processor(MEDIA_QUEUE, { concurrency: 1 })
export class MediaWorker extends WorkerHost {
  private readonly logger = new Logger(MediaWorker.name);

  constructor(private readonly processor: MediaProcessorService) {
    super();
  }

  async process(job: Job<{ mediaId: string; local?: boolean }>): Promise<void> {
    await this.processor.process(job.data.mediaId, { local: job.data.local === true });
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<{ mediaId: string }> | undefined, error: Error): Promise<void> {
    if (!job) return;
    this.logger.warn(`media job failed (attempt ${job.attemptsMade}/${job.opts.attempts ?? 1}): ${error.name}`);
    if (job.attemptsMade >= (job.opts.attempts ?? 1)) await this.processor.markFailed(job.data.mediaId, error.message);
  }
}
