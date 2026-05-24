import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';

import { ReconcileSettlementsUseCase } from '../../use-cases/reconciliation/reconcile-settlements.use-case';

export interface ReconciliationSchedulerOptions {
  readonly enabled: boolean;
  readonly intervalMs: number;
  readonly ledgerAccount: string;
  readonly bankAccount: string;
  readonly currency: string;
}

/**
 * Runs reconciliation on a timer. Each run compares the ledger bank account
 * against the bank snapshot and records the result. A drift is logged and
 * surfaced through the reconciliation admin endpoints; repair is a separate
 * operator action.
 */
@Injectable()
export class ReconciliationScheduler implements OnApplicationShutdown {
  private readonly logger = new Logger(ReconciliationScheduler.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly reconcile: ReconcileSettlementsUseCase,
    config: ConfigService<Env, true>,
  ) {
    const enabled = config.get('RECONCILIATION_ENABLED', { infer: true });
    if (!enabled) {
      this.logger.log('Reconciliation scheduler disabled');
      return;
    }

    this.timer = setInterval(
      () => {
        void this.run();
      },
      config.get('RECONCILIATION_INTERVAL_MS', { infer: true }),
    );

    // Never keep a process (or a Jest run) alive just for the scheduler.
    this.timer.unref();

    this.logger.log('Reconciliation scheduler started');
  }

  /** Runs reconciliation immediately, useful for tests and operator triggers. */
  async runOnce(): Promise<void> {
    await this.run();
  }

  private async run(): Promise<void> {
    if (this.running) {
      return;
    }

    this.running = true;

    try {
      const result = await this.reconcile.execute({
        ledgerAccount: 'platform:bank',
        bankAccount: '1000000001',
        currency: 'USD',
      });

      if (result.matched) {
        this.logger.log('Reconciliation: ledger matches bank');
      } else {
        this.logger.warn(
          `Reconciliation: drift detected (run ${result.run.runId})`,
        );
      }
    } catch (error) {
      this.logger.error(
        'Reconciliation run failed',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.running = false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
