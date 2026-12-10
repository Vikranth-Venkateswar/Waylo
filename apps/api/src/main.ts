import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { env, isProduction } from './config/env.js';
import { ObserveInstrument } from './observe.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
    logger: new ConsoleLogger({
      json: isProduction,
      logLevels: isProduction ? ['log', 'warn', 'error', 'fatal'] : ['log', 'warn', 'error', 'fatal', 'debug'],
      redact: ['password', 'passwordHash', 'authorization', 'refreshToken', 'accessToken', 'token'],
    }),
    bodyParser: true,
    rawBody: true, // payment webhooks are verified against the exact bytes received
  });
  configureApp(app);

  await app.listen(env.PORT, '0.0.0.0');
  // AWS load balancers reuse idle connections for 60 s; Node's default 5 s would cause sporadic 502s.
  const server = app.getHttpServer();
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
}
await bootstrap();
