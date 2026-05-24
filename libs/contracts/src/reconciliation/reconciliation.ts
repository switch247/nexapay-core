import type { MinorUnits } from '../ledger/ledger-transport.interface';

/**
 * Reconciliation proves the ledger matches the bank. A reconciliation run
 * compares the platform's bank account balance in the ledger
 * (`platform:bank`) against the bank's own snapshot, then records the
 * outcome: matched, drifted, or unresolved.
 */
export enum ReconciliationStatus {
  MATCHED = 'MATCHED',
  DRIFTED = 'DRIFTED',
  ERROR = 'ERROR',
}

/**
 * One reconciliation run. Immutable once created; a repair action creates a
 * new run rather than mutating the old one.
 */
export interface ReconciliationRun {
  readonly runId: string;
  /** ISO-8601 timestamp when the run started. */
  readonly startedAt: string;
  /** ISO-8601 timestamp when the run finished. */
  readonly completedAt?: string;
  readonly status: ReconciliationStatus;
  /** The ledger account being reconciled (e.g. `platform:bank`). */
  readonly ledgerAccount: string;
  /** The bank account being compared (e.g. `1000000001`). */
  readonly bankAccount: string;
  /** The currency being reconciled. */
  readonly currency: string;
  /** Ledger balance at the time of the run. */
  readonly ledgerBalance: MinorUnits;
  /** Bank balance at the time of the run. */
  readonly bankBalance: MinorUnits;
  /** `ledgerBalance - bankBalance`; zero when matched. */
  readonly delta: MinorUnits;
  /** Human-readable summary of any mismatch. */
  readonly mismatchReason?: string;
  /** How many settlement rows were examined. */
  readonly settlementCount: number;
  /** How many settlements matched bank transfers. */
  readonly matchedCount: number;
  /** How many settlements did not match. */
  readonly unmatchedCount: number;
}

export interface CreateReconciliationRunInput {
  readonly runId: string;
  readonly startedAt: Date;
  readonly ledgerAccount: string;
  readonly bankAccount: string;
  readonly currency: string;
  readonly settlementCount: number;
}

export interface CompleteReconciliationRunInput {
  readonly runId: string;
  readonly completedAt: Date;
  readonly status: ReconciliationStatus;
  readonly ledgerBalance: MinorUnits;
  readonly bankBalance: MinorUnits;
  readonly delta: MinorUnits;
  readonly mismatchReason?: string;
  readonly matchedCount: number;
  readonly unmatchedCount: number;
}
