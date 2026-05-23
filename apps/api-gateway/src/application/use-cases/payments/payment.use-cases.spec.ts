import {
  type CreateLedgerAccountRequest,
  type ILedgerTransport,
  LedgerErrorCode,
  type LedgerTransaction,
  LedgerTransportError,
  type PostLedgerTransactionRequest,
} from '@nexapay/contracts';
import { ApiKeyEnvironment, PaymentStatus } from '@nexapay/contracts';

import { Payment } from '../../../domain/entities/payment.entity';
import {
  ConflictError,
  LedgerUnavailableError,
  PaymentFailedError,
} from '../../../domain/errors/domain-error';
import type {
  OutboxEvent,
  OutboxRepository,
  PaymentEventPublisher,
  PaymentRepository,
} from '../../../domain/ports/payments';
import type { PageRequest, PageResult } from '../../../domain/ports/pagination';
import type { Clock } from '../../../domain/ports/tokens';
import { FeePolicy } from '../../../domain/value-objects/fee-policy';
import { Money } from '../../../domain/value-objects/money';
import { hashPaymentRequest } from '../../services/payment-request-hash';
import {
  type CreatePaymentCommand,
  CreatePaymentUseCase,
} from './payment.use-cases';

const NOW = new Date('2026-01-01T00:00:00.000Z');
const MERCHANT = '11111111-1111-4111-8111-111111111111';

class FakePaymentRepository implements PaymentRepository {
  private readonly byKey = new Map<string, Payment>();
  createResult: boolean | undefined;

  async create(payment: Payment): Promise<boolean> {
    if (this.createResult === false) {
      return false;
    }

    const key = `${payment.merchantId}:${payment.environment}:${payment.idempotencyKey}`;
    if (this.byKey.has(key)) {
      return false;
    }

    this.byKey.set(key, payment);
    return true;
  }

  async findById(
    merchantId: string,
    paymentId: string,
    environment: ApiKeyEnvironment,
  ): Promise<Payment | null> {
    return (
      [...this.byKey.values()].find(
        (payment) =>
          payment.merchantId === merchantId &&
          payment.paymentId === paymentId &&
          payment.environment === environment,
      ) ?? null
    );
  }

  async findByIdempotencyKey(
    merchantId: string,
    environment: ApiKeyEnvironment,
    idempotencyKey: string,
  ): Promise<Payment | null> {
    return (
      this.byKey.get(`${merchantId}:${environment}:${idempotencyKey}`) ?? null
    );
  }

  async listByMerchant(
    merchantId: string,
    environment: ApiKeyEnvironment,
    _page: PageRequest,
  ): Promise<PageResult<Payment>> {
    const items = [...this.byKey.values()].filter(
      (payment) =>
        payment.merchantId === merchantId &&
        payment.environment === environment,
    );

    return { items };
  }

  async countByEnvironment(
    merchantId: string,
    environment: ApiKeyEnvironment,
  ): Promise<number> {
    return [...this.byKey.values()].filter(
      (payment) =>
        payment.merchantId === merchantId &&
        payment.environment === environment,
    ).length;
  }

  async deleteByEnvironment(
    merchantId: string,
    environment: ApiKeyEnvironment,
  ): Promise<number> {
    let deleted = 0;

    for (const [key, payment] of this.byKey.entries()) {
      if (
        payment.merchantId === merchantId &&
        payment.environment === environment
      ) {
        this.byKey.delete(key);
        deleted += 1;
      }
    }

    return deleted;
  }

  seed(payment: Payment): void {
    this.byKey.set(
      `${payment.merchantId}:${payment.environment}:${payment.idempotencyKey}`,
      payment,
    );
  }
}

class FakeOutboxRepository implements OutboxRepository {
  readonly events: OutboxEvent[] = [];
  readonly publishedEventIds: string[] = [];

  async append(event: OutboxEvent): Promise<void> {
    this.events.push(event);
  }

  async markPublished(eventId: string): Promise<void> {
    this.publishedEventIds.push(eventId);
  }

  async listPending(limit: number): Promise<OutboxEvent[]> {
    return this.events
      .filter((event) => !this.publishedEventIds.includes(event.eventId))
      .slice(0, limit);
  }
}

class FakePublisher implements PaymentEventPublisher {
  readonly published: OutboxEvent[] = [];
  failure: Error | undefined;

  async publish(event: OutboxEvent): Promise<void> {
    if (this.failure !== undefined) {
      throw this.failure;
    }

    this.published.push(event);
  }
}

