import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { isTest } from '../../config/env.js';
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
  ) {}

  async enqueue(mediaId: string): Promise<void> {
    if (isTest) {
      // Tests share one Redis: run inline so a worker from another test database can never pick the job up.
      try {
        await this.processor.process(mediaId);
      } catch (e) {
        await this.processor.markFailed(mediaId, e instanceof Error ? e.message : 'Processing failed');
      }
      return;
    }
    // jobId makes a repeated "complete" call a no-op instead of a second job.
    await this.queue.add('process', { mediaId }, { jobId: `media-${mediaId}`, attempts: ATTEMPTS, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: true, removeOnFail: 500 });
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

  async process(job: Job<{ mediaId: string }>): Promise<void> {
    await this.processor.process(job.data.mediaId);
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<{ mediaId: string }> | undefined, error: Error): Promise<void> {
    if (!job) return;
    this.logger.warn(`media job failed (attempt ${job.attemptsMade}/${job.opts.attempts ?? 1}): ${error.name}`);
    if (job.attemptsMade >= (job.opts.attempts ?? 1)) await this.processor.markFailed(job.data.mediaId, error.message);
  }
}
