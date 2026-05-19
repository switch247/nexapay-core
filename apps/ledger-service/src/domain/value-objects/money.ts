import {
  InvalidAmountError,
  CurrencyMismatchError,
} from '../errors/ledger-domain.error';

const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const MINOR_UNITS_PATTERN = /^-?\d+$/;

/**
 * Exact money value. Amounts are integer minor units held as `bigint`; there is
 * no floating point anywhere in the ledger path (BIGINT in MySQL, string on the
 * wire).
 */
export class Money {
  private constructor(
    readonly amount: bigint,
    readonly currency: string,
  ) {
    if (!CURRENCY_PATTERN.test(currency)) {
      throw new InvalidAmountError('Currency must be a 3-letter ISO code');
    }
  }

  static zero(currency: string): Money {
    return new Money(0n, currency);
  }

  static fromMinor(amount: bigint, currency: string): Money {
    return new Money(amount, currency);
  }

  /** Parses a signed integer string; used for balances and deltas. */
  static parse(value: string, currency: string, field = 'amount'): Money {
    if (!MINOR_UNITS_PATTERN.test(value)) {
      throw new InvalidAmountError(
        `${field} must be an integer string of minor units`,
      );
    }

    return new Money(BigInt(value), currency);
  }

  /** Parses a strictly positive integer string; used for journal entries. */
  static positive(value: string, currency: string, field = 'amount'): Money {
    const parsed = Money.parse(value, currency, field);

    if (parsed.amount <= 0n) {
      throw new InvalidAmountError(`${field} must be greater than zero`);
    }

    return parsed;
  }

  add(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amount + other.amount, this.currency);
  }

  subtract(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amount - other.amount, this.currency);
  }

  negate(): Money {
    return new Money(-this.amount, this.currency);
  }

  isZero(): boolean {
    return this.amount === 0n;
  }

  isNegative(): boolean {
    return this.amount < 0n;
  }

  isPositive(): boolean {
    return this.amount > 0n;
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.amount === other.amount;
  }

  toMinorUnits(): string {
    return this.amount.toString();
  }

  private assertSameCurrency(other: Money): void {
    if (this.currency !== other.currency) {
      throw new CurrencyMismatchError(this.currency, other.currency);
    }
  }
}
