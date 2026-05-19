import { configureApp } from '@nexapay/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { LedgerServiceModule } from '../../src/ledger-service.module';

/** Mirrors the production bootstrap so routing, validation and errors match. */
export async function createLedgerApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [LedgerServiceModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
  });
  configureApp(app);
  await app.init();

  return app;
}
