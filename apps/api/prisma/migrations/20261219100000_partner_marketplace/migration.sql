-- Partner marketplace: listing owners, stock and capacity, bookings (paid online) and gear orders (cash on delivery).
-- CreateEnum
CREATE TYPE "BookingKind" AS ENUM ('STAY', 'EXPERIENCE');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "GearOrderStatus" AS ENUM ('PLACED', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "EarningSource" ADD VALUE IF NOT EXISTS 'MARKETPLACE';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'BOOKING';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'ORDER';
ALTER TYPE "PaymentPurpose" ADD VALUE IF NOT EXISTS 'BOOKING';

-- AlterTable
ALTER TABLE "experiences" ADD COLUMN     "capacity" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "hiddenAt" TIMESTAMP(3),
ADD COLUMN     "hiddenReason" TEXT,
ADD COLUMN     "ownerId" UUID;

-- AlterTable
ALTER TABLE "gear_products" ADD COLUMN     "hiddenAt" TIMESTAMP(3),
ADD COLUMN     "hiddenReason" TEXT,
ADD COLUMN     "ownerId" UUID,
ADD COLUMN     "shippingMinor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "stock" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "stays" ADD COLUMN     "checkInTime" TEXT NOT NULL DEFAULT '12:00',
ADD COLUMN     "checkOutTime" TEXT NOT NULL DEFAULT '11:00',
ADD COLUMN     "hiddenAt" TIMESTAMP(3),
ADD COLUMN     "hiddenReason" TEXT,
ADD COLUMN     "maxGuestsPerUnit" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "ownerId" UUID,
ADD COLUMN     "units" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "partner_profiles" (
    "userId" UUID NOT NULL,
    "businessName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "city" TEXT NOT NULL DEFAULT '',
    "about" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" "BookingKind" NOT NULL,
    "stayId" UUID,
    "experienceId" UUID,
    "guestId" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "listingName" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "slotTime" TEXT,
    "units" INTEGER NOT NULL DEFAULT 1,
    "guests" INTEGER NOT NULL,
    "nights" INTEGER NOT NULL DEFAULT 0,
    "unitPriceMinor" INTEGER NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "contactName" TEXT NOT NULL,
    "contactPhone" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "status" "BookingStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "paymentOrderId" UUID,
    "idempotencyKey" TEXT NOT NULL,
    "holdExpiresAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "cancelReason" TEXT,
    "refundMinor" INTEGER NOT NULL DEFAULT 0,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gear_orders" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "productId" UUID,
    "buyerId" UUID NOT NULL,
    "sellerId" UUID NOT NULL,
    "productName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceMinor" INTEGER NOT NULL,
    "shippingMinor" INTEGER NOT NULL DEFAULT 0,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "GearOrderStatus" NOT NULL DEFAULT 'PLACED',
    "deliveryName" TEXT NOT NULL,
    "deliveryPhone" TEXT NOT NULL,
    "addressLine" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "pincode" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "trackingInfo" TEXT NOT NULL DEFAULT '',
    "idempotencyKey" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "shippedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gear_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bookings_code_key" ON "bookings"("code");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_paymentOrderId_key" ON "bookings"("paymentOrderId");

-- CreateIndex
CREATE INDEX "bookings_stayId_status_startDate_idx" ON "bookings"("stayId", "status", "startDate");

-- CreateIndex
CREATE INDEX "bookings_experienceId_startDate_slotTime_idx" ON "bookings"("experienceId", "startDate", "slotTime");

-- CreateIndex
CREATE INDEX "bookings_guestId_createdAt_idx" ON "bookings"("guestId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "bookings_partnerId_createdAt_idx" ON "bookings"("partnerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "bookings_status_holdExpiresAt_idx" ON "bookings"("status", "holdExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_guestId_idempotencyKey_key" ON "bookings"("guestId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "gear_orders_code_key" ON "gear_orders"("code");

-- CreateIndex
CREATE INDEX "gear_orders_buyerId_createdAt_idx" ON "gear_orders"("buyerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "gear_orders_sellerId_createdAt_idx" ON "gear_orders"("sellerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "gear_orders_productId_idx" ON "gear_orders"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "gear_orders_buyerId_idempotencyKey_key" ON "gear_orders"("buyerId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "experiences_ownerId_createdAt_idx" ON "experiences"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "gear_products_ownerId_createdAt_idx" ON "gear_products"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "stays_ownerId_createdAt_idx" ON "stays"("ownerId", "createdAt");

-- AddForeignKey
ALTER TABLE "stays" ADD CONSTRAINT "stays_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gear_products" ADD CONSTRAINT "gear_products_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "experiences" ADD CONSTRAINT "experiences_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_profiles" ADD CONSTRAINT "partner_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_stayId_fkey" FOREIGN KEY ("stayId") REFERENCES "stays"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_experienceId_fkey" FOREIGN KEY ("experienceId") REFERENCES "experiences"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gear_orders" ADD CONSTRAINT "gear_orders_productId_fkey" FOREIGN KEY ("productId") REFERENCES "gear_products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gear_orders" ADD CONSTRAINT "gear_orders_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gear_orders" ADD CONSTRAINT "gear_orders_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
