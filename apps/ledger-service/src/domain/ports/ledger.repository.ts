import type { Account } from '../entities/account';
import type { LedgerTransaction } from '../entities/ledger-transaction';

export interface PostTransactionResult {
  readonly transaction: LedgerTransaction;
  /** True when the idempotency key replayed an identical earlier request. */
  readonly replayed: boolean;
}

export interface LedgerRepository {
  createAccount(account: Account): Promise<void>;
  getAccount(merchantId: string, accountId: string): Promise<Account | null>;
  postTransaction(
    transaction: LedgerTransaction,
    requestHash: string,
  ): Promise<PostTransactionResult>;
  findTransaction(
    merchantId: string,
    transactionId: string,
  ): Promise<LedgerTransaction | null>;
  listTransactions(
    merchantId: string,
    limit: number,
  ): Promise<readonly LedgerTransaction[]>;
}
