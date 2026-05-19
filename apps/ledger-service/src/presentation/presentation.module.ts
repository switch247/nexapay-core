import { Module } from '@nestjs/common';

import { ApplicationModule } from '../application/application.module';
import { LedgerController } from './http/ledger.controller';

@Module({
  imports: [ApplicationModule],
  controllers: [LedgerController],
})
export class PresentationModule {}
