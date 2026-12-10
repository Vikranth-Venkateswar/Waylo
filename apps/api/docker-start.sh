#!/bin/sh
# Container start for single-instance hosts without a pre-deploy step (Render free plan):
# apply pending database migrations, then run the API.
set -e
npx prisma migrate deploy
exec node dist/main.js
