import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';
import type { ILedgerTransport } from '@nexapay/contracts';

import { LEDGER_TRANSPORT } from '../../domain/ports/tokens';
import {
  GrpcLedgerAdapter,
  type GrpcLedgerAdapterOptions,
} from './grpc-ledger.adapter';
import {
  RestLedgerAdapter,
  type RestLedgerAdapterOptions,
} from './rest-ledger.adapter';

/**
 * Selects the ledger transport once at boot. `TRANSPORT_MODE` is the only knob:
 * anything downstream injects `LEDGER_TRANSPORT` and never knows which
 * protocol is in play.
 */
@Module({
  providers: [
    {
      provide: LEDGER_TRANSPORT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): ILedgerTransport => {
        const timeoutMs = config.get('LEDGER_TIMEOUT_MS', { infer: true });

        if (config.get('TRANSPORT_MODE', { infer: true }) === 'rest') {
          const options: RestLedgerAdapterOptions = {
            baseUrl: config.get('LEDGER_HTTP_URL', { infer: true }),
            timeoutMs,
          };

          return new RestLedgerAdapter(options);
        }

        const options: GrpcLedgerAdapterOptions = {
          url: config.get('LEDGER_GRPC_URL', { infer: true }),
          timeoutMs,
        };

        return new GrpcLedgerAdapter(options);
      },
    },
  ],
  exports: [LEDGER_TRANSPORT],
})
export class LedgerClientModule {}
