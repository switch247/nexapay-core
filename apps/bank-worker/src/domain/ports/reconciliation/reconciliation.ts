import type { ReconciliationRun } from '../../entities/reconciliation-run.entity';

import type { CreateReconciliationRunInput } from '@nexapay/contracts';
import type { CompleteReconciliationRunInput } from '@nexapay/contracts';

/**
 * Persists reconciliation runs so operators can inspect drift history and
 * verify that repairs have been applied.
 */
export interface ReconciliationRepository {
  create(input: CreateReconciliationRunInput): Promise<ReconciliationRun>;
  complete(input: CompleteReconciliationRunInput): Promise<ReconciliationRun>;
  findById(runId: string): Promise<ReconciliationRun | null>;
  list(limit: number): Promise<readonly ReconciliationRun[]>;
  listByStatus(
    status: string,
    limit: number,
  ): Promise<readonly ReconciliationRun[]>;
}
