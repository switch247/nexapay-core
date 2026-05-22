import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';
import type { ILedgerTransport } from '@nexapay/contracts';

import { LEDGER_TRANSPORT } from '../../domain/ports/tokens';
import { RestLedgerClient } from './rest-ledger.client';

/**
 * The worker always talks to the ledger over HTTP. Settlement is asynchronous
 * and low-volume compared with the gateway, so a second gRPC client would add
 * dependency surface without a benefit.
 */
@Module({
  providers: [
    {
      provide: LEDGER_TRANSPORT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): ILedgerTransport =>
        new RestLedgerClient({
          baseUrl: config.get('LEDGER_HTTP_URL', { infer: true }),
          timeoutMs: config.get('LEDGER_TIMEOUT_MS', { infer: true }),
        }),
    },
  ],
  exports: [LEDGER_TRANSPORT],
})
export class LedgerInfrastructureModule {}
