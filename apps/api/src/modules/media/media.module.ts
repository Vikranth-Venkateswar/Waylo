import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { isTest } from '../../config/env.js';
import { MediaController } from './media.controller.js';
import { MediaProcessorService } from './media.processor.service.js';
import { MEDIA_QUEUE, MediaQueue, MediaWorker } from './media.queue.js';
import { MediaService } from './media.service.js';
import { StorageService } from './storage.service.js';

@Module({
  imports: [BullModule.registerQueue({ name: MEDIA_QUEUE })],
  controllers: [MediaController],
  // The worker is left out in tests: jobs run inline there (see MediaQueue).
  providers: [StorageService, MediaProcessorService, MediaQueue, MediaService, ...(isTest ? [] : [MediaWorker])],
  exports: [StorageService, MediaService, MediaQueue],
})
export class MediaModule {}
