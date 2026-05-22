import type { MinorUnits } from '../ledger/ledger-transport.interface';

/**
 * Settlement moves a merchant's payable balance out of the ledger and into the
 * legacy bank. The state machine is deliberately small: a settlement is either
 * waiting, paid, rejected by the bank, or parked in the dead-letter state after
 * exhausting retries.
 */
export enum SettlementStatus {
  PENDING = 'PENDING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  DEAD_LETTER = 'DEAD_LETTER',
}

export interface Settlement {
  readonly settlementId: string;
  readonly paymentId: string;
  readonly merchantId: string;
  readonly amount: MinorUnits;
  readonly currency: string;
  readonly status: SettlementStatus;
  readonly ledgerTransactionId?: string;
  readonly bankTransferId?: string;
  readonly bankReference?: string;
  readonly failureCode?: string;
  readonly failureReason?: string;
  readonly attempts: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** The bank account a merchant wants its payouts sent to. */
export interface PayoutAccount {
  readonly merchantId: string;
  readonly accountNumber: string;
  readonly accountName: string;
  readonly currency: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}
