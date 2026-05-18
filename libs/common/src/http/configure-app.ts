import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';

export const API_GLOBAL_PREFIX = 'api/v1';
/** Unversioned so load balancers and orchestrators can probe it. */
export const HEALTH_PATH = 'health';

/**
 * Applied by every HTTP entry point (bootstrap and e2e tests) so the runtime
 * contract cannot drift between production and tests.
 */
export function configureApp(app: INestApplication): void {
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
