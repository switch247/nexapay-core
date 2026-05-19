import { Module } from '@nestjs/common';

import { ApplicationModule } from '../application/application.module';
import { LedgerGrpcController } from './grpc/ledger-grpc.controller';
import { LedgerController } from './http/ledger.controller';

/**
 * Both transports share the same application module: REST for the internal
 * HTTP surface and gRPC for the switchable transport in M7.
 */
@Module({
  imports: [ApplicationModule],
  controllers: [LedgerController, LedgerGrpcController],
})
export class PresentationModule {}
