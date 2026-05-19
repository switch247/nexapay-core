import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import type {
  LedgerAccount,
  LedgerEntryInput,
  LedgerTransaction,
} from '@nexapay/contracts';

import type { Account } from '../../domain/entities/account';
import type { LedgerTransaction as LedgerTransactionEntity } from '../../domain/entities/ledger-transaction';
import {
  CreateAccountUseCase,
  GetAccountUseCase,
  GetBalanceUseCase,
  GetTransactionUseCase,
  ListTransactionsUseCase,
  PostTransactionUseCase,
} from '../../application/use-cases/ledger.use-cases';
import {
  BalanceQueryDto,
  CreateAccountDto,
  ListTransactionsQueryDto,
  PostTransactionDto,
} from './dto/ledger.dto';

/**
 * Internal ledger API. Called by the gateway over the switchable REST/gRPC
 * transport (M7); never exposed to merchants directly.
 */
@Controller('ledger')
export class LedgerController {
  constructor(
    private readonly createAccount: CreateAccountUseCase,
    private readonly getAccount: GetAccountUseCase,
    private readonly getBalance: GetBalanceUseCase,
    private readonly postTransaction: PostTransactionUseCase,
    private readonly listTransactions: ListTransactionsUseCase,
    private readonly getTransaction: GetTransactionUseCase,
  ) {}

  @Post('accounts')
  async create(@Body() body: CreateAccountDto): Promise<LedgerAccount> {
    const account = await this.createAccount.execute({
      merchantId: body.merchantId,
      accountId: body.accountId,
      currency: body.currency,
      type: body.type,
      name: body.name,
      ...(body.allowNegative !== undefined
        ? { allowNegative: body.allowNegative }
        : {}),
    });

    return toLedgerAccount(account);
  }

  @Get('accounts/:merchantId/:accountId')
  async account(
    @Param('merchantId') merchantId: string,
    @Param('accountId') accountId: string,
  ): Promise<LedgerAccount> {
    const account = await this.getAccount.execute(merchantId, accountId);
    return toLedgerAccount(account);
  }

  @Get('accounts/:merchantId/:accountId/balance')
  async balance(
    @Param('merchantId') merchantId: string,
    @Param('accountId') accountId: string,
    @Query() query: BalanceQueryDto,
  ): Promise<{
    merchantId: string;
    accountId: string;
    currency: string;
    balance: string;
  }> {
    const balance = await this.getBalance.execute({
      merchantId,
      accountId,
      currency: query.currency,
    });

    return {
      merchantId,
      accountId,
      currency: balance.currency,
      balance: balance.toMinorUnits(),
    };
  }

  @Post('transactions')
  async post(
    @Body() body: PostTransactionDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LedgerTransaction> {
    const result = await this.postTransaction.execute({
      merchantId: body.merchantId,
      idempotencyKey: body.idempotencyKey,
      reference: body.reference,
      currency: body.currency,
      entries: body.entries.map((entry): LedgerEntryInput => ({
        accountId: entry.accountId,
        direction: entry.direction,
        amount: entry.amount,
        currency: entry.currency,
      })),
      ...(body.metadata !== undefined ? { metadata: body.metadata } : {}),
    });

    response.status(result.replayed ? 200 : 201);
    return toLedgerTransaction(result.transaction, result.replayed);
  }

  @Get(':merchantId/transactions')
  async list(
    @Param('merchantId') merchantId: string,
    @Query() query: ListTransactionsQueryDto,
  ): Promise<{ transactions: readonly LedgerTransaction[] }> {
    const transactions = await this.listTransactions.execute({
      merchantId,
      ...(query.limit !== undefined ? { limit: query.limit } : {}),
    });

    return {
      transactions: transactions.map((transaction) =>
        toLedgerTransaction(transaction, false),
      ),
    };
  }

  @Get(':merchantId/transactions/:transactionId')
  @HttpCode(200)
  async one(
    @Param('merchantId') merchantId: string,
    @Param('transactionId') transactionId: string,
  ): Promise<LedgerTransaction> {
    const transaction = await this.getTransaction.execute(
      merchantId,
      transactionId,
    );

    return toLedgerTransaction(transaction, false);
  }
}

function toLedgerAccount(account: Account): LedgerAccount {
  return {
    merchantId: account.merchantId,
    accountId: account.accountId,
    currency: account.currency,
    type: account.type,
    name: account.name,
    allowNegative: account.allowNegative,
    balance: account.balance.toMinorUnits(),
    createdAt: account.createdAt.toISOString(),
    updatedAt: account.updatedAt.toISOString(),
  };
}

function toLedgerTransaction(
  transaction: LedgerTransactionEntity,
  replayed: boolean,
): LedgerTransaction {
  return {
    transactionId: transaction.transactionId,
    merchantId: transaction.merchantId,
    idempotencyKey: transaction.idempotencyKey,
    reference: transaction.reference,
    currency: transaction.currency,
    createdAt: transaction.createdAt.toISOString(),
    replayed,
  };
}
