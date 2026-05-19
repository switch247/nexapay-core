import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { LedgerAccountType, LedgerDirection } from '@nexapay/contracts';
import type {
  Pool,
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from 'mysql2/promise';

import { Account } from '../../domain/entities/account';
import {
  AccountExistsError,
  AccountNotFoundError,
  CurrencyMismatchError,
  IdempotencyConflictError,
  LedgerLockContentionError,
} from '../../domain/errors/ledger-domain.error';
import { LedgerTransaction } from '../../domain/entities/ledger-transaction';
import type {
  LedgerRepository,
  PostTransactionResult,
} from '../../domain/ports/ledger.repository';
import { Money } from '../../domain/value-objects/money';
import { MYSQL_POOL } from './mysql-pool';

interface AccountRow extends RowDataPacket {
  merchant_id: string;
  account_id: string;
  currency: string;
  account_type: LedgerAccountType;
  name: string;
  allow_negative: number;
  balance_minor: string | number;
  created_at: Date;
  updated_at: Date;
}

interface TransactionRow extends RowDataPacket {
  transaction_id: string;
  merchant_id: string;
  idempotency_key: string;
  request_hash: string;
  reference: string;
  currency: string;
  metadata: unknown;
  created_at: Date;
}

interface EntryRow extends RowDataPacket {
  entry_id: number;
  transaction_id: string;
  account_id: string;
  direction: LedgerDirection;
  amount_minor: string | number;
  currency: string;
}

interface StoredTransaction {
  readonly requestHash: string;
  readonly transaction: LedgerTransaction;
}

const DUPLICATE_KEY = 1062;
const LOCK_WAIT_TIMEOUT = 1205;
const DEADLOCK = 1213;

/**
 * InnoDB implementation of the ledger. A posting is one database transaction:
 * accounts are locked in deterministic order, balances are updated together
 * with the journal rows, and the unique `(merchant, idempotency_key)` index is
 * the concurrency control for retries.
 */
@Injectable()
export class MySqlLedgerRepository
  implements LedgerRepository, OnApplicationShutdown
{
  constructor(@Inject(MYSQL_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }

  async createAccount(account: Account): Promise<void> {
    try {
      await this.pool.execute<ResultSetHeader>(
        `INSERT INTO ledger_accounts
          (merchant_id, account_id, currency, account_type, name, allow_negative, balance_minor, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          account.merchantId,
          account.accountId,
          account.currency,
          account.type,
          account.name,
          account.allowNegative ? 1 : 0,
          account.balance.toMinorUnits(),
          account.createdAt,
          account.updatedAt,
        ],
      );
    } catch (error) {
      if (isMySqlError(error, DUPLICATE_KEY)) {
        throw new AccountExistsError(account.accountId);
      }
      throw error;
    }
  }

  async getAccount(
    merchantId: string,
    accountId: string,
  ): Promise<Account | null> {
    const [rows] = await this.pool.execute<AccountRow[]>(
      `SELECT merchant_id, account_id, currency, account_type, name, allow_negative,
              balance_minor, created_at, updated_at
         FROM ledger_accounts
        WHERE merchant_id = ? AND account_id = ?`,
      [merchantId, accountId],
    );

    const row = rows[0];
    return row === undefined ? null : toAccount(row);
  }

  async postTransaction(
    transaction: LedgerTransaction,
    requestHash: string,
  ): Promise<PostTransactionResult> {
    const connection = await this.pool.getConnection();

    try {
      await connection.beginTransaction();

      const existing = await this.readByKey(
        connection,
        transaction.merchantId,
        transaction.idempotencyKey,
      );

      if (existing !== null) {
        if (existing.requestHash !== requestHash) {
          throw new IdempotencyConflictError(transaction.idempotencyKey);
        }

        await connection.commit();
        return { transaction: existing.transaction, replayed: true };
      }

      const nextBalances = await this.lockAndValidateAccounts(
        connection,
        transaction,
      );

      await this.insertTransaction(connection, transaction, requestHash);
      await this.insertEntries(connection, transaction);
      await this.writeBalances(connection, transaction, nextBalances);

      await connection.commit();

      return { transaction, replayed: false };
    } catch (error) {
      await safeRollback(connection);

      if (isMySqlError(error, DUPLICATE_KEY)) {
        // Another replica committed the same idempotency key first.
        const existing = await this.readByKeyViaPool(
          transaction.merchantId,
          transaction.idempotencyKey,
        );

        if (existing !== null) {
          if (existing.requestHash !== requestHash) {
            throw new IdempotencyConflictError(transaction.idempotencyKey);
          }

          return { transaction: existing.transaction, replayed: true };
        }
      }

      if (
        isMySqlError(error, DEADLOCK) ||
        isMySqlError(error, LOCK_WAIT_TIMEOUT)
      ) {
        throw new LedgerLockContentionError();
      }

      throw error;
    } finally {
      connection.release();
    }
  }

  async findTransaction(
    merchantId: string,
    transactionId: string,
  ): Promise<LedgerTransaction | null> {
    const [rows] = await this.pool.execute<TransactionRow[]>(
      `SELECT transaction_id, merchant_id, idempotency_key, request_hash,
              reference, currency, metadata, created_at
         FROM ledger_transactions
        WHERE merchant_id = ? AND transaction_id = ?`,
      [merchantId, transactionId],
    );

    const row = rows[0];
    if (row === undefined) {
      return null;
    }

    const [entries] = await this.pool.execute<EntryRow[]>(
      `SELECT entry_id, transaction_id, account_id, direction, amount_minor, currency
         FROM ledger_entries
        WHERE merchant_id = ? AND transaction_id = ?
        ORDER BY entry_id`,
      [merchantId, transactionId],
    );

    return toTransaction(row, entries);
  }

  async listTransactions(
    merchantId: string,
    limit: number,
  ): Promise<readonly LedgerTransaction[]> {
    const [rows] = await this.pool.execute<TransactionRow[]>(
      `SELECT transaction_id, merchant_id, idempotency_key, request_hash,
              reference, currency, metadata, created_at
         FROM ledger_transactions
        WHERE merchant_id = ?
        ORDER BY created_at DESC, transaction_id DESC
        LIMIT ?`,
      [merchantId, limit],
    );

    if (rows.length === 0) {
      return [];
    }

    const transactionIds = rows.map((row) => row.transaction_id);
    const placeholders = transactionIds.map(() => '?').join(',');
    const [entryRows] = await this.pool.query<EntryRow[]>(
      `SELECT entry_id, transaction_id, account_id, direction, amount_minor, currency
         FROM ledger_entries
        WHERE merchant_id = ? AND transaction_id IN (${placeholders})
        ORDER BY entry_id`,
      [merchantId, ...transactionIds],
    );

    const entriesByTransaction = new Map<string, EntryRow[]>();
    for (const entry of entryRows) {
      const current = entriesByTransaction.get(entry.transaction_id) ?? [];
      current.push(entry);
      entriesByTransaction.set(entry.transaction_id, current);
    }

    return rows.map((row) =>
      toTransaction(row, entriesByTransaction.get(row.transaction_id) ?? []),
    );
  }

  private async readByKey(
    connection: PoolConnection,
    merchantId: string,
    idempotencyKey: string,
  ): Promise<StoredTransaction | null> {
    // Deliberately a non-locking read: `FOR UPDATE` on a missing key takes a gap
    // lock and turns two unrelated concurrent postings into a deadlock. The
    // unique index still serialises identical idempotency keys on INSERT.
    const [rows] = await connection.execute<TransactionRow[]>(
      `SELECT transaction_id, merchant_id, idempotency_key, request_hash,
              reference, currency, metadata, created_at
         FROM ledger_transactions
        WHERE merchant_id = ? AND idempotency_key = ?`,
      [merchantId, idempotencyKey],
    );

    const row = rows[0];
    if (row === undefined) {
      return null;
    }

    const [entries] = await connection.execute<EntryRow[]>(
      `SELECT entry_id, transaction_id, account_id, direction, amount_minor, currency
         FROM ledger_entries
        WHERE transaction_id = ?
        ORDER BY entry_id`,
      [row.transaction_id],
    );

    return {
      requestHash: row.request_hash,
      transaction: toTransaction(row, entries),
    };
  }

  private async readByKeyViaPool(
    merchantId: string,
    idempotencyKey: string,
  ): Promise<StoredTransaction | null> {
    const [rows] = await this.pool.execute<TransactionRow[]>(
      `SELECT transaction_id, merchant_id, idempotency_key, request_hash,
              reference, currency, metadata, created_at
         FROM ledger_transactions
        WHERE merchant_id = ? AND idempotency_key = ?`,
      [merchantId, idempotencyKey],
    );

    const row = rows[0];
    if (row === undefined) {
      return null;
    }

    const [entries] = await this.pool.execute<EntryRow[]>(
      `SELECT entry_id, transaction_id, account_id, direction, amount_minor, currency
         FROM ledger_entries
        WHERE transaction_id = ?
        ORDER BY entry_id`,
      [row.transaction_id],
    );

    return {
      requestHash: row.request_hash,
      transaction: toTransaction(row, entries),
    };
  }

  /**
   * Locks every touched account in sorted order (deadlock avoidance) and applies
   * the net movement in memory, so an insufficient-funds condition aborts
   * before any row is written.
   */
  private async lockAndValidateAccounts(
    connection: PoolConnection,
    transaction: LedgerTransaction,
  ): Promise<ReadonlyMap<string, Account>> {
    const deltas = transaction.deltasByAccount();
    const accountIds = [...deltas.keys()].sort();

    if (accountIds.length === 0) {
      return new Map();
    }

    const placeholders = accountIds.map(() => '?').join(',');
    const [rows] = await connection.query<AccountRow[]>(
      `SELECT merchant_id, account_id, currency, account_type, name, allow_negative,
              balance_minor, created_at, updated_at
         FROM ledger_accounts
        WHERE merchant_id = ? AND account_id IN (${placeholders})
        ORDER BY account_id
        FOR UPDATE`,
      [transaction.merchantId, ...accountIds],
    );

    const accounts = new Map<string, Account>();
    for (const row of rows) {
      const account = toAccount(row);
      accounts.set(account.accountId, account);
    }

    const nextBalances = new Map<string, Account>();

    for (const [accountId, delta] of deltas) {
      const account = accounts.get(accountId);

      if (account === undefined) {
        throw new AccountNotFoundError(accountId);
      }

      if (account.currency !== transaction.currency) {
        throw new CurrencyMismatchError(transaction.currency, account.currency);
      }

      const direction: LedgerDirection = delta.isNegative()
        ? 'DEBIT'
        : 'CREDIT';
      const amount = delta.isNegative() ? delta.negate() : delta;

      nextBalances.set(
        accountId,
        account.withMovement(direction, amount, transaction.createdAt),
      );
    }

    return nextBalances;
  }

  private async insertTransaction(
    connection: PoolConnection,
    transaction: LedgerTransaction,
    requestHash: string,
  ): Promise<void> {
    await connection.execute<ResultSetHeader>(
      `INSERT INTO ledger_transactions
        (transaction_id, merchant_id, idempotency_key, request_hash, reference, currency, metadata, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        transaction.transactionId,
        transaction.merchantId,
        transaction.idempotencyKey,
        requestHash,
        transaction.reference,
        transaction.currency,
        JSON.stringify(transaction.metadata),
        transaction.createdAt,
      ],
    );
  }

  private async insertEntries(
    connection: PoolConnection,
    transaction: LedgerTransaction,
  ): Promise<void> {
    for (const entry of transaction.entries) {
      await connection.execute<ResultSetHeader>(
        `INSERT INTO ledger_entries
          (transaction_id, merchant_id, account_id, direction, amount_minor, currency, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          transaction.transactionId,
          transaction.merchantId,
          entry.accountId,
          entry.direction,
          entry.amount.toMinorUnits(),
          entry.amount.currency,
          transaction.createdAt,
        ],
      );
    }
  }

  private async writeBalances(
    connection: PoolConnection,
    transaction: LedgerTransaction,
    nextBalances: ReadonlyMap<string, Account>,
  ): Promise<void> {
    for (const [accountId, account] of nextBalances) {
      await connection.execute<ResultSetHeader>(
        `UPDATE ledger_accounts
            SET balance_minor = ?, updated_at = ?
          WHERE merchant_id = ? AND account_id = ?`,
        [
          account.balance.toMinorUnits(),
          transaction.createdAt,
          transaction.merchantId,
          accountId,
        ],
      );
    }
  }
}

function toAccount(row: AccountRow): Account {
  return Account.rehydrate({
    merchantId: row.merchant_id,
    accountId: row.account_id,
    currency: row.currency,
    type: row.account_type,
    name: row.name,
    allowNegative: row.allow_negative === 1,
    balance: Money.fromMinor(BigInt(row.balance_minor), row.currency),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function toTransaction(
  row: TransactionRow,
  entries: readonly EntryRow[],
): LedgerTransaction {
  return LedgerTransaction.rehydrate({
    transactionId: row.transaction_id,
    merchantId: row.merchant_id,
    idempotencyKey: row.idempotency_key,
    reference: row.reference,
    currency: row.currency,
    entries: entries.map((entry) => ({
      accountId: entry.account_id,
      direction: entry.direction,
      amount: Money.fromMinor(BigInt(entry.amount_minor), entry.currency),
    })),
    metadata: parseMetadata(row.metadata),
    createdAt: row.created_at,
  });
}

function parseMetadata(raw: unknown): Record<string, string> {
  if (raw === null || raw === undefined) {
    return {};
  }

  let value: unknown = raw;

  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return {};
    }
  }

  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const metadata: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') {
      metadata[key] = entry;
    }
  }

  return metadata;
}

function isMySqlError(error: unknown, errno: number): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'errno' in error &&
    (error as { errno?: unknown }).errno === errno
  );
}

async function safeRollback(connection: PoolConnection): Promise<void> {
  try {
    await connection.rollback();
  } catch {
    // The connection may already be closed or the transaction aborted.
  }
}
