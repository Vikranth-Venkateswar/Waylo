import { Module } from '@nestjs/common';
import { EntitlementsService } from './entitlements.service.js';

/** Kept separate from SubscriptionsModule so content modules can import it without a dependency cycle. */
@Module({ providers: [EntitlementsService], exports: [EntitlementsService] })
export class EntitlementsModule {}