function createLedger(): jest.Mocked<ILedgerTransport> {
  return {
    ensureAccount: jest.fn(async (request: CreateLedgerAccountRequest) => ({
      merchantId: request.merchantId,
      accountId: request.accountId,
      currency: request.currency,
      type: request.type,
      name: request.name,
      allowNegative: request.allowNegative ?? false,
      balance: '0',
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    })),
    postTransaction: jest.fn(
      async (
        request: PostLedgerTransactionRequest,
      ): Promise<LedgerTransaction> => ({
        transactionId: 'ledger-tx-1',
        merchantId: request.merchantId,
        idempotencyKey: request.idempotencyKey,
        reference: request.reference,
        currency: request.currency,
        createdAt: NOW.toISOString(),
        replayed: false,
      }),
    ),
    getBalance: jest.fn(
      async (
        _merchantId: string,
        _accountId: string,
        _currency: string,
      ): Promise<string> => '0',
    ),
  };
}

const clock: Clock = { now: () => NOW };

const COMMAND: CreatePaymentCommand = {
  merchantId: MERCHANT,
  environment: ApiKeyEnvironment.TEST,
  idempotencyKey: 'charge-00001',
  amount: '10000',
  currency: 'USD',
  description: 'Order 1',
  metadata: { order: 'A' },
};

function build(options: { feePolicy?: FeePolicy } = {}): {
  useCase: CreatePaymentUseCase;
  payments: FakePaymentRepository;
  outbox: FakeOutboxRepository;
  publisher: FakePublisher;
  ledger: jest.Mocked<ILedgerTransport>;
} {
  const payments = new FakePaymentRepository();
  const outbox = new FakeOutboxRepository();
  const publisher = new FakePublisher();
  const ledger = createLedger();

  const useCase = new CreatePaymentUseCase(
    payments,
    outbox,
    publisher,
    ledger,
    options.feePolicy ?? new FeePolicy(290, 30n),
    clock,
  );

  return { useCase, payments, outbox, publisher, ledger };
}

