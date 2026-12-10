import { Module } from '@nestjs/common';
import { env } from '../../config/env.js';
import { AdminModule } from '../admin/admin.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { LiveAdminController } from './live-admin.controller.js';
import { LiveStreamService } from './live-stream.service.js';
import { LiveController } from './live.controller.js';
import { LiveKitProvider } from './streaming/livekit.provider.js';
import { NoStreamingProvider } from './streaming/none.provider.js';
import { STREAMING_PROVIDER, type StreamingProvider } from './streaming/streaming-provider.js';

/**
 * Live streaming: sessions and the realtime room (comments, likes, viewers).
 * `LiveStreamService.activeSessionIdsFor()` is exported for profile / feed
 * "LIVE" indicators.
 */
@Module({
  imports: [RealtimeModule, NotificationsModule, AdminModule],
  controllers: [LiveController, LiveAdminController],
  providers: [
    LiveStreamService,
    {
      provide: STREAMING_PROVIDER,
      useFactory: (): StreamingProvider =>
        env.STREAMING_PROVIDER === 'livekit' ? new LiveKitProvider({ url: env.LIVEKIT_URL!, apiKey: env.LIVEKIT_API_KEY!, apiSecret: env.LIVEKIT_API_SECRET! }) : new NoStreamingProvider(),
    },
  ],
  exports: [LiveStreamService],
})
export class LiveModule {}
