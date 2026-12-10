-- Privacy-trimmed copy of the route: the only route geometry other people ever receive.
ALTER TABLE "activities" ADD COLUMN "publicRoutePolyline" TEXT;
