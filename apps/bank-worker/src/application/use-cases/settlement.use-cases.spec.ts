import {
  BankErrorCode,
  BankGatewayError,
  BankTransferStatus,
  LedgerAccountType,
  LedgerErrorCode,
  LedgerTransportError,
  type BankTransfer,
  type IBankGateway,
  type ILedgerTransport,
  type LedgerAccount,
  type LedgerTransaction,
  type PayoutAccount,
  type PaymentEventEnvelope,
} from '@nexapay/contracts';

import { type Settlement } from '../../domain/entities/settlement.entity';
import { type WebhookDelivery } from '../../domain/entities/webhook-delivery.entity';
import {
  isRetryableWorkerError,
  SettlementError,
} from '../../domain/errors/worker-error';
import type {
  NotificationSender,
  SettlementNotification,
} from '../../domain/ports/notifications';
import type {
  PayoutAccountRepository,
  ProcessedEventClaim,
  ProcessedEventRepository,
  SettlementRepository,
} from '../../domain/ports/settlement';
import type {
  WebhookDeliveryRepository,
  WebhookEndpointRecord,
  WebhookEndpointRepository,
} from '../../domain/ports/webhooks';
import {
  ProcessPaymentEventUseCase,
  bankTransferId,
  settlementLedgerKey,
} from './settlement.use-cases';

const NOW = new Date('2026-05-22T10:00:00.000Z');
const EVENT: PaymentEventEnvelope = {
  eventId: 'evt-0123456789abcdef',
  type: 'payment.succeeded',
  occurredAt: NOW.toISOString(),
  data: {
    paymentId: 'pay-0123456789abcdef',
    merchantId: 'merchant-1',
    amount: '10000',
    currency: 'USD',
    fee: '300',
    net: '9700',
    ledgerTransactionId: 'tx-original',
    createdAt: NOW.toISOString(),
  },
};

const PAYOUT: PayoutAccount = {
  merchantId: 'merchant-1',
  accountNumber: '1000000002',
  accountName: 'Merchant One',
  currency: 'USD',
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
};

