import { Global, Module } from '@nestjs/common';
import { env } from '../../config/env.js';
import { CreatorsService } from './creators.service.js';
import { LedgerService } from './ledger.service.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { MockPaymentProvider } from './providers/mock.provider.js';
import { PAYMENT_PROVIDER, PAYOUT_PROVIDER, type PaymentProvider, type PayoutProvider } from './providers/payment-provider.js';
import { RazorpayProvider } from './providers/razorpay.provider.js';
import { SettingsService } from './settings.service.js';

function razorpay(): RazorpayProvider {
  return new RazorpayProvider({ keyId: env.RAZORPAY_KEY_ID!, keySecret: env.RAZORPAY_KEY_SECRET!, webhookSecret: env.RAZORPAY_WEBHOOK_SECRET!, accountNumber: env.RAZORPAYX_ACCOUNT_NUMBER });
}

/**
 * The shared money core: settings, commission programmes, the creator ledger
 * and payments. Feature modules (subscriptions, live, brands, wallet) inject
 * these services; none of them writes money tables on its own.
 */
@Global()
@Module({
  controllers: [PaymentsController],
  providers: [
    SettingsService,
    CreatorsService,
    LedgerService,
    PaymentsService,
    {
      provide: PAYMENT_PROVIDER,
      useFactory: (): PaymentProvider | null => (env.PAYMENTS_PROVIDER === 'mock' ? new MockPaymentProvider() : env.PAYMENTS_PROVIDER === 'razorpay' ? razorpay() : null),
    },
    {
      provide: PAYOUT_PROVIDER,
      useFactory: (): PayoutProvider | null => (env.PAYOUT_PROVIDER === 'mock' ? new MockPaymentProvider() : env.PAYOUT_PROVIDER === 'razorpayx' ? razorpay() : null),
    },
  ],
  exports: [SettingsService, CreatorsService, LedgerService, PaymentsService, PAYMENT_PROVIDER, PAYOUT_PROVIDER],
})
export class MonetisationModule {}
