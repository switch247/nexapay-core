import { Module } from '@nestjs/common';

import { ApplicationModule } from '../application/application.module';
import { BankController } from './http/bank.controller';

@Module({
  imports: [ApplicationModule],
  controllers: [BankController],
})
export class PresentationModule {}
