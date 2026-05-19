import type { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { configureApp } from '@nexapay/common';
import type Redis from 'ioredis';
import type { Connection } from 'mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { REDIS_CLIENT } from '../../src/domain/ports/tokens';

/** Mirror the production bootstrap so routing/cookies/pipes behave identically. */
export function bootstrapTestApp(app: NestExpressApplication): void {
  configureApp(app);
}

/**
 * Removes documents instead of dropping the database so Mongoose keeps its
 * index metadata (unique constraints are part of what we are testing).
 */
export async function resetTestState(app: INestApplication): Promise<void> {
  const connection = app.get<Connection>(getConnectionToken());

  if (connection.db === undefined) {
    throw new Error('Mongo connection is not ready');
  }

  const collections = await connection.db.collections();

  await Promise.all(
    collections.map(async (collection) => {
      await collection.deleteMany({});
    }),
  );

  const redis = app.get<Redis>(REDIS_CLIENT);
  await redis.flushdb();
}

/** Returns the `name=value` pair, ready to be passed to `.set('Cookie', ...)`. */
export function extractCookie(
  setCookieHeader: unknown,
  name: string,
): string | undefined {
  const entries = Array.isArray(setCookieHeader)
    ? setCookieHeader.filter(
        (entry): entry is string => typeof entry === 'string',
      )
    : typeof setCookieHeader === 'string'
      ? [setCookieHeader]
      : [];

  const match = entries.find((entry) => entry.startsWith(`${name}=`));
  return match?.split(';')[0];
}

let sequence = 0;

export function uniqueEmail(prefix: string): string {
  sequence += 1;
  return `${prefix}-${Date.now()}-${sequence}@example.com`;
}

export const STRONG_PASSWORD = 'Str0ng-Passw0rd!';
