# syntax=docker/dockerfile:1.7
# Waylo API image.
#   docker build -t waylo-api apps/api                      -> runtime image (default target)
#   docker build -t waylo-api:migrate --target migrate apps/api -> one-off migration image
#
# npm 11 is required: npm 10 crashes on this dependency tree
# ("Cannot read properties of null (reading 'edgesOut')"). npm 11 only runs the
# install scripts approved in package.json "allowScripts" (prisma, @prisma/engines).

ARG NODE_VERSION=22
# Which stage supplies node_modules to the runtime image. "prod-deps" (default) = production
# dependencies only. "build" also includes the Prisma CLI, so the image can run
# `npx prisma migrate deploy` itself (used by Render's pre-deploy step).
ARG DEPS_STAGE=prod-deps

# ───────────── base: Node 22 + npm 11 ─────────────
FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false
RUN npm i -g npm@11 && npm cache clean --force
WORKDIR /app

# ───────────── build: all dependencies, Prisma client, compiled JS ─────────────
FROM base AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY prisma ./prisma
COPY prisma7.config.ts tsconfig.json tsconfig.build.json nest-cli.json ./
# `prisma generate` only reads the schema; the URL is a placeholder and is never contacted.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npx prisma generate
COPY src ./src
RUN npx nest build

# ───────────── migrate: one-off release task (prisma migrate deploy) ─────────────
# Run it once per release BEFORE the new API tasks start; never from every instance at boot.
FROM build AS migrate
ENV NODE_ENV=production
USER node
CMD ["npx", "prisma", "migrate", "deploy"]

# ───────────── prod-deps: production dependencies only ─────────────
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

FROM ${DEPS_STAGE} AS deps

# ───────────── runtime ─────────────
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
# ffmpeg: the media worker shells out to it for video posters / 720p renditions.
# tini: correct signal handling so SIGTERM reaches Node for graceful shutdown.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg tini ca-certificates openssl \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=3000 FFMPEG_PATH=/usr/bin/ffmpeg
WORKDIR /app
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json prisma7.config.ts ./
COPY --chown=node:node prisma ./prisma
# The partner website, prebuilt from apps/partners (`npm run build` there writes public/partners).
COPY --chown=node:node public ./public
COPY --chown=node:node --chmod=755 docker-start.sh ./
ARG GIT_SHA=unknown
ENV OBSERVE_SERVICE_VERSION=$GIT_SHA
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/main.js"]
