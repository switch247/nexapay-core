import { Controller, Post } from '@nestjs/common';

import { ReconcileSettlementsUseCase } from '../../../application/use-cases/reconciliation/reconcile-settlements.use-case';

interface ReconciliationRunResponse {
  readonly runId: string;
  readonly startedAt: string;
  readonly completedAt?: string;
  readonly status: string;
  readonly ledgerAccount: string;
  readonly bankAccount: string;
  readonly currency: string;
  readonly ledgerBalance?: string;
  readonly bankBalance?: string;
  readonly delta?: string;
  readonly mismatchReason?: string;
  readonly settlementCount: number;
  readonly matchedCount: number;
  readonly unmatchedCount: number;
}

/**
 * Admin reconciliation endpoint. The bank-worker surface is internal-only
 * and must not be exposed publicly; operators call it through the internal
 * network.
 */
@Controller('admin/reconciliation')
export class ReconciliationController {
  constructor(private readonly reconcile: ReconcileSettlementsUseCase) {}

  @Post('run')
  async runReconciliation(): Promise<ReconciliationRunResponse> {
    const result = await this.reconcile.execute({
      ledgerAccount: 'platform:bank',
      bankAccount: '1000000001',
      currency: 'USD',
    });

    return toResponse(result.run);
  }
}

function toResponse(run: {
  readonly runId: string;
  readonly startedAt: Date;
  readonly completedAt?: Date;
  readonly status: string;
  readonly ledgerAccount: string;
  readonly bankAccount: string;
  readonly currency: string;
  readonly ledgerBalance?: string;
  readonly bankBalance?: string;
  readonly delta?: string;
  readonly mismatchReason?: string;
  readonly settlementCount: number;
  readonly matchedCount: number;
  readonly unmatchedCount: number;
}): ReconciliationRunResponse {
  return {
    runId: run.runId,
    startedAt: run.startedAt.toISOString(),
    ...(run.completedAt !== undefined
      ? { completedAt: run.completedAt.toISOString() }
      : {}),
    status: run.status,
    ledgerAccount: run.ledgerAccount,
    bankAccount: run.bankAccount,
    currency: run.currency,
    ...(run.ledgerBalance !== undefined
      ? { ledgerBalance: run.ledgerBalance }
      : {}),
    ...(run.bankBalance !== undefined ? { bankBalance: run.bankBalance } : {}),
    ...(run.delta !== undefined ? { delta: run.delta } : {}),
    ...(run.mismatchReason !== undefined
      ? { mismatchReason: run.mismatchReason }
      : {}),
    settlementCount: run.settlementCount,
    matchedCount: run.matchedCount,
    unmatchedCount: run.unmatchedCount,
  };
}
