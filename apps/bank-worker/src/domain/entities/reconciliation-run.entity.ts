import { ReconciliationStatus } from '@nexapay/contracts';

import { ValidationError } from '../errors/worker-error';

const MINOR_UNITS = /^-?\d+$/;
const CURRENCY = /^[A-Z]{3}$/;
const ACCOUNT_ID = /^[A-Za-z0-9][A-Za-z0-9:_-]{2,63}$/;

export interface ReconciliationRunProps {
  readonly runId: string;
  readonly startedAt: Date;
  readonly completedAt?: Date;
  readonly status: ReconciliationStatus;
  readonly ledgerAccount: string;
  readonly bankAccount: string;
  readonly currency: string;
  readonly ledgerBalance?: MinorUnits;
  readonly bankBalance?: MinorUnits;
  readonly delta?: MinorUnits;
  readonly mismatchReason?: string;
  readonly settlementCount: number;
  readonly matchedCount: number;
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

type MinorUnits = string;

/**
 * One reconciliation run. Created in progress, then completed with the
 * compared balances. A drifted run can be repaired by a subsequent run.
 */
export class ReconciliationRun {
  private constructor(private readonly props: ReconciliationRunProps) {}

  static create(input: CreateReconciliationRunInput): ReconciliationRun {
    if (input.runId.trim().length === 0) {
      throw new ValidationError('runId is required');
    }

    if (!ACCOUNT_ID.test(input.ledgerAccount)) {
      throw new ValidationError('ledgerAccount is malformed');
    }

    if (!ACCOUNT_ID.test(input.bankAccount)) {
      throw new ValidationError('bankAccount is malformed');
    }

    if (!CURRENCY.test(input.currency)) {
      throw new ValidationError('currency must be a 3-letter ISO code');
    }

    if (input.settlementCount < 0) {
      throw new ValidationError('settlementCount must be non-negative');
    }

    return new ReconciliationRun({
      runId: input.runId,
      startedAt: input.startedAt,
      status: ReconciliationStatus.ERROR,
      ledgerAccount: input.ledgerAccount,
      bankAccount: input.bankAccount,
      currency: input.currency,
      settlementCount: input.settlementCount,
      matchedCount: 0,
      unmatchedCount: 0,
    });
  }

  static rehydrate(props: ReconciliationRunProps): ReconciliationRun {
    return new ReconciliationRun(props);
  }

  complete(input: CompleteReconciliationRunInput): ReconciliationRun {
    if (this.props.completedAt !== undefined) {
      throw new ValidationError('A completed run cannot be completed again');
    }

    if (!MINOR_UNITS.test(input.ledgerBalance)) {
      throw new ValidationError('ledgerBalance must be an integer string');
    }

    if (!MINOR_UNITS.test(input.bankBalance)) {
      throw new ValidationError('bankBalance must be an integer string');
    }

    if (!MINOR_UNITS.test(input.delta)) {
      throw new ValidationError('delta must be an integer string');
    }

    return new ReconciliationRun({
      ...this.props,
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
  }

  get runId(): string {
    return this.props.runId;
  }

  get startedAt(): Date {
    return this.props.startedAt;
  }

  get completedAt(): Date | undefined {
    return this.props.completedAt;
  }

  get status(): ReconciliationStatus {
    return this.props.status;
  }

  get ledgerAccount(): string {
    return this.props.ledgerAccount;
  }

  get bankAccount(): string {
    return this.props.bankAccount;
  }

  get currency(): string {
    return this.props.currency;
  }

  get ledgerBalance(): MinorUnits | undefined {
    return this.props.ledgerBalance;
  }

  get bankBalance(): MinorUnits | undefined {
    return this.props.bankBalance;
  }

  get delta(): MinorUnits | undefined {
    return this.props.delta;
  }

  get mismatchReason(): string | undefined {
    return this.props.mismatchReason;
  }

  get settlementCount(): number {
    return this.props.settlementCount;
  }

  get matchedCount(): number {
    return this.props.matchedCount;
  }

  get unmatchedCount(): number {
    return this.props.unmatchedCount;
  }

  get isMatched(): boolean {
    return this.props.status === ReconciliationStatus.MATCHED;
  }

  get isDrifted(): boolean {
    return this.props.status === ReconciliationStatus.DRIFTED;
  }

  toProps(): ReconciliationRunProps {
    return this.props;
  }
}
