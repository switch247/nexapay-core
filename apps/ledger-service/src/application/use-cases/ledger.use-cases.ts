import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';

import type { LedgerDirection, LedgerAccountType } from '@nexapay/contracts';
import type { Env } from '@nexapay/common';

import { Account } from '../../domain/entities/account';
import {
  AccountNotFoundError,
  CurrencyMismatchError,
  TransactionNotFoundError,
} from '../../domain/errors/ledger-domain.error';
import { LedgerTransaction } from '../../domain/entities/ledger-transaction';
import type {
  LedgerRepository,
  PostTransactionResult,
} from '../../domain/ports/ledger.repository';
import {
  CLOCK,
  LEDGER_REPOSITORY,
  type Clock,
} from '../../domain/ports/tokens';
import { Money } from '../../domain/value-objects/money';
import { hashTransactionRequest } from '../services/request-hash';

export interface CreateAccountCommand {
  readonly merchantId: string;
  readonly accountId: string;
  readonly currency: string;
  readonly type: LedgerAccountType;
  readonly name: string;
  readonly allowNegative?: boolean;
}

@Injectable()
export class CreateAccountUseCase {
  constructor(
    @Inject(LEDGER_REPOSITORY) private readonly ledger: LedgerRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: CreateAccountCommand): Promise<Account> {
    const now = this.clock.now();
    const account = Account.create({
      merchantId: command.merchantId,
      accountId: command.accountId,
      currency: command.currency,
      type: command.type,
      name: command.name,
      allowNegative: command.allowNegative ?? false,
      now,
      zeroBalance: Money.zero(command.currency),
    });

    await this.ledger.createAccount(account);

    return account;
  }
}

@Injectable()
export class GetAccountUseCase {
  constructor(
    @Inject(LEDGER_REPOSITORY) private readonly ledger: LedgerRepository,
  ) {}

  async execute(merchantId: string, accountId: string): Promise<Account> {
    const account = await this.ledger.getAccount(merchantId, accountId);

    if (account === null) {
      throw new AccountNotFoundError(accountId);
    }

    return account;
  }
}

export interface GetBalanceQuery {
  readonly merchantId: string;
  readonly accountId: string;
  readonly currency: string;
}

@Injectable()
export class GetBalanceUseCase {
  constructor(
    @Inject(LEDGER_REPOSITORY) private readonly ledger: LedgerRepository,
  ) {}

  async execute(query: GetBalanceQuery): Promise<Money> {
    const account = await this.ledger.getAccount(
      query.merchantId,
      query.accountId,
    );

    if (account === null) {
      throw new AccountNotFoundError(query.accountId);
    }

    if (account.currency !== query.currency) {
      throw new CurrencyMismatchError(query.currency, account.currency);
    }

    return account.balance;
  }
}

export interface PostTransactionEntryCommand {
  readonly accountId: string;
  readonly direction: LedgerDirection;
  readonly amount: string;
  readonly currency: string;
}

export interface PostTransactionCommand {
  readonly merchantId: string;
  readonly idempotencyKey: string;
  readonly reference: string;
  readonly currency: string;
  readonly entries: readonly PostTransactionEntryCommand[];
  readonly metadata?: Readonly<Record<string, string>>;
}

@Injectable()
export class PostTransactionUseCase {
  private readonly maxEntries: number;

  constructor(
    @Inject(LEDGER_REPOSITORY) private readonly ledger: LedgerRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    config: ConfigService<Env, true>,
  ) {
    this.maxEntries = config.get('LEDGER_MAX_ENTRIES_PER_TRANSACTION', {
      infer: true,
    });
  }

  async execute(
    command: PostTransactionCommand,
  ): Promise<PostTransactionResult> {
    const transaction = LedgerTransaction.create({
      transactionId: randomUUID(),
      merchantId: command.merchantId,
      idempotencyKey: command.idempotencyKey,
      reference: command.reference,
      currency: command.currency,
      entries: command.entries,
      ...(command.metadata !== undefined ? { metadata: command.metadata } : {}),
      now: this.clock.now(),
      maxEntries: this.maxEntries,
    });

    return this.ledger.postTransaction(
      transaction,
      hashTransactionRequest(transaction),
    );
  }
}

export interface ListTransactionsQuery {
  readonly merchantId: string;
  readonly limit?: number;
}

@Injectable()
export class ListTransactionsUseCase {
  constructor(
    @Inject(LEDGER_REPOSITORY) private readonly ledger: LedgerRepository,
  ) {}

  async execute(
    query: ListTransactionsQuery,
  ): Promise<readonly LedgerTransaction[]> {
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    return this.ledger.listTransactions(query.merchantId, limit);
  }
}

@Injectable()
export class GetTransactionUseCase {
  constructor(
    @Inject(LEDGER_REPOSITORY) private readonly ledger: LedgerRepository,
  ) {}

  async execute(
    merchantId: string,
    transactionId: string,
  ): Promise<LedgerTransaction> {
    const transaction = await this.ledger.findTransaction(
      merchantId,
      transactionId,
    );

    if (transaction === null) {
      throw new TransactionNotFoundError(transactionId);
    }

    return transaction;
  }
}
