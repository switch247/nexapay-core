import { Module } from '@nestjs/common';

import { BANK_GATEWAY } from '../../domain/ports/tokens';
import { SoapBankGateway } from './soap-bank.gateway';

/**
 * Binds the bank port to the SOAP adapter. Swapping in a real bank is a
 * one-line change here; nothing above this module knows about XML.
 */
@Module({
  providers: [
    SoapBankGateway,
    {
      provide: BANK_GATEWAY,
      useExisting: SoapBankGateway,
    },
  ],
  exports: [BANK_GATEWAY],
})
export class BankInfrastructureModule {}
