import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AdminMonetisationController } from './admin-monetisation.controller.js';
import { AdminMonetisationService } from './admin-monetisation.service.js';
import { KYC_VERIFIER, ManualKycVerifier } from './kyc-verifier.js';
import { WalletController } from './wallet.controller.js';
import { WalletService } from './wallet.service.js';

/** Creator status, wallet, KYC and payouts (`/creator/**`) and their administration (`/admin/monetisation/**`). */
@Module({
  imports: [AdminModule, NotificationsModule],
  controllers: [WalletController, AdminMonetisationController],
  providers: [WalletService, AdminMonetisationService, { provide: KYC_VERIFIER, useClass: ManualKycVerifier }],
  exports: [WalletService],
})
export class WalletModule {}
