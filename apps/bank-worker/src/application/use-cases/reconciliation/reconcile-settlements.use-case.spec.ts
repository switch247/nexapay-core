import {
  type ILedgerTransport,
  LedgerErrorCode,
  LedgerTransportError,
} from '@nexapay/contracts';
import { BankAccountStatus, ReconciliationStatus } from '@nexapay/contracts';
import type { BankAccount, IBankGateway } from '@nexapay/contracts';

import { ReconciliationRun } from '../../../domain/entities/reconciliation-run.entity';
import type { ReconciliationRepository } from '../../../domain/ports/reconciliation/reconciliation';
import type { Clock } from '../../../domain/ports/tokens';
import { ReconcileSettlementsUseCase } from './reconcile-settlements.use-case';

const NOW = new Date('2026-05-23T10:00:00.000Z');

class FakeLedgerTransport implements ILedgerTransport {
  balance: string = '10000';
  fail = false;

  async ensureAccount(): Promise<never> {
    throw new Error('not used');
  }

  async postTransaction(): Promise<never> {
    throw new Error('not used');
  }

  async getBalance(): Promise<string> {
    if (this.fail) {
      throw new LedgerTransportError(
        LedgerErrorCode.TRANSPORT_UNAVAILABLE,
        'ledger down',
      );
    }
    return this.balance;
  }
}

class FakeBankGateway implements IBankGateway {
  balance: string = '10000';
  fail = false;

  async getAccount(): Promise<BankAccount> {
    if (this.fail) {
      throw new Error('bank down');
    }
    return {
      accountNumber: '1000000001',
      accountName: 'NexaPay Settlement',
      currency: 'USD',
      balance: this.balance,
      status: BankAccountStatus.ACTIVE,
    };
  }

  async submitTransfer(): Promise<never> {
    throw new Error('not used');
  }

  async getTransferStatus(): Promise<never> {
    throw new Error('not used');
  }
}

class FakeReconciliationRepository implements ReconciliationRepository {
  private readonly runs = new Map<string, ReconciliationRun>();

  async create(input: {
    readonly runId: string;
    readonly startedAt: Date;
    readonly ledgerAccount: string;
    readonly bankAccount: string;
    readonly currency: string;
    readonly settlementCount: number;
  }): Promise<ReconciliationRun> {
    const run = ReconciliationRun.create(input);
    this.runs.set(run.runId, run);
    return run;
  }

  async complete(input: {
    readonly runId: string;
    readonly completedAt: Date;
    readonly status: ReconciliationStatus;
    readonly ledgerBalance: string;
    readonly bankBalance: string;
    readonly delta: string;
    readonly mismatchReason?: string;
    readonly matchedCount: number;
    readonly unmatchedCount: number;
  }): Promise<ReconciliationRun> {
    const existing = this.runs.get(input.runId);
    if (existing === undefined) {
      throw new Error(`Run ${input.runId} not found`);
    }

    const completed = existing.complete({
      runId: input.runId,
      completedAt: input.completedAt,
      status: input.status,
      ledgerBalance: input.ledgerBalance,
      bankBalance: input.bankBalance,
      delta: input.delta,
      ...(input.mismatchReason !== undefined
        ? { mismatchReason: input.mismatchReason }
        : {}),
      matchedCount: input.matchedCount,
      unmatchedCount: input.unmatchedCount,
    });

    this.runs.set(input.runId, completed);
    return completed;
  }

  async findById(runId: string): Promise<ReconciliationRun | null> {
    return this.runs.get(runId) ?? null;
  }

  async list(): Promise<ReconciliationRun[]> {
    return [...this.runs.values()].sort(
      (a, b) => b.startedAt.getTime() - a.startedAt.getTime(),
    );
  }

  async listByStatus(status: string): Promise<ReconciliationRun[]> {
    return [...this.runs.values()].filter((run) => run.status === status);
  }
}

const clock: Clock = { now: () => NOW };

function build(options: {
  ledgerBalance?: string;
  bankBalance?: string;
  ledgerFail?: boolean;
  bankFail?: boolean;
}): {
  useCase: ReconcileSettlementsUseCase;
  ledger: FakeLedgerTransport;
  bank: FakeBankGateway;
  repository: FakeReconciliationRepository;
} {
  const ledger = new FakeLedgerTransport();
  ledger.balance = options.ledgerBalance ?? '10000';
  ledger.fail = options.ledgerFail ?? false;

  const bank = new FakeBankGateway();
  bank.balance = options.bankBalance ?? '10000';
  bank.fail = options.bankFail ?? false;

  const repository = new FakeReconciliationRepository();

  const useCase = new ReconcileSettlementsUseCase(
    ledger,
    bank,
    repository,
    clock,
  );

  return { useCase, ledger, bank, repository };
}

describe('ReconcileSettlementsUseCase', () => {
  it('matches when ledger and bank balances agree', async () => {
    const { useCase } = build({ ledgerBalance: '10000', bankBalance: '10000' });

    const result = await useCase.execute({
      ledgerAccount: 'platform:bank',
      bankAccount: '1000000001',
      currency: 'USD',
    });

    expect(result.matched).toBe(true);
    expect(result.run.status).toBe(ReconciliationStatus.MATCHED);
    expect(result.run.ledgerBalance).toBe('10000');
    expect(result.run.bankBalance).toBe('10000');
    expect(result.run.delta).toBe('0');
  });

  it('drifts when balances differ', async () => {
    const { useCase } = build({ ledgerBalance: '10000', bankBalance: '9900' });

    const result = await useCase.execute({
      ledgerAccount: 'platform:bank',
      bankAccount: '1000000001',
      currency: 'USD',
    });

    expect(result.matched).toBe(false);
    expect(result.run.status).toBe(ReconciliationStatus.DRIFTED);
    expect(result.run.delta).toBe('100');
    expect(result.run.mismatchReason).toContain('10000');
    expect(result.run.mismatchReason).toContain('9900');
  });

  it('errors when the ledger is unavailable', async () => {
    const { useCase } = build({ ledgerFail: true });

    const result = await useCase.execute({
      ledgerAccount: 'platform:bank',
      bankAccount: '1000000001',
      currency: 'USD',
    });

    expect(result.matched).toBe(false);
    expect(result.run.status).toBe(ReconciliationStatus.ERROR);
  });

  it('errors when the bank is unavailable', async () => {
    const { useCase } = build({ bankFail: true });

    const result = await useCase.execute({
      ledgerAccount: 'platform:bank',
      bankAccount: '1000000001',
      currency: 'USD',
    });

    expect(result.matched).toBe(false);
    expect(result.run.status).toBe(ReconciliationStatus.ERROR);
  });
});
