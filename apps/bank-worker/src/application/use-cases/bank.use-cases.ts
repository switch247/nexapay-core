import { Inject, Injectable } from '@nestjs/common';

import type {
  BankAccount,
  BankTransfer,
  BankTransferRequest,
  IBankGateway,
} from '@nexapay/contracts';

import { BANK_GATEWAY } from '../../domain/ports/tokens';

/**
 * Thin application boundary over the bank port. Keeping these as use cases
 * (rather than calling the gateway from the controller) is what lets the
 * transport and the bank implementation change independently.
 */
@Injectable()
export class GetBankAccountUseCase {
  constructor(@Inject(BANK_GATEWAY) private readonly gateway: IBankGateway) {}

  execute(accountNumber: string): Promise<BankAccount> {
    return this.gateway.getAccount(accountNumber);
  }
}

@Injectable()
export class SubmitBankTransferUseCase {
  constructor(@Inject(BANK_GATEWAY) private readonly gateway: IBankGateway) {}

  execute(request: BankTransferRequest): Promise<BankTransfer> {
    return this.gateway.submitTransfer(request);
  }
}

@Injectable()
export class GetBankTransferUseCase {
  constructor(@Inject(BANK_GATEWAY) private readonly gateway: IBankGateway) {}

  execute(transferId: string): Promise<BankTransfer> {
    return this.gateway.getTransferStatus(transferId);
  }
}
