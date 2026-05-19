import {
  type CallOptions,
  type ChannelCredentials,
  type ChannelOptions,
  type ClientUnaryCall,
  Metadata,
  type ServiceError,
  credentials,
  loadPackageDefinition,
  status,
} from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import type { OnApplicationShutdown } from '@nestjs/common';

import {
  type CreateLedgerAccountRequest,
  type ILedgerTransport,
  LEDGER_PROTO_PACKAGE,
  type LedgerAccount,
  LedgerErrorCode,
  type LedgerTransaction,
  LedgerTransportError,
  type MinorUnits,
  type PostLedgerTransactionRequest,
  resolveLedgerProtoPath,
} from '@nexapay/contracts';

import { toLedgerTransportError } from './ledger-transport-errors';

export interface GrpcLedgerAdapterOptions {
  readonly url: string;
  readonly timeoutMs: number;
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

interface UnaryMethod<TResponse> {
  (
    request: Record<string, unknown>,
    metadata: Metadata,
    options: Partial<CallOptions>,
    callback: (error: ServiceError | null, response: TResponse) => void,
  ): ClientUnaryCall;
}

/** Minimal structural type of the generated client, without `any`. */
export interface GrpcLedgerClient {
  readonly EnsureAccount: UnaryMethod<GrpcAccountResponse>;
  readonly PostTransaction: UnaryMethod<GrpcTransactionResponse>;
  readonly GetBalance: UnaryMethod<GrpcBalanceResponse>;
  close(): void;
}

export type GrpcLedgerClientFactory = () => GrpcLedgerClient;

interface GrpcPackageShape {
  nexapay: {
    ledger: {
      v1: {
        LedgerService: new (
          address: string,
          channelCredentials: ChannelCredentials,
          options?: ChannelOptions,
        ) => GrpcLedgerClient;
      };
    };
  };
}

/**
 * gRPC implementation of `ILedgerTransport`, the default inter-service
 * transport. The ledger's domain error code travels JSON-encoded in the status
 * details and is restored here, so callers see the same `LedgerTransportError`
 * regardless of the transport in use.
 */
export class GrpcLedgerAdapter
  implements ILedgerTransport, OnApplicationShutdown
{
  private readonly client: GrpcLedgerClient;
  private readonly timeoutMs: number;

  constructor(
    options: GrpcLedgerAdapterOptions,
    clientFactory: GrpcLedgerClientFactory = () =>
      createGrpcLedgerClient(options.url),
  ) {
    this.timeoutMs = options.timeoutMs;
    this.client = clientFactory();
  }

  close(): void {
    this.client.close();
  }

  onApplicationShutdown(): void {
    this.close();
  }

  async ensureAccount(
    request: CreateLedgerAccountRequest,
  ): Promise<LedgerAccount> {
    const response = await this.call<GrpcAccountResponse>('EnsureAccount', {
      merchant_id: request.merchantId,
      account_id: request.accountId,
      currency: request.currency,
      type: request.type,
      name: request.name,
      allow_negative: request.allowNegative ?? false,
    });

    return {
      merchantId: response.merchant_id,
      accountId: response.account_id,
      currency: response.currency,
      type: response.type as LedgerAccount['type'],
      name: response.name,
      allowNegative: response.allow_negative,
      balance: response.balance,
      createdAt: response.created_at,
      updatedAt: response.updated_at,
    };
  }

  async postTransaction(
    request: PostLedgerTransactionRequest,
  ): Promise<LedgerTransaction> {
    const response = await this.call<GrpcTransactionResponse>(
      'PostTransaction',
      {
        merchant_id: request.merchantId,
        idempotency_key: request.idempotencyKey,
        reference: request.reference,
        currency: request.currency,
        entries: request.entries.map((entry) => ({
          account_id: entry.accountId,
          direction: entry.direction,
          amount: entry.amount,
          currency: entry.currency,
        })),
        metadata: request.metadata ?? {},
      },
    );

    return {
      transactionId: response.transaction_id,
      merchantId: response.merchant_id,
      idempotencyKey: response.idempotency_key,
      reference: response.reference,
      currency: response.currency,
      createdAt: response.created_at,
      replayed: response.replayed,
    };
  }

  async getBalance(
    merchantId: string,
    accountId: string,
    currency: string,
  ): Promise<MinorUnits> {
    const response = await this.call<GrpcBalanceResponse>('GetBalance', {
      merchant_id: merchantId,
      account_id: accountId,
      currency,
    });

    return response.balance;
  }

  private call<TResponse>(
    method: keyof Pick<
      GrpcLedgerClient,
      'EnsureAccount' | 'PostTransaction' | 'GetBalance'
    >,
    request: Record<string, unknown>,
  ): Promise<TResponse> {
    return new Promise<TResponse>((resolve, reject) => {
      const deadline = new Date(Date.now() + this.timeoutMs);
      const invoke = this.client[method].bind(
        this.client,
      ) as UnaryMethod<TResponse>;

      invoke(
        request,
        new Metadata(),
        { deadline },
        (error: ServiceError | null, response: TResponse) => {
          if (error !== null) {
            reject(mapGrpcError(error));
            return;
          }

          resolve(response);
        },
      );
    });
  }
}

function createGrpcLedgerClient(url: string): GrpcLedgerClient {
  const definition = loadPackageDefinition(
    loadSync(resolveLedgerProtoPath(), {
      keepCase: true,
      longs: String,
      enums: String,
      defaults: true,
      oneofs: true,
    }),
  );

  const shape = definition as unknown as GrpcPackageShape;
  const service = shape.nexapay?.ledger?.v1?.LedgerService;
  const packageName = LEDGER_PROTO_PACKAGE;

  if (typeof service !== 'function') {
    throw new Error(`Ledger gRPC service not found in package ${packageName}`);
  }

  return new service(url, credentials.createInsecure());
}

const STATUS_TO_CODE: Readonly<Record<number, LedgerErrorCode>> = {
  [status.INVALID_ARGUMENT]: LedgerErrorCode.INVALID_REQUEST,
  [status.NOT_FOUND]: LedgerErrorCode.ACCOUNT_NOT_FOUND,
  [status.ALREADY_EXISTS]: LedgerErrorCode.ACCOUNT_EXISTS,
  [status.FAILED_PRECONDITION]: LedgerErrorCode.INSUFFICIENT_FUNDS,
  [status.ABORTED]: LedgerErrorCode.IDEMPOTENCY_CONFLICT,
  [status.RESOURCE_EXHAUSTED]: LedgerErrorCode.LOCK_CONTENTION,
  [status.DEADLINE_EXCEEDED]: LedgerErrorCode.DEADLINE_EXCEEDED,
  [status.UNAVAILABLE]: LedgerErrorCode.TRANSPORT_UNAVAILABLE,
  [status.INTERNAL]: LedgerErrorCode.INTERNAL,
};

function mapGrpcError(error: ServiceError): LedgerTransportError {
  const payload = parseDetails(error.details);

  if (payload !== null) {
    return toLedgerTransportError(
      payload.code,
      payload.message.length > 0 ? payload.message : error.message,
      error,
    );
  }

  const code = STATUS_TO_CODE[error.code] ?? LedgerErrorCode.INTERNAL;
  return new LedgerTransportError(
    code,
    error.details.length > 0 ? error.details : 'Ledger gRPC request failed',
    error,
  );
}

function parseDetails(
  details: string,
): { readonly code: unknown; readonly message: string } | null {
  if (details.length === 0) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(details);

    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }

    const record = parsed as Record<string, unknown>;
    const message =
      typeof record['message'] === 'string' ? record['message'] : '';

    return { code: record['code'], message };
  } catch {
    return null;
  }
}