describe('CreatePaymentUseCase', () => {
  it('prices the payment, provisions accounts and posts a balanced journal', async () => {
    const { useCase, payments, outbox, publisher, ledger } = build();

    const result = await useCase.execute(COMMAND);

    expect(result.replayed).toBe(false);
    expect(result.payment.status).toBe(PaymentStatus.SUCCEEDED);
    expect(result.payment.environment).toBe(ApiKeyEnvironment.TEST);
    expect(result.payment.fee.toMinorUnits()).toBe('320');
    expect(result.payment.net.toMinorUnits()).toBe('9680');
    expect(result.payment.ledgerTransactionId).toBe('ledger-tx-1');

    expect(ledger.ensureAccount).toHaveBeenCalledTimes(3);
    const provisioned = ledger.ensureAccount.mock.calls
      .map(([request]) => request.accountId)
      .sort();
    expect(provisioned).toEqual([
      'merchant:payable',
      'platform:clearing',
      'platform:fees',
    ]);

    expect(ledger.postTransaction).toHaveBeenCalledTimes(1);
    const posted = ledger.postTransaction.mock.calls[0]?.[0];
    expect(posted?.entries).toEqual([
      {
        accountId: 'platform:clearing',
        direction: 'DEBIT',
        amount: '10000',
        currency: 'USD',
      },
      {
        accountId: 'merchant:payable',
        direction: 'CREDIT',
        amount: '9680',
        currency: 'USD',
      },
      {
        accountId: 'platform:fees',
        direction: 'CREDIT',
        amount: '320',
        currency: 'USD',
      },
    ]);
    expect(posted?.idempotencyKey).toMatch(/^pay_[0-9a-f]{48}$/);

    expect(
      await payments.findByIdempotencyKey(
        MERCHANT,
        ApiKeyEnvironment.TEST,
        'charge-00001',
      ),
    ).not.toBeNull();
    expect(outbox.events).toHaveLength(1);
    expect(outbox.events[0]).toMatchObject({
      type: 'payment.succeeded',
      aggregateId: result.payment.paymentId,
      merchantId: MERCHANT,
      payload: {
        amount: '10000',
        fee: '320',
        net: '9680',
        currency: 'USD',
        environment: ApiKeyEnvironment.TEST,
        ledgerTransactionId: 'ledger-tx-1',
      },
    });
    expect(publisher.published).toHaveLength(1);
    expect(outbox.publishedEventIds).toHaveLength(1);
  });

  it('replays an identical request without posting twice', async () => {
    const { useCase, ledger, outbox } = build();

    const first = await useCase.execute(COMMAND);
    const second = await useCase.execute(COMMAND);

    expect(second.replayed).toBe(true);
    expect(second.payment.paymentId).toBe(first.payment.paymentId);
    expect(ledger.postTransaction).toHaveBeenCalledTimes(1);
    expect(outbox.events).toHaveLength(1);
  });

  it('rejects the same key with a different payload', async () => {
    const { useCase } = build();
    await useCase.execute(COMMAND);

    await expect(
      useCase.execute({ ...COMMAND, amount: '20000' }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('posts only two lines when the fee is zero', async () => {
    const { useCase, ledger } = build({
      feePolicy: new FeePolicy(0, 0n),
    });

    const result = await useCase.execute(COMMAND);
    const posted = ledger.postTransaction.mock.calls[0]?.[0];

    expect(result.payment.fee.isZero()).toBe(true);
    expect(posted?.entries).toHaveLength(2);
  });

  it('does not persist anything when validation fails', async () => {
    const { useCase, payments, outbox, ledger } = build();

    await expect(
      useCase.execute({ ...COMMAND, amount: '10.50' }),
    ).rejects.toThrow();
    await expect(
      useCase.execute({ ...COMMAND, amount: '10' }),
    ).rejects.toThrow();

    expect(ledger.ensureAccount).not.toHaveBeenCalled();
    expect(ledger.postTransaction).not.toHaveBeenCalled();
    expect(
      (
        await payments.listByMerchant(MERCHANT, ApiKeyEnvironment.TEST, {
          limit: 50,
        })
      ).items,
    ).toHaveLength(0);
    expect(outbox.events).toHaveLength(0);
  });

  it('maps transport failures to retryable and business failures to 422', async () => {
    const unavailable = build();
    unavailable.ledger.postTransaction.mockRejectedValueOnce(
      new LedgerTransportError(
        LedgerErrorCode.TRANSPORT_UNAVAILABLE,
        'ledger down',
      ),
    );

    await expect(unavailable.useCase.execute(COMMAND)).rejects.toBeInstanceOf(
      LedgerUnavailableError,
    );
    expect(
      (
        await unavailable.payments.listByMerchant(
          MERCHANT,
          ApiKeyEnvironment.TEST,
          { limit: 50 },
        )
      ).items,
    ).toHaveLength(0);

    const rejected = build();
    rejected.ledger.postTransaction.mockRejectedValueOnce(
      new LedgerTransportError(LedgerErrorCode.INSUFFICIENT_FUNDS, 'no funds'),
    );

    await expect(rejected.useCase.execute(COMMAND)).rejects.toBeInstanceOf(
      PaymentFailedError,
    );
  });

  it('keeps the payment when the event cannot be published', async () => {
    const { useCase, outbox, publisher } = build();
    publisher.failure = new Error('kafka unavailable');

    const result = await useCase.execute(COMMAND);

    expect(result.payment.status).toBe(PaymentStatus.SUCCEEDED);
    expect(outbox.events).toHaveLength(1);
    expect(outbox.publishedEventIds).toHaveLength(0);
  });

  it('returns the winner when a concurrent request wins persistence', async () => {
    const payments = new FakePaymentRepository();
    const outbox = new FakeOutboxRepository();
    const publisher = new FakePublisher();
    const ledger = createLedger();
    const requestHash = hashPaymentRequest(COMMAND);

    const winner = Payment.createDraft({
      paymentId: '33333333-3333-4333-8333-333333333333',
      merchantId: MERCHANT,
      environment: ApiKeyEnvironment.TEST,
      amount: Money.positive('10000', 'USD'),
      fee: Money.positive('320', 'USD'),
      idempotencyKey: COMMAND.idempotencyKey,
      requestHash,
      now: NOW,
    });

    let lookups = 0;
    jest
      .spyOn(payments, 'findByIdempotencyKey')
      .mockImplementation(async () => {
        lookups += 1;
        return lookups === 1 ? null : winner;
      });
    jest.spyOn(payments, 'create').mockResolvedValue(false);

    const useCase = new CreatePaymentUseCase(
      payments,
      outbox,
      publisher,
      ledger,
      new FeePolicy(290, 30n),
      clock,
    );

    const result = await useCase.execute(COMMAND);

    expect(result.replayed).toBe(true);
    expect(result.payment.paymentId).toBe(winner.paymentId);
    expect(outbox.events).toHaveLength(0);
  });
});
