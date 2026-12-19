import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { PARTNER_SITE_PATH, partnerSite } from './common/http/partner-site.js';
import { env, isProduction } from './config/env.js';
import { RedisIoAdapter } from './modules/realtime/redis-io.adapter.js';

export const API_PREFIX = 'api/v1';

/**
 * Everything applied to the application instance, shared by main.ts and the
 * tests so both run the same app.
 */
export function configureApp(app: INestApplication): void {
  const express = app as NestExpressApplication;
  if (env.TRUST_PROXY > 0) express.set('trust proxy', env.TRUST_PROXY);
  express.disable('x-powered-by');
  express.useBodyParser('json', { limit: '2mb' }); // GPS batches are the largest JSON bodies
  // Image bytes for PUT /media/:id/file (the partner website's uploads). Only these types are read as raw bytes.
  express.useBodyParser('raw', { type: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'], limit: env.MEDIA_MAX_IMAGE_BYTES + 1024 });

  // The partner website, with its own security headers (registered before helmet; see partner-site.ts).
  const site = partnerSite(undefined, [env.MEDIA_CDN_URL, env.S3_ENDPOINT]);
  if (site) {
    express.use(PARTNER_SITE_PATH, site);
  }

  app.setGlobalPrefix(API_PREFIX, { exclude: ['health', 'ready', 'verify-email', 'reset-password', 'privacy', 'terms', 'delete-account'] });
  app.use(
    helmet({
      // The public pages (emailed links, legal, account deletion) carry a small inline script and style.
      contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'", "'unsafe-inline'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'],
        // Production is served over HTTPS; on a plain-http dev server this directive would send the pages' fetch calls to https and fail.
        upgradeInsecureRequests: isProduction ? [] : null } },
    }),
  );
  app.enableCors({
    origin: env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
    credentials: true,
  });
  // Socket.IO (namespace /rt) with the Redis adapter, so broadcasts reach every API instance.
  app.useWebSocketAdapter(new RedisIoAdapter(app));
  app.enableShutdownHooks();

  if (!isProduction) {
    const config = new DocumentBuilder().setTitle('Waylo API').setDescription('REST API for the Waylo mobile app and admin dashboard.').setVersion('1.0').addBearerAuth().build();
    SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, config));
  }
}
