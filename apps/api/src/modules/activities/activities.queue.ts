import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { Job, Queue } from 'bullmq';
import { isTest } from '../../config/env.js';
import { MapsService } from '../maps/maps.service.js';
import { ActivityProcessingService } from './processing.service.js';

export const ACTIVITY_QUEUE = 'activity-processing';

/** Schedules the optional Google Maps enrichment of a finished activity. */
@Injectable()
export class ActivityQueue {
  private readonly logger = new Logger(ActivityQueue.name);

  constructor(
    @InjectQueue(ACTIVITY_QUEUE) private readonly queue: Queue,
    private readonly processing: ActivityProcessingService,
    private readonly maps: MapsService,
  ) {}

  /** No-op without a Google Maps server key: nothing is queued and nothing is called. */
  async enqueueEnhance(activityId: string): Promise<void> {
    if (!this.maps.enabled) return;
    try {
      if (isTest) {
        // Tests share one Redis: run inline so a worker bound to another test database never takes the job.
        await this.processing.enhance(activityId);
        return;
      }
      await this.queue.add('enhance', { activityId }, { attempts: 3, backoff: { type: 'exponential', delay: 10_000 }, removeOnComplete: true, removeOnFail: 500 });
    } catch (e) {
      // Enrichment is optional: the activity is already complete and correct without it.
      this.logger.warn(`could not schedule enrichment: ${e instanceof Error ? e.name : 'error'}`);
    }
  }

  /** Emitted by the users module when hideRouteEndsM or a privacy zone changes. */
  @OnEvent('privacy.changed')
  async onPrivacyChanged(event: { userId?: string }): Promise<void> {
    if (!event?.userId) return;
    try {
      await this.processing.refreshPublicRoutes(event.userId);
    } catch (e) {
      this.logger.error(`public route refresh failed: ${e instanceof Error ? e.name : 'error'}`);
    }
  }

  async counts(): Promise<Record<string, number>> {
    return this.queue.getJobCounts('waiting', 'active', 'delayed', 'failed');
  }
}

/** Background worker. Not registered in tests (see ActivityQueue.enqueueEnhance). */
@Processor(ACTIVITY_QUEUE, { concurrency: 2 })
export class ActivityWorker extends WorkerHost {
  private readonly logger = new Logger(ActivityWorker.name);

  constructor(private readonly processing: ActivityProcessingService) {
    super();
  }

  async process(job: Job<{ activityId: string }>): Promise<void> {
    await this.processing.enhance(job.data.activityId);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job | undefined, error: Error): void {
    if (job) this.logger.warn(`activity job failed (attempt ${job.attemptsMade}/${job.opts.attempts ?? 1}): ${error.name}`);
  }
}
