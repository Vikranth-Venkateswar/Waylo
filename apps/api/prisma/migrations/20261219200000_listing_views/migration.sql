-- Partner analytics: daily listing view counts.
-- CreateTable
CREATE TABLE "listing_views_daily" (
    "kind" TEXT NOT NULL,
    "listingId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "listing_views_daily_pkey" PRIMARY KEY ("kind","listingId","day")
);

-- CreateIndex
CREATE INDEX "listing_views_daily_ownerId_day_idx" ON "listing_views_daily"("ownerId", "day");

-- AddForeignKey
ALTER TABLE "listing_views_daily" ADD CONSTRAINT "listing_views_daily_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
