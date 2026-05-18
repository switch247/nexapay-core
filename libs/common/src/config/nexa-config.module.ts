import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { validateEnv } from './env.schema';

/**
 * Global configuration module. Reads `.env` when present (never committed) and
 * validates the merged environment against the zod schema.
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env'],
      cache: true,
      validate: validateEnv,
    }),
  ],
  exports: [ConfigModule],
})
export class NexaConfigModule {}
