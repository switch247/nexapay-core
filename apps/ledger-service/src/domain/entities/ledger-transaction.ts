import type { LedgerDirection } from '@nexapay/contracts';

import {
  CurrencyMismatchError,
  InvalidLedgerRequestError,
  UnbalancedTransactionError,
} from '../errors/ledger-domain.error';
import { Money } from '../value-objects/money';

export interface LedgerEntry {
  readonly accountId: string;
  readonly direction: LedgerDirection;
  readonly amount: Money;
}

export interface LedgerTransactionProps {
  readonly transactionId: string;
  readonly merchantId: string;
  readonly idempotencyKey: string;
  readonly reference: string;
  readonly currency: string;
  readonly entries: readonly LedgerEntry[];
  readonly metadata: Readonly<Record<string, string>>;
  readonly createdAt: Date;
}

export interface LedgerEntryInput {
  readonly accountId: string;
  readonly direction: LedgerDirection;
  readonly amount: string;
  readonly currency: string;
}

export interface CreateLedgerTransactionInput {
  readonly transactionId: string;
  readonly merchantId: string;
  readonly idempotencyKey: string;
  readonly reference: string;
  readonly currency: string;
  readonly entries: readonly LedgerEntryInput[];
  readonly metadata?: Readonly<Record<string, string>>;
  readonly now: Date;
  readonly maxEntries: number;
}

const TENANT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:_-]{2,63}$/;
const ACCOUNT_ID_PATTERN = /^[a-z0-9][a-z0-9:_-]{2,63}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
const METADATA_KEY_PATTERN = /^[A-Za-z0-9._-]{1,40}$/;
const MAX_REFERENCE = 140;
const MAX_METADATA_ENTRIES = 20;
const MAX_METADATA_VALUE = 200;

/**
 * Immutable journal transaction. Construction is the invariant gate: at least
 * two lines, positive integer amounts, one currency, and debits equal credits.
 */
export class LedgerTransaction {
  private constructor(private readonly props: LedgerTransactionProps) {}

  static create(input: CreateLedgerTransactionInput): LedgerTransaction {
    if (!TENANT_PATTERN.test(input.merchantId)) {
      throw new InvalidLedgerRequestError('Invalid merchantId');
    }

    if (!IDEMPOTENCY_PATTERN.test(input.idempotencyKey)) {
      throw new InvalidLedgerRequestError(
        'idempotencyKey must be 8-128 chars of [A-Za-z0-9._:-]',
      );
    }

    const reference = input.reference.trim();
    if (reference.length === 0 || reference.length > MAX_REFERENCE) {
      throw new InvalidLedgerRequestError(
        `reference must be 1-${MAX_REFERENCE} characters`,
      );
    }

    if (!CURRENCY_PATTERN.test(input.currency)) {
      throw new InvalidLedgerRequestError('Invalid currency code');
    }

    if (input.entries.length < 2 || input.entries.length > input.maxEntries) {
      throw new InvalidLedgerRequestError(
        `A transaction requires between 2 and ${input.maxEntries} entries`,
      );
    }

    const entries = input.entries.map((entry): LedgerEntry => {
      if (!ACCOUNT_ID_PATTERN.test(entry.accountId)) {
        throw new InvalidLedgerRequestError(
          `Invalid accountId: ${entry.accountId}`,
        );
      }

      if (entry.direction !== 'DEBIT' && entry.direction !== 'CREDIT') {
        throw new InvalidLedgerRequestError(
          `Invalid direction for ${entry.accountId}`,
        );
      }

      if (entry.currency !== input.currency) {
        throw new CurrencyMismatchError(input.currency, entry.currency);
      }

      return {
        accountId: entry.accountId,
        direction: entry.direction,
        amount: Money.positive(
          entry.amount,
          input.currency,
          `entries[${entry.accountId}].amount`,
        ),
      };
    });

    let debits = Money.zero(input.currency);
    let credits = Money.zero(input.currency);

    for (const entry of entries) {
      if (entry.direction === 'DEBIT') {
        debits = debits.add(entry.amount);
      } else {
        credits = credits.add(entry.amount);
      }
    }

    if (!debits.equals(credits)) {
      throw new UnbalancedTransactionError(
        debits.toMinorUnits(),
        credits.toMinorUnits(),
      );
    }

    return new LedgerTransaction({
      transactionId: input.transactionId,
      merchantId: input.merchantId,
      idempotencyKey: input.idempotencyKey,
      reference,
      currency: input.currency,
      entries,
      metadata: sanitizeMetadata(input.metadata),
      createdAt: input.now,
    });
  }

  static rehydrate(props: LedgerTransactionProps): LedgerTransaction {
    return new LedgerTransaction(props);
  }

  get transactionId(): string {
    return this.props.transactionId;
  }

  get merchantId(): string {
    return this.props.merchantId;
  }

  get idempotencyKey(): string {
    return this.props.idempotencyKey;
  }

  get reference(): string {
    return this.props.reference;
  }

  get currency(): string {
    return this.props.currency;
  }

  get entries(): readonly LedgerEntry[] {
    return this.props.entries;
  }

  get metadata(): Readonly<Record<string, string>> {
    return this.props.metadata;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  /** Net credit-positive delta per account, a debit being negative. */
  deltasByAccount(): ReadonlyMap<string, Money> {
    const deltas = new Map<string, Money>();

    for (const entry of this.props.entries) {
      const delta =
        entry.direction === 'CREDIT' ? entry.amount : entry.amount.negate();
      const current = deltas.get(entry.accountId) ?? Money.zero(this.currency);
      deltas.set(entry.accountId, current.add(delta));
    }

    return deltas;
  }
}

function sanitizeMetadata(
  metadata: Readonly<Record<string, string>> | undefined,
): Readonly<Record<string, string>> {
  if (metadata === undefined) {
    return {};
  }

  const entries = Object.entries(metadata);

  if (entries.length > MAX_METADATA_ENTRIES) {
    throw new InvalidLedgerRequestError(
      `metadata supports at most ${MAX_METADATA_ENTRIES} keys`,
    );
  }

  const sanitized: Record<string, string> = {};

  for (const [key, value] of entries) {
    if (!METADATA_KEY_PATTERN.test(key)) {
      throw new InvalidLedgerRequestError(`Invalid metadata key: ${key}`);
    }

    if (typeof value !== 'string' || value.length > MAX_METADATA_VALUE) {
      throw new InvalidLedgerRequestError(
        `metadata.${key} must be a string of at most ${MAX_METADATA_VALUE} chars`,
      );
    }

    sanitized[key] = value;
  }

  return sanitized;
}
