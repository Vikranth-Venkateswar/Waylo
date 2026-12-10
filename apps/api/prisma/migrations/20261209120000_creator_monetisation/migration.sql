-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('SUBSCRIPTION', 'SUPER_CHAT', 'GIFT', 'CONTRACT');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('CREATED', 'PAID', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'DISPUTED', 'CHARGEBACK');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'PROCESSED', 'FAILED');

-- CreateEnum
CREATE TYPE "EarningSource" AS ENUM ('SUBSCRIPTION', 'SUPER_CHAT', 'GIFT', 'BRAND', 'ADS', 'PAYOUT', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "LedgerBucket" AS ENUM ('PENDING', 'AVAILABLE', 'PAID_OUT');

-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM ('EARNING', 'RELEASE', 'REFUND_REVERSAL', 'CHARGEBACK_REVERSAL', 'PAYOUT_HOLD', 'PAYOUT_RELEASE', 'PAYOUT_PAID', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "CreatorEligibility" AS ENUM ('NOT_APPLIED', 'PENDING', 'APPROVED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "KycStatus" AS ENUM ('NOT_SUBMITTED', 'PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('REQUESTED', 'APPROVED', 'PROCESSING', 'PAID', 'FAILED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('PENDING', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "LiveSessionStatus" AS ENUM ('CREATED', 'LIVE', 'INTERRUPTED', 'ENDED', 'TERMINATED');

-- CreateEnum
CREATE TYPE "LiveCommentKind" AS ENUM ('COMMENT', 'SUPER_CHAT', 'GIFT', 'SYSTEM');

-- CreateEnum
CREATE TYPE "PaidItemStatus" AS ENUM ('PENDING', 'PAID', 'REFUNDED');

-- CreateEnum
CREATE TYPE "BrandVerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM ('SENT', 'NEGOTIATING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'DISPUTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "DeliverableType" AS ENUM ('POST', 'REEL', 'VIDEO', 'STORY', 'OTHER');

-- CreateEnum
CREATE TYPE "DeliverableStatus" AS ENUM ('PENDING', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED');

-- CreateEnum
CREATE TYPE "ContractPaymentStatus" AS ENUM ('DUE', 'PAID', 'REFUNDED');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'RESOLVED_FOR_BRAND', 'RESOLVED_FOR_CREATOR', 'CLOSED');

-- CreateEnum
CREATE TYPE "BadgeKind" AS ENUM ('PARTNER', 'CAMPAIGN');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIPTION';
ALTER TYPE "NotificationType" ADD VALUE 'LIVE';
ALTER TYPE "NotificationType" ADD VALUE 'SUPER_CHAT';
ALTER TYPE "NotificationType" ADD VALUE 'GIFT';
ALTER TYPE "NotificationType" ADD VALUE 'PROPOSAL';
ALTER TYPE "NotificationType" ADD VALUE 'CONTRACT';
ALTER TYPE "NotificationType" ADD VALUE 'PAYOUT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ReportTargetType" ADD VALUE 'LIVE_SESSION';
ALTER TYPE "ReportTargetType" ADD VALUE 'LIVE_COMMENT';
ALTER TYPE "ReportTargetType" ADD VALUE 'BRAND';
ALTER TYPE "ReportTargetType" ADD VALUE 'CONTRACT';
ALTER TYPE "ReportTargetType" ADD VALUE 'SUBSCRIPTION';

-- AlterTable
ALTER TABLE "posts" ADD COLUMN     "subscribersOnly" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "platform_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "commission_programmes" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "opensAt" TIMESTAMP(3),
    "closesAt" TIMESTAMP(3),
    "isFounding" BOOLEAN NOT NULL DEFAULT false,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "superChatGiftPlatformBps" INTEGER NOT NULL,
    "brandPlatformBps" INTEGER NOT NULL,
    "subscriptionPlatformBps" INTEGER NOT NULL,
    "adsPlatformBps" INTEGER NOT NULL DEFAULT 10000,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_programmes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "creator_profiles" (
    "userId" UUID NOT NULL,
    "eligibility" "CreatorEligibility" NOT NULL DEFAULT 'NOT_APPLIED',
    "eligibilityNote" TEXT,
    "programmeId" UUID,
    "joinedProgrammeAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "collaborationsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "collaborationCategories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "mediaKit" JSONB NOT NULL DEFAULT '{}',
    "indicativeRates" JSONB NOT NULL DEFAULT '[]',
    "kycStatus" "KycStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
    "legalName" TEXT,
    "panEncrypted" TEXT,
    "panLast4" TEXT,
    "bankAccountEncrypted" TEXT,
    "bankAccountLast4" TEXT,
    "bankIfsc" TEXT,
    "bankAccountName" TEXT,
    "bankVerifiedAt" TIMESTAMP(3),
    "kycSubmittedAt" TIMESTAMP(3),
    "kycReviewedAt" TIMESTAMP(3),
    "kycReviewedById" UUID,
    "kycRejectionReason" TEXT,
    "payoutBeneficiaryId" TEXT,
    "gstin" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "creator_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "payment_orders" (
    "id" UUID NOT NULL,
    "payerId" UUID NOT NULL,
    "creatorId" UUID,
    "purpose" "PaymentPurpose" NOT NULL,
    "referenceType" TEXT NOT NULL,
    "referenceId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "taxMinor" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "provider" TEXT NOT NULL,
    "providerOrderId" TEXT,
    "providerPaymentId" TEXT,
    "feeMinor" INTEGER NOT NULL DEFAULT 0,
    "refundedMinor" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "failureReason" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "paymentOrderId" UUID NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "providerRefundId" TEXT,
    "requestedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_webhook_events" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'processed',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "type" "LedgerEntryType" NOT NULL,
    "bucket" "LedgerBucket" NOT NULL,
    "source" "EarningSource" NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "grossMinor" INTEGER NOT NULL DEFAULT 0,
    "taxMinor" INTEGER NOT NULL DEFAULT 0,
    "feeMinor" INTEGER NOT NULL DEFAULT 0,
    "commissionMinor" INTEGER NOT NULL DEFAULT 0,
    "commissionBps" INTEGER,
    "programmeId" UUID,
    "paymentOrderId" UUID,
    "payoutRequestId" UUID,
    "relatedEntryId" UUID,
    "availableAt" TIMESTAMP(3),
    "dedupeKey" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payout_requests" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "tdsMinor" INTEGER NOT NULL DEFAULT 0,
    "netMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PayoutStatus" NOT NULL DEFAULT 'REQUESTED',
    "provider" TEXT,
    "providerPayoutId" TEXT,
    "financialYear" TEXT NOT NULL,
    "failureReason" TEXT,
    "reviewedById" UUID,
    "reviewNote" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "processedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payout_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payout_transactions" (
    "id" UUID NOT NULL,
    "payoutRequestId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "providerRef" TEXT,
    "status" TEXT NOT NULL,
    "utr" TEXT,
    "raw" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payout_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_plans" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "priceMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "benefits" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "subscriberId" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "priceMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'PENDING',
    "currentPeriodStart" TIMESTAMP(3),
    "currentPeriodEnd" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "cancelledAt" TIMESTAMP(3),
    "provider" TEXT,
    "providerSubscriptionId" TEXT,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_sessions" (
    "id" UUID NOT NULL,
    "hostId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "category" "ContentCategory" NOT NULL DEFAULT 'GENERAL',
    "status" "LiveSessionStatus" NOT NULL DEFAULT 'CREATED',
    "provider" TEXT NOT NULL,
    "providerRoomId" TEXT,
    "playbackUrl" TEXT,
    "subscribersOnly" BOOLEAN NOT NULL DEFAULT false,
    "commentsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "recordingConsent" BOOLEAN NOT NULL DEFAULT false,
    "recordingUrl" TEXT,
    "viewerCount" INTEGER NOT NULL DEFAULT 0,
    "peakViewers" INTEGER NOT NULL DEFAULT 0,
    "totalViewers" INTEGER NOT NULL DEFAULT 0,
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "hostSeenAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,
    "terminatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "live_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_viewers" (
    "sessionId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "mutedAt" TIMESTAMP(3),

    CONSTRAINT "live_viewers_pkey" PRIMARY KEY ("sessionId","userId")
);

-- CreateTable
CREATE TABLE "live_comments" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "LiveCommentKind" NOT NULL DEFAULT 'COMMENT',
    "text" TEXT NOT NULL,
    "replyToId" UUID,
    "superChatId" UUID,
    "giftTransactionId" UUID,
    "hiddenAt" TIMESTAMP(3),
    "hiddenById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "super_chats" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "message" TEXT NOT NULL,
    "status" "PaidItemStatus" NOT NULL DEFAULT 'PENDING',
    "paymentOrderId" UUID,
    "creatorReply" TEXT,
    "repliedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "super_chats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gifts" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "icon" TEXT NOT NULL,
    "animation" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gift_transactions" (
    "id" UUID NOT NULL,
    "giftId" UUID NOT NULL,
    "sessionId" UUID,
    "senderId" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPriceMinor" INTEGER NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PaidItemStatus" NOT NULL DEFAULT 'PENDING',
    "paymentOrderId" UUID,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gift_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_accounts" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "legalName" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "logoMediaId" UUID,
    "website" TEXT,
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT,
    "gstin" TEXT,
    "categories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "verificationStatus" "BrandVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verificationNote" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verifiedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "brand_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_proposals" (
    "id" UUID NOT NULL,
    "brandId" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "status" "ProposalStatus" NOT NULL DEFAULT 'SENT',
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "awaiting" TEXT NOT NULL DEFAULT 'creator',
    "closedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "brand_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proposal_versions" (
    "id" UUID NOT NULL,
    "proposalId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "authorId" UUID NOT NULL,
    "authorSide" TEXT NOT NULL,
    "terms" JSONB NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "proposal_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_contracts" (
    "id" UUID NOT NULL,
    "proposalId" UUID NOT NULL,
    "brandId" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "agreedVersion" INTEGER NOT NULL,
    "terms" JSONB NOT NULL,
    "termsHash" TEXT NOT NULL,
    "totalValueMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "commissionBps" INTEGER NOT NULL,
    "programmeId" UUID,
    "partnershipType" TEXT NOT NULL DEFAULT 'Official Brand Partner',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" "ContractStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "brandAcceptedById" UUID NOT NULL,
    "brandAcceptedAt" TIMESTAMP(3) NOT NULL,
    "brandAcceptedIp" TEXT,
    "creatorAcceptedById" UUID NOT NULL,
    "creatorAcceptedAt" TIMESTAMP(3) NOT NULL,
    "creatorAcceptedIp" TEXT,
    "eSignProvider" TEXT,
    "eSignEnvelopeId" TEXT,
    "eSignCompletedAt" TIMESTAMP(3),
    "renewedFromId" UUID,
    "activatedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "brand_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_deliverables" (
    "id" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "type" "DeliverableType" NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "dueAt" TIMESTAMP(3),
    "status" "DeliverableStatus" NOT NULL DEFAULT 'PENDING',
    "postId" UUID,
    "submissionNote" TEXT,
    "reviewNote" TEXT,
    "submittedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_deliverables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_payments" (
    "id" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "amountMinor" INTEGER NOT NULL,
    "dueAt" TIMESTAMP(3),
    "status" "ContractPaymentStatus" NOT NULL DEFAULT 'DUE',
    "paymentOrderId" UUID,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_disputes" (
    "id" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "raisedById" UUID NOT NULL,
    "raisedBySide" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "details" TEXT,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "resolvedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "contract_disputes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partnership_badges" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "brandId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "kind" "BadgeKind" NOT NULL DEFAULT 'PARTNER',
    "label" TEXT NOT NULL,
    "disclosure" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partnership_badges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "commission_programmes_key_key" ON "commission_programmes"("key");

-- CreateIndex
CREATE INDEX "creator_profiles_eligibility_idx" ON "creator_profiles"("eligibility");

-- CreateIndex
CREATE INDEX "creator_profiles_programmeId_idx" ON "creator_profiles"("programmeId");

-- CreateIndex
CREATE INDEX "creator_profiles_kycStatus_idx" ON "creator_profiles"("kycStatus");

-- CreateIndex
CREATE INDEX "payment_orders_payerId_createdAt_idx" ON "payment_orders"("payerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "payment_orders_creatorId_createdAt_idx" ON "payment_orders"("creatorId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "payment_orders_referenceType_referenceId_idx" ON "payment_orders"("referenceType", "referenceId");

-- CreateIndex
CREATE INDEX "payment_orders_status_createdAt_idx" ON "payment_orders"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "payment_orders_payerId_idempotencyKey_key" ON "payment_orders"("payerId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "payment_orders_provider_providerOrderId_key" ON "payment_orders"("provider", "providerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_orders_provider_providerPaymentId_key" ON "payment_orders"("provider", "providerPaymentId");

-- CreateIndex
CREATE INDEX "refunds_paymentOrderId_idx" ON "refunds"("paymentOrderId");

-- CreateIndex
CREATE INDEX "payment_webhook_events_receivedAt_idx" ON "payment_webhook_events"("receivedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "payment_webhook_events_provider_eventId_key" ON "payment_webhook_events"("provider", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_dedupeKey_key" ON "ledger_entries"("dedupeKey");

-- CreateIndex
CREATE INDEX "ledger_entries_creatorId_createdAt_idx" ON "ledger_entries"("creatorId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ledger_entries_creatorId_bucket_idx" ON "ledger_entries"("creatorId", "bucket");

-- CreateIndex
CREATE INDEX "ledger_entries_type_bucket_availableAt_idx" ON "ledger_entries"("type", "bucket", "availableAt");

-- CreateIndex
CREATE INDEX "ledger_entries_relatedEntryId_idx" ON "ledger_entries"("relatedEntryId");

-- CreateIndex
CREATE INDEX "ledger_entries_paymentOrderId_idx" ON "ledger_entries"("paymentOrderId");

-- CreateIndex
CREATE INDEX "payout_requests_creatorId_requestedAt_idx" ON "payout_requests"("creatorId", "requestedAt" DESC);

-- CreateIndex
CREATE INDEX "payout_requests_status_requestedAt_idx" ON "payout_requests"("status", "requestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "payout_requests_provider_providerPayoutId_key" ON "payout_requests"("provider", "providerPayoutId");

-- CreateIndex
CREATE INDEX "payout_transactions_payoutRequestId_idx" ON "payout_transactions"("payoutRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plans_creatorId_key" ON "subscription_plans"("creatorId");

-- CreateIndex
CREATE INDEX "subscriptions_creatorId_status_idx" ON "subscriptions"("creatorId", "status");

-- CreateIndex
CREATE INDEX "subscriptions_subscriberId_status_idx" ON "subscriptions"("subscriberId", "status");

-- CreateIndex
CREATE INDEX "subscriptions_status_currentPeriodEnd_idx" ON "subscriptions"("status", "currentPeriodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_subscriberId_creatorId_key" ON "subscriptions"("subscriberId", "creatorId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_provider_providerSubscriptionId_key" ON "subscriptions"("provider", "providerSubscriptionId");

-- CreateIndex
CREATE INDEX "live_sessions_status_startedAt_idx" ON "live_sessions"("status", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "live_sessions_hostId_createdAt_idx" ON "live_sessions"("hostId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "live_viewers_sessionId_leftAt_idx" ON "live_viewers"("sessionId", "leftAt");

-- CreateIndex
CREATE UNIQUE INDEX "live_comments_superChatId_key" ON "live_comments"("superChatId");

-- CreateIndex
CREATE UNIQUE INDEX "live_comments_giftTransactionId_key" ON "live_comments"("giftTransactionId");

-- CreateIndex
CREATE INDEX "live_comments_sessionId_createdAt_idx" ON "live_comments"("sessionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "super_chats_paymentOrderId_key" ON "super_chats"("paymentOrderId");

-- CreateIndex
CREATE INDEX "super_chats_sessionId_createdAt_idx" ON "super_chats"("sessionId", "createdAt");

-- CreateIndex
CREATE INDEX "super_chats_creatorId_createdAt_idx" ON "super_chats"("creatorId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "super_chats_senderId_createdAt_idx" ON "super_chats"("senderId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "gifts_key_key" ON "gifts"("key");

-- CreateIndex
CREATE INDEX "gifts_active_sortOrder_idx" ON "gifts"("active", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "gift_transactions_paymentOrderId_key" ON "gift_transactions"("paymentOrderId");

-- CreateIndex
CREATE INDEX "gift_transactions_sessionId_createdAt_idx" ON "gift_transactions"("sessionId", "createdAt");

-- CreateIndex
CREATE INDEX "gift_transactions_creatorId_createdAt_idx" ON "gift_transactions"("creatorId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "gift_transactions_senderId_createdAt_idx" ON "gift_transactions"("senderId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "brand_accounts_ownerId_key" ON "brand_accounts"("ownerId");

-- CreateIndex
CREATE INDEX "brand_accounts_verificationStatus_idx" ON "brand_accounts"("verificationStatus");

-- CreateIndex
CREATE INDEX "brand_proposals_brandId_updatedAt_idx" ON "brand_proposals"("brandId", "updatedAt" DESC);

-- CreateIndex
CREATE INDEX "brand_proposals_creatorId_updatedAt_idx" ON "brand_proposals"("creatorId", "updatedAt" DESC);

-- CreateIndex
CREATE INDEX "brand_proposals_status_idx" ON "brand_proposals"("status");

-- CreateIndex
CREATE UNIQUE INDEX "proposal_versions_proposalId_version_key" ON "proposal_versions"("proposalId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "brand_contracts_proposalId_key" ON "brand_contracts"("proposalId");

-- CreateIndex
CREATE INDEX "brand_contracts_brandId_createdAt_idx" ON "brand_contracts"("brandId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "brand_contracts_creatorId_createdAt_idx" ON "brand_contracts"("creatorId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "brand_contracts_status_endsAt_idx" ON "brand_contracts"("status", "endsAt");

-- CreateIndex
CREATE INDEX "contract_deliverables_contractId_idx" ON "contract_deliverables"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "contract_payments_paymentOrderId_key" ON "contract_payments"("paymentOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "contract_payments_contractId_sequence_key" ON "contract_payments"("contractId", "sequence");

-- CreateIndex
CREATE INDEX "contract_disputes_contractId_idx" ON "contract_disputes"("contractId");

-- CreateIndex
CREATE INDEX "contract_disputes_status_createdAt_idx" ON "contract_disputes"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "partnership_badges_contractId_key" ON "partnership_badges"("contractId");

-- CreateIndex
CREATE INDEX "partnership_badges_creatorId_endsAt_idx" ON "partnership_badges"("creatorId", "endsAt");

-- AddForeignKey
ALTER TABLE "creator_profiles" ADD CONSTRAINT "creator_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creator_profiles" ADD CONSTRAINT "creator_profiles_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "commission_programmes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_payerId_fkey" FOREIGN KEY ("payerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_paymentOrderId_fkey" FOREIGN KEY ("paymentOrderId") REFERENCES "payment_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_paymentOrderId_fkey" FOREIGN KEY ("paymentOrderId") REFERENCES "payment_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_payoutRequestId_fkey" FOREIGN KEY ("payoutRequestId") REFERENCES "payout_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_requests" ADD CONSTRAINT "payout_requests_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_transactions" ADD CONSTRAINT "payout_transactions_payoutRequestId_fkey" FOREIGN KEY ("payoutRequestId") REFERENCES "payout_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_plans" ADD CONSTRAINT "subscription_plans_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_viewers" ADD CONSTRAINT "live_viewers_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "live_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_viewers" ADD CONSTRAINT "live_viewers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_comments" ADD CONSTRAINT "live_comments_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "live_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_comments" ADD CONSTRAINT "live_comments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "super_chats" ADD CONSTRAINT "super_chats_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "live_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "super_chats" ADD CONSTRAINT "super_chats_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "super_chats" ADD CONSTRAINT "super_chats_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_transactions" ADD CONSTRAINT "gift_transactions_giftId_fkey" FOREIGN KEY ("giftId") REFERENCES "gifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_transactions" ADD CONSTRAINT "gift_transactions_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "live_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_transactions" ADD CONSTRAINT "gift_transactions_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_transactions" ADD CONSTRAINT "gift_transactions_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_accounts" ADD CONSTRAINT "brand_accounts_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_accounts" ADD CONSTRAINT "brand_accounts_logoMediaId_fkey" FOREIGN KEY ("logoMediaId") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_proposals" ADD CONSTRAINT "brand_proposals_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "brand_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_proposals" ADD CONSTRAINT "brand_proposals_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "brand_proposals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_contracts" ADD CONSTRAINT "brand_contracts_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "brand_proposals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_contracts" ADD CONSTRAINT "brand_contracts_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "brand_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_contracts" ADD CONSTRAINT "brand_contracts_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_contracts" ADD CONSTRAINT "brand_contracts_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "commission_programmes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_deliverables" ADD CONSTRAINT "contract_deliverables_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "brand_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_payments" ADD CONSTRAINT "contract_payments_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "brand_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_disputes" ADD CONSTRAINT "contract_disputes_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "brand_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partnership_badges" ADD CONSTRAINT "partnership_badges_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partnership_badges" ADD CONSTRAINT "partnership_badges_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "brand_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partnership_badges" ADD CONSTRAINT "partnership_badges_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "brand_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ───────────── Hand-written additions ─────────────

-- Money can never be negative or zero where that makes no sense.
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_amounts_check" CHECK ("amountMinor" > 0 AND "taxMinor" >= 0 AND "taxMinor" <= "amountMinor" AND "feeMinor" >= 0 AND "refundedMinor" >= 0 AND "refundedMinor" <= "amountMinor");
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_check" CHECK ("amountMinor" > 0);
ALTER TABLE "payout_requests" ADD CONSTRAINT "payout_requests_amounts_check" CHECK ("amountMinor" > 0 AND "tdsMinor" >= 0 AND "netMinor" >= 0 AND "netMinor" + "tdsMinor" = "amountMinor");
ALTER TABLE "subscription_plans" ADD CONSTRAINT "subscription_plans_price_check" CHECK ("priceMinor" > 0);
ALTER TABLE "gifts" ADD CONSTRAINT "gifts_price_check" CHECK ("priceMinor" > 0);
ALTER TABLE "gift_transactions" ADD CONSTRAINT "gift_transactions_amount_check" CHECK ("quantity" > 0 AND "amountMinor" = "unitPriceMinor" * "quantity");
ALTER TABLE "super_chats" ADD CONSTRAINT "super_chats_amount_check" CHECK ("amountMinor" > 0);
ALTER TABLE "brand_contracts" ADD CONSTRAINT "brand_contracts_values_check" CHECK ("totalValueMinor" > 0 AND "commissionBps" BETWEEN 0 AND 10000 AND "endsAt" > "startsAt");
ALTER TABLE "contract_payments" ADD CONSTRAINT "contract_payments_amount_check" CHECK ("amountMinor" > 0);
ALTER TABLE "commission_programmes" ADD CONSTRAINT "commission_programmes_bps_check" CHECK (
  "superChatGiftPlatformBps" BETWEEN 0 AND 10000 AND "brandPlatformBps" BETWEEN 0 AND 10000
  AND "subscriptionPlatformBps" BETWEEN 0 AND 10000 AND "adsPlatformBps" BETWEEN 0 AND 10000);
-- At most one default programme.
CREATE UNIQUE INDEX "commission_programmes_one_default" ON "commission_programmes" ("isDefault") WHERE "isDefault";
-- A host has at most one session that is not over.
CREATE UNIQUE INDEX "live_sessions_one_open_per_host" ON "live_sessions" ("hostId") WHERE "status" IN ('CREATED', 'LIVE', 'INTERRUPTED');
-- A creator has at most one payout in flight.
CREATE UNIQUE INDEX "payout_requests_one_open_per_creator" ON "payout_requests" ("creatorId") WHERE "status" IN ('REQUESTED', 'APPROVED', 'PROCESSING');

-- The ledger is append-only.
CREATE FUNCTION waylo_forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;
CREATE TRIGGER ledger_entries_append_only BEFORE UPDATE OR DELETE ON "ledger_entries" FOR EACH ROW EXECUTE FUNCTION waylo_forbid_change();
CREATE TRIGGER proposal_versions_append_only BEFORE UPDATE ON "proposal_versions" FOR EACH ROW EXECUTE FUNCTION waylo_forbid_change();

-- Accepted contract terms, value, commission and the acceptance record can never change.
CREATE FUNCTION waylo_freeze_contract() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."terms" IS DISTINCT FROM OLD."terms" OR NEW."termsHash" IS DISTINCT FROM OLD."termsHash"
     OR NEW."totalValueMinor" IS DISTINCT FROM OLD."totalValueMinor" OR NEW."currency" IS DISTINCT FROM OLD."currency"
     OR NEW."commissionBps" IS DISTINCT FROM OLD."commissionBps" OR NEW."programmeId" IS DISTINCT FROM OLD."programmeId"
     OR NEW."agreedVersion" IS DISTINCT FROM OLD."agreedVersion" OR NEW."proposalId" IS DISTINCT FROM OLD."proposalId"
     OR NEW."brandId" IS DISTINCT FROM OLD."brandId" OR NEW."creatorId" IS DISTINCT FROM OLD."creatorId"
     OR NEW."startsAt" IS DISTINCT FROM OLD."startsAt" OR NEW."endsAt" IS DISTINCT FROM OLD."endsAt"
     OR NEW."brandAcceptedById" IS DISTINCT FROM OLD."brandAcceptedById" OR NEW."brandAcceptedAt" IS DISTINCT FROM OLD."brandAcceptedAt"
     OR NEW."creatorAcceptedById" IS DISTINCT FROM OLD."creatorAcceptedById" OR NEW."creatorAcceptedAt" IS DISTINCT FROM OLD."creatorAcceptedAt"
  THEN
    RAISE EXCEPTION 'accepted contract terms are immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER brand_contracts_frozen BEFORE UPDATE ON "brand_contracts" FOR EACH ROW EXECUTE FUNCTION waylo_freeze_contract();
CREATE TRIGGER contract_payments_amount_frozen BEFORE UPDATE OF "amountMinor", "contractId", "sequence" ON "contract_payments" FOR EACH ROW EXECUTE FUNCTION waylo_forbid_change();

-- Commission programmes proposed by the owner. Enrolment dates of the founding
-- programme are left empty: an administrator sets them at launch.
INSERT INTO "commission_programmes" ("id", "key", "name", "description", "isFounding", "isDefault", "superChatGiftPlatformBps", "brandPlatformBps", "subscriptionPlatformBps", "updatedAt") VALUES
  (gen_random_uuid(), 'founding', 'Founding creators', 'Creators accepted during the first three months after launch.', true, false, 2000, 1000, 2000, now()),
  (gen_random_uuid(), 'standard', 'Standard', 'Creators accepted after the founding period.', false, true, 3000, 2000, 3000, now());
