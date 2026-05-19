import { Controller } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';

import { LedgerAccountType } from '@nexapay/contracts';

import {
  CreateAccountUseCase,
  GetAccountUseCase,
  GetBalanceUseCase,
  PostTransactionUseCase,
} from '../../application/use-cases/ledger.use-cases';
import { Account } from '../../domain/entities/account';
import {
  AccountExistsError,
  CurrencyMismatchError,
  InvalidLedgerRequestError,
} from '../../domain/errors/ledger-domain.error';
import type { PostTransactionResult } from '../../domain/ports/ledger.repository';
import { toRpcException } from './grpc-errors';

interface GrpcEnsureAccountRequest {
  readonly merchant_id: string;
  readonly account_id: string;
  readonly currency: string;
  readonly type: string;
  readonly name: string;
  readonly allow_negative?: boolean;
}

interface GrpcLedgerEntry {
  readonly account_id: string;
  readonly direction: string;
  readonly amount: string;
  readonly currency: string;
}

interface GrpcPostTransactionRequest {
  readonly merchant_id: string;
  readonly idempotency_key: string;
  readonly reference: string;
  readonly currency: string;
  readonly entries: readonly GrpcLedgerEntry[];
  readonly metadata?: Readonly<Record<string, string>>;
}

interface GrpcGetBalanceRequest {
  readonly merchant_id: string;
  readonly account_id: string;
  readonly currency: string;
}

interface GrpcAccountResponse {
  merchant_id: string;
  account_id: string;
  currency: string;
  type: string;
  name: string;
  allow_negative: boolean;
  balance: string;
  created_at: string;
  updated_at: string;
}

interface GrpcTransactionResponse {
  transaction_id: string;
  merchant_id: string;
  idempotency_key: string;
  reference: string;
  currency: string;
  created_at: string;
  replayed: boolean;
}

interface GrpcBalanceResponse {
  merchant_id: string;
  account_id: string;
  currency: string;
  balance: string;
}

/**
 * gRPC transport over the same use cases as REST. `keepCase` is enabled in the
 * loader, so wire fields stay snake_case and are mapped here.
 */
@Controller()
export class LedgerGrpcController {
  constructor(
    private readonly createAccount: CreateAccountUseCase,
    private readonly getAccount: GetAccountUseCase,
    private readonly getBalance: GetBalanceUseCase,
    private readonly postTransaction: PostTransactionUseCase,
  ) {}

  @GrpcMethod('LedgerService', 'EnsureAccount')
  async ensureAccount(
    request: GrpcEnsureAccountRequest,
  ): Promise<GrpcAccountResponse> {
    try {
      const type = parseAccountType(request.type);

      try {
        const created = await this.createAccount.execute({
          merchantId: request.merchant_id,
          accountId: request.account_id,
          currency: request.currency,
          type,
          name: request.name,
          allowNegative: request.allow_negative ?? false,
        });

        return toGrpcAccount(created, type);
      } catch (error) {
        // `ensureAccount` is idempotent: an existing account with the same
        // currency is returned instead of surfacing ALREADY_EXISTS.
        if (!(error instanceof AccountExistsError)) {
          throw error;
        }

        const existing = await this.getAccount.execute(
          request.merchant_id,
          request.account_id,
        );

        if (existing.currency !== request.currency) {
          throw new CurrencyMismatchError(request.currency, existing.currency);
        }

        return toGrpcAccount(existing, existing.type);
      }
    } catch (error) {
      throw toRpcException(error);
    }
  }

  @GrpcMethod('LedgerService', 'PostTransaction')
  async post(
    request: GrpcPostTransactionRequest,
  ): Promise<GrpcTransactionResponse> {
    try {
      if (!Array.isArray(request.entries)) {
        throw new InvalidLedgerRequestError('entries must be an array');
      }

      const result = await this.postTransaction.execute({
        merchantId: request.merchant_id,
        idempotencyKey: request.idempotency_key,
        reference: request.reference,
        currency: request.currency,
        entries: request.entries.map((entry) => ({
          accountId: entry.account_id,
          direction: parseDirection(entry.direction),
          amount: entry.amount,
          currency: entry.currency,
        })),
        ...(request.metadata !== undefined
          ? { metadata: request.metadata }
          : {}),
      });

      return toGrpcTransaction(result);
    } catch (error) {
      throw toRpcException(error);
    }
  }

  @GrpcMethod('LedgerService', 'GetBalance')
  async balance(request: GrpcGetBalanceRequest): Promise<GrpcBalanceResponse> {
    try {
      const balance = await this.getBalance.execute({
        merchantId: request.merchant_id,
        accountId: request.account_id,
        currency: request.currency,
      });

      return {
        merchant_id: request.merchant_id,
        account_id: request.account_id,
        currency: balance.currency,
        balance: balance.toMinorUnits(),
      };
    } catch (error) {
      throw toRpcException(error);
    }
  }
}

function parseAccountType(value: string): LedgerAccountType {
  const types: readonly string[] = Object.values(LedgerAccountType);

  if (!types.includes(value)) {
    throw new InvalidLedgerRequestError(`Invalid account type: ${value}`);
  }

  return value as LedgerAccountType;
}

function parseDirection(value: string): 'DEBIT' | 'CREDIT' {
  if (value !== 'DEBIT' && value !== 'CREDIT') {
    throw new InvalidLedgerRequestError(`Invalid direction: ${value}`);
  }

  return value;
}

function toGrpcAccount(
  account: Account,
  type: LedgerAccountType,
): GrpcAccountResponse {
  return {
    merchant_id: account.merchantId,
    account_id: account.accountId,
    currency: account.currency,
    type,
    name: account.name,
    allow_negative: account.allowNegative,
    balance: account.balance.toMinorUnits(),
    created_at: account.createdAt.toISOString(),
    updated_at: account.updatedAt.toISOString(),
  };
}

function toGrpcTransaction(
  result: PostTransactionResult,
): GrpcTransactionResponse {
  return {
    transaction_id: result.transaction.transactionId,
    merchant_id: result.transaction.merchantId,
    idempotency_key: result.transaction.idempotencyKey,
    reference: result.transaction.reference,
    currency: result.transaction.currency,
    created_at: result.transaction.createdAt.toISOString(),
    replayed: result.replayed,
  };
}
