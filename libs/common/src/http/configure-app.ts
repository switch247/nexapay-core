import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import type { NestExpressApplication } from '@nestjs/platform-express';

import type { Env } from '../config/env.schema';

export const API_GLOBAL_PREFIX = 'api/v1';
/** Unversioned so load balancers and orchestrators can probe it. */
export const HEALTH_PATH = 'health';

/** Headers that machine clients may read from rate-limited responses. */
const EXPOSED_HEADERS = [
  'RateLimit-Limit',
  'RateLimit-Remaining',
  'RateLimit-Reset',
  'Retry-After',
];

/**
 * Applied by every HTTP entry point (bootstrap and e2e tests) so the runtime
 * contract cannot drift between production and tests.
 *
 * The app must be created with `{ bodyParser: false }`; parsers are registered
 * here so the size limit is part of the reviewed contract.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const corsOrigins = config.get('CORS_ORIGINS', { infer: true });
  const trustProxy = config.get('TRUST_PROXY', { infer: true });
  const bodyLimit = config.get('BODY_LIMIT', { infer: true });

  app.disable('x-powered-by');

  // Behind a load balancer `request.ip` must reflect X-Forwarded-For so rate
  // limiting and audit logs key on the real client, not the proxy.
  if (trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.enableCors({
    origin: corsOrigins.length > 0 ? corsOrigins : false,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'X-Api-Key',
      'X-Request-Id',
    ],
    exposedHeaders: EXPOSED_HEADERS,
    maxAge: 600,
  });

  app.use(json({ limit: bodyLimit }));
  app.use(urlencoded({ extended: true, limit: bodyLimit, parameterLimit: 50 }));
  app.use(cookieParser());

  app.setGlobalPrefix(API_GLOBAL_PREFIX, {
    exclude: [HEALTH_PATH],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}
