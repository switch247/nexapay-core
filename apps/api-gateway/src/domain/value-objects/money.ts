import { ValidationError } from '../errors/domain-error';

const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const MINOR_UNITS_PATTERN = /^\d+$/;
const MAX_BIGINT = 9_223_372_036_854_775_807n;

/**
 * Exact money value for the payment domain. Amounts are positive integer minor
 * units held as `bigint`; the wire and storage formats are strings, so no
 * JavaScript number ever sees an amount.
 */
export class Money {
  private constructor(
    readonly amount: bigint,
    readonly currency: string,
  ) {
    if (!CURRENCY_PATTERN.test(currency)) {
      throw new ValidationError('Currency must be a 3-letter ISO code');
    }
  }

  static fromMinor(amount: bigint, currency: string): Money {
    if (amount < 0n || amount > MAX_BIGINT) {
      throw new ValidationError('Amount is outside the supported range');
    }

    return new Money(amount, currency);
  }

  /** Parses a strictly positive integer string of minor units. */
  static positive(value: string, currency: string, field = 'amount'): Money {
    if (!MINOR_UNITS_PATTERN.test(value)) {
      throw new ValidationError(
        `${field} must be a positive integer string of minor units`,
      );
    }

    const amount = BigInt(value);

    if (amount <= 0n) {
      throw new ValidationError(`${field} must be greater than zero`);
    }

    return Money.fromMinor(amount, currency);
  }

  add(other: Money): Money {
    this.assertSameCurrency(other);
    return Money.fromMinor(this.amount + other.amount, this.currency);
  }

  subtract(other: Money): Money {
    this.assertSameCurrency(other);

    if (other.amount > this.amount) {
      throw new ValidationError('Resulting amount would be negative');
    }

    return Money.fromMinor(this.amount - other.amount, this.currency);
  }

  isZero(): boolean {
    return this.amount === 0n;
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
      throw new ValidationError(
        `Currency mismatch: ${this.currency} vs ${other.currency}`,
      );
    }
  }
}
