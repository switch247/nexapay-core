import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';

import type { ILedgerTransport } from '@nexapay/contracts';

import { LEDGER_TRANSPORT } from '../../domain/ports/tokens';
import { GrpcLedgerAdapter } from './grpc-ledger.adapter';
import { LedgerClientModule } from './ledger-client.module';
import { RestLedgerAdapter } from './rest-ledger.adapter';

async function resolveTransport(
  mode: 'grpc' | 'rest',
): Promise<{ transport: ILedgerTransport; moduleRef: TestingModule }> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [
          () => ({
            TRANSPORT_MODE: mode,
            LEDGER_TIMEOUT_MS: 2_500,
            LEDGER_HTTP_URL: 'http://127.0.0.1:3001',
            LEDGER_GRPC_URL: '127.0.0.1:50051',
          }),
        ],
      }),
      LedgerClientModule,
    ],
  }).compile();

  return {
    transport: moduleRef.get<ILedgerTransport>(LEDGER_TRANSPORT),
    moduleRef,
  };
}

describe('LedgerClientModule', () => {
  it('selects the gRPC adapter by default', async () => {
    const { transport, moduleRef } = await resolveTransport('grpc');

    expect(transport).toBeInstanceOf(GrpcLedgerAdapter);
    await moduleRef.close();
  });

  it('selects the REST adapter when TRANSPORT_MODE=rest', async () => {
    const { transport, moduleRef } = await resolveTransport('rest');

    expect(transport).toBeInstanceOf(RestLedgerAdapter);
    await moduleRef.close();
  });
});
