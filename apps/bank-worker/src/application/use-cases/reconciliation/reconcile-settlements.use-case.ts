import { Inject, Injectable, Logger } from '@nestjs/common';

import type { IBankGateway, ILedgerTransport } from '@nexapay/contracts';
import { ReconciliationStatus } from '@nexapay/contracts';

import type { ReconciliationRepository } from '../../../domain/ports/reconciliation/reconciliation';
import {
  BANK_GATEWAY,
  CLOCK,
  LEDGER_TRANSPORT,
  RECONCILIATION_REPOSITORY,
  type Clock,
} from '../../../domain/ports/tokens';
import { ReconciliationRun } from '../../../domain/entities/reconciliation-run.entity';

export interface ReconcileSettlementsCommand {
  readonly ledgerAccount: string;
  readonly bankAccount: string;
  readonly currency: string;
}

export interface ReconcileSettlementsResult {
  readonly run: ReconciliationRun;
  readonly matched: boolean;
}

/**
 * Compares the platform's ledger bank account balance against the bank's
 * own snapshot, records the outcome, and returns whether they match.
 *
 * A drift means a settlement was posted to the ledger but not reflected in
 * the bank (or vice versa). The run record is the audit trail; repair
 * actions are separate and idempotent.
 */
@Injectable()
export class ReconcileSettlementsUseCase {
  private readonly logger = new Logger(ReconcileSettlementsUseCase.name);

  constructor(
    @Inject(LEDGER_TRANSPORT) private readonly ledger: ILedgerTransport,
    @Inject(BANK_GATEWAY) private readonly bank: IBankGateway,
    @Inject(RECONCILIATION_REPOSITORY)
    private readonly repository: ReconciliationRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(
    command: ReconcileSettlementsCommand,
  ): Promise<ReconcileSettlementsResult> {
    const now = this.clock.now();
    const runId = `rec-${now.getTime()}`;

    const run = ReconciliationRun.create({
      runId,
      startedAt: now,
      ledgerAccount: command.ledgerAccount,
      bankAccount: command.bankAccount,
      currency: command.currency,
      settlementCount: 0,
    });

    await this.repository.create({
      runId: run.runId,
      startedAt: run.startedAt,
      ledgerAccount: run.ledgerAccount,
      bankAccount: run.bankAccount,
      currency: run.currency,
      settlementCount: run.settlementCount,
    });

    let ledgerBalance: string;
    let bankBalance: string;

    try {
      const account = await this.ledger.getBalance(
        'platform',
        command.ledgerAccount,
        command.currency,
      );
      ledgerBalance = account;
    } catch (error) {
      const completed = run.complete({
        runId,
        completedAt: this.clock.now(),
        status: ReconciliationStatus.ERROR,
        ledgerBalance: '0',
        bankBalance: '0',
        delta: '0',
        mismatchReason: `Ledger read failed: ${error instanceof Error ? error.message : String(error)}`,
        matchedCount: 0,
        unmatchedCount: 0,
      });

      await this.repository.complete({
        runId: completed.runId,
        completedAt: completed.completedAt!,
        status: completed.status,
        ledgerBalance: completed.ledgerBalance!,
        bankBalance: completed.bankBalance!,
        delta: completed.delta!,
        ...(completed.mismatchReason !== undefined
          ? { mismatchReason: completed.mismatchReason }
          : {}),
        matchedCount: completed.matchedCount,
        unmatchedCount: completed.unmatchedCount,
      });

      this.logger.error(
        `Reconciliation ${runId} failed: ledger read error`,
        error instanceof Error ? error.stack : String(error),
      );

      return { run: completed, matched: false };
    }

    try {
      const bankAccount = await this.bank.getAccount(command.bankAccount);
      bankBalance = bankAccount.balance;
    } catch (error) {
      const completed = run.complete({
        runId,
        completedAt: this.clock.now(),
        status: ReconciliationStatus.ERROR,
        ledgerBalance,
        bankBalance: '0',
        delta: ledgerBalance,
        mismatchReason: `Bank read failed: ${error instanceof Error ? error.message : String(error)}`,
        matchedCount: 0,
        unmatchedCount: 0,
      });

      await this.repository.complete({
        runId: completed.runId,
        completedAt: completed.completedAt!,
        status: completed.status,
        ledgerBalance: completed.ledgerBalance!,
        bankBalance: completed.bankBalance!,
        delta: completed.delta!,
        ...(completed.mismatchReason !== undefined
          ? { mismatchReason: completed.mismatchReason }
          : {}),
        matchedCount: completed.matchedCount,
        unmatchedCount: completed.unmatchedCount,
      });

      this.logger.error(
        `Reconciliation ${runId} failed: bank read error`,
        error instanceof Error ? error.stack : String(error),
      );

      return { run: completed, matched: false };
    }

    const ledgerBig = BigInt(ledgerBalance);
    const bankBig = BigInt(bankBalance);
    const delta = (ledgerBig - bankBig).toString();
    const matched = delta === '0';

    const completed = run.complete({
      runId,
      completedAt: this.clock.now(),
      status: matched
        ? ReconciliationStatus.MATCHED
        : ReconciliationStatus.DRIFTED,
      ledgerBalance,
      bankBalance,
      delta,
      ...(matched
        ? {}
        : { mismatchReason: `Ledger ${ledgerBalance} != bank ${bankBalance}` }),
      matchedCount: matched ? 1 : 0,
      unmatchedCount: matched ? 0 : 1,
    });

    await this.repository.complete({
      runId: completed.runId,
      completedAt: completed.completedAt!,
      status: completed.status,
      ledgerBalance: completed.ledgerBalance!,
      bankBalance: completed.bankBalance!,
      delta: completed.delta!,
      ...(completed.mismatchReason !== undefined
        ? { mismatchReason: completed.mismatchReason }
        : {}),
      matchedCount: completed.matchedCount,
      unmatchedCount: completed.unmatchedCount,
    });

    if (!matched) {
      this.logger.warn(
        `Reconciliation ${runId} drifted: ledger ${ledgerBalance} vs bank ${bankBalance}`,
      );
    }

    return { run: completed, matched };
  }
}
