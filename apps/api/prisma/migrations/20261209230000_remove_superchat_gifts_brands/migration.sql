-- Removes Super Chat, live gifts and brand collaborations (accounts, proposals,
-- contracts, deliverables, payments, disputes, partnership badges) at the
-- owner's request (2026-12-09). Rows that referenced them are deleted first so
-- the enum values can be dropped.

-- Rows that use the values being removed.
DELETE FROM "notifications" WHERE "type"::text IN ('SUPER_CHAT', 'GIFT', 'PROPOSAL', 'CONTRACT');
DELETE FROM "reports" WHERE "targetType"::text IN ('BRAND', 'CONTRACT');
DELETE FROM "live_comments" WHERE "kind"::text IN ('SUPER_CHAT', 'GIFT');
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "payment_orders" WHERE "purpose"::text <> 'SUBSCRIPTION')
     OR EXISTS (SELECT 1 FROM "ledger_entries" WHERE "source"::text IN ('SUPER_CHAT', 'GIFT', 'BRAND')) THEN
    -- Money records are kept for accounting and the ledger is append-only:
    -- stop rather than silently destroy them.
    RAISE EXCEPTION 'payment orders or ledger entries exist for Super Chat, gifts or brand contracts; resolve them before removing these features';
  END IF;
END $$;

-- Triggers and functions that only served brand contracts.
DROP TRIGGER IF EXISTS "proposal_versions_append_only" ON "proposal_versions";
DROP TRIGGER IF EXISTS "brand_contracts_frozen" ON "brand_contracts";
DROP TRIGGER IF EXISTS "contract_payments_amount_frozen" ON "contract_payments";
DROP FUNCTION IF EXISTS waylo_freeze_contract();

-- Tables (children first).
DROP TABLE "partnership_badges";
DROP TABLE "contract_disputes";
DROP TABLE "contract_payments";
DROP TABLE "contract_deliverables";
DROP TABLE "brand_contracts";
DROP TABLE "proposal_versions";
DROP TABLE "brand_proposals";
DROP TABLE "brand_accounts";
DROP TABLE "gift_transactions";
DROP TABLE "gifts";
DROP TABLE "super_chats";

-- Columns.
ALTER TABLE "live_comments" DROP COLUMN "superChatId", DROP COLUMN "giftTransactionId";
ALTER TABLE "commission_programmes" DROP CONSTRAINT "commission_programmes_bps_check";
ALTER TABLE "commission_programmes" DROP COLUMN "superChatGiftPlatformBps", DROP COLUMN "brandPlatformBps";
ALTER TABLE "commission_programmes" ADD CONSTRAINT "commission_programmes_bps_check" CHECK (
  "subscriptionPlatformBps" BETWEEN 0 AND 10000 AND "adsPlatformBps" BETWEEN 0 AND 10000);
ALTER TABLE "creator_profiles"
  DROP COLUMN "collaborationsEnabled",
  DROP COLUMN "collaborationCategories",
  DROP COLUMN "mediaKit",
  DROP COLUMN "indicativeRates";

-- Enums used only by the removed tables.
DROP TYPE "PaidItemStatus";
DROP TYPE "BrandVerificationStatus";
DROP TYPE "ProposalStatus";
DROP TYPE "ContractStatus";
DROP TYPE "DeliverableType";
DROP TYPE "DeliverableStatus";
DROP TYPE "ContractPaymentStatus";
DROP TYPE "DisputeStatus";
DROP TYPE "BadgeKind";

-- Enum values: PostgreSQL cannot drop a value, so each type is recreated.
ALTER TYPE "NotificationType" RENAME TO "NotificationType_old";
CREATE TYPE "NotificationType" AS ENUM ('FOLLOW', 'FOLLOW_REQUEST', 'LIKE', 'COMMENT', 'MENTION', 'MESSAGE', 'GROUP_INVITE', 'JOIN_REQUEST', 'GROUP_UPDATE', 'SEPARATION', 'EMERGENCY', 'ACTIVITY_COMPLETE', 'SYSTEM', 'SUBSCRIPTION', 'LIVE', 'PAYOUT');
ALTER TABLE "notifications" ALTER COLUMN "type" TYPE "NotificationType" USING "type"::text::"NotificationType";
DROP TYPE "NotificationType_old";

ALTER TYPE "ReportTargetType" RENAME TO "ReportTargetType_old";
CREATE TYPE "ReportTargetType" AS ENUM ('USER', 'POST', 'COMMENT', 'MESSAGE', 'GROUP', 'ACTIVITY', 'STORY', 'COMMUNITY', 'LIVE_SESSION', 'LIVE_COMMENT', 'SUBSCRIPTION');
ALTER TABLE "reports" ALTER COLUMN "targetType" TYPE "ReportTargetType" USING "targetType"::text::"ReportTargetType";
DROP TYPE "ReportTargetType_old";

ALTER TYPE "PaymentPurpose" RENAME TO "PaymentPurpose_old";
CREATE TYPE "PaymentPurpose" AS ENUM ('SUBSCRIPTION');
ALTER TABLE "payment_orders" ALTER COLUMN "purpose" TYPE "PaymentPurpose" USING "purpose"::text::"PaymentPurpose";
DROP TYPE "PaymentPurpose_old";

ALTER TYPE "EarningSource" RENAME TO "EarningSource_old";
CREATE TYPE "EarningSource" AS ENUM ('SUBSCRIPTION', 'ADS', 'PAYOUT', 'ADJUSTMENT');
ALTER TABLE "ledger_entries" ALTER COLUMN "source" TYPE "EarningSource" USING "source"::text::"EarningSource";
DROP TYPE "EarningSource_old";

ALTER TYPE "LiveCommentKind" RENAME TO "LiveCommentKind_old";
CREATE TYPE "LiveCommentKind" AS ENUM ('COMMENT', 'SYSTEM');
ALTER TABLE "live_comments" ALTER COLUMN "kind" DROP DEFAULT;
ALTER TABLE "live_comments" ALTER COLUMN "kind" TYPE "LiveCommentKind" USING "kind"::text::"LiveCommentKind";
ALTER TABLE "live_comments" ALTER COLUMN "kind" SET DEFAULT 'COMMENT';
DROP TYPE "LiveCommentKind_old";

-- Settings that only configured the removed features.
DELETE FROM "platform_settings" WHERE "key" LIKE 'superChat.%' OR "key" LIKE 'gift.%' OR "key" LIKE 'brand.%' OR "key" LIKE 'contract.%';