function build() {
  let completed = false;
  let busy = false;
  const settlements = new Map<string, Settlement>();
  const createdDeliveries: WebhookDelivery[] = [];
  const notifications: SettlementNotification[] = [];
  const calls: string[] = [];

  const processedEvents: ProcessedEventRepository = {
    claim: jest.fn(async (): Promise<ProcessedEventClaim> => {
      if (completed) return 'completed';
      return busy ? 'busy' : 'claimed';
    }),
    complete: jest.fn(async () => {
      completed = true;
    }),
    release: jest.fn(async () => {
      completed = false;
    }),
  };

  const settlementRepository: SettlementRepository = {
    createIfAbsent: jest.fn(async (settlement: Settlement) => {
      const key = `${settlement.merchantId}:${settlement.paymentId}`;
      const existing = settlements.get(key);
      if (existing !== undefined) return existing;
      settlements.set(key, settlement);
      return settlement;
    }),
    save: jest.fn(async (settlement: Settlement) => {
      settlements.set(
        `${settlement.merchantId}:${settlement.paymentId}`,
        settlement,
      );
    }),
    findByPaymentId: jest.fn(async (merchantId: string, paymentId: string) => {
      return settlements.get(`${merchantId}:${paymentId}`) ?? null;
    }),
    listByMerchant: jest.fn(async () => []),
  };

  const payoutAccounts: PayoutAccountRepository = {
    upsert: jest.fn(async () => PAYOUT),
    findByMerchantId: jest.fn(async () => PAYOUT),
  };

  const webhookEndpoints: WebhookEndpointRepository = {
    create: jest.fn(),
    listByMerchant: jest.fn(async () => []),
    findActiveByMerchant: jest.fn(
      async (): Promise<WebhookEndpointRecord[]> => [
        {
          webhookId: 'webhook-1',
          merchantId: 'merchant-1',
          url: 'https://merchant.example.test/hooks',
          active: true,
          secretVersion: 1,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
    ),
    findById: jest.fn(),
    delete: jest.fn(async () => true),
    incrementSecretVersion: jest.fn(),
  };

  const webhookDeliveries: WebhookDeliveryRepository = {
    createIfAbsent: jest.fn(async (delivery: WebhookDelivery) => {
      const existing = createdDeliveries.find(
        (item) =>
          item.eventId === delivery.eventId &&
          item.webhookId === delivery.webhookId,
      );
      if (existing !== undefined) return existing;
      createdDeliveries.push(delivery);
      return delivery;
    }),
    save: jest.fn(),
    claimDue: jest.fn(async () => []),
    listByMerchant: jest.fn(async () => []),
    findById: jest.fn(),
  };

  const ledger: ILedgerTransport = {
    ensureAccount: jest.fn(
      async (): Promise<LedgerAccount> => ({}) as LedgerAccount,
    ),
    postTransaction: jest.fn(async (): Promise<LedgerTransaction> => {
      calls.push('ledger');
      return {
        transactionId: 'tx-settlement',
        merchantId: 'merchant-1',
        idempotencyKey: settlementLedgerKey(EVENT.eventId),
        reference: 'Settlement',
        currency: 'USD',
        createdAt: NOW.toISOString(),
        replayed: false,
      };
    }),
    getBalance: jest.fn(async () => '0'),
  };

  const bank: IBankGateway = {
    getAccount: jest.fn(),
    getTransferStatus: jest.fn(),
    submitTransfer: jest.fn(async (): Promise<BankTransfer> => {
      calls.push('bank');
      return {
        transferId: bankTransferId(EVENT.eventId),
        bankReference: 'BNK-000000000001',
        status: BankTransferStatus.COMPLETED,
        amount: '9700',
        currency: 'USD',
        createdAt: NOW.toISOString(),
        replayed: false,
      };
    }),
  };

  const notificationsPort: NotificationSender = {
    send: jest.fn(async (notification: SettlementNotification) => {
      notifications.push(notification);
    }),
  };

  const useCase = new ProcessPaymentEventUseCase(
    processedEvents,
    settlementRepository,
    payoutAccounts,
    webhookEndpoints,
    webhookDeliveries,
    ledger,
    bank,
    notificationsPort,
    { now: () => NOW },
    {
      settlementBankAccount: '1000000001',
      settlementLedgerAccount: 'platform:bank',
    },
  );

  return {
    useCase,
    processedEvents,
    settlementRepository,
    payoutAccounts,
    webhookEndpoints,
    webhookDeliveries,
    ledger,
    bank,
    notificationsPort,
    notifications,
    calls,
    createdDeliveries,
    settlements,
    markBusy: () => {
      busy = true;
    },
    settle: (settlement: Settlement) => {
      settlements.set(
        `${settlement.merchantId}:${settlement.paymentId}`,
        settlement,
      );
    },
  };
}

describe('ProcessPaymentEventUseCase', () => {
  it('posts the ledger entry before paying the merchant', async () => {
    const harness = build();

    const result = await harness.useCase.execute(EVENT);

    expect(result.duplicate).toBe(false);
    expect(result.settlement.status).toBe('COMPLETED');
    expect(result.webhookDeliveries).toBe(1);
    expect(harness.calls).toEqual(['ledger', 'bank']);

    const posted = (harness.ledger.postTransaction as jest.Mock).mock
      .calls[0][0] as {
      idempotencyKey: string;
      entries: Array<{ accountId: string; direction: string; amount: string }>;
    };

    expect(posted.idempotencyKey).toBe(settlementLedgerKey(EVENT.eventId));
    expect(posted.entries).toEqual([
      {
        accountId: 'merchant:payable',
        direction: 'DEBIT',
        amount: '9700',
        currency: 'USD',
      },
      {
        accountId: 'platform:bank',
        direction: 'CREDIT',
        amount: '9700',
        currency: 'USD',
      },
    ]);

    expect(harness.ledger.ensureAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'platform:bank',
        type: LedgerAccountType.ASSET,
        allowNegative: true,
      }),
    );

    expect(harness.notifications).toEqual([
      expect.objectContaining({ kind: 'settlement.completed' }),
    ]);
    expect(harness.createdDeliveries).toHaveLength(1);
    expect(harness.processedEvents.complete).toHaveBeenCalledWith(
      EVENT.eventId,
      NOW,
    );
  });

  it('treats a completed event as a duplicate without paying twice', async () => {
    const harness = build();

    await harness.useCase.execute(EVENT);
    const replay = await harness.useCase.execute(EVENT);

    expect(replay.duplicate).toBe(true);
    expect(replay.webhookDeliveries).toBe(0);
    expect(harness.bank.submitTransfer).toHaveBeenCalledTimes(1);
    expect(harness.createdDeliveries).toHaveLength(1);
  });

  it('dead-letters a merchant without a payout account', async () => {
    const harness = build();
    (harness.payoutAccounts.findByMerchantId as jest.Mock).mockResolvedValue(
      null,
    );

    await expect(harness.useCase.execute(EVENT)).rejects.toMatchObject({
      failureCode: 'NO_PAYOUT_ACCOUNT',
      retryable: false,
    });

    expect(harness.bank.submitTransfer).not.toHaveBeenCalled();
    expect(harness.processedEvents.release).toHaveBeenCalledWith(EVENT.eventId);
    expect(
      harness.settlements.get('merchant-1:pay-0123456789abcdef')?.status,
    ).toBe('DEAD_LETTER');
  });

  it('keeps a settlement pending when the bank is transiently down', async () => {
    const harness = build();
    (harness.bank.submitTransfer as jest.Mock).mockRejectedValue(
      new BankGatewayError(BankErrorCode.TIMEOUT, 'bank timed out'),
    );

    const error = await harness.useCase.execute(EVENT).catch((value) => value);

    expect(error).toBeInstanceOf(SettlementError);
    expect(isRetryableWorkerError(error)).toBe(true);
    expect(harness.processedEvents.release).toHaveBeenCalledWith(EVENT.eventId);
    expect(
      harness.settlements.get('merchant-1:pay-0123456789abcdef')?.status,
    ).toBe('PENDING');
    expect(harness.notifications).toEqual([
      expect.objectContaining({ kind: 'settlement.failed' }),
    ]);
  });

  it('never calls the bank when the ledger is unavailable', async () => {
    const harness = build();
    (harness.ledger.postTransaction as jest.Mock).mockRejectedValue(
      new LedgerTransportError(
        LedgerErrorCode.TRANSPORT_UNAVAILABLE,
        'ledger down',
      ),
    );

    const error = await harness.useCase.execute(EVENT).catch((value) => value);

    expect(isRetryableWorkerError(error)).toBe(true);
    expect(harness.bank.submitTransfer).not.toHaveBeenCalled();
  });

  it('asks the broker to redeliver an event another worker owns', async () => {
    const harness = build();
    harness.markBusy();

    const error = await harness.useCase.execute(EVENT).catch((value) => value);

    expect(error).toMatchObject({ failureCode: 'EVENT_IN_PROGRESS' });
    expect(isRetryableWorkerError(error)).toBe(true);
    expect(harness.ledger.postTransaction).not.toHaveBeenCalled();
    expect(harness.createdDeliveries).toHaveLength(0);
  });
});
